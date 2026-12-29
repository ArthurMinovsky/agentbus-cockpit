// @vitest-environment jsdom
// Copy is retired (0.7.7). An agent saved in it cannot work on a folder until the
// person switches it to Direct: the agents list and its page say so and offer the
// switch, which says first what it does; New session shows it, not to be picked.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentsColumn, AgentsPage } from '../components/AgentsColumn';
import { NewSessionDialog } from '../components/NewSessionDialog';
import { App } from '../App';
import { DataSource, SavedAgent } from '../types';
import { click, liveReplay, optionsOf, render, unmountAll, until } from './helpers';

const WHY = 'Saved in Copy mode, which is retired. To work on a folder, it must be switched to Direct.';
const COPIER = { id: 'a_c', name: 'Copier', harness: 'claude', access: 'subscription', model: 'opus', key_env: 'X_KEY', description: 'Copies.', box: 'none', home: 'agent', key_id: 'key_00000000000000c1', mode: 'copy' } as SavedAgent;
const CHIEF = { id: 'a_d', name: 'Chief', harness: 'claude', access: 'subscription', mode: 'direct' } as SavedAgent;
const FOOT = { nav: {} } as never;

beforeEach(() => window.history.replaceState(null, '', '/'));
afterEach(() => {
  unmountAll();
  window.history.replaceState(null, '', '/');
});

describe('the agents list and an agent\'s page', () => {
  it('mark a Copy agent, say why, and offer the switch; no other agent has either', async () => {
    const onToDirect = vi.fn();
    const { container: c } = await render(<AgentsColumn agents={[COPIER, CHIEF]} foot={FOOT} onToDirect={onToDirect} />);
    const row = (id: string) => c.querySelector(`[data-agent="${id}"]`)!;
    expect(row('a_c').querySelector('[data-state="needs"]')!.getAttribute('aria-label')).toBe(WHY);
    expect(row('a_c').querySelector('.to-direct')!.textContent).toBe('Switch to Direct');
    expect(row('a_d').querySelector('[data-state="needs"], .to-direct')).toBeNull();
    await click(row('a_c').querySelector('.to-direct'));
    expect(onToDirect).toHaveBeenCalledExactlyOnceWith(COPIER);
  });

  it('its page says it above its facts', async () => {
    window.history.replaceState(null, '', '/agents#a_c');
    const onToDirect = vi.fn();
    const { container: c } = await render(<AgentsPage agents={[COPIER, CHIEF]} foot={FOOT} onToDirect={onToDirect} />);
    const said = c.querySelector('.info-panel .needs-direct')!;
    expect(said.textContent).toBe(`${WHY}Switch to Direct`);
    await click(said.querySelector('.to-direct'));
    expect(onToDirect).toHaveBeenCalledExactlyOnceWith(COPIER);
    await click(c.querySelector('[data-agent="a_d"] .row-name'));
    expect(c.querySelector('.info-panel .needs-direct')).toBeNull();
  });
});

describe('the switch', () => {
  const open = async (updateAgent: NonNullable<DataSource['updateAgent']>, agent: SavedAgent = COPIER) => {
    let saved = [agent, CHIEF];
    const lr = liveReplay([], {
      listAgents: async () => saved,
      getHarnesses: async () => [],
      createAgent: vi.fn(),
      updateAgent: async (id, f) => {
        const a = await updateAgent(id, f);
        saved = saved.map((x) => (x.id === id ? a : x));
        return a;
      },
    } as Partial<DataSource>);
    const { container: c } = await render(<App dataSource={lr.source} />);
    await until(() => !!c.querySelector('[data-agent="a_c"] .to-direct'), 'the switch');
    await click(c.querySelector('[data-agent="a_c"] .to-direct'));
    return c;
  };

  it('says first that edits land at once, sends nothing until pressed, then only the mode changes', async () => {
    const put = vi.fn(async () => ({ ...COPIER, mode: 'direct', warnings: ['mode: its key kept every line it had'] }) as SavedAgent);
    const c = await open(put);
    const ask = c.querySelector('.to-direct-ask')!;
    expect(ask.textContent).toContain('A Direct agent works in the folder itself. Its edits land there at once');
    expect(ask.textContent).toContain('Its key keeps its lines.');
    // In a copy the box always stayed. In the folder this one has none.
    expect(ask.querySelector('.confirm-warn')!.textContent).toBe('With no box, its commands can write outside your folder.');
    expect(put).not.toHaveBeenCalled();
    await click(ask.querySelector('.confirm-go'));
    // What the service keeps by itself is left out: its box, home, description and key.
    expect(put).toHaveBeenCalledExactlyOnceWith('a_c', { name: 'Copier', harness: 'claude', access: 'subscription', model: 'opus', key_env: 'X_KEY', mode: 'direct' });
    // The service's own words on its key.
    await until(() => !!c.querySelector('.agent-saved'), 'the reply');
    expect(c.querySelector('.agent-saved')!.textContent).toContain('mode: its key kept every line it had');
    await click(c.querySelector('.saved-done'));
    expect(c.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull();
    await until(() => !c.querySelector('.to-direct'), 'the list read again');
  });

  it('Cancel leaves the agent as it is, and a refusal stays in the question in the service\'s words', async () => {
    const put = vi.fn(async () => {
      throw new Error('this key may not updateAgent');
    });
    const c = await open(put, { ...COPIER, box: '' });
    expect(c.querySelector('.to-direct-ask .confirm-warn')).toBeNull();
    await click(c.querySelector('.to-direct-ask .dlg-cancel'));
    expect(c.querySelector('.to-direct-ask')).toBeNull();
    expect(put).not.toHaveBeenCalled();
    await click(c.querySelector('[data-agent="a_c"] .to-direct'));
    await click(c.querySelector('.to-direct-ask .confirm-go'));
    await until(() => !!c.querySelector('.confirm-refused'), 'the refusal');
    expect(c.querySelector('.confirm-refused')!.textContent).toBe('this key may not updateAgent');
  });
});

describe('New session', () => {
  const open = (agents: SavedAgent[], onStart = vi.fn(async () => {})) =>
    render(<NewSessionDialog loadAgents={async () => agents} savedAgents={agents} onStart={onStart} onClose={() => {}} initialAgent="a_c" folders={[]} machines={[]} />);

  it('shows a Copy agent with why, not to be picked, and starts on another', async () => {
    const { container: c } = await open([COPIER, CHIEF]);
    expect((await optionsOf(c, 'agent')).map((o) => [o[0], o[2]])).toEqual([['a_c', true], ['a_d', false]]);
    await click(c.querySelector('[name="agent"]'));
    expect(document.querySelector('.ctl-menu [data-value="a_c"] .sub')!.textContent).toBe(WHY);
    expect(document.querySelector('.ctl-menu [aria-selected="true"]')!.getAttribute('data-value')).toBe('a_d');
    expect(c.querySelector('.nd-needs-direct')).toBeNull();
  });

  it('with no other agent it says what to do, and starts nothing', async () => {
    const onStart = vi.fn(async () => {});
    const { container: c } = await open([COPIER], onStart);
    expect(c.querySelector('.nd-needs-direct')!.textContent).toBe('To start on a folder, switch an agent to Direct in the agents list.');
    expect(c.querySelector('[name="agent"]')!.textContent).toContain('No agent can start here');
    await act(async () => {
      c.querySelector('.new-dialog')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onStart).not.toHaveBeenCalled();
  });
});
