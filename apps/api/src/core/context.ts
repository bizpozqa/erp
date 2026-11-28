/**
 * The authenticated actor attached to every request by plugins/auth.ts.
 * Tenant ID, user ID and active branch come ONLY from the server-side session.
 */
import type { BranchRef } from './access';

export interface TenantUserContext {
  kind: 'user';
  sessionId: string;
  csrfToken: string;
  tenantId: string;
  userId: string;
  user: {
    id: string;
    fullName: string;
    username: string;
    email: string;
    avatarUrl: string | null;
    isOwner: boolean;
    mustChangePassword: boolean;
  };
  tenant: { id: string; name: string; code: string; logoUrl: string | null; status: string; currency: string; timezone: string };
  permissions: Set<string>;
  enabledModules: Set<string>;
  branches: BranchRef[];
  allBranches: boolean;
  activeBranchId: string | null;
  subscriptionStatus: string;
  restricted: boolean;
}

export interface PlatformUserContext {
  kind: 'platform';
  sessionId: string;
  csrfToken: string;
  platformUserId: string;
  user: { id: string; fullName: string; email: string; role: string };
  permissions: Set<string>;
}

export type AuthContext = TenantUserContext | PlatformUserContext;

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
  }
}
