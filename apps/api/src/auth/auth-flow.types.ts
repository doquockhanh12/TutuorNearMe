import type { AuthPrincipal } from './supabase-auth.guard.js';
import type { AccountSessionResult } from './account-session.service.js';

/** The transport proves possession of the flow nonce; a flow UUID is never authority. */
export interface FlowClientContext {
  native: boolean;
  proof?: string;
  principal?: AuthPrincipal;
}
export interface FlowOutcome {
  body: Record<string, unknown>;
  session?: AccountSessionResult;
  flow?: { id: string; nonce: string };
}
