import React, { useEffect, useState } from 'react';
import type { ApiKeysApi, KeyMade } from '../data/apiKeys';
import { Loading, Notice } from './Notice';

// What ends with a key, read before anyone is asked to end it (GET
// /keys/{id}/made): in the confirm that removes a key, and in the one that
// removes an agent, whose key ends with it. children draws the rest of the
// answer. An older service does not name the automations: then nothing is said.
export const KeyEnds: React.FC<{ id: string; made: ApiKeysApi['made']; children?: (made: KeyMade) => React.ReactNode }> = ({ id, made: read, children }) => {
  const [made, setMade] = useState<KeyMade | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    read(id).then(
      (m) => live && setMade(m),
      (e: Error) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [read, id]);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!made) return <Loading />;
  const names = made.ends.automations ?? [];
  return (
    <>
      {children?.(made)}
      {names.length > 0 && (
        <Notice kind="warn" className="key-stops">
          {`This stops ${names.length} automation${names.length === 1 ? '' : 's'}: ${names.join(', ')}.`}
        </Notice>
      )}
    </>
  );
};
