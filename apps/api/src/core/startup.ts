/**
 * Start-up state shared by main.ts (which prepares the database) and the 503 gate in app.ts.
 * The phase and last error are shown on /api/health so a failed start can be diagnosed from a
 * browser, without access to the host's logs.
 */
export const startup = {
  ready: false,
  phase: 'starting',
  attempt: 0,
  lastError: null as string | null,
  startedAt: new Date().toISOString(),
};

export function setPhase(phase: string) {
  startup.phase = phase;
  console.log(`[startup] ${phase}`);
}

/** Error text without credentials (connection strings can appear in driver messages). */
export function describeError(err: unknown): string {
  const e = err as { message?: string; code?: string };
  const msg = (e?.message || String(err)).replace(/(postgres(?:ql)?:\/\/)[^@\s/]+@/gi, '$1***@')
    .replace(/\bep-[a-z0-9-]+/gi, 'ep-***');
  return e?.code ? `${msg} (${e.code})` : msg;
}

/** Connection options for the short-lived start-up clients: fail fast instead of hanging. */
export const startupClientOptions = { connectionTimeoutMillis: 15_000, keepAlive: true };
