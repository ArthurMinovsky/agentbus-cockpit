// A session's own agent (0.6.15, the framework's "a session row shows its own
// agent"). POST /api/v0/sessions takes the agent the chat was started with,
// and every session row names it: agent is its harness (shell for a command
// session), agent_id the saved agent.
//
// Every API name this uses is in SESSION_AGENT_API, so a rename is one edit
// here. Every other file reads a session's agent through sessionAgent().

export const SESSION_AGENT_API = {
  // POST /api/v0/sessions: the field that names the session's agent, and the
  // body's schema in the OpenAPI description.
  createField: 'agent',
  createSchema: 'SessionRequest',
  // A session row's fields: its agent's harness, and the saved agent.
  rowHarness: 'agent',
  rowAgentId: 'agent_id',
} as const;

// Whether the service takes the session's agent on POST /api/v0/sessions: its
// OpenAPI description lists the field. An older service refuses a field it
// does not know (400), so the cockpit sends it only when this says so.
export function takesSessionAgent(openapi: unknown): boolean {
  const schemas = (openapi as { components?: { schemas?: Record<string, { properties?: Record<string, unknown> }> } })?.components?.schemas;
  return !!schemas?.[SESSION_AGENT_API.createSchema]?.properties?.[SESSION_AGENT_API.createField];
}

// The fields POST /api/v0/sessions gets for the agent: none when the service
// does not take it or there is no agent to name.
export function sessionAgentBody(agent: string | undefined): Record<string, string> {
  return agent ? { [SESSION_AGENT_API.createField]: agent } : {};
}

export interface SessionAgent {
  // The saved agent's id; '' when the session names none (a command session).
  id: string;
  // Its harness: shell for a command session; '' when the session has no agent.
  harness: string;
}

// A session's own agent, as its row says it. A row that names none has none
// set: no turn's agent stands in for it.
export function sessionAgent(row: object | undefined): SessionAgent {
  const r = (row ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof r[k] === 'string' ? (r[k] as string) : '');
  return { id: str(SESSION_AGENT_API.rowAgentId), harness: str(SESSION_AGENT_API.rowHarness) };
}
