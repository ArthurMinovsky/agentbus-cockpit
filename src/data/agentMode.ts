// An agent's mode: where its edits land, in the person's folder (Direct) or in
// a copy (Copy). What it may do is its key's lines' to say (data/apiKeys.ts).
// Copy is retired (0.7.7): no agent is made or set to it. One saved in it works
// with no folder and in a copy made before. On a folder the service refuses it
// (410 for a new session, 409 for a turn), until the person switches it to Direct.
import { AgentBox, AgentFields, modeOf, SavedAgent, SessionPlace, WorkspaceMode } from '../types';

// Each mode's name on screen.
export const MODE_WORD: Record<WorkspaceMode, string> = { direct: 'Direct', copy: 'Copy' };

// The same for an agent, which may have none: it works in its workspace's mode.
export const AGENT_MODE_WORD: Record<WorkspaceMode | '', string> = { ...MODE_WORD, '': 'Follows the workspace' };

// An agent's box, where it is a choice of three.
export const BOX_WORD: Record<AgentBox, string> = { asker: 'As whoever asks it', '': 'On', none: 'Off' };

// A new agent's mode. People make the first agents, the chiefs, and those
// run Direct; contained agents are mostly made by other agents.
export const DEFAULT_AGENT_MODE: WorkspaceMode = 'direct';

// The mode a saved agent names, if it names one.
export const agentMode = (a: Pick<SavedAgent, 'mode'> | undefined): WorkspaceMode | undefined => (a?.mode ? modeOf(a) : undefined);

// Whether a refused send is the mode refusal. The API's error carries no code,
// so the cockpit reads it from what it already knows. Any other refusal is not.
export const modeRefused = (err: unknown, place: SessionPlace, agent: SavedAgent | undefined): boolean =>
  [409, 410].includes((err as { status?: number })?.status ?? 0) && place === 'direct' && agentMode(agent) === 'copy';

// Whether an agent must be switched before it can work on a folder.
export const needsDirect = (agent: SavedAgent | undefined): boolean => agentMode(agent) === 'copy';

// The switch, as PUT /api/v0/agents/{id} takes it: all it does not keep by itself,
// as it is, and the mode. Its description, box, home and key are left out, and stay.
export const directFields = (a: SavedAgent): AgentFields => ({
  name: a.name,
  harness: a.harness,
  access: a.access,
  ...(a.model ? { model: a.model } : {}),
  ...(a.key_env ? { key_env: a.key_env } : {}),
  mode: 'direct',
});
