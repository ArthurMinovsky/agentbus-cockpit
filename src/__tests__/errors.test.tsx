// @vitest-environment jsdom
// Where a person meets an error: one line on the thing that failed, and its
// whole text one click away, never only in a hover.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { LiveDataSource } from '../data/LiveDataSource';
import { DataSource, Turn } from '../types';
import { click, ev, flushTurns, liveReplay, panelOpen, render, unmountAll, until } from './helpers';

afterEach(() => {
  unmountAll();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

const S = 's_0123456789abcdef';
// The error of #379: 2,021 characters, most of them the command.
const COMMAND = `env HOME=/x ${'y'.repeat(1670)} login`;
const SAID = 'Claude Code uses a login of this agent\'s own home on neon. If you have just logged it in, send again in a minute. To log it in, run this on neon as you: ';
const LONG = SAID.padStart(2021 - COMMAND.length, 'Why. ') + COMMAND;

// The cockpit on one session whose turn T1 has these fields.
async function open(fields: Partial<Turn>, more: Partial<DataSource> = {}) {
  const live = liveReplay([
    ev({ session: S, kind: 'turn.started', turn: 'T1', text: 'hi' }),
    ev({ session: S, kind: 'turn.completed', turn: 'T1' }),
  ]);
  const { getTurns } = live.source;
  live.source.getTurns = async (id) => {
    const list = await getTurns(id);
    return { ...list, turns: list.turns.map((t) => ({ ...t, ...fields })) };
  };
  Object.assign(live.source, more);
  const { container: c } = await render(<App dataSource={live.source} />);
  await until(() => !!c.querySelector('#convo .tb'), 'the turn');
  await flushTurns();
  return c;
}
const line = (c: Element) => c.querySelector<HTMLButtonElement>('#convo .tb-foot button.err-line')!;
const tab = (c: Element, name: string) => [...c.querySelectorAll('#right .tab')].find((t) => t.textContent === name)!;

describe('a failed turn', () => {
  it('has one line that opens the panel on the whole error, its command to copy, then the agent’s own lines', async () => {
    const writeText = vi.fn();
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    expect(LONG).toHaveLength(2021);
    const c = await open({ state: 'failed', error: LONG, errorTail: 'line one\nline two' });
    // Another tab was used last: the line still opens the one with the error.
    await click(c.querySelector('#convo .tb'));
    await until(() => !!tab(c, 'Tools'), 'the tabs');
    await click(tab(c, 'Tools'));
    expect(c.querySelector('#right')!.textContent).not.toContain(LONG);
    await click(line(c));
    expect(panelOpen(c)).toBe(true);
    expect(c.querySelector('#right .form-error')!.textContent!.trim()).toBe(LONG);
    expect(c.querySelector('#right .form-error code')!.textContent).toBe(COMMAND);
    await click(c.querySelector('#right .form-error .copy'));
    expect(writeText).toHaveBeenCalledWith(COMMAND);
    expect(c.querySelector('#right .turn-err .term')!.textContent).toBe('line one\nline two');
    // A button takes the keyboard. No hover holds what the line cuts.
    expect(line(c).tabIndex).toBe(0);
    expect(c.querySelector('#convo .tb [title*="logged it in"]')).toBeNull();
  });

  it('shows its error though its events cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const c = await open({ state: 'failed', error: LONG }, { getTurn: () => Promise.reject(new Error('no')) });
    await click(line(c));
    expect(c.querySelector('#right .form-error')!.textContent!.trim()).toBe(LONG);
  });

  it('says the same words once, and marks a command in backticks', async () => {
    const c = await open({ state: 'failed', error: 'Run `agentbus join` again.', errorTail: 'Run `agentbus join` again.' });
    await click(line(c));
    expect(c.querySelector('#right .form-error code')!.textContent).toBe('agentbus join');
    expect(c.querySelector('#right .turn-err .term')).toBeNull();
  });

  it('that says nothing has nothing to open', async () => {
    const c = await open({ state: 'failed' });
    expect(c.querySelector('#convo .tb-state')!.textContent).toBe('failed');
    expect(line(c)).toBeNull();
  });
});

it('the live source reads what the agent wrote', async () => {
  const row = { id: 'T1', session: S, number: 1, state: 'failed', error: 'no', error_tail: 'a\nb\n' };
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ store: 'st', seq: 1, turns: [row], next_before: null })));
  const { turns } = await new LiveDataSource({ baseUrl: 'http://svc', token: 't' }).getTurns(S);
  expect(turns[0]).toMatchObject({ error: 'no', errorTail: 'a\nb' });
});
