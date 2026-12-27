import type { RunnerInfo } from '../types';

type Listed = readonly Pick<RunnerInfo, 'id' | 'machine' | 'name' | 'role'>[] | null | undefined;

// The name a person sees for a machine's id, on every screen: its name in GET
// /api/v0/runners. One that is not listed (it was removed, or the key may not
// read the list) keeps its id, whole.
export function machineName(id: string, runners: Listed): string {
  return runners?.find((r) => r.id === id || r.machine === id)?.name || id;
}

// Whether there is more than one machine to tell apart: those listed, and those
// the turns name, as one that was removed. A connector from before 0.5 runs
// nothing, so it does not count.
export function manyMachines(runners: Listed, named: ReadonlySet<string>): boolean {
  const ids = new Set(named);
  for (const r of runners ?? []) if (r.role !== 'connector') ids.add(r.machine || r.id);
  return ids.size > 1;
}

// Whether the service says the machine of a turn (0.7.6), by its OpenAPI
// description: only then does a waiting turn with none have none decided.
export function saysMachine(openapi: unknown): boolean {
  const schemas = (openapi as { components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> } })?.components?.schemas;
  return !!schemas?.Turn?.properties?.machine;
}
