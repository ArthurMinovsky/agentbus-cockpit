import React from 'react';
import { SessionPlace } from '../types';
import { archiveReason, ArchiveRead, removedWords } from '../data/lifecycle';

// At the end of an archived session: why it was archived, what each machine
// removed, and how it comes back. An archive before 0.7.7 removed the copy of a
// Copy session too, and its line still says so.
export const ArchivedNote: React.FC<{
  archive: ArchiveRead;
  last?: string;
  place: SessionPlace;
  // A machine's name, by its con_ id.
  machineName: (id: string) => string;
  // A session's name, by its id.
  sessionName: (id: string) => string;
}> = ({ archive: { facts, error }, last, place, machineName, sessionName }) => {
  if (error) return <div className="note bad archived-note">{error}</div>;
  if (!facts) return null;
  const said = facts.machines.filter((m) => removedWords(m) || m.kept || m.error);
  return (
    <div className="note archived-note">
      <div>{archiveReason(facts, last, sessionName)}</div>
      {said.map((m) => (
        <div key={m.machine} data-machine={m.machine}>
          {machineName(m.machine)}: {[removedWords(m), m.kept].filter(Boolean).join('; ')}
          {m.error && <span className="note bad">{removedWords(m) || m.kept ? '; ' : ''}not removed: {m.error}</span>}
        </div>
      ))}
      {place === 'none' && said.length === 0 && <div>{facts.machines.length > 0 ? 'There was nothing to remove.' : 'No machine has removed its files yet.'}</div>}
      <div>{comesBack(place)}</div>
    </div>
  );
};

// An old Copy session takes no message, so it comes back to read only.
const comesBack = (place: SessionPlace) =>
  place === 'copy' ? 'Unarchive it to read it in the list. To go on, start a new session.' : 'Unarchive it or send a message to bring it back.';
