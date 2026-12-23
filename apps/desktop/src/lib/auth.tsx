import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearToken, getToken, setToken } from './api';

export type Role =
  | 'ORG_OWNER'
  | 'SUPER_ADMIN'
  | 'BRANCH_MANAGER'
  | 'ACCOUNTANT'
  | 'CASHIER'
  | 'GROOMER'
  | 'BOARDING_STAFF'
  | 'INVENTORY_MANAGER'
  | 'VETERINARIAN'
  | 'DELIVERY';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  branchId?: string | null;
  organizationId: string;
  phone?: string | null;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  city?: string | null;
  state?: string | null;
  gstin?: string | null;
  upiId?: string | null;
  invoicePrefix: string;
  phone?: string | null;
  isHeadOffice?: boolean;
}

export interface Organization {
  id: string;
  name: string;
  legalName?: string;
  state?: string | null;
  gstin?: string | null;
  fiscalYear?: string;
  gstInclusive?: boolean;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  pincode?: string | null;
  logoUrl?: string | null;
}

interface AuthState {
  loading: boolean;
  user: SessionUser | null;
  organization: Organization | null;
  branches: Branch[];
  branchId: string;
  branch: Branch | null;
  signIn: (email: string, password: string) => Promise<Role>;
  signOut: () => void;
  setBranch: (id: string) => void;
  refresh: () => Promise<void>;
  can: (roles: Role[]) => boolean;
  isOrgWide: boolean;
}

const AuthContext = createContext<AuthState | null>(null);
const BRANCH_KEY = 'petzone.branchId';

export const isOrgWideRole = (role?: string) =>
  ['ORG_OWNER', 'SUPER_ADMIN'].includes(role || '');

export type SectionKey = 'today' | 'billing' | 'customers' | 'services' | 'stock' | 'settings';

const ALL_SECTIONS: SectionKey[] = ['today', 'billing', 'customers', 'services', 'stock', 'settings'];

const ROLE_SECTIONS: Record<string, SectionKey[]> = {
  ORG_OWNER: ALL_SECTIONS,
  SUPER_ADMIN: ALL_SECTIONS,
  BRANCH_MANAGER: ALL_SECTIONS,
  ACCOUNTANT: ['today', 'billing', 'customers', 'stock', 'settings'],
  CASHIER: ['today', 'billing', 'customers'],
  INVENTORY_MANAGER: ['today', 'customers', 'stock'],
  VETERINARIAN: ['customers', 'services'],
  BOARDING_STAFF: ['customers', 'services'],
  GROOMER: ['customers', 'services'],
  GROOMING_STAFF: ['customers', 'services'],
  DELIVERY: [],
};

/** Sections a role may open. The server remains the final authority. */
export function sectionsForRole(role?: string): SectionKey[] {
  return ROLE_SECTIONS[role || ''] || [];
}

export type ServiceTab = 'grooming' | 'boarding' | 'vet';

const ROLE_SERVICE_TABS: Record<string, ServiceTab[]> = {
  ORG_OWNER: ['grooming', 'boarding', 'vet'],
  SUPER_ADMIN: ['grooming', 'boarding', 'vet'],
  BRANCH_MANAGER: ['grooming', 'boarding', 'vet'],
  GROOMER: ['grooming'],
  GROOMING_STAFF: ['grooming'],
  BOARDING_STAFF: ['boarding'],
  VETERINARIAN: ['vet'],
};

export function serviceTabsForRole(role?: string): ServiceTab[] {
  return ROLE_SERVICE_TABS[role || ''] || [];
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState<string>(() => localStorage.getItem(BRANCH_KEY) || '');

  const applyBranch = useCallback((id: string) => {
    setBranchId(id);
    if (id) localStorage.setItem(BRANCH_KEY, id);
  }, []);

  const loadMe = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const data = await api.get<{ user: any; organization: Organization; branches: Branch[] }>('/auth/me');
      setUser({
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        branchId: data.user.branchId,
        organizationId: data.user.organizationId,
        phone: data.user.phone,
      });
      setOrganization(data.organization);
      setBranches(data.branches || []);
      const stored = localStorage.getItem(BRANCH_KEY) || '';
      const valid = (data.branches || []).some((b) => b.id === stored);
      const fallback =
        data.user.branchId ||
        (data.branches || []).find((b) => b.isHeadOffice)?.id ||
        data.branches?.[0]?.id ||
        '';
      applyBranch(valid ? stored : fallback);
    } catch {
      clearToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [applyBranch]);

  useEffect(() => {
    loadMe();
    const onUnauthorized = () => {
      setUser(null);
      setOrganization(null);
      setBranches([]);
    };
    window.addEventListener('petzone:unauthorized', onUnauthorized);
    return () => window.removeEventListener('petzone:unauthorized', onUnauthorized);
  }, [loadMe]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const data = await api.post<any>('/auth/login', { email, password });
      setToken(data.token);
      setOrganization(data.organization);
      setBranches(data.branches || []);
      setUser({
        id: data.user.id,
        name: data.user.name,
        email: data.user.email,
        role: data.user.role,
        branchId: data.user.branchId,
        organizationId: data.user.organizationId,
      });
      const fallback =
        data.user.branchId ||
        data.branches?.find((b: Branch) => b.isHeadOffice)?.id ||
        data.branches?.[0]?.id ||
        '';
      applyBranch(fallback);
      await loadMe();
      return data.user.role as Role;
    },
    [applyBranch, loadMe],
  );

  const signOut = useCallback(() => {
    clearToken();
    setUser(null);
    setOrganization(null);
    setBranches([]);
  }, []);

  const branch = useMemo(() => branches.find((b) => b.id === branchId) || null, [branches, branchId]);

  const value: AuthState = {
    loading,
    user,
    organization,
    branches,
    branchId,
    branch,
    signIn,
    signOut,
    setBranch: applyBranch,
    refresh: loadMe,
    can: (roles) => !!user && roles.includes(user.role),
    isOrgWide: isOrgWideRole(user?.role),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export const ROLE_LABEL: Record<string, string> = {
  ORG_OWNER: 'Owner',
  SUPER_ADMIN: 'Super admin',
  BRANCH_MANAGER: 'Branch manager',
  ACCOUNTANT: 'Accountant',
  CASHIER: 'Cashier',
  GROOMER: 'Groomer',
  BOARDING_STAFF: 'Boarding staff',
  INVENTORY_MANAGER: 'Inventory manager',
  VETERINARIAN: 'Veterinarian',
  DELIVERY: 'Delivery',
};
