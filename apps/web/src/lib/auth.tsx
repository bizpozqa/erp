/**
 * Session state for the web app. The server is the source of truth: /api/auth/me returns the
 * user, tenant, effective permissions, branches and the navigation tree the user may see.
 */
import type { NavItem } from '@biz/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { api, ApiError, setCsrfToken } from './api';

export interface TenantMe {
  kind: 'user';
  csrfToken: string;
  user: { id: string; fullName: string; username: string; email: string; avatarUrl: string | null; isOwner: boolean; mustChangePassword: boolean };
  tenant: { id: string; name: string; code: string; logoUrl: string | null; status: string; currency: string; timezone: string };
  permissions: string[];
  enabledModules: string[];
  branches: { id: string; name: string; code: string }[];
  allBranches: boolean;
  activeBranchId: string | null;
  subscriptionStatus: string;
  restricted: boolean;
  navigation: NavItem[];
}
export interface PlatformMe {
  kind: 'platform';
  csrfToken: string;
  user: { id: string; fullName: string; email: string; role: string };
  permissions: string[];
  navigation: NavItem[];
}
export type Me = TenantMe | PlatformMe;

interface AuthValue {
  me: Me | null;
  loading: boolean;
  can: (perm: string) => boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        const me = await api.get<Me>('/api/auth/me');
        setCsrfToken(me.csrfToken);
        return me;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          setCsrfToken(null);
          return null;
        }
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });

  const perms = useMemo(() => new Set(data?.permissions ?? []), [data]);
  const can = useCallback((p: string) => perms.has(p), [perms]);
  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['me'] });
  }, [qc]);
  const logout = useCallback(async () => {
    const platform = data?.kind === 'platform';
    try {
      await api.post('/api/auth/logout');
    } finally {
      setCsrfToken(null);
      qc.clear();
      window.location.href = platform ? '/admin/login' : '/login';
    }
  }, [qc, data]);

  return <AuthContext.Provider value={{ me: data ?? null, loading: isLoading, can, refresh, logout }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function useTenantMe(): TenantMe {
  const { me } = useAuth();
  if (!me || me.kind !== 'user') throw new Error('Not a tenant session');
  return me;
}

/** Renders children only when the user holds the permission. Display only; the API enforces. */
export function Can({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(perm) ? <>{children}</> : null;
}
