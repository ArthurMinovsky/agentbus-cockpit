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
async function form(edit: Partial<SavedAgent> = {}, policy: KeyPolicy | undefined = {}, failKey = 0, failAgent = 0, unlisted = false) {
  const at = { agent: { ...UPGRADED, ...edit } as SavedAgent, key: { id: ID, name: 'codex', policy, version: 1, made_by: ROOT.id, inherits: [ROOT.id] } as ApiKey, puts: [] as AgentFields[], lines: [] as KeyPolicy[], closed: false };
  const keys = {
    offered: async () => true,
    list: async () => {
      if (unlisted) throw new Error('no answer');
      return [ROOT, { ...at.key }];
    },
    me: async () => ROOT,
    update: async (_id: string, version: number, next: KeyPolicy) => {
      if (failKey-- > 0) throw new Error('no answer');
      at.lines.push(next);
      at.key = { ...at.key, policy: next, version: version + 1 };
      return { ...at.key };
    },
  } as unknown as ApiKeysApi;
  const update = async (_id: string, f: AgentFields) => {
    if (failAgent-- > 0) throw new Error('that name is taken');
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
  expect(cell.querySelector('span')!.innerHTML).toBe('Follows the workspace,<br>box as whoever asks it');
  expect(cell.querySelector('span')!.title).toBe('Outside a copy, it has the box only when the agent that asks it has one.');
  unmountAll();
  const none = await render(<AgentsPage agents={[{ ...UPGRADED, box: 'none' }]} foot={{ nav: {} } as never} />);
  expect(none.container.querySelector('[data-col="Mode"] span')!.innerHTML).toBe('Follows the workspace,<br>no box');
});

