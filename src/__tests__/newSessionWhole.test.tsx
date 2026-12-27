// @vitest-environment jsdom
// New session opens whole (issue 296): what the cockpit has read is in its first
// drawing, and reading it again behind the open form changes nothing.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { LiveDataSource } from '../data/LiveDataSource';
import { NewSessionDialog } from '../components/NewSessionDialog';
import { Harness, RunnerInfo, SavedAgent } from '../types';
import { click, flush, render, selectIn, unmountAll } from './helpers';
import { openService } from './openService';

const AGENTS = [{ id: 'a_1', name: 'Lead', harness: 'claude', access: 'subscription', mode: 'direct' }] as SavedAgent[];
const HARNESSES = [{ name: 'claude', label: 'Claude Code', found: true, access: [] }] as unknown as Harness[];

// The cockpit on a service whose agents and harnesses can be held back.
async function cockpit(gate: { until?: Promise<void> }, only?: 'harnesses') {
  const svc = openService();
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.pathname === '/api/v0/events') return new Response(new ReadableStream({ start(c) { init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))); } }));
    const [status, body] = svc.get(url.pathname, url.searchParams);
    return new Response(JSON.stringify(body), { status });
  });
  const src = new LiveDataSource({ baseUrl: 'http://cockpit.test', token: 't' });
  const reads = { agents: 0, harnesses: 0 };
  Object.assign(src, {
    listAgents: async () => (reads.agents++, only || (await gate.until), AGENTS),
    getHarnesses: async () => (reads.harnesses++, await gate.until, HARNESSES),
  });
  const r = await render(<App dataSource={src} />);
  for (let i = 0; i < 5; i++) await flush();
  return { r, reads };
}
const held = () => {
  let open = () => {};
  const until = new Promise<void>((done) => (open = done));
    const letGo = async () => {
    await act(async () => {
      open();
      await until;
    });
    await flush();
  };
  return { until, letGo };
};
const dialog = () => document.querySelector('.session-dialog')!;

describe('New session opens whole', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    unmountAll();
    vi.unstubAllGlobals();
  });

  it('its first drawing has the agent and its line, and the read behind it changes nothing', async () => {
    const gate: { until?: Promise<void> } = {};
    const { r, reads } = await cockpit(gate);
    const again = held();
    gate.until = again.until;
    const before = { ...reads };
    await click(r.container.querySelector('#sessions button.new-session'));
    const first = dialog().innerHTML;
    expect(selectIn(dialog(), 'agent')!.textContent).toContain('Lead');
    expect(dialog().querySelector('.nd-note')!.textContent).toContain('Claude Code');
    expect(dialog().querySelector('.nd-add')).toBeNull(); // a Direct agent has one folder
    expect(dialog().querySelector('.loading')).toBeNull();
    expect(dialog().contains(document.activeElement)).toBe(true);
    await again.letGo();
    expect(reads.agents).toBeGreaterThan(before.agents);
    expect(reads.harnesses).toBeGreaterThan(before.harnesses);
    expect(dialog().innerHTML).toBe(first);
  });

  it('before the harnesses are read it says Loading… alone, then is drawn whole with the focus in it', async () => {
    const slow = held();
    const { r } = await cockpit({ until: slow.until }, 'harnesses');
    await click(r.container.querySelector('#sessions button.new-session'));
    expect(dialog().querySelector('.loading')).not.toBeNull();
    expect(dialog().querySelector('input, .nd-field')).toBeNull();
    await slow.letGo();
    expect(dialog().querySelector('.loading')).toBeNull();
    expect(dialog().querySelector('.nd-note')!.textContent).toContain('Claude Code');
    expect(document.activeElement).toBe(selectIn(dialog(), 'agent'));
  });

  it('while the machines are read, their field has its place', async () => {
    const props = { loadAgents: async () => AGENTS, savedAgents: AGENTS, onStart: async () => {}, onClose: () => {}, folders: null };
    const machines = [{ id: 'con_1', name: 'mac', machine: 'con_1', role: 'runner', online: true }] as unknown as RunnerInfo[];
    const r = await render(<NewSessionDialog {...props} machines={null} />);
    const fields = () => [...dialog().querySelectorAll('.field-label, .nd-field, .nd-folders, label')].length;
    const n = fields();
    expect(selectIn(dialog(), 'machine')!.disabled).toBe(true);
    expect(selectIn(dialog(), 'machine')!.textContent).toContain('Loading');
    await act(async () => r.root.render(<NewSessionDialog {...props} machines={machines} folders={[]} />));
    expect(selectIn(dialog(), 'machine')!.textContent).toContain('mac');
    expect(fields()).toBe(n);
  });
});
