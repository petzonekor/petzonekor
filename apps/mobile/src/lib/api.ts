import AsyncStorage from '@react-native-async-storage/async-storage';

export const KEYS = {
  token: 'petzone.token',
  apiBase: 'petzone.apiBase',
  branchId: 'petzone.branchId',
  session: 'petzone.mobile.session',
  outbox: 'petzone.outbox.v1',
  deviceId: 'petzone.deviceId',
  cache: (branchId: string) => `petzone.bootstrap.${branchId}`,
};

// Set EXPO_PUBLIC_API_URL at build time for dev/staging/production.
// Fallback keeps already-installed builds pointed at the current HTTPS tunnel;
// override it in Settings -> API SERVER at any time.
export const DEFAULT_API = (
  (process as any)?.env?.EXPO_PUBLIC_API_URL ||
  'https://implement-document-pics-mileage.trycloudflare.com/api'
).replace(/\/+$/, '');

export type ApiError = Error & { status?: number; details?: unknown };

export async function getApiBase() {
  return (await AsyncStorage.getItem(KEYS.apiBase)) || DEFAULT_API;
}

export async function setApiBase(url: string) {
  await AsyncStorage.setItem(KEYS.apiBase, url.replace(/\/+$/, ''));
}

export async function getToken() {
  return (await AsyncStorage.getItem(KEYS.token)) || '';
}

export async function setSession(value: { token: string; branchId: string } | null) {
  if (!value) {
    await AsyncStorage.multiRemove([KEYS.token, KEYS.branchId]);
    return;
  }
  await AsyncStorage.multiSet([
    [KEYS.token, value.token],
    [KEYS.branchId, value.branchId],
  ]);
}

const withBranch = async (path: string) => {
  if (/^\/(auth|setup)\b/.test(path)) return path;
  if (/[?&]branchId=/.test(path)) return path;
  const branchId = await AsyncStorage.getItem(KEYS.branchId);
  if (!branchId) return path;
  return `${path}${path.includes('?') ? '&' : '?'}branchId=${encodeURIComponent(branchId)}`;
};

export async function request<T = any>(
  path: string,
  options: { method?: string; body?: any; token?: string | null; timeoutMs?: number } = {},
): Promise<T> {
  const base = await getApiBase();
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const token = options.token === undefined ? await getToken() : options.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  const branchId = await AsyncStorage.getItem(KEYS.branchId);
  if (branchId) headers['x-branch-id'] = branchId;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), options.timeoutMs ?? 15000) : null;

  let res: Response;
  try {
    res = await fetch(`${base}${await withBranch(path)}`, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller?.signal,
    });
  } catch (e: any) {
    const err: ApiError = new Error(
      `Cannot reach the PetZone server at ${base}. Use offline billing, then sync when you are back online.`,
    );
    err.status = 0;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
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
      await AsyncStorage.multiRemove([KEYS.token]);
    }
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>(path),
  post: <T = any>(path: string, body?: any) => request<T>(path, { method: 'POST', body }),
  patch: <T = any>(path: string, body?: any) => request<T>(path, { method: 'PATCH', body }),
};

export const q = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const s = search.toString();
  return s ? `?${s}` : '';
};

export const newClientId = () =>
  `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export async function getDeviceId() {
  let id = await AsyncStorage.getItem(KEYS.deviceId);
  if (!id) {
    id = `android-${newClientId()}`;
    await AsyncStorage.setItem(KEYS.deviceId, id);
  }
  return id;
}

export type OutboxEntry = {
  clientId: string;
  branchId: string;
  payload: any;
  createdAt: string;
  customerName?: string;
  total?: number;
};

export async function getOutbox(): Promise<OutboxEntry[]> {
  const raw = await AsyncStorage.getItem(KEYS.outbox);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as OutboxEntry[];
  } catch {
    return [];
  }
}

export async function saveOutbox(entries: OutboxEntry[]) {
  await AsyncStorage.setItem(KEYS.outbox, JSON.stringify(entries));
}

export async function enqueueInvoice(entry: OutboxEntry) {
  const entries = await getOutbox();
  entries.push(entry);
  await saveOutbox(entries);
}

export type SyncResult = { synced: number; failed: number; remaining: number; messages: string[] };

// A single in-flight sync prevents duplicate submissions of the same outbox items.
let syncInFlight: Promise<SyncResult> | null = null;

export async function syncOutbox(): Promise<SyncResult> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = runSyncOutbox().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

async function runSyncOutbox(): Promise<SyncResult> {
  const entries = await getOutbox();
  if (!entries.length) return { synced: 0, failed: 0, remaining: 0, messages: [] };
  const deviceId = await getDeviceId();
  const messages: string[] = [];
  let synced = 0;
  let failed = 0;
  const left: OutboxEntry[] = [];

  // Group by branch so each invoice is created with the branch it was billed in.
  const groups = new Map<string, OutboxEntry[]>();
  for (const entry of entries) {
    const list = groups.get(entry.branchId) || [];
    list.push(entry);
    groups.set(entry.branchId, list);
  }

  const activeBranch = await AsyncStorage.getItem(KEYS.branchId);
  try {
    for (const [branchId, list] of groups) {
      await AsyncStorage.setItem(KEYS.branchId, branchId);
      for (let i = 0; i < list.length; i += 25) {
        const batch = list.slice(i, i + 25);
        try {
          const res = await request<any>('/sync/invoices', {
            method: 'POST',
            body: { deviceId, invoices: batch.map((b) => ({ ...b.payload, branchId })) },
            timeoutMs: 30000,
          });
          for (const r of res.results || []) {
            if (r.status === 'synced' || r.status === 'duplicate') {
              synced += 1;
              if (r.invoiceNo) messages.push(`Synced ${r.invoiceNo}`);
            } else {
              failed += 1;
              const entry = batch.find((b) => b.clientId === r.clientId);
              if (entry) {
                left.push({ ...entry, payload: { ...entry.payload, __error: r.error || 'Sync failed' } });
              }
              messages.push(r.error || 'Sync failed');
            }
          }
        } catch (e: any) {
          failed += batch.length;
          left.push(...batch);
          messages.push(e?.message || 'Sync failed');
        }
      }
    }
  } finally {
    // Always restore the selected branch, including when it was null/empty.
    if (activeBranch) await AsyncStorage.setItem(KEYS.branchId, activeBranch);
    else await AsyncStorage.removeItem(KEYS.branchId);
  }
  await saveOutbox(left);
  return { synced, failed, remaining: left.length, messages };
}

export async function cacheBootstrap(branchId: string, data: any) {
  await AsyncStorage.setItem(KEYS.cache(branchId), JSON.stringify({ savedAt: new Date().toISOString(), data }));
}

export async function readCachedBootstrap(branchId: string): Promise<any | null> {
  const raw = await AsyncStorage.getItem(KEYS.cache(branchId));
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
