export type Session = {
  token: string;
  user: any;
  organization: any;
  branches: any[];
};

export type TabKey = 'today' | 'bill' | 'customers' | 'services' | 'stock';

const ROLE_TABS: Record<string, TabKey[]> = {
  ORG_OWNER: ['today', 'bill', 'customers', 'services', 'stock'],
  SUPER_ADMIN: ['today', 'bill', 'customers', 'services', 'stock'],
  BRANCH_MANAGER: ['today', 'bill', 'customers', 'services', 'stock'],
  ACCOUNTANT: ['today', 'bill', 'customers', 'stock'],
  CASHIER: ['today', 'bill', 'customers'],
  INVENTORY_MANAGER: ['today', 'customers', 'stock'],
  VETERINARIAN: ['customers', 'services'],
  BOARDING_STAFF: ['customers', 'services'],
  GROOMER: ['customers', 'services'],
  GROOMING_STAFF: ['customers', 'services'],
};

/** Mobile tabs a role may open. Server permissions remain authoritative. */
export function tabsForRole(role?: string): TabKey[] {
  return ROLE_TABS[role || ''] || [];
}

export function serviceSegmentsForRole(role?: string): ('grooming' | 'boarding' | 'vet')[] {
  if (['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER'].includes(role || '')) {
    return ['grooming', 'boarding', 'vet'];
  }
  if (['GROOMER', 'GROOMING_STAFF'].includes(role || '')) return ['grooming'];
  if (role === 'BOARDING_STAFF') return ['boarding'];
  if (role === 'VETERINARIAN') return ['vet'];
  return [];
}

export function canUseReminders(role?: string): boolean {
  return ['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'CASHIER', 'INVENTORY_MANAGER'].includes(role || '');
}

export type ScreenProps = {
  session: Session;
  branchId: string;
  online: boolean;
  go: (tab: TabKey) => void;
  onSessionUpdate: (session: Session) => void;
  onQueueChange: () => void;
};
