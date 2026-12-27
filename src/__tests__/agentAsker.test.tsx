// @vitest-environment jsdom
// An agent the upgrade to 0.7.6 made: no mode (it works in its workspace's) and
// box asker (it runs in the box when whoever asks it does). The form and the line
// say both in words, and a save sends only what the person changed of them.
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentsColumn, AgentsPage } from '../components/AgentsColumn';
import { AgentsDialog } from '../components/AgentsDialog';
import { ApiKey, ApiKeysApi, KeyPolicy } from '../data/apiKeys';
import { AgentFields, Harness, SavedAgent } from '../types';
import { click, flush, render, unmountAll } from './helpers';

const HARNESSES = [{ name: 'codex', label: 'Codex', found: true, access: [{ kind: 'subscription', models: [] }] } as unknown as Harness];
const ROOT: ApiKey = { id: 'key_00000000000000aa', name: 'first key', policy: {}, version: 1, inherits: [] };
const ID = 'key_00000000000000dd';
const UPGRADED = { id: 'codex', name: 'codex (general)', harness: 'codex', access: 'subscription', mode: '', box: 'asker', key_id: ID } as SavedAgent;
const COPY = [{ action: 'permissions' }, { action: 'applyWorkspace' }];

afterEach(() => unmountAll());

// The form on one agent, with a service that keeps what a PUT leaves out and
// adds Copy's lines to the key of an agent that goes to Copy.
async function form(edit: Partial<SavedAgent> = {}, policy: KeyPolicy = {}, failKey = 0) {
  const at = { agent: { ...UPGRADED, ...edit } as SavedAgent, key: { id: ID, name: 'codex', policy, version: 1, made_by: ROOT.id, inherits: [ROOT.id] } as ApiKey, puts: [] as AgentFields[], lines: [] as KeyPolicy[], closed: false };
  const keys = {
    offered: async () => true,
    list: async () => [ROOT, { ...at.key }],
    me: async () => ROOT,
    update: async (_id: string, version: number, next: KeyPolicy) => {
      if (failKey-- > 0) throw new Error('no answer');
      at.lines.push(next);
      at.key = { ...at.key, policy: next, version: version + 1 };
      return { ...at.key };
    },
  } as unknown as ApiKeysApi;
  const update = async (_id: string, f: AgentFields) => {
    at.puts.push(f);
    const was = at.agent;
    at.agent = { ...was, ...f } as SavedAgent;
    if (was.mode !== 'copy' && at.agent.mode === 'copy') at.key = { ...at.key, policy: { forbid: [...(at.key.policy!.forbid ?? []), ...COPY] }, version: at.key.version! + 1 };
    return at.agent;
  };
  await render(
    <AgentsDialog loadHarnesses={async () => HARNESSES} createAgent={async () => at.agent} updateAgent={update} onClose={() => (at.closed = true)} edit={at.agent} keys={keys} />,
  );
  for (let i = 0; i < 4; i++) await flush();
  return at;
}
const q = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel);
const picked = (label: string) => q(`[role="radiogroup"][aria-label="${label}"] [aria-checked="true"]`)?.textContent;
const choices = (label: string) => [...document.querySelectorAll(`[role="radiogroup"][aria-label="${label}"] button`)].map((b) => b.textContent);
const describeIt = (text: string) =>
  act(async () => {
    const el = q<HTMLTextAreaElement>('[name="description"]')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const save = async () => {
  await act(async () => q<HTMLFormElement>('form.agent-form')!.requestSubmit());
  for (let i = 0; i < 8; i++) await flush();
};

describe('an edit of the description alone', () => {
  it.each<[string, Partial<SavedAgent>]>([
    ['box asker and no mode', {}],
    ['no mode field at all', { mode: undefined }],
    ['box asker, Direct', { mode: 'direct' }],
    ['box none, Direct', { mode: 'direct', box: 'none' }],
    ['Copy', { mode: 'copy', box: undefined }],
  ])('sends neither mode nor box, and leaves the key alone: %s', async (_what, edit) => {
    const at = await form(edit, { forbid: [{ action: 'permissions' }] });
    await describeIt('Does the odd jobs');
    await save();
    expect(at.puts).toHaveLength(1);
    expect(at.puts[0].description).toBe('Does the odd jobs');
    expect(at.puts[0]).not.toHaveProperty('mode');
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.lines).toEqual([]);
    expect([at.agent.mode, at.agent.box]).toEqual(['mode' in edit ? edit.mode : '', 'box' in edit ? edit.box : 'asker']);
    expect(at.closed).toBe(true);
  });
});

describe('the form', () => {
  it('says both in words, as a choice each, only for an agent that has them', async () => {
    await form();
    expect([picked('Mode'), picked('Box')]).toEqual(['Follows the workspace', 'As whoever asks it']);
    expect(choices('Mode')).toEqual(['Follows the workspace', 'Direct', 'Copy']);
    expect(choices('Box')).toEqual(['As whoever asks it', 'On', 'Off']);
    expect(q('.box-warn')).toBeNull();
    unmountAll();
    await form({ mode: 'direct', box: undefined });
    expect(choices('Mode')).toEqual(['Direct', 'Copy']);
    expect(q('[aria-label="Box"]')).toBeNull();
    expect(q('[name="box"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('a change put back is none', async () => {
    const at = await form({}, { forbid: [{ action: 'permissions', except: ['box'] }] });
    for (const sel of ['[data-mode="copy"]', '[data-box="none"]', '[data-mode=""]', '[data-box=""]', '[data-box="asker"]']) await click(q(sel));
    await save();
    expect(at.puts[0]).not.toHaveProperty('mode');
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.lines).toEqual([]);
  });
});

describe('a change of them', () => {
  it('to Copy sends the mode alone, and the key gets the two lines of Copy from the service', async () => {
    const at = await form();
    await click(q('[data-mode="copy"]'));
    expect(q('.box-copy')!.textContent).toBe('In a copy the box stays on.');
    await click(q('[data-view="lines"]'));
    expect(JSON.parse(q<HTMLTextAreaElement>('[name="lines"]')!.value)).toEqual({ forbid: COPY });
    await save();
    expect(at.puts).toHaveLength(1);
    expect(at.puts[0].mode).toBe('copy');
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.lines).toEqual([]);
    expect(at.key.policy).toEqual({ forbid: COPY });
    expect(at.closed).toBe(true);
  });

  it('to Direct with no box sends both, and its permissions line skips the box', async () => {
    const at = await form({}, { forbid: [{ action: 'permissions' }] });
    await click(q('[data-mode="direct"]'));
    await click(q('[data-box="none"]'));
    expect(q('.box-warn')).not.toBeNull();
    await save();
    expect(at.puts).toEqual([expect.objectContaining({ mode: 'direct', box: 'none' })]);
    expect(at.lines).toEqual([{ forbid: [{ action: 'permissions', except: ['box'] }] }]);
  });

  it('from Copy to Direct with no box sends both, and keeps the other line of Copy', async () => {
    const at = await form({ mode: 'copy' }, { forbid: COPY });
    await click(q('[data-mode="direct"]'));
    await click(q('[data-box="none"]'));
    await save();
    expect(at.puts).toEqual([expect.objectContaining({ mode: 'direct', box: 'none' })]);
    expect(at.lines).toEqual([{ forbid: [{ action: 'permissions', except: ['box'] }, { action: 'applyWorkspace' }] }]);
  });

  it('to Direct alone, or the box on alone, sends that field alone', async () => {
    let at = await form({}, { forbid: [{ action: 'permissions' }] });
    await click(q('[data-mode="direct"]'));
    await save();
    expect(at.puts[0].mode).toBe('direct');
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.lines).toEqual([]);
    unmountAll();
    at = await form({}, { forbid: [{ action: 'permissions', except: ['box'] }] });
    await click(q('[data-box=""]'));
    await save();
    expect(at.puts[0].box).toBe('');
    expect(at.puts[0]).not.toHaveProperty('mode');
    expect(at.lines).toEqual([{ forbid: [{ action: 'permissions' }] }]);
  });

  it('whose key was refused after the agent was saved sends neither again', async () => {
    const at = await form({}, {}, 1);
    await click(q('[data-mode="copy"]'));
    await click(q('[name="may-send"]'));
    await save();
    expect([at.puts.length, at.puts[0].mode, at.closed]).toEqual([1, 'copy', false]);
    await save();
    expect(at.closed).toBe(true);
    expect(at.puts.slice(1).every((p) => !('mode' in p) && !('box' in p))).toBe(true);
    expect(at.key.policy!.forbid).toEqual([...COPY, { action: 'send' }]);
  });
});

