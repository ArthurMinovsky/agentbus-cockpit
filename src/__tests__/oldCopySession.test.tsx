// @vitest-environment jsdom
// A session that worked in a copy of the folder, from before Copy was retired
// (0.7.7). It opens and reads as before. What was done with its copy shows as plain
// lines. It takes no message, says why, and offers a new session.
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { copyLines, COPY_KINDS } from '../data/copyPast';
import { LiveDataSource } from '../data/LiveDataSource';
import { CockpitEvent, DataSource, SessionSummary } from '../types';
import { copySessionRetired } from '../words';
import { click, ev, flush, liveReplay, render, unmountAll } from './helpers';

const at = (min: number) => `2026-12-01T09:${String(min).padStart(2, '0')}:00Z`;
const turn = (n: number, min: number) => [
  ev({ session: 'c1', kind: 'turn.started', turn: `T${n}`, exchange: `x${n}`, text: `ask ${n}`, time: at(min) }),
  ev({ session: 'c1', kind: 'model.requested', turn: `T${n}`, exchange: `x${n}`, time: at(min) }),
  ev({ session: 'c1', kind: 'model.responded', turn: `T${n}`, exchange: `x${n}`, status: 200, text: `answer ${n}`, time: at(min + 1) }),
  ev({ session: 'c1', kind: 'turn.completed', turn: `T${n}`, exchange: `x${n}`, outcome: 'finished', time: at(min + 1) }),
];
const events = [ev({ session: 'c1', kind: 'session.registered', agent: 'claude', folder: '/w', time: at(0) }), ...turn(1, 1), ...turn(2, 10)];
const past = (kind: string, min: number, fields: object) => ev({ session: 'c1', kind, workspace: 'ws_1', time: at(min), ...fields });

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

async function open(row: Partial<SessionSummary>, extra: Partial<DataSource> = {}) {
  const base = liveReplay(events);
  const rows = async () => (await base.source.getSessions()).map((s) => ({ ...s, workspace: 'ws_1', agent_id: 'a_1', resumable: true, ...row }));
  const sendMessage = vi.fn();
  const lr = liveReplay(events, {
    getSessions: rows,
    sendMessage,
    createWorkspace: vi.fn(),
    startInWorkspace: vi.fn(),
    listAgents: async () => [{ id: 'a_1', name: 'Builder', harness: 'claude', access: 'subscription', mode: 'direct' }],
    ...extra,
  } as Partial<DataSource>);
  const subscribe = lr.source.subscribe!;
  lr.source.subscribe = (cb, onSnapshot, onUp) => subscribe(cb, () => void rows().then((l) => onSnapshot?.(l)), onUp);
  const { container: c } = await render(<App dataSource={lr.source} />);
  await flush();
  await flush();
  return { c, sendMessage };
}
const input = (c: HTMLElement) => c.querySelector<HTMLTextAreaElement>('#input')!;

