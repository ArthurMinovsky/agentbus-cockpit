// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AgentsPage } from '../components/AgentsColumn';
import { AgentsDialog } from '../components/AgentsDialog';
import { RUNNERS_SLOW_MS } from '../components/RunnersList';
import { signInOf } from '../components/SignInDot';
import { LiveDataSource } from '../data/LiveDataSource';
import { SETTLE_MS } from '../data/listEvents';
import { nextStep } from '../data/nextStep';
import { RunnerHomeLogin, RunnerInfo, SavedAgent } from '../types';
import { click, ev, flush, liveReplay, MachinesView, render, unmountAll } from './helpers';

const agent: SavedAgent = { id: 'a1', name: 'Helper', harness: 'codex', home: 'agent', access: 'subscription' };
const other: SavedAgent = { ...agent, id: 'a2', name: 'Writer' };
const line = "env -u EXAMPLE  CODEX_HOME='/homes/<one> & two/.codex' codex login";
const home: RunnerHomeLogin = { agent: 'a1', harness: 'codex', home: '/homes/one & two', login: 'no', line };
const machine = (id: string, logins?: RunnerHomeLogin[]): RunnerInfo => ({
  id, name: id, role: 'runner', online: true, last_seen: '2026-12-28T17:00:00Z', labels: [],
  harnesses: [{ name: 'codex', found: true, login: 'yes', signed_in: true }],
  logins,
});
const mac = machine('mac', [home]);
const agents = (machines?: RunnerInfo[] | null, a = agent) =>
  <AgentsPage foot={{ nav: {} }} agents={[a]} machines={machines} />;
const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('.home-logins tbody tr')];
const clipboard = (writeText?: (text: string) => Promise<void>) =>
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: writeText && { writeText } }));

const unavailable = 'Runner reports unavailable';
async function openLogins(path: string, runner?: RunnerInfo) {
  vi.useFakeTimers();
  window.history.replaceState(null, '', path);
  vi.stubGlobal('fetch', async () => runner
    ? Response.json({ runners: [runner], pending: [] })
    : Response.json({ error: unavailable }, { status: 503 }));
  const api = new LiveDataSource({ baseUrl: 'http://cockpit.test', token: 'test' });
  const { source } = liveReplay([], { listAgents: async () => [agent], readRunners: () => api.readRunners() });
  const { container } = await render(<App dataSource={source} />);
  await flush();
  const refresh = async (next?: RunnerInfo) => {
    runner = next;
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await flush();
  };
  return { container, refresh };
}

