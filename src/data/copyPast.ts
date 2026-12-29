// What was done with the copy of an old Copy session, from the record: applied,
// discarded, updated, closed, or tried and not done. Copy is retired (0.7.7), so
// nothing writes these events any more. The conversation shows each as one plain
// line between its turns, and offers nothing to do about it.
import { useEffect, useState } from 'react';
import { CockpitEvent, DataSource } from '../types';

// turn.applied is an apply from before workspaces had events of their own.
export const COPY_KINDS: readonly string[] = [
  'turn.applied',
  'workspace.applied',
  'workspace.discarded',
  'workspace.updated',
  'workspace.closed',
  'workspace.failed',
];

export interface CopyLine {
  id: string;
  time: string;
  text: string;
}

const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const words = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const both = (paths: unknown[]) => `${count(paths.length, 'file')} changed on both sides`;

// One event in words, or undefined for one that says nothing here. A reason is
// the record's own.
function said(e: CockpitEvent): string | undefined {
  switch (e.kind) {
    case 'turn.applied':
    case 'workspace.applied': {
      const a = object(e.applied);
      if (a.result === 'applied') return `Applied to your folder: ${count(typeof a.count === 'number' ? a.count : list(a.files).length, 'file')}`;
      return `Not applied to your folder: ${words(a.error) ?? (list(a.conflicts).length > 0 ? `${count(list(a.conflicts).length, 'file')} had changed there` : 'no reason was recorded')}`;
    }
    case 'workspace.discarded': {
      const n = list(object(e.discarded).dropped_turns).length;
      return n > 0 ? `Discarded the changes of ${count(n, 'turn')}` : 'Discarded the changes';
    }
    case 'workspace.updated': {
      const u = object(e.updated);
      if (u.result === 'conflict') return `Not updated from your folder: ${words(u.error) ?? both(list(u.conflicts))}`;
      const left = list(u.unresolved);
      return `Updated from your folder${left.length > 0 ? `: ${both(left)}` : ''}`;
    }
    case 'workspace.closed':
      return 'Closed: its copy was removed';
    case 'workspace.failed': {
      const f = object(e.failed);
      return `The ${words(f.action) ?? 'action'} failed: ${words(f.error) ?? 'no reason was recorded'}`;
    }
  }
  return undefined;
}

export function copyLines(events: readonly CockpitEvent[]): CopyLine[] {
  return events.flatMap((e) => {
    const text = said(e);
    return text ? [{ id: e.id, time: e.time, text }] : [];
  });
}

export interface CopyPast {
  lines?: CopyLine[];
  error?: string;
}

// Reads the past of the old Copy session picked (null: none to read). Answers for
// it, and for the one still on screen (other) while it opens. Nothing adds to
// it, so each is read once, and again when rev moves.
export function useCopyPast(source: DataSource, session: string | null, other: string | null, rev: number): (session: string | null) => CopyPast {
  const [reads, setReads] = useState<ReadonlyMap<string, CopyPast>>(new Map());
  useEffect(() => {
    const goes = (id: string) => id !== session && id !== other;
    setReads((m) => ([...m.keys()].some(goes) ? new Map([...m].filter(([id]) => !goes(id))) : m));
  }, [session, other]);
  useEffect(() => {
    if (session === null || !source.getCopyPast) return;
    let live = true;
    const say = (got: CopyPast) => live && setReads((m) => new Map(m).set(session, got));
    source.getCopyPast(session).then(
      (events) => say({ lines: copyLines(events) }),
      (err) => say({ error: (err as Error).message })
    );
    return () => {
      live = false;
    };
  }, [source, session, rev]);
  return (id) => (id !== null && reads.get(id)) || NOT_READ;
}
const NOT_READ: CopyPast = {};
