import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Database,
  Download,
  FileClock,
  HardDriveDownload,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Store,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api, apiBase, q, setApiBase } from '../lib/api';
import { isOrgWideRole, ROLE_LABEL, useAuth } from '../lib/auth';
import { dateFmt, dateTime, inr, num } from '../lib/format';
import {
  Avatar,
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  SectionTitle,
  Spinner,
  Stat,
  Tabs,
  cn,
  prettyStatus,
  statusTone,
  useToast,
} from '../components/ui';

type Tab = 'organization' | 'branches' | 'team' | 'reminders' | 'data' | 'audit';

const GST_STATES = [
  'Karnataka', 'Maharashtra', 'Tamil Nadu', 'Telangana', 'Andhra Pradesh', 'Kerala',
  'Delhi', 'Gujarat', 'Rajasthan', 'Uttar Pradesh', 'West Bengal', 'Madhya Pradesh',
  'Haryana', 'Punjab', 'Odisha', 'Bihar', 'Assam', 'Goa', 'Uttarakhand', 'Jharkhand',
  'Chhattisgarh', 'Himachal Pradesh', 'Jammu and Kashmir', 'Puducherry', 'Chandigarh',
];

const ROLES = [
  'ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'ACCOUNTANT', 'CASHIER',
  'GROOMER', 'BOARDING_STAFF', 'VETERINARIAN', 'INVENTORY_MANAGER', 'DELIVERY',
];

const blankBranch = {
  name: '', code: '', address: '', city: '', state: 'Karnataka', pincode: '',
  gstin: '', phone: '', upiId: '', invoicePrefix: '', timings: '10:00 AM – 8:00 PM',
};

const blankUser = {
  name: '', email: '', phone: '', role: 'CASHIER', branchId: '', password: '',
};

const PLACEHOLDERS = [
  '{OwnerName}', '{PetName}', '{Service}', '{DueDate}', '{Balance}', '{UPILink}', '{ShopName}', '{BranchName}',
];