afterEach(() => {
  unmountAll();
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('logins in an agent’s own home', () => {
  it('distinguishes the person, the agent and another tool of the same agent in either order', () => {
    const reports: RunnerHomeLogin[] = [home, { ...home, agent: 'a2', login: 'yes' }, { ...home, harness: 'claude', login: 'yes' }];
    for (const logins of [reports, [...reports].reverse()]) {
      const machines = [machine('mac', logins)];
      expect(signInOf(agent, [], machines)?.ok).toBe(false);
      expect(signInOf(other, [], machines)?.ok).toBe(true);
      expect(signInOf({ ...agent, home: 'person' }, [], machines)?.ok).toBe(true);
    }
    expect(signInOf(agent, [], [machine('mac', reports.slice(1))])).toBeUndefined();
    expect(signInOf(agent, [], [machine('mac', [{ ...home, login: 'yes', reason: 'stale' }])])).toBeUndefined();
    expect(signInOf(agent, [], [{ ...mac, harnesses: [{ name: 'codex', found: true, login: 'no' }], logins: [{ ...home, login: 'yes' }] }])?.ok).toBe(true);
    expect(nextStep([agent], [], 0, [mac])).toEqual({ kind: 'sign-in', agent });
    expect(nextStep([agent], [], 0, [{ ...mac, online: false, harnesses: [] }])).toEqual({ kind: 'machine-offline', agent, machines: ['mac'] });
  });

  it('shows one row per machine, including missing and stale probes, and only the matching line', async () => {
    window.history.replaceState(null, '', '/agents#a1');
    const { container } = await render(agents([
      machine('mac', [{ ...home, harness: 'claude', line: 'wrong tool' }, { ...home, agent: 'a2', line: 'wrong agent' }, home]),
      machine('box', [{ ...home, login: 'yes', line: 'already signed in' }]),
      machine('old'),
      machine('stale', [{ ...home, reason: 'stale', own: true, line: 'expired' }]),
      machine('new', [{ ...home, login: 'unknown', own: true, line: 'unverified' }]),
      { ...machine('before'), role: 'connector' },
    ]));
    expect(rows().map((r) => r.cells[0].textContent)).toEqual(['mac', 'box', 'old', 'stale', 'new']);
    expect(rows().map((r) => r.cells[1].firstElementChild?.textContent)).toEqual(['no', 'yes', 'unknown', 'unknown', 'unknown']);
    expect(rows()[3].textContent).toContain('unknown · stale');
    expect(rows()[0].textContent).toContain(home.home);
    expect(rows()[0].textContent).toContain('Run as yourself on mac');
    expect([...container.querySelectorAll('.home-logins code')].map((c) => c.textContent)).toEqual([line]);
    expect(container.querySelectorAll('.home-logins button')).toHaveLength(1);
  });

  it('leaves a personal home alone and never invents a machine or a sign-in command', async () => {
    window.history.replaceState(null, '', '/agents#a1');
    const { root, container } = await render(agents([mac], { ...agent, home: 'person' }));
    expect(container.querySelector('.home-logins')).toBeNull();
    for (const none of [undefined, null, []]) {
      await act(async () => root.render(agents(none)));
      expect(rows()).toHaveLength(0);
      expect(container.querySelector('.info-panel')?.textContent).toContain('unknown');
      expect(container.textContent?.includes('no machines reported')).toBe(Array.isArray(none));
    }
    await act(async () => root.render(agents([machine('mac', [{ ...home, line: undefined }])])));
    expect(rows()[0].textContent).toContain('no');
    expect(rows()[0].querySelector('button')).toBeNull();
  });

  it('only gives advice about the person’s CLI when the agent uses it', async () => {
    const harness = { name: 'codex', found: true, access: [{ kind: 'subscription', label: 'Subscription', models: [], any_model: true }] };
    const signedOut = { ...mac, harnesses: [{ name: 'codex', found: true, login: 'no' }] };
    const { container } = await render(
      <AgentsDialog loadHarnesses={async () => [harness]} machines={[signedOut]} createAgent={vi.fn()} updateAgent={vi.fn()} onClose={vi.fn()} />
    );
    await flush();
    expect(container.querySelector('.sign-in-fault')?.textContent).toContain('Sign in to Codex on mac');
    await click(container.querySelector('[data-home="agent"]'));
    expect(container.querySelector('.sign-in-fault')).toBeNull();
    await click(container.querySelector('[data-home="person"]'));
    expect(container.querySelector('.sign-in-fault')).not.toBeNull();
  });

  it('lists only the selected machine’s reported homes apart from the personal CLI login', async () => {
    const one = machine('mac', [home, { ...home, agent: 'a2', login: 'yes' }, { ...home, harness: 'claude', login: 'unknown' }]);
    const two = machine('box', [{ ...home, login: 'unknown', reason: 'not_reported' }]);
    const { container } = await render(<MachinesView runners={[one, two, machine('old')]} error={null} agents={[agent, other]} />);
    expect(container.querySelector('.rn-harnesses')?.textContent).toContain('yes');
    expect(rows()).toHaveLength(3);
    expect(rows()[0].cells[0].textContent).toContain('Helper');
    expect(rows()[0].cells[0].textContent).toContain('Codex');
    expect(rows()[0].cells[1].textContent).toContain('no');
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(line);
    expect(rows()[1].cells[0].textContent).toContain('Writer');
    expect(rows()[1].cells[1].textContent).toContain('yes');
    expect(rows()[2].cells[0].textContent).toContain('a1');
    expect(rows()[2].cells[0].textContent).toContain('Claude Code');
    expect(rows()[2].cells[1].textContent).toContain('unknown');
    await click(container.querySelector('.rn-machines [data-runner="box"]'));
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('unknown · not reported yet');
    expect(rows()[0].querySelector('button')).toBeNull();
    await click(container.querySelector('.rn-machines [data-runner="old"]'));
    expect(rows()).toHaveLength(0);
  });

  it('copies the exact text on request, reports a refusal or missing clipboard, and allows retry', async () => {
    const write = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined);
    clipboard(write);
    await render(<MachinesView runners={[mac]} error={null} />);
    expect(write).not.toHaveBeenCalled();
    const button = rows()[0].querySelector('button')!;
    await click(button);
    expect(write).toHaveBeenCalledWith(line);
    expect(rows()[0].querySelector('[role="alert"]')?.textContent).toContain('Copy failed');
    expect(button.getAttribute('aria-label')).not.toBe('Copied');
    await click(button);
    expect(button.getAttribute('aria-label')).toBe('Copied');
    expect(rows()[0].querySelector('[role="alert"]')).toBeNull();
    clipboard();
    await click(button);
    expect(rows()[0].querySelector('[role="alert"]')?.textContent).toContain('Copy failed');
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(line);
  });

  it('does not confirm a pending copy or apply its result to a replacement command', async () => {
    let finish!: () => void;
    const write = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    clipboard(write);
    window.history.replaceState(null, '', '/agents#a1');
    const { root } = await render(agents([mac]));
    const button = rows()[0].querySelector('button')!;
    button.focus();
    await click(button);
    await click(button);
    expect(write).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-label')).toContain('Copy sign-in command');
    expect(document.activeElement).toBe(button);
    const replacement = machine('mac', [{ ...home, line: 'another command' }]);
    await act(async () => root.render(agents([replacement])));
    await act(async () => finish());
    expect(rows()[0].querySelector('button')?.getAttribute('aria-label')).toContain('Copy sign-in command');
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe('another command');
  });

  it('shows the API error instead of an empty machine list when the first read fails', async () => {
    const { container, refresh } = await openLogins('/agents#a1');
    expect(container.querySelector('.form-error')?.textContent).toBe(unavailable);
    expect(container.textContent).not.toContain('no machines reported');
    expect(container.querySelector('.info-panel')?.textContent).toContain('unknown');
    expect(container.querySelector('.home-logins button, .home-line')).toBeNull();
    await refresh(mac);
    expect(container.textContent).not.toContain(unavailable);
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(line);
  });

  it.each(['/agents#a1', '/machines'])('withdraws an unconfirmed login and its command until the next report on %s', async (path) => {
    const write = vi.fn().mockResolvedValue(undefined);
    clipboard(write);
    const { container, refresh } = await openLogins(path, mac);
    if (path === '/machines') await click(container.querySelector('.rn-machines [data-runner="mac"]'));
    expect(rows()[0].cells[1].firstElementChild?.textContent).toBe('no');
    await click(rows()[0].querySelector('button'));
    expect(write).toHaveBeenCalledWith(line);

    await refresh();
    expect(container.querySelector('.form-error')?.textContent).toBe(unavailable);
    expect(container.querySelector('.info-panel')?.textContent).toContain('unknown');
    expect(container.textContent).not.toContain('no machines reported');
    expect(container.querySelector('[data-state="needs"]')).toBeNull();
    expect(container.querySelector('.home-logins button, .home-line')).toBeNull();
    expect(container.textContent).not.toContain('Run as yourself');
    expect(container.textContent).not.toContain(line);

    const replacement = 'new sign-in command';
    await refresh(machine('mac', [{ ...home, line: replacement }]));
    expect(container.textContent).not.toContain(unavailable);
    if (path === '/agents#a1') expect(container.querySelector('.row.agent [data-state="needs"]')).not.toBeNull();
    expect(rows()[0].cells[1].firstElementChild?.textContent).toBe('no');
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(replacement);
    await click(rows()[0].querySelector('button'));
    expect(write.mock.calls).toEqual([[line], [replacement]]);
  });

  it('opens Machines directly, resolves agent names, and updates the selected home in place', async () => {
    window.history.replaceState(null, '', '/machines');
    let runner = mac;
    const { source } = liveReplay([], { listAgents: async () => [agent], listRunners: async () => [runner] });
    const { container } = await render(<App dataSource={source} />);
    await flush();
    await click(container.querySelector('.rn-machines [data-runner="mac"]'));
    expect(rows()[0].cells[0].textContent).toContain(agent.name);
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(line);
    runner = machine('mac', [{ ...home, login: 'yes' }]);
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(rows()[0].cells[1].textContent).toContain('yes');
    expect(rows()[0].querySelector('button')).toBeNull();
  });

  it('uses the runners response and updates an open agent on a new report and on return from the terminal', async () => {
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/agents#a1');
    let runner = mac;
    const request = vi.fn(async () => new Response(JSON.stringify({ runners: [runner], pending: [] })));
    vi.stubGlobal('fetch', request);
    const api = new LiveDataSource({ baseUrl: 'http://cockpit.test', token: 'test' });
    const { source, push } = liveReplay([], {
      listAgents: async () => [agent],
      readRunners: () => api.readRunners(),
      tellsLists: async () => ({ lists: true, machines: true }),
    });
    const subscribe = source.subscribe!;
    source.subscribe = (event, snapshot, state) => {
      state?.(true);
      return subscribe(event, snapshot);
    };
    const { container } = await render(<App dataSource={source} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(SETTLE_MS)));
    await flush();
    expect(request).toHaveBeenCalledWith('http://cockpit.test/api/v0/runners', expect.anything());
    expect(rows()[0].querySelector('.home-line')?.textContent).toBe(line);
    expect(container.querySelector('.row.agent [data-state="needs"]')).not.toBeNull();
    runner = machine('mac', [{ ...home, login: 'yes' }]);
    await act(async () => push(ev({ kind: 'runner.reported', runner: 'mac' })));
    await act(async () => void (await vi.advanceTimersByTimeAsync(SETTLE_MS)));
    await flush();
    expect(rows()[0].cells[1].textContent).toContain('yes');
    expect(rows()[0].querySelector('button')).toBeNull();
    expect(container.querySelector('.row.agent [data-state="needs"]')).toBeNull();
    // The probe can expire without a runner event while the stream stays up.
    runner = machine('mac', [{ ...home, login: 'unknown', reason: 'stale' }]);
    await act(async () => void (await vi.advanceTimersByTimeAsync(RUNNERS_SLOW_MS)));
    expect(rows()[0].cells[1].textContent).toContain('unknown · stale');
    runner = machine('mac');
    await act(async () => void window.dispatchEvent(new Event('focus')));
    await flush();
    expect(rows()[0].cells[1].textContent).toContain('unknown');
    expect(rows()[0].cells[1].textContent).not.toContain('stale');
  });
});
