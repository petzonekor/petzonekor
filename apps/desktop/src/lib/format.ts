export const inr = (value: number | null | undefined, opts: { compact?: boolean; decimals?: boolean } = {}) => {
  const n = Number(value || 0);
  if (opts.compact && Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (opts.compact && Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: opts.decimals === false ? 0 : 2,
    maximumFractionDigits: opts.decimals === false ? 0 : 2,
  }).format(n);
};

export const num = (value: number | null | undefined) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(value || 0));

export const dateFmt = (value?: string | Date | null, style: 'short' | 'long' | 'time' | 'day' = 'short') => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  if (style === 'time') return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (style === 'day') return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
  if (style === 'long')
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
};

export const dateTime = (value?: string | Date | null) => `${dateFmt(value)} · ${dateFmt(value, 'time')}`;

export const timeAgo = (value?: string | Date | null) => {
  if (!value) return '';
  const diff = Date.now() - new Date(value).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

export const initials = (name?: string) =>
  (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const todayISO = () => new Date().toISOString().slice(0, 10);
export const addDaysISO = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

export const petAge = (dob?: string | null) => {
  if (!dob) return '—';
  const d = new Date(dob);
  const months = Math.max(0, Math.floor((Date.now() - d.getTime()) / (30.44 * 86400000)));
  if (months < 12) return `${months} mo`;
  const years = Math.floor(months / 12);
  const rem = months % 12;
  return rem ? `${years}y ${rem}m` : `${years} yrs`;
};

export const titleCase = (s?: string) =>
  (s || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
