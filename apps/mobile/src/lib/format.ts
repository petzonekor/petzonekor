export const money = (n: number | null | undefined, decimals = 2) => {
  const value = Number(n || 0);
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export const rupees = (n: number | null | undefined, decimals = 0) => `\u20B9${money(n, decimals)}`;

export const shortDate = (value?: string | Date | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

export const longDate = (value?: string | Date | null) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
};

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const timeText = (value?: string | null) => {
  if (!value) return '';
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h)) return value;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m || 0).padStart(2, '0')} ${suffix}`;
};

export const ageLabel = (pet: any) => {
  if (pet?.age) return pet.age;
  if (!pet?.dob) return '—';
  const months = Math.max(0, Math.floor((Date.now() - new Date(pet.dob).getTime()) / (1000 * 60 * 60 * 24 * 30.44)));
  if (months < 12) return `${months} mo`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest ? `${years}y ${rest}m` : `${years}y`;
};

export const initials = (name?: string) =>
  (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('');

export const statusTone = (status?: string): 'green' | 'amber' | 'red' | 'brand' | 'slate' => {
  switch (status) {
    case 'completed':
    case 'paid':
    case 'active':
    case 'checked_out':
    case 'confirmed':
      return 'green';
    case 'booked':
    case 'waiting':
    case 'partial':
    case 'in_progress':
    case 'checked_in':
    case 'in_consultation':
      return 'amber';
    case 'cancelled':
    case 'no_show':
    case 'void':
    case 'overdue':
    case 'expired':
      return 'red';
    default:
      return 'slate';
  }
};