describe('an old Copy session', () => {
  it('reads as before, takes no message, says why whole, and offers a new session on its agent', async () => {
    const { c, sendMessage } = await open({ mode: 'copy' });
    expect(c.querySelector('#c-msgs')!.textContent).toContain('answer 1');
    expect(c.querySelector('#c-msgs')!.textContent).toContain('answer 2');
    expect(c.querySelector('.c-where')!.textContent).toBe('Copy');
    // Its row still says it is resumable: its mode decides.
    expect(input(c).disabled).toBe(true);
    expect(c.querySelector('.reply-why')!.textContent).toBe(copySessionRetired('c1'));
    await act(async () => void c.querySelector('#c-reply form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(sendMessage).not.toHaveBeenCalled();
    await click(c.querySelector('.reply-new'));
    await flush();
    expect(c.querySelector('.new-dialog')!.textContent).toContain('Builder');
  });

  it('shows what was done with its copy between the turns, each a plain line with nothing to press', async () => {
    const getCopyPast = vi.fn(async () => [
      past('workspace.applied', 5, { turn: 'T1', applied: { turns: ['T1'], result: 'applied', files: ['a', 'b'], count: 2 } }),
      past('workspace.discarded', 20, { discarded: { dropped_turns: ['T2'] } }),
    ]);
    const { c } = await open({ mode: 'copy' }, { getCopyPast });
    expect(getCopyPast.mock.calls).toEqual([['c1']]);
    const order = [...c.querySelectorAll('#c-msgs .tb, #c-msgs [data-past]')].map((e) => (e.matches('.tb') ? 'turn' : e.textContent!.split(' · ')[0]));
    expect(order).toEqual(['turn', 'Applied to your folder: 2 files', 'turn', 'Discarded the changes of 1 turn']);
    expect(c.querySelector('[data-past] button')).toBeNull();
  });

  it('says so when its past cannot be read, and still opens', async () => {
    const { c } = await open({ mode: 'copy' }, { getCopyPast: async () => Promise.reject(new Error('the store could not be read')) });
    expect(c.querySelector('#c-msgs .note.bad')!.textContent).toBe('the store could not be read');
    expect(c.querySelector('#c-msgs')!.textContent).toContain('answer 2');
  });

  it('a Direct session takes messages as before, and no past of a copy is read', async () => {
    const getCopyPast = vi.fn(async () => []);
    const { c } = await open({ mode: 'direct' }, { getCopyPast });
    expect(input(c).disabled).toBe(false);
    expect(c.querySelector('.reply-new')).toBeNull();
    expect(getCopyPast).not.toHaveBeenCalled();
  });
});

describe('the past of a copy in words', () => {
  const said = (kind: string, fields: object) => copyLines([past(kind, 1, fields) as CockpitEvent])[0]?.text;

  it.each([
    ['workspace.applied', { applied: { result: 'applied', files: ['a'] } }, 'Applied to your folder: 1 file'],
    // files may list fewer than count.
    ['turn.applied', { applied: { result: 'applied', files: ['a'], count: 900, truncated: true } }, 'Applied to your folder: 900 files'],
    ['workspace.applied', { applied: { result: 'refused', error: 'a.txt changed in the folder', conflicts: [{ path: 'a.txt' }] } }, 'Not applied to your folder: a.txt changed in the folder'],
    ['workspace.applied', { applied: { result: 'refused', conflicts: [{ path: 'a' }, { path: 'b' }] } }, 'Not applied to your folder: 2 files had changed there'],
    ['workspace.applied', { applied: { result: 'failed' } }, 'Not applied to your folder: no reason was recorded'],
    ['workspace.discarded', { discarded: { dropped_turns: ['T1', 'T2'] } }, 'Discarded the changes of 2 turns'],
    ['workspace.discarded', { discarded: {} }, 'Discarded the changes'],
    ['workspace.updated', { updated: { result: 'updated' } }, 'Updated from your folder'],
    ['workspace.updated', { updated: { result: 'merged', unresolved: ['a'] } }, 'Updated from your folder: 1 file changed on both sides'],
    ['workspace.updated', { updated: { result: 'conflict', conflicts: ['a', 'b'] } }, 'Not updated from your folder: 2 files changed on both sides'],
    ['workspace.closed', {}, 'Closed: its copy was removed'],
    ['workspace.failed', { failed: { action: 'discard', error: 'the runner was lost' } }, 'The discard failed: the runner was lost'],
    ['turn.changed', {}, undefined],
  ])('%s %j', (kind, fields, want) => expect(said(kind, fields)).toBe(want));

  it("is read from the session's own events, by kind", async () => {
    const urls: URL[] = [];
    vi.stubGlobal('fetch', async (u: string) => {
      urls.push(new URL(u));
      return new Response(JSON.stringify({ store: 'st', events: [past('workspace.closed', 1, {})], next_after: null }));
    });
    const got = await new LiveDataSource({ baseUrl: 'http://svc', token: 't' }).getCopyPast('c1');
    expect(got.map((e) => e.kind)).toEqual(['workspace.closed']);
    expect(urls.map((u) => [u.pathname, u.searchParams.get('kind')])).toEqual([['/api/v0/sessions/c1/events', COPY_KINDS.join(',')]]);
  });
});