// Shows the key's lines as text, types text there if given, and answers with it.
const SKIPS = { forbid: [{ action: 'permissions', except: ['box'] }] };
const PLAIN = { forbid: [{ action: 'permissions' }] };
const shown = () => q<HTMLTextAreaElement>('[name="lines"]')!.value;
const typeLines = async (text: string) => {
  await click(q('[data-view="lines"]'));
  await act(async () => {
    const el = q<HTMLTextAreaElement>('[name="lines"]')!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

describe('lines typed, then the box pressed', () => {
  // Spaced as no program would, so a text written anew is seen.
  const text = (perm: string) => `{"forbid": [ ${perm},{"action":"send"} ]}`;
  const skips = text('{"action":"permissions","except":["box"]}');
  const plain = text('{"action":"permissions"}');

  it.each([['On', '', SKIPS, skips, PLAIN], ['Off', 'none', PLAIN, plain, SKIPS]] as const)('%s and back leaves them to the letter', async (_word, box, policy, typed, there) => {
    const at = await form({}, policy as unknown as KeyPolicy);
    await typeLines(typed);
    await click(q(`[data-box="${box}"]`));
    expect(JSON.parse(shown())).toEqual({ forbid: [...there.forbid, { action: 'send' }] });
    await click(q('[data-box="asker"]'));
    expect(shown()).toBe(typed);
    await save();
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.lines).toEqual([JSON.parse(typed)]);
  });

  it('Off in Copy changes none of them', async () => {
    const at = await form({ mode: 'copy' }, PLAIN);
    await typeLines(plain);
    await click(q('[data-box="none"]'));
    expect(shown()).toBe(plain);
    await save();
    expect(at.puts[0].box).toBe('none');
    expect(at.lines).toEqual([JSON.parse(plain)]);
  });

  it('typing again starts from what is shown', async () => {
    const at = await form({}, PLAIN);
    await typeLines(plain);
    await click(q('[data-box="none"]'));
    await typeLines(shown().replace('send', 'delete'));
    await save();
    expect(at.lines).toEqual([{ forbid: [...SKIPS.forbid, { action: 'delete' }] }]);
  });

  it('a switch goes on top of them, and off it they are as typed', async () => {
    await form({}, {});
    await typeLines('{ "forbid": [] }');
    await click(q('[data-view="switches"]'));
    await click(q('[name="may-send"]'));
    await click(q('[data-view="lines"]'));
    expect(JSON.parse(shown())).toEqual({ forbid: [{ action: 'send' }] });
    await click(q('[data-view="switches"]'));
    await click(q('[name="may-send"]'));
    await click(q('[data-view="lines"]'));
    expect(shown()).toBe('{ "forbid": [] }');
  });
});

describe('a save that went half through', () => {
  it('to Copy: what is offered is what the agent has now', async () => {
    const at = await form({}, {}, 1);
    await click(q('[data-mode="copy"]'));
    await click(q('[data-box=""]'));
    await click(q('[name="may-send"]'));
    await save();
    expect([at.agent.mode, at.agent.box, at.closed]).toEqual(['copy', '', false]);
    expect(choices('Mode')).toEqual(['Direct', 'Copy']);
    await click(q('[data-mode="direct"]'));
    expect(q('[data-box]')).toBeNull();
    expect(q('[name="box"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it.each([['On', '', SKIPS, PLAIN], ['Off', 'none', PLAIN, SKIPS]] as const)('its key saved with the box %s: put back, the key is as it was', async (_word, box, policy, there) => {
    const at = await form({}, policy as unknown as KeyPolicy, 0, 1);
    await click(q(`[data-box="${box}"]`));
    await save();
    expect([at.lines, at.closed]).toEqual([[there], false]);
    await click(q('[data-box="asker"]'));
    await save();
    expect(at.closed).toBe(true);
    expect(at.puts[0]).not.toHaveProperty('box');
    expect(at.key.policy).toEqual(policy);
  });

  it('its key saved, then Copy: the lines of Copy join those it had', async () => {
    await form({}, SKIPS as KeyPolicy, 0, 1);
    await click(q('[data-box=""]'));
    await save();
    await click(q('[data-box="asker"]'));
    await click(q('[data-mode="copy"]'));
    await click(q('[data-view="lines"]'));
    expect(JSON.parse(shown())).toEqual({ forbid: [...SKIPS.forbid, ...COPY] });
  });
});

describe('a key that cannot be read', () => {
  it.each(['', 'none'])('a change of the box to "%s" says so and saves nothing', async (box) => {
    const at = await form({}, PLAIN, 0, 0, true);
    await click(q(`[data-box="${box}"]`));
    await save();
    expect([at.puts, at.closed]).toEqual([[], false]);
    expect(q('.nd-foot .form-error')!.textContent).toContain('no answer');
  });

  it('whose lines cannot be read either; a change of the description alone still saves', async () => {
    const at = await form({ mode: 'direct', box: 'none' });
    unmountAll();
    const none = await form({ mode: 'direct', box: 'none' }, null as never);
    await click(q('[name="box"]'));
    await save();
    expect([none.puts, at.puts]).toEqual([[], []]);
    expect(q('.nd-foot .form-error')!.textContent).toBe('Its lines cannot be read, so it allows nothing.');
    await click(q('[name="box"]'));
    await describeIt('New words');
    await save();
    expect(none.puts).toHaveLength(1);
  });
});

it('each choice of the box says its own, in one sentence, and the note in Copy is true of all', async () => {
  await form();
  const titles = [...document.querySelectorAll<HTMLElement>('[data-box]')].map((b) => b.title);
  expect(titles).toEqual([
    'Outside a copy, it has the box only when the agent that asks it has one.',
    'The box keeps its commands inside the folder it works in.',
    'Outside a copy, its commands can write beyond your folder.',
  ]);
  const said = q('[aria-label="Box"]')!.getAttribute('aria-description')!;
  expect(said.startsWith('On: The box keeps')).toBe(true);
  for (const t of titles) expect(said.split(t)).toHaveLength(2);
  await click(q('[data-mode="copy"]'));
  for (const box of ['asker', 'none']) {
    await click(q(`[data-box="${box}"]`));
    expect(q('.box-copy')!.textContent).toBe('In a copy the box stays on.');
  }
});

describe('every order of presses ends where it began', () => {
  const PRESSES = ['[data-mode=""]', '[data-mode="direct"]', '[data-mode="copy"]', '[data-box="asker"]', '[data-box=""]', '[data-box="none"]', '[data-view="switches"]', '[data-view="lines"]'];
  const orders = (n: number): string[][] => (n === 0 ? [[]] : orders(n - 1).flatMap((o) => PRESSES.map((p) => [...o, p])));
  const back = async () => {
    for (const sel of ['[data-mode=""]', '[data-box="asker"]', '[data-view="lines"]']) await click(q(sel));
  };
  const KEYS: [string, KeyPolicy, string?][] = [
    ['a plain line', PLAIN],
    ['a line that skips the box', SKIPS],
    ['both, and more', { forbid: [...SKIPS.forbid, ...COPY, { action: 'permissions', except: ['createAgent', 'box'] }] }],
    ['a plain line, typed', PLAIN, '{"forbid":[ {"action":"permissions"} ]}'],
    ['a line that skips the box, typed', SKIPS, '{"forbid":[ {"action":"permissions","except":["box"]} ]}'],
  ];

  // Two presses reach every state of the form; with a typed text, three. Each test
  // walks the orders that begin alike, on a form of its own.
  const WALKS = KEYS.flatMap(([what, policy, typed]) => orders(typed ? 2 : 1).map((first) => ({ what, policy, typed, first })));
  it.each(WALKS)('and nothing is sent: $what, from $first', async ({ policy, typed, first }) => {
    const at = await form({}, policy);
    await click(q('[data-view="lines"]'));
    if (typed) await typeLines(typed);
    const before = shown();
    for (const order of orders(1).map((last) => [...first, ...last])) {
      // A press on a choice that is not there now is none.
      for (const sel of order) if (q(sel)) await click(q(sel));
      await back();
      if (shown() !== before) expect(shown(), order.join(' ')).toBe(before);
    }
    expect([picked('Mode'), picked('Box')]).toEqual(['Follows the workspace', 'As whoever asks it']);
    await save();
    expect(at.lines).toEqual([]);
    expect(at.puts).toHaveLength(1);
    expect(at.puts[0]).not.toHaveProperty('mode');
    expect(at.puts[0]).not.toHaveProperty('box');
  });
});