it('Change permissions switched off leaves the box out, so a turn with none still starts', async () => {
  const at = await form();
  await click(q('[name="may-permissions"]'));
  await save();
  expect(at.lines).toEqual([{ forbid: [{ action: 'permissions', except: ['box'] }] }]);
  expect(at.puts[0]).not.toHaveProperty('box');
});

it('the line of an agent says its mode and its box', async () => {
  const line = async (a: Partial<SavedAgent>) => {
    const { container } = await render(<AgentsColumn agents={[{ ...UPGRADED, ...a } as SavedAgent]} foot={{ nav: {} } as never} />);
    const text = container.querySelector('[data-agent="codex"] .row-line')!.textContent;
    unmountAll();
    return text;
  };
  expect(await line({})).toBe('Follows the workspace, box as whoever asks it · Subscription');
  expect(await line({ box: undefined })).toBe('Follows the workspace · Subscription');
  expect(await line({ mode: 'direct', box: 'none' })).toBe('Direct, no box · Subscription');
  expect(await line({ mode: 'copy' })).toBe('Copy · Subscription');
});

it('the Agents page gives the box its own line in the Mode column', async () => {
  const { container } = await render(<AgentsPage agents={[UPGRADED]} foot={{ nav: {} } as never} />);
  const cell = container.querySelector('[data-agent="codex"] [data-col="Mode"]')!;
  expect(cell.innerHTML).toBe('<span>Follows the workspace,<br>box as whoever asks it</span>');
});
