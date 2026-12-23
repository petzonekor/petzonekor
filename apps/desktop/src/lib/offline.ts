import { api } from './api';

const OUTBOX_KEY = 'petzone.outbox.v1';
const CACHE_KEY = 'petzone.cache.v1';

export interface OutboxInvoice {
  clientId: string;
  label: string;
  queuedAt: string;
  branchId: string;
  payload: any;
  status: 'queued' | 'error';
  error?: string;
}

export const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

export function getOutbox(): OutboxInvoice[] {
  try {
    return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
  } catch {
    return [];
  }
}

function writeOutbox(rows: OutboxInvoice[]) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(rows));
  window.dispatchEvent(new Event('petzone:outbox'));
}

export function enqueueInvoice(invoice: Omit<OutboxInvoice, 'status'> & { status?: OutboxInvoice['status'] }) {
  const rows = getOutbox().filter((r) => r.clientId !== invoice.clientId);
  rows.unshift({ ...invoice, status: invoice.status || 'queued' });
  writeOutbox(rows);
}

export function markOutboxError(clientId: string, error: string) {
  const rows = getOutbox().map((r) => (r.clientId === clientId ? { ...r, status: 'error' as const, error } : r));
  writeOutbox(rows);
}

export function removeFromOutbox(clientId: string) {
  writeOutbox(getOutbox().filter((r) => r.clientId !== clientId));
}

export function pendingCount() {
  return getOutbox().filter((r) => r.status !== 'error').length;
}

let syncing = false;

export async function syncOutbox(): Promise<{ synced: number; failed: number }> {
  if (syncing || !isOnline()) return { synced: 0, failed: 0 };
  const rows = getOutbox();
  if (!rows.length) return { synced: 0, failed: 0 };
  syncing = true;
  let synced = 0;
  let failed = 0;
  try {
    const res = await api.post<any>('/sync/invoices', {
      invoices: rows.map((r) => ({ ...r.payload, clientId: r.clientId })),
    });
    for (const result of res.results || []) {
      if (result.status === 'synced' || result.status === 'duplicate') {
        removeFromOutbox(result.clientId);
        synced += 1;
      } else {
        markOutboxError(result.clientId, result.error || 'Server rejected the bill');
        failed += 1;
      }
    }
    // Anything still queued after a successful batch stays for the next retry.
    const remaining = getOutbox();
    for (const r of remaining) {
      if (r.status === 'error') failed += 0;
    }
    localStorage.setItem('petzone.lastSync', new Date().toISOString());
    return { synced, failed };
  } catch (e: any) {
    for (const r of rows) markOutboxError(r.clientId, e?.message || 'Sync failed');
    return { synced: 0, failed: rows.length };
  } finally {
    syncing = false;
  }
}

export interface OfflineCatalogue {
  cachedAt: string;
  branchId: string;
  organization?: any;
  branch?: any;
  products: any[];
  customers: any[];
  services: any[];
  packages?: any[];
  staff?: any[];
}

export function getCachedCatalogue(): OfflineCatalogue | null {
  try {
    const all = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    return all.catalogue || null;
  } catch {
    return null;
  }
}

export async function refreshCatalogue(branchId: string): Promise<OfflineCatalogue> {
  const data = await api.get<any>(`/sync/bootstrap?branchId=${encodeURIComponent(branchId)}`);
  const catalogue: OfflineCatalogue = {
    cachedAt: new Date().toISOString(),
    branchId,
    organization: data.organization,
    branch: data.branch,
    products: data.products || [],
    customers: data.customers || [],
    services: data.services || [],
    packages: data.packages || [],
    staff: data.staff || [],
  };
  const existing = (() => {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}');
    } catch {
      return {};
    }
  })();
  localStorage.setItem(CACHE_KEY, JSON.stringify({ ...existing, catalogue }));
  window.dispatchEvent(new Event('petzone:cache'));
  return catalogue;
}

export function getCachedCatalogueFor(branchId: string): OfflineCatalogue | null {
  const c = getCachedCatalogue();
  return c && c.branchId === branchId ? c : null;
}

const DRAFT_KEY = 'petzone.billDraft';

export function saveBillDraft(draft: any) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export function getBillDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  } catch {
    return null;
  }
}

export function clearBillDraft() {
  localStorage.removeItem(DRAFT_KEY);
}
