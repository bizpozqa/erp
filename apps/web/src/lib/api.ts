/**
 * Fetch wrapper for the API. Sends the session cookie automatically, the CSRF token on every
 * state-changing request, and turns error responses into ApiError.
 */
import { CSRF_HEADER } from '@biz/shared';

let csrfToken: string | null = null;
export const setCsrfToken = (t: string | null) => {
  csrfToken = t;
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function request<T>(method: Method, url: string, body?: unknown, attempt = 0): Promise<T> {
  const headers: Record<string, string> = { 'x-requested-with': 'biz-erp' };
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers[CSRF_HEADER] = csrfToken;
  const res = await fetch(url, {
    method,
    headers,
    credentials: 'same-origin',
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  // While the server is still preparing the database it rejects every API call before handling
  // it, so retrying is safe for any method. Give up after about two minutes.
  if (res.status === 503 && data?.error?.code === 'STARTING' && attempt < 40) {
    await sleep(3000);
    return request<T>(method, url, body, attempt + 1);
  }
  if (!res.ok) {
    const e = data?.error ?? {};
    throw new ApiError(res.status, e.code ?? 'ERROR', e.message ?? 'Request failed.', e.details?.fields ?? {});
  }
  return data as T;
}

export const api = {
  get: <T = any>(url: string, params?: Record<string, unknown>) => {
    const qs = params
      ? '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '' && v !== null).map(([k, v]) => [k, String(v)])).toString()
      : '';
    return request<T>('GET', url + (qs === '?' ? '' : qs));
  },
  post: <T = any>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T = any>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T = any>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  del: <T = any>(url: string) => request<T>('DELETE', url),
  upload: <T = any>(url: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<T>('POST', url, fd);
  },
};

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