export default function SettingsPage() {
  const { user, organization, branches, branchId, can, refresh, setBranch } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('organization');
  const [busy, setBusy] = useState(false);

  /* ------------------------------- Settings data ----------------------------- */
  const [settings, setSettings] = useState<any>(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [orgForm, setOrgForm] = useState<any>({});
  const [staff, setStaff] = useState<any[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(false);

  /* --------------------------------- Branch UI ------------------------------- */
  const [branchModal, setBranchModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [branchForm, setBranchForm] = useState<any>({ ...blankBranch });

  /* ---------------------------------- Team UI -------------------------------- */
  const [userModal, setUserModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [userForm, setUserForm] = useState<any>({ ...blankUser });
  const [resetUser, setResetUser] = useState<any>(null);
  const [resetPassword, setResetPassword] = useState('');

  /* -------------------------------- Reminder UI ------------------------------ */
  const [templates, setTemplates] = useState<any[]>([]);
  const [templateModal, setTemplateModal] = useState<any>(null);
  const [templateForm, setTemplateForm] = useState<any>({ name: '', body: '', isActive: true });
  const [activity, setActivity] = useState<any[]>([]);
  const [reminderBusy, setReminderBusy] = useState(false);

  /* ---------------------------------- Data UI -------------------------------- */
  const [apiInput, setApiInput] = useState(apiBase());
  const [syncStatus, setSyncStatus] = useState<any>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [appVersion, setAppVersion] = useState('');

  /* -------------------------------- Audit log -------------------------------- */
  const [audit, setAudit] = useState<any>({ rows: [], total: 0, page: 1 });
  const [auditLoading, setAuditLoading] = useState(false);

  const canManageOrg = user?.role === 'ORG_OWNER' || user?.role === 'SUPER_ADMIN';
  const canManageTeam = can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER']);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const data = await api.get<any>('/settings');
      setSettings(data);
      setOrgForm({
        name: data.organization?.name || '',
        legalName: data.organization?.legalName || '',
        phone: data.organization?.phone || '',
        email: data.organization?.email || '',
        address: data.organization?.address || '',
        city: data.organization?.city || '',
        state: data.organization?.state || 'Karnataka',
        pincode: data.organization?.pincode || '',
        gstin: data.organization?.gstin || '',
        logoUrl: data.organization?.logoUrl || '',
        fiscalYear: data.organization?.fiscalYear || '2026-27',
        gstInclusive: !!data.organization?.gstInclusive,
      });
    } catch (e: any) {
      toast({ title: 'Could not load settings', description: e?.message, tone: 'error' });
    } finally {
      setLoadingSettings(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadTeam = useCallback(async () => {
    setLoadingTeam(true);
    try {
      const rows = await api.get<any[]>('/users');
      setStaff(rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load team', description: e?.message, tone: 'error' });
    } finally {
      setLoadingTeam(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadReminders = useCallback(async () => {
    try {
      const [tpl, act] = await Promise.all([
        api.get<any[]>('/reminders/templates'),
        api.get<any[]>('/reminders/activity'),
      ]);
      setTemplates(tpl || []);
      setActivity(act || []);
    } catch (e: any) {
      toast({ title: 'Could not load reminder settings', description: e?.message, tone: 'error' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadAudit = useCallback(async (page = 1) => {
    setAuditLoading(true);
    try {
      const data = await api.get<any>(`/settings/audit?page=${page}`);
      setAudit(data || { rows: [], total: 0, page: 1 });
    } catch (e: any) {
      toast({ title: 'Could not load audit log', description: e?.message, tone: 'error' });
    } finally {
      setAuditLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadSync = useCallback(async () => {
    try {
      const data = await api.get<any>('/sync/status');
      setSyncStatus(data);
    } catch {
      setSyncStatus(null);
    }
  }, []);

  useEffect(() => {
    loadSettings();
    loadTeam();
    loadReminders();
    loadSync();
    if ((window as any).petzone?.version) (window as any).petzone.version().then(setAppVersion).catch(() => {});
  }, [loadSettings, loadTeam, loadReminders, loadSync]);

  useEffect(() => {
    if (tab === 'audit' && !audit.rows.length) loadAudit(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  /* --------------------------------- Org save -------------------------------- */

  const saveOrg = async () => {
    if (!canManageOrg) return toast({ title: 'Only the owner can change organization settings', tone: 'error' });
    if (!orgForm.name?.trim()) return toast({ title: 'Business name is required', tone: 'error' });
    setBusy(true);
    try {
      await api.patch('/settings', {
        ...orgForm,
        legalName: orgForm.legalName || undefined,
        gstin: orgForm.gstin || undefined,
        logoUrl: orgForm.logoUrl || undefined,
        fiscalYear: orgForm.fiscalYear || undefined,
      });
      toast({ title: 'Organization updated', description: 'GST invoices and reports will use these details.' });
      await Promise.all([loadSettings(), refresh()]);
    } catch (e: any) {
      toast({ title: 'Could not save settings', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* -------------------------------- Branch CRUD ------------------------------ */

  const openBranchCreate = () => {
    setBranchForm({ ...blankBranch });
    setBranchModal({ open: true });
  };

  const openBranchEdit = (b: any) => {
    setBranchForm({
      ...blankBranch,
      ...b,
      gstin: b.gstin || '',
      upiId: b.upiId || '',
      phone: b.phone || '',
      address: b.address || '',
      city: b.city || '',
      state: b.state || 'Karnataka',
      pincode: b.pincode || '',
      timings: b.timings || '',
      invoicePrefix: b.invoicePrefix || b.code,
    });
    setBranchModal({ open: true, editing: b });
  };

  const saveBranch = async () => {
    if (!branchForm.name?.trim()) return toast({ title: 'Branch name is required', tone: 'error' });
    if (!branchForm.code?.trim()) return toast({ title: 'Branch code is required', tone: 'error' });
    setBusy(true);
    try {
      if (branchModal.editing) {
        await api.patch(`/branches/${branchModal.editing.id}`, branchForm);
        toast({ title: 'Branch updated', description: branchForm.name });
      } else {
        await api.post('/branches', branchForm);
        toast({ title: 'Branch created', description: branchForm.name });
      }
      setBranchModal({ open: false });
      await Promise.all([loadSettings(), refresh()]);
    } catch (e: any) {
      toast({ title: 'Could not save branch', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------- User CRUD ------------------------------- */

  const openUserCreate = () => {
    setUserForm({ ...blankUser, branchId: branchId || branches[0]?.id || '' });
    setUserModal({ open: true });
  };

  const openUserEdit = (u: any) => {
    setUserForm({
      ...blankUser,
      name: u.name,
      email: u.email,
      phone: u.phone || '',
      role: u.role,
      branchId: u.branchId || '',
      isActive: u.isActive,
    });
    setUserModal({ open: true, editing: u });
  };

  const saveUser = async () => {
    if (!userForm.name?.trim()) return toast({ title: 'Name is required', tone: 'error' });
    if (!userForm.email?.includes('@')) return toast({ title: 'A valid email is required', tone: 'error' });
    if (!userModal.editing && (!userForm.password || userForm.password.length < 8))
      return toast({ title: 'Temporary password must be at least 8 characters', tone: 'error' });
    setBusy(true);
    try {
      if (userModal.editing) {
        await api.patch(`/users/${userModal.editing.id}`, {
          name: userForm.name,
          phone: userForm.phone || undefined,
          role: userForm.role,
          branchId: userForm.branchId || null,
          isActive: userForm.isActive,
        });
        toast({ title: 'Team member updated', description: userForm.name });
      } else {
        await api.post('/users', {
          name: userForm.name,
          email: userForm.email,
          phone: userForm.phone || undefined,
          role: userForm.role,
          branchId: userForm.branchId || undefined,
          password: userForm.password,
        });
        toast({ title: 'Team member added', description: `${userForm.name} · ${ROLE_LABEL[userForm.role]}` });
      }
      setUserModal({ open: false });
      await loadTeam();
    } catch (e: any) {
      toast({ title: 'Could not save team member', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const toggleUserActive = async (u: any) => {
    try {
      await api.patch(`/users/${u.id}`, { isActive: !u.isActive });
      toast({ title: u.isActive ? 'Access disabled' : 'Access enabled', description: u.name });
      await loadTeam();
    } catch (e: any) {
      toast({ title: 'Could not update access', description: e?.message, tone: 'error' });
    }
  };

  const savePasswordReset = async () => {
    if (!resetUser) return;
    if (resetPassword.length < 8) return toast({ title: 'Password must be at least 8 characters', tone: 'error' });
    setBusy(true);
    try {
      await api.patch(`/users/${resetUser.id}`, { password: resetPassword });
      toast({ title: 'Password reset', description: `Share the new password with ${resetUser.name} securely.` });
      setResetUser(null);
      setResetPassword('');
    } catch (e: any) {
      toast({ title: 'Could not reset password', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* -------------------------------- Reminder UI ------------------------------ */

  const openTemplate = (t: any) => {
    setTemplateModal(t);
    setTemplateForm({ name: t.name, body: t.body, isActive: !!t.isActive });
  };

  const saveTemplate = async () => {
    if (!templateModal) return;
    if ((templateForm.body || '').trim().length < 5)
      return toast({ title: 'Template message is too short', tone: 'error' });
    setBusy(true);
    try {
      await api.patch(`/reminders/templates/${templateModal.id}`, templateForm);
      toast({ title: 'Template saved', description: templateForm.name });
      setTemplateModal(null);
      await loadReminders();
    } catch (e: any) {
      toast({ title: 'Could not save template', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const generateReminders = async () => {
    setReminderBusy(true);
    try {
      const res = await api.post<any>('/reminders/generate');
      toast({
        title: res?.created ? `${res.created} reminder(s) queued` : 'Nothing new to queue',
        description: res?.created ? Array.from(new Set<string>(res.types || [])).map((t) => prettyStatus(t)).join(' · ') : 'All due items are already queued.',
      });
      await loadReminders();
    } catch (e: any) {
      toast({ title: 'Could not generate reminders', description: e?.message, tone: 'error' });
    } finally {
      setReminderBusy(false);
    }
  };

  /* --------------------------------- Backup ---------------------------------- */

  const buildBackup = async () => {
    const snapshot: any = {
      app: 'PetZone ERP',
      version: appVersion || '1.0.0',
      exportedAt: new Date().toISOString(),
      exportedBy: user?.email,
      organization: settings?.organization,
      branches: [],
      users: staff,
      reminderTemplates: templates,
      reminderActivity: activity,
      audit: audit.rows,
    };
    for (const b of branches) {
      try {
        snapshot.branches.push({
          branch: b,
          bootstrap: await api.get<any>(`/sync/bootstrap?branchId=${b.id}`),
        });
      } catch (e: any) {
        snapshot.branches.push({ branch: b, error: e?.message || 'Could not export branch' });
      }
    }
    return snapshot;
  };

  const downloadBackup = async () => {
    setBackupBusy(true);
    try {
      const snapshot = await buildBackup();
      const filename = `petzone-backup-${new Date().toISOString().slice(0, 10)}.json`;
      if ((window as any).petzone?.saveBackup) {
        const saved = await (window as any).petzone.saveBackup(snapshot);
        toast({ title: 'Backup saved', description: saved });
      } else {
        const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        toast({ title: 'Backup downloaded', description: filename });
      }
    } catch (e: any) {
      toast({ title: 'Backup failed', description: e?.message, tone: 'error' });
    } finally {
      setBackupBusy(false);
    }
  };

  const saveApiBase = () => {
    const url = apiInput.trim().replace(/\/$/, '');
    if (!/^https?:\/\//.test(url)) return toast({ title: 'Enter a full URL, e.g. http://localhost:4000/api', tone: 'error' });
    setApiBase(url);
    toast({ title: 'Server address saved', description: 'Reloading to reconnect…' });
    setTimeout(() => window.location.reload(), 700);
  };

  /* --------------------------------- Computed -------------------------------- */

  const counts = settings?.counts || {};

  const tabCounts = useMemo(
    () => ({
      team: staff.filter((s) => s.isActive).length,
      branches: branches.length,
    }),
    [staff, branches],
  );

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        subtitle="Organization profile, branches, team access, reminder templates, backups and the audit trail."
        actions={
          <>
            {tab === 'organization' ? (
              <button className="btn-primary" onClick={saveOrg} disabled={busy || !canManageOrg}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save changes
              </button>
            ) : null}
            {tab === 'branches' && canManageOrg ? (
              <button className="btn-primary" onClick={openBranchCreate}>
                <Plus className="h-4 w-4" /> New branch
              </button>
            ) : null}
            {tab === 'team' && canManageTeam ? (
              <button className="btn-primary" onClick={openUserCreate}>
                <UserPlus className="h-4 w-4" /> Add team member
              </button>
            ) : null}
            {tab === 'reminders' ? (
              <button className="btn-primary" onClick={generateReminders} disabled={reminderBusy}>
                {reminderBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Generate reminders
              </button>
            ) : null}
            {tab === 'data' ? (
              <button className="btn-primary" onClick={downloadBackup} disabled={backupBusy}>
                {backupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download backup
              </button>
            ) : null}
            {tab === 'audit' ? (
              <button className="btn-secondary" onClick={() => loadAudit(audit.page || 1)}>
                <RefreshCw className="h-4 w-4" /> Refresh
              </button>
            ) : null}
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'organization', label: 'Organization', icon: Store },
          { id: 'branches', label: 'Branches', icon: Building2, count: tabCounts.branches },
          { id: 'team', label: 'Team & access', icon: Users, count: tabCounts.team },
          { id: 'reminders', label: 'Reminders', icon: MessageCircle },
          { id: 'data', label: 'Data & backup', icon: Database },
          { id: 'audit', label: 'Audit log', icon: FileClock },
        ]}
      />

      {/* -------------------------------- Organization --------------------------- */}
      {tab === 'organization' ? (
        <div className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
            <Card className="p-5">
              <SectionTitle
                title="Business profile"
                subtitle="Printed on GST invoices, prescriptions, certificates and reminders"
                icon={Store}
              />
              {loadingSettings ? (
                <Spinner label="Loading organization…" />
              ) : (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Field label="Trade name" required>
                    <input
                      className="input"
                      value={orgForm.name}
                      onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="Legal / registered name">
                    <input
                      className="input"
                      value={orgForm.legalName}
                      onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="GSTIN" hint="15-character GSTIN printed on tax invoices">
                    <input
                      className="input uppercase"
                      value={orgForm.gstin}
                      onChange={(e) => setOrgForm({ ...orgForm, gstin: e.target.value.toUpperCase() })}
                      disabled={!canManageOrg}
                      maxLength={15}
                    />
                  </Field>
                  <Field label="Fiscal year">
                    <input
                      className="input"
                      value={orgForm.fiscalYear}
                      onChange={(e) => setOrgForm({ ...orgForm, fiscalYear: e.target.value })}
                      disabled={!canManageOrg}
                      placeholder="2026-27"
                    />
                  </Field>
                  <Field label="Phone">
                    <input
                      className="input"
                      value={orgForm.phone}
                      onChange={(e) => setOrgForm({ ...orgForm, phone: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="Email">
                    <input
                      className="input"
                      value={orgForm.email}
                      onChange={(e) => setOrgForm({ ...orgForm, email: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="Address" className="sm:col-span-2">
                    <input
                      className="input"
                      value={orgForm.address}
                      onChange={(e) => setOrgForm({ ...orgForm, address: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="City">
                    <input
                      className="input"
                      value={orgForm.city}
                      onChange={(e) => setOrgForm({ ...orgForm, city: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="State" hint="Decides CGST/SGST vs IGST">
                    <select
                      className="input"
                      value={orgForm.state}
                      onChange={(e) => setOrgForm({ ...orgForm, state: e.target.value })}
                      disabled={!canManageOrg}
                    >
                      {GST_STATES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Pincode">
                    <input
                      className="input"
                      value={orgForm.pincode}
                      onChange={(e) => setOrgForm({ ...orgForm, pincode: e.target.value })}
                      disabled={!canManageOrg}
                    />
                  </Field>
                  <Field label="Logo URL">
                    <input
                      className="input"
                      value={orgForm.logoUrl}
                      onChange={(e) => setOrgForm({ ...orgForm, logoUrl: e.target.value })}
                      disabled={!canManageOrg}
                      placeholder="https://…"
                    />
                  </Field>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-brand-600"
                      checked={!!orgForm.gstInclusive}
                      onChange={(e) => setOrgForm({ ...orgForm, gstInclusive: e.target.checked })}
                      disabled={!canManageOrg}
                    />
                    <span>
                      <span className="font-medium">Invoice prices are GST-inclusive by default</span>
                      <span className="block text-[11px] text-slate-500">
                        The biller can still override inclusive/exclusive per bill. Tax is always broken out.
                      </span>
                    </span>
                  </label>
                </div>
              )}
              {!canManageOrg ? (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  You have read-only access to organization settings. Only the owner or super admin can edit them.
                </div>
              ) : null}
            </Card>

            <div className="space-y-4">
              <Card className="p-5">
                <SectionTitle title="Live footprint" subtitle="Records in this organization" icon={BadgeCheck} />
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <MiniStat label="Customers" value={counts.customers} />
                  <MiniStat label="Pets" value={counts.pets} />
                  <MiniStat label="Products" value={counts.products} />
                  <MiniStat label="Invoices" value={counts.invoices} />
                  <MiniStat label="Team" value={counts.users} />
                  <MiniStat label="Branches" value={branches.length} />
                </div>
              </Card>

              <Card className="p-5">
                <SectionTitle title="GST compliance" subtitle="What the system does automatically" icon={ShieldCheck} />
                <ul className="mt-3 space-y-2 text-xs text-slate-600">
                  <li className="flex gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    CGST/SGST for intra-state and IGST for inter-state bills, computed server-side.
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    Sequential invoice, credit-note and debit-note numbers per branch and fiscal year.
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    HSN/SAC captured on every line and summarised in the GST report.
                  </li>
                  <li className="flex gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    Voided bills stay in the sequence; stock and payments reverse through a credit note.
                  </li>
                </ul>
              </Card>

            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------------------------- Branches ----------------------------- */}
      {tab === 'branches' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Branches" value={num(branches.length)} icon={Building2} tone="blue" hint="Active locations" />
            <Stat
              label="Head office"
              value={branches.find((b) => b.isHeadOffice)?.code || '—'}
              icon={Store}
              tone="violet"
              hint={branches.find((b) => b.isHeadOffice)?.name || 'Not marked'}
            />
            <Stat
              label="GSTINs configured"
              value={num(branches.filter((b) => b.gstin).length)}
              icon={ShieldCheck}
              tone={branches.some((b) => !b.gstin) ? 'amber' : 'green'}
              hint={branches.some((b) => !b.gstin) ? 'Some branches lack a GSTIN' : 'All branches ready'}
            />
          </div>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Branch network" subtitle="Each branch keeps its own GSTIN, invoice prefix, stock and staff" icon={Building2} />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2.5">Branch</th>
                    <th className="px-2 py-2.5">GSTIN</th>
                    <th className="px-2 py-2.5">State</th>
                    <th className="px-2 py-2.5">UPI</th>
                    <th className="px-2 py-2.5">Invoice prefix</th>
                    <th className="px-2 py-2.5">Team</th>
                    <th className="px-2 py-2.5">Bills</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {settings?.branches?.map((b: any) => (
                    <tr key={b.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <button
                            className={cn(
                              'flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold',
                              b.id === branchId ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500',
                            )}
                            title={b.id === branchId ? 'Current branch' : 'Switch to this branch'}
                            onClick={() => setBranch(b.id)}
                          >
                            {b.code?.slice(0, 2)}
                          </button>
                          <div>
                            <div className="flex items-center gap-1.5 font-semibold text-ink">
                              {b.name}
                              {b.isHeadOffice ? <Badge tone="violet">HO</Badge> : null}
                              {!b.isActive ? <Badge tone="red">Inactive</Badge> : null}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {[b.city, b.state].filter(Boolean).join(', ') || 'No address'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-2 py-2.5 font-mono text-[11px] text-slate-600">{b.gstin || '—'}</td>
                      <td className="px-2 py-2.5 text-xs">{b.state || '—'}</td>
                      <td className="px-2 py-2.5 text-xs">{b.upiId || '—'}</td>
                      <td className="px-2 py-2.5 font-mono text-xs">{b.invoicePrefix}</td>
                      <td className="px-2 py-2.5 text-xs">{b._count?.users ?? 0}</td>
                      <td className="px-2 py-2.5 text-xs">{b._count?.invoices ?? 0}</td>
                      <td className="px-4 py-2.5 text-right">
                        <button className="btn-ghost p-1.5" title="Edit branch" onClick={() => openBranchEdit(b)}>
                          <Pencil className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="Inter-branch transfers" subtitle="Approval, dispatch and receipt are enforced" icon={Store} />
              <p className="mt-2 text-xs text-slate-600">
                Stock movements between branches are never silent. A transfer is requested, approved by a manager,
                dispatched (source stock deducted) and received (destination stock added) with a full movement trail.
              </p>
            </Card>
            <Card className="p-5">
              <SectionTitle title="Consolidated reporting" subtitle="Head-office view" icon={BadgeCheck} />
              <p className="mt-2 text-xs text-slate-600">
                Owner, super-admin and accountant roles can run reports across all branches from Stock & Reports.
                Branch staff only see their own branch and are blocked server-side, not just in the interface.
              </p>
            </Card>
          </div>
        </div>
      ) : null}

      {/* ------------------------------------ Team ------------------------------- */}
      {tab === 'team' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Team members" value={num(staff.length)} icon={Users} tone="blue" hint="All roles" />
            <Stat label="Active access" value={num(staff.filter((s) => s.isActive).length)} icon={BadgeCheck} tone="green" hint="Can sign in" />
            <Stat
              label="Veterinarians"
              value={num(staff.filter((s) => s.role === 'VETERINARIAN').length)}
              icon={ShieldCheck}
              tone="violet"
              hint="Clinical records restricted"
            />
          </div>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Team & access" subtitle="Roles, branch assignment and account status" icon={Users} />
              <button className="btn-ghost text-xs" onClick={loadTeam}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            {loadingTeam ? (
              <Spinner label="Loading team…" />
            ) : !staff.length ? (
              <EmptyState icon={Users} title="No team members" hint="Add staff and assign roles and branches." action={canManageTeam ? <button className="btn-primary" onClick={openUserCreate}>Add team member</button> : null} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="px-4 py-2.5">Member</th>
                      <th className="px-2 py-2.5">Role</th>
                      <th className="px-2 py-2.5">Branch</th>
                      <th className="px-2 py-2.5">Contact</th>
                      <th className="px-2 py-2.5">Last login</th>
                      <th className="px-2 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {staff.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <Avatar name={u.name} size={30} />
                            <div>
                              <div className="font-semibold text-ink">{u.name}</div>
                              <div className="text-[11px] text-slate-500">{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-2 py-2.5">
                          <Badge tone={u.role === 'VETERINARIAN' ? 'violet' : u.role === 'ORG_OWNER' ? 'blue' : 'slate'}>
                            {ROLE_LABEL[u.role] || prettyStatus(u.role)}
                          </Badge>
                        </td>
                        <td className="px-2 py-2.5 text-xs text-slate-600">{u.branch?.name || 'All branches'}</td>
                        <td className="px-2 py-2.5 text-xs text-slate-600">{u.phone || '—'}</td>
                        <td className="px-2 py-2.5 text-xs text-slate-500">{u.lastLoginAt ? dateTime(u.lastLoginAt) : 'Never'}</td>
                        <td className="px-2 py-2.5">
                          <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            {canManageTeam ? (
                              <>
                                <button className="btn-ghost p-1.5" title="Edit member" onClick={() => openUserEdit(u)}>
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button className="btn-ghost p-1.5" title="Reset password" onClick={() => { setResetUser(u); setResetPassword(''); }}>
                                  <KeyRound className="h-4 w-4" />
                                </button>
                                <button
                                  className={cn('btn-ghost text-xs', u.isActive ? 'text-red-600' : 'text-emerald-600')}
                                  onClick={() => toggleUserActive(u)}
                                  disabled={u.id === user?.id}
                                  title={u.id === user?.id ? 'You cannot disable your own account' : undefined}
                                >
                                  {u.isActive ? 'Disable' : 'Enable'}
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">Read only</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Role permissions" subtitle="Enforced by the API on every request" icon={ShieldCheck} />
            <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2 xl:grid-cols-3">
              {[
                ['Owner / Super admin', 'Everything, including organization settings and all branches.'],
                ['Branch manager', 'Branch operations, discounts above 15%, approvals, staff.'],
                ['Cashier', 'Billing, payments and customer lookup in their branch.'],
                ['Groomer / Boarding', 'Appointments, care logs, photos and consent; billing after completion.'],
                ['Veterinarian', 'Clinical records, prescriptions, certificates and follow-ups.'],
                ['Accountant / Inventory', 'Reports, expenses, purchasing and stock control.'],
              ].map(([role, desc]) => (
                <div key={role} className="rounded-xl border border-slate-200 px-3 py-2">
                  <div className="font-semibold text-ink">{role}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">{desc}</div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}

      {/* ---------------------------------- Reminders ---------------------------- */}
      {tab === 'reminders' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat label="Templates" value={num(templates.length)} icon={MessageCircle} tone="blue" hint="Active and paused" />
            <Stat
              label="Active templates"
              value={num(templates.filter((t) => t.isActive).length)}
              icon={BadgeCheck}
              tone="green"
              hint="Used when composing messages"
            />
            <Stat label="WhatsApp opens" value={num(activity.length)} icon={Phone} tone="violet" hint="Tracked, not delivery-confirmed" />
          </div>

          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <span className="font-semibold">WhatsApp is opened, never auto-sent.</span> The system prepares the message and
                opens a wa.me chat. A reminder is marked “opened”, never “delivered”, until staff confirm a reply. Customers
                who opted out are blocked server-side.
              </div>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
            <Card className="overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3">
                <SectionTitle title="Message templates" subtitle="Placeholders are filled at send time; unknown keys stay visible" icon={MessageCircle} />
              </div>
              <ul className="divide-y divide-slate-100">
                {templates.map((t) => (
                  <li key={t.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-ink">{t.name}</span>
                          <Badge tone={t.isActive ? 'green' : 'slate'}>{t.isActive ? 'Active' : 'Paused'}</Badge>
                          <span className="font-mono text-[10px] text-slate-400">{t.key}</span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{t.body}</p>
                      </div>
                      <button className="btn-ghost p-1.5" onClick={() => openTemplate(t)} title="Edit template">
                        <Pencil className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
                {!templates.length ? <li className="px-4 py-6 text-xs text-slate-500">No templates found.</li> : null}
              </ul>
            </Card>

            <div className="space-y-4">
              <Card className="p-5">
                <SectionTitle title="Placeholders" subtitle="Safe to use in any template" icon={MessageCircle} />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {PLACEHOLDERS.map((p) => (
                    <code key={p} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700">{p}</code>
                  ))}
                </div>
                <p className="mt-3 text-[11px] text-slate-500">
                  {'{Balance}'} uses the live customer credit balance and {'{UPILink}'} embeds the branch UPI ID, so
                  payment requests are never stale.
                </p>
              </Card>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-4 py-3">
                  <SectionTitle title="Recent WhatsApp activity" subtitle="Opened chats and manual outcomes" icon={Phone} />
                </div>
                <ul className="max-h-[420px] divide-y divide-slate-100 overflow-y-auto">
                  {activity.map((a) => (
                    <li key={a.id} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold">{a.customer?.name || 'Customer'}</span>
                        <Badge tone={statusTone(a.status)}>{prettyStatus(a.status)}</Badge>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {a.pet?.name ? `${a.pet.name} · ` : ''}
                        {prettyStatus(a.type)} · {a.sentAt ? dateTime(a.sentAt) : dateFmt(a.dueDate)}
                      </div>
                      {a.message ? <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{a.message}</p> : null}
                    </li>
                  ))}
                  {!activity.length ? <li className="px-4 py-4 text-xs text-slate-500">No WhatsApp activity yet.</li> : null}
                </ul>
              </Card>
            </div>
          </div>
        </div>
      ) : null}

      {/* ------------------------------------ Data ------------------------------- */}
      {tab === 'data' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat
              label="Server"
              value={syncStatus ? 'Online' : 'Offline'}
              icon={syncStatus ? Wifi : WifiOff}
              tone={syncStatus ? 'green' : 'red'}
              hint={apiBase()}
            />
            <Stat label="Pending sync" value={num(syncStatus?.pending)} icon={Server} tone={syncStatus?.pending ? 'amber' : 'green'} hint="Idempotent invoice pushes" />
            <Stat label="Desktop version" value={appVersion || 'Web'} icon={HardDriveDownload} tone="blue" hint={(window as any).petzone?.isDesktop ? 'Electron' : 'Browser'} />
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="Server connection" subtitle="Point this client at the central API" icon={Server} />
              <Field label="API base URL" hint="Example: http://localhost:4000/api or https://erp.yourdomain.in/api">
                <input className="input font-mono text-xs" value={apiInput} onChange={(e) => setApiInput(e.target.value)} />
              </Field>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-primary" onClick={saveApiBase}>
                  <Save className="h-4 w-4" /> Save & reconnect
                </button>
                <button className="btn-secondary" onClick={loadSync}>
                  <RefreshCw className="h-4 w-4" /> Test connection
                </button>
              </div>
              <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                Windows and Android share this one backend. Offline bills are queued locally with a unique client ID and
                pushed exactly once when the connection returns.
              </div>
            </Card>

            <Card className="p-5">
              <SectionTitle title="Backup" subtitle="Core data snapshot in portable JSON" icon={Database} />
              <p className="mt-1 text-xs text-slate-600">
                Downloads organization profile, branches, team, catalogue, customers, pets, recent invoices, reminders and
                templates. Store it off-device; it contains customer contact data.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-primary" onClick={downloadBackup} disabled={backupBusy}>
                  {backupBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download backup
                </button>
              </div>
              <div className="mt-3 rounded-xl border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                <span className="font-semibold text-ink">Database-level backup is authoritative.</span> On the server, copy{' '}
                <code className="rounded bg-slate-100 px-1">apps/server/prisma/petzone.db</code> (SQLite) or take a
                PostgreSQL <code className="rounded bg-slate-100 px-1">pg_dump</code> on a schedule. See
                <code className="mx-1 rounded bg-slate-100 px-1">docs/BACKUP.md</code> for the restore drill.
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <SectionTitle title="Restore policy" subtitle="Financial and medical history is never overwritten in place" icon={ShieldCheck} />
            <div className="mt-3 grid gap-3 text-xs text-slate-600 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-1 font-semibold text-ink">1. Rehearse</div>
                Restore the database copy onto a staging machine, run the smoke suite and compare invoice counts and the
                last document sequence before touching production.
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-1 font-semibold text-ink">2. Freeze & snapshot</div>
                Stop the API, take a fresh snapshot of the live database, and keep it even if the restore succeeds.
              </div>
              <div className="rounded-xl border border-slate-200 p-3">
                <div className="mb-1 font-semibold text-ink">3. Restore & verify</div>
                Replace the database, start the API, then verify the audit log, branch sequences, stock levels and recent
                medical records. Never delete audit rows.
              </div>
            </div>
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Restore is intentionally a controlled operator procedure, not a one-click button, so a live financial or
              medical history cannot be silently overwritten.
            </div>
          </Card>

          <Card className="p-5">
            <SectionTitle title="Offline queue" subtitle="Last synchronization attempts" icon={WifiOff} />
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-3 py-2">When</th>
                    <th className="px-3 py-2">Entity</th>
                    <th className="px-3 py-2">Client ID</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(syncStatus?.logs || []).map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-3 py-2 text-xs text-slate-500">{dateTime(l.createdAt)}</td>
                      <td className="px-3 py-2 text-xs">{l.entity}</td>
                      <td className="px-3 py-2 font-mono text-[10px] text-slate-500">{l.clientId}</td>
                      <td className="px-3 py-2">
                        <Badge tone={l.status === 'synced' ? 'green' : l.status === 'failed' ? 'red' : 'amber'}>
                          {prettyStatus(l.status)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-500">{l.message || '—'}</td>
                    </tr>
                  ))}
                  {!(syncStatus?.logs || []).length ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-xs text-slate-500">
                        No sync attempts recorded. Offline invoices appear here after they are pushed.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ---------------------------------- Audit -------------------------------- */}
      {tab === 'audit' ? (
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Audit trail" subtitle="Every sensitive action is attributed to a user, branch and timestamp" icon={FileClock} />
              <span className="text-xs text-slate-500">{num(audit.total)} entries</span>
            </div>
            {auditLoading ? (
              <Spinner label="Loading audit log…" />
            ) : !audit.rows?.length ? (
              <EmptyState icon={FileClock} title="No audit entries" hint="Sensitive actions such as voids, refunds, stock adjustments and user changes are recorded here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="px-4 py-2">When</th>
                      <th className="px-2 py-2">User</th>
                      <th className="px-2 py-2">Branch</th>
                      <th className="px-2 py-2">Action</th>
                      <th className="px-2 py-2">Entity</th>
                      <th className="px-4 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {audit.rows.map((r: any) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-4 py-2 text-xs text-slate-500">{dateTime(r.createdAt)}</td>
                        <td className="px-2 py-2 text-xs">
                          <div className="font-medium text-ink">{r.user?.name || 'System'}</div>
                          <div className="text-[10px] text-slate-400">{r.user?.role ? prettyStatus(r.user.role) : ''}</div>
                        </td>
                        <td className="px-2 py-2 text-xs text-slate-500">{r.branch?.name || '—'}</td>
                        <td className="px-2 py-2">
                          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">{r.action}</span>
                        </td>
                        <td className="px-2 py-2 text-xs text-slate-600">{r.entity}</td>
                        <td className="max-w-[360px] px-4 py-2">
                          <div className="truncate font-mono text-[10px] text-slate-500" title={r.meta ? JSON.stringify(r.meta) : ''}>
                            {r.meta ? JSON.stringify(r.meta) : '—'}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
              <span className="text-[11px] text-slate-500">
                Page {audit.page || 1} of {Math.max(1, Math.ceil((audit.total || 0) / (audit.take || 50)))}
              </span>
              <div className="flex gap-1.5">
                <button
                  className="btn-secondary text-xs"
                  disabled={(audit.page || 1) <= 1 || auditLoading}
                  onClick={() => loadAudit((audit.page || 1) - 1)}
                >
                  Previous
                </button>
                <button
                  className="btn-secondary text-xs"
                  disabled={(audit.page || 1) >= Math.ceil((audit.total || 0) / (audit.take || 50)) || auditLoading}
                  onClick={() => loadAudit((audit.page || 1) + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* -------------------------------- Branch modal ---------------------------- */}
      <Modal
        open={branchModal.open}
        onClose={() => setBranchModal({ open: false })}
        title={branchModal.editing ? `Edit ${branchModal.editing.name}` : 'New branch'}
        subtitle="GSTIN, invoice prefix and UPI ID are used on this branch's invoices."
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setBranchModal({ open: false })} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveBranch} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {branchModal.editing ? 'Save branch' : 'Create branch'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Branch name" required>
            <input className="input" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Branch code" required hint="Short unique code, e.g. PCK">
            <input
              className="input uppercase"
              value={branchForm.code}
              onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
              disabled={!!branchModal.editing}
              maxLength={8}
            />
          </Field>
          <Field label="GSTIN">
            <input className="input uppercase" value={branchForm.gstin} onChange={(e) => setBranchForm({ ...branchForm, gstin: e.target.value.toUpperCase() })} maxLength={15} />
          </Field>
          <Field label="Invoice prefix">
            <input className="input uppercase" value={branchForm.invoicePrefix} onChange={(e) => setBranchForm({ ...branchForm, invoicePrefix: e.target.value.toUpperCase() })} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input className="input" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} />
          </Field>
          <Field label="City">
            <input className="input" value={branchForm.city} onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })} />
          </Field>
          <Field label="State">
            <select className="input" value={branchForm.state} onChange={(e) => setBranchForm({ ...branchForm, state: e.target.value })}>
              {GST_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Pincode">
            <input className="input" value={branchForm.pincode} onChange={(e) => setBranchForm({ ...branchForm, pincode: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className="input" value={branchForm.phone} onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })} />
          </Field>
          <Field label="UPI ID" hint="Used to build dynamic payment QR codes">
            <input className="input" value={branchForm.upiId} onChange={(e) => setBranchForm({ ...branchForm, upiId: e.target.value })} placeholder="shop@upi" />
          </Field>
          <Field label="Timings">
            <input className="input" value={branchForm.timings} onChange={(e) => setBranchForm({ ...branchForm, timings: e.target.value })} />
          </Field>
          {branchModal.editing ? (
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
                checked={branchForm.isActive !== false}
                onChange={(e) => setBranchForm({ ...branchForm, isActive: e.target.checked })}
              />
              Branch is active and can transact
            </label>
          ) : null}
        </div>
      </Modal>

      {/* --------------------------------- User modal ----------------------------- */}
      <Modal
        open={userModal.open}
        onClose={() => setUserModal({ open: false })}
        title={userModal.editing ? `Edit ${userModal.editing.name}` : 'Add team member'}
        subtitle={userModal.editing ? 'Role and branch changes take effect on the next request.' : 'Share the temporary password securely; staff can sign in immediately.'}
        width="max-w-xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setUserModal({ open: false })} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveUser} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {userModal.editing ? 'Save member' : 'Add member'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" required>
            <input className="input" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Email" required>
            <input className="input" type="email" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} disabled={!!userModal.editing} />
          </Field>
          <Field label="Phone">
            <input className="input" value={userForm.phone} onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })} />
          </Field>
          <Field label="Role" required>
            <select className="input" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
              {ROLES.filter((r) => r !== 'ORG_OWNER' || canManageOrg).map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r] || prettyStatus(r)}</option>
              ))}
            </select>
          </Field>
          <Field label="Branch" className="sm:col-span-2">
            <select className="input" value={userForm.branchId} onChange={(e) => setUserForm({ ...userForm, branchId: e.target.value })}>
              {isOrgWideRole(userForm.role) ? <option value="">All branches</option> : null}
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          {!userModal.editing ? (
            <Field label="Temporary password" required className="sm:col-span-2" hint="At least 8 characters">
              <input className="input" type="text" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
            </Field>
          ) : (
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
                checked={userForm.isActive !== false}
                onChange={(e) => setUserForm({ ...userForm, isActive: e.target.checked })}
                disabled={userModal.editing?.id === user?.id}
              />
              Account is active
            </label>
          )}
        </div>
      </Modal>

      {/* -------------------------------- Reset password --------------------------- */}
      <Modal
        open={!!resetUser}
        onClose={() => { setResetUser(null); setResetPassword(''); }}
        title="Reset password"
        subtitle={resetUser ? `${resetUser.name} · ${resetUser.email}` : ''}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => { setResetUser(null); setResetPassword(''); }} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={savePasswordReset} disabled={busy}>Set password</button>
          </>
        }
      >
        <Field label="New password" required hint="At least 8 characters. Share it securely; it cannot be viewed later.">
          <input className="input" type="text" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} autoFocus />
        </Field>
        <div className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          Every other session for this user keeps working until it expires. Disable the account instead if access was
          compromised.
        </div>
      </Modal>

      {/* -------------------------------- Template modal --------------------------- */}
      <Modal
        open={!!templateModal}
        onClose={() => setTemplateModal(null)}
        title={templateModal ? `Edit ${templateModal.name}` : 'Edit template'}
        subtitle="Placeholders are replaced when WhatsApp is opened; nothing is sent automatically."
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setTemplateModal(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveTemplate} disabled={busy}>Save template</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Template name" required>
            <input className="input" value={templateForm.name} onChange={(e) => setTemplateForm({ ...templateForm, name: e.target.value })} />
          </Field>
          <Field label="Message body" required hint="Use placeholders such as {OwnerName}, {PetName}, {DueDate}, {Balance}, {UPILink}, {ShopName}">
            <textarea
              className="input min-h-[140px] font-mono text-xs"
              value={templateForm.body}
              onChange={(e) => setTemplateForm({ ...templateForm, body: e.target.value })}
            />
          </Field>
          <div className="flex flex-wrap gap-1.5">
            {PLACEHOLDERS.map((p) => (
              <button
                key={p}
                className="rounded-md bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200"
                onClick={() => setTemplateForm({ ...templateForm, body: `${templateForm.body}${p}` })}
              >
                {p}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
              checked={!!templateForm.isActive}
              onChange={(e) => setTemplateForm({ ...templateForm, isActive: e.target.checked })}
            />
            Template is active
          </label>
        </div>
      </Modal>

    </div>
  );
}

function MiniStat({ label, value }: { label: string; value?: number }) {
  return (
    <div className="rounded-xl border border-slate-200 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-ink">{value === undefined ? '—' : value}</div>
    </div>
  );
}
