import type { RunnerInfo } from '../types';

type Listed = readonly Pick<RunnerInfo, 'id' | 'machine' | 'name' | 'role'>[] | null | undefined;

// The name a person sees for a machine's id, on every screen: its name in GET
// /api/v0/runners. One that is not listed (it was removed, or the key may not
// read the list) keeps its id, whole.
export function machineName(id: string, runners: Listed): string {
  return runners?.find((r) => r.id === id || r.machine === id)?.name || id;
}

// Whether there is more than one machine to tell apart. A connector from before
// 0.5 runs nothing, so it does not count. Where the list cannot be read, the
// machines the turns name (named) are all that is known.
export function manyMachines(runners: Listed, named: ReadonlySet<string>): boolean {
  if (runners) return runners.filter((r) => r.role !== 'connector').length > 1;
  return named.size > 1;
}
