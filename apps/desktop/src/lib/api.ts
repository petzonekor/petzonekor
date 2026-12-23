export type ApiError = Error & { status?: number; details?: unknown };

const TOKEN_KEY = 'petzone.token';
const API_KEY = 'petzone.apiBase';

export const apiBase = () =>
  localStorage.getItem(API_KEY) || (import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api';

export const setApiBase = (url: string) => localStorage.setItem(API_KEY, url.replace(/\/$/, ''));

export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (token: string) => localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

const withBranch = (path: string) => {
  if (/^\/(auth|setup)\b/.test(path)) return path;
  if (/[?&]branchId=/.test(path)) return path;
  const branchId = localStorage.getItem('petzone.branchId');
  if (!branchId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}branchId=${encodeURIComponent(branchId)}`;
};

export async function request<T = any>(
  path: string,
  options: { method?: string; body?: any; token?: string | null; signal?: AbortSignal; raw?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = options.token === undefined ? getToken() : options.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const branchId = localStorage.getItem('petzone.branchId');
  if (branchId) headers['x-branch-id'] = branchId;
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${withBranch(path)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (e: any) {
    const err: ApiError = new Error(
      'Cannot reach the PetZone server. Check the connection or use offline billing from Quick Bill.',
    );
    err.status = 0;
    throw err;
  }
  if (options.raw) {
    if (!res.ok) throw Object.assign(new Error(await res.text()), { status: res.status });
    return (await res.text()) as unknown as T;
  }
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      (Array.isArray(data?.message) ? data.message.join(', ') : data?.message) ||
      (typeof data === 'string' ? data : '') ||
      `Request failed (${res.status})`;
    const err: ApiError = new Error(msg);
    err.status = res.status;
    err.details = data;
    if (res.status === 401 && !path.startsWith('/auth/login')) {
      clearToken();
      window.dispatchEvent(new Event('petzone:unauthorized'));
    }
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T = any>(path: string, body?: any) => request<T>(path, { method: 'POST', body }),
  patch: <T = any>(path: string, body?: any) => request<T>(path, { method: 'PATCH', body }),
  del: <T = any>(path: string) => request<T>(path, { method: 'DELETE' }),
};

export const q = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
};
