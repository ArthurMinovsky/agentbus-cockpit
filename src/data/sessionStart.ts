// How a new session is opened. The person picks the agent and one folder, and the
// session works in that folder itself. For a Direct agent the service finds the
// folder's workspace: POST /api/v0/sessions gets the agent and the folder, and no
// workspace. It refuses that for an agent with no mode of its own, which works
// wherever its workspace does. So for one of those the workspace is made first
// (POST /api/v0/workspaces, mode direct), then the session in it. Which of the two
// calls is made is decided here only (startsWithoutWorkspace).
//
// Every API name this uses is in SESSION_START_API, so a rename is one edit.
import { RunRequest, SavedAgent } from '../types';
import { agentMode } from './agentMode';
import { sessionAgentBody } from './sessionAgent';

export const SESSION_START_API = {
  // The body's schema in the OpenAPI description, and the field whose
  // presence says the service opens the workspace itself.
  schema: 'SessionRequest',
  field: 'folder',
  // The folder fields: one folder, typed or listed, and its machine.
  folder: 'folder',
  folderRef: 'folder_ref',
  machine: 'machine',
} as const;

// Whether POST /api/v0/sessions takes the folder and picks the workspace.
export function opensOwnWorkspace(openapi: unknown): boolean {
  const schemas = (openapi as { components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> } })?.components?.schemas;
  return !!schemas?.[SESSION_START_API.schema]?.properties?.[SESSION_START_API.field];
}

// Whether a new session is made with no workspace named: the service picks
// it for a Direct agent. Otherwise the workspace is made first.
export function startsWithoutWorkspace(serviceOpens: boolean, agent: SavedAgent | undefined): boolean {
  return serviceOpens && agentMode(agent) === 'direct';
}

// The body of POST /api/v0/sessions on a service that picks the workspace:
// the session's agent and its one folder (typed, or listed), with no
// workspace and no mode. The title and key are added by the caller.
export function sessionStartBody(req: Omit<RunRequest, 'prompt'>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...sessionAgentBody(req.sessionAgent ?? req.agent) };
  if (req.folder_ref) body[SESSION_START_API.folderRef] = req.folder_ref;
  else if (req.folder) body[SESSION_START_API.folder] = req.folder;
  if (req.machine) body[SESSION_START_API.machine] = req.machine;
  return body;
}

