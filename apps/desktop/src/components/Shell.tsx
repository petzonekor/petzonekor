import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Building2,
  ChevronDown,
  Cloud,
  CloudOff,
  Dog,
  LayoutDashboard,
  LogOut,
  Package,
  PawPrint,
  Receipt,
  RefreshCw,
  Scissors,
  Settings,
  ShieldCheck,
  Store,
  Users,
  X,
} from 'lucide-react';
import { useAuth, ROLE_LABEL, sectionsForRole, type SectionKey } from '../lib/auth';
import { api } from '../lib/api';
import { getOutbox, isOnline, pendingCount, syncOutbox } from '../lib/offline';
import { cn, Avatar, Badge, prettyStatus } from './ui';
import { inr } from '../lib/format';

const NAV: { key: SectionKey; to: string; label: string; icon: typeof LayoutDashboard; hint: string }[] = [
  { key: 'today', to: '/today', label: 'Today', icon: LayoutDashboard, hint: 'Daily overview' },
  { key: 'billing', to: '/billing', label: 'Quick Bill', icon: Receipt, hint: 'Billing & payments' },
  { key: 'customers', to: '/customers', label: 'Customers & Pets', icon: PawPrint, hint: 'CRM & health' },
  { key: 'services', to: '/services', label: 'Services', icon: Scissors, hint: 'Grooming, boarding, vet' },
  { key: 'stock', to: '/stock', label: 'Stock & Reports', icon: Package, hint: 'Inventory & accounts' },
];

export default function Shell({ children }: { children: React.ReactNode }) {
  const { user, organization, branches, branchId, setBranch, signOut, isOrgWide } = useAuth();
  const allowedSections = useMemo(() => sectionsForRole(user?.role), [user?.role]);
  const visibleNav = useMemo(() => NAV.filter((item) => allowedSections.includes(item.key)), [allowedSections]);
  const landing = visibleNav[0]?.to || '/customers';
  const canOpen = (to: string) => allowedSections.includes(to.replace(/^\//, '') as SectionKey);
  const navigate = useNavigate();
  const location = useLocation();
  const [branchOpen, setBranchOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [online, setOnline] = useState(isOnline());
  const [pending, setPending] = useState(pendingCount());
  const [syncing, setSyncing] = useState(false);
  const [alerts, setAlerts] = useState<any>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      setOnline(isOnline());
      setPending(pendingCount());
    };
    const goOnline = async () => {
      update();
      const result = await syncOutbox();
      setPending(pendingCount());
      if (result.synced) window.dispatchEvent(new Event('petzone:synced'));
    };
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', update);
    window.addEventListener('petzone:outbox', update);
    window.addEventListener('petzone:synced', update);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', update);
      window.removeEventListener('petzone:outbox', update);
      window.removeEventListener('petzone:synced', update);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .get<any>(`/dashboard?branchId=${encodeURIComponent(branchId)}`)
      .then((d) => !cancelled && setAlerts(d))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [branchId, location.pathname]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setBranchOpen(false);
        setUserOpen(false);
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const alertItems = useMemo(() => {
    if (!alerts) return [];
    const rows: { key: string; title: string; detail: string; tone: 'red' | 'amber' | 'blue'; to: string }[] = [];
    if (alerts.outstanding?.amount > 0 && canOpen('/billing'))
      rows.push({
        key: 'outstanding',
        title: `${alerts.outstanding.invoices} unpaid bill${alerts.outstanding.invoices === 1 ? '' : 's'}`,
        detail: `${inr(alerts.outstanding.amount)} outstanding — follow up today`,
        tone: 'red',
        to: '/billing',
      });
    for (const l of (canOpen('/stock') ? alerts.lowStock || [] : []).slice(0, 3))
      rows.push({
        key: `low-${l.productId}`,
        title: `Low stock: ${l.name}`,
        detail: `${l.qty} left · reorder level ${l.minStock}`,
        tone: 'amber',
        to: '/stock',
      });
    for (const v of (canOpen('/services') ? alerts.due?.vaccinations || [] : []).slice(0, 3))
      rows.push({
        key: `vacc-${v.id}`,
        title: `Vaccination due: ${v.pet?.name}`,
        detail: `${v.vaccine} · ${new Date(v.nextDue).toLocaleDateString('en-IN')}`,
        tone: 'blue',
        to: '/services',
      });
    for (const r of (canOpen('/today') ? alerts.due?.reminders || [] : []).slice(0, 2))
      rows.push({
        key: `rem-${r.id}`,
        title: prettyStatus(r.type),
        detail: r.message?.slice(0, 80) || 'Reminder due',
        tone: 'blue',
        to: '/today',
      });
    return rows;
  }, [alerts, allowedSections]);

  const syncNow = async () => {
    setSyncing(true);
    await syncOutbox();
    setPending(pendingCount());
    setSyncing(false);
  };

  return (
    <div className="flex h-full min-h-screen bg-canvas">
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-slate-200/80 bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 px-5">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-600 text-white shadow-sm">
            <Dog className="h-5 w-5" />
          </span>
          <div className="leading-tight">
            <div className="text-[15px] font-extrabold tracking-tight text-ink">PetZone</div>
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Pet business ERP</div>
          </div>
        </div>

        <nav className="mt-3 flex-1 space-y-1 px-3">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                  isActive
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-ink',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <item.icon className={cn('h-[18px] w-[18px]', isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-600')} />
                  <span className="flex-1">{item.label}</span>
                  {item.to === '/billing' && pending > 0 ? (
                    <span className="rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-amber-950">{pending}</span>
                  ) : null}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="px-3 pb-3">
          <button
            onClick={() => setProfileOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 px-2.5 py-2 text-left hover:bg-slate-50"
          >
            <Avatar name={user?.name} size={34} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold text-ink">{user?.name}</div>
              <div className="truncate text-[10.5px] font-medium text-slate-500">{ROLE_LABEL[user?.role || ''] || user?.role}</div>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-h-screen flex-1 flex-col lg:pl-[232px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">
              <Dog className="h-4 w-4" />
            </span>
            <span className="text-sm font-extrabold">PetZone</span>
          </div>

          <div ref={menuRef} className="relative">
            <button
              onClick={() => {
                setBranchOpen((v) => !v);
                setUserOpen(false);
                setBellOpen(false);
              }}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              disabled={branches.length <= 1}
            >
              <Building2 className="h-4 w-4 text-slate-400" />
              <span className="max-w-[150px] truncate">{branches.find((b) => b.id === branchId)?.name || 'Select branch'}</span>
              {branches.length > 1 ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : null}
            </button>
            {branchOpen ? (
              <div className="absolute left-0 top-11 z-40 w-72 overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop">
                <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">Working branch</div>
                {branches.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => {
                      setBranch(b.id);
                      setBranchOpen(false);
                      window.dispatchEvent(new Event('petzone:branch'));
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-50',
                      b.id === branchId && 'bg-brand-50/60',
                    )}
                  >
                    <Store className={cn('h-4 w-4', b.id === branchId ? 'text-brand-600' : 'text-slate-400')} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-ink">{b.name}</div>
                      <div className="truncate text-[11px] text-slate-500">
                        {b.code} · {b.city || b.state || '—'}
                        {b.isHeadOffice ? ' · Head office' : ''}
                      </div>
                    </div>
                    {b.id === branchId ? <span className="h-2 w-2 rounded-full bg-brand-500" /> : null}
                  </button>
                ))}
                {isOrgWide ? (
                  <div className="mt-1 border-t border-slate-100 px-2 py-1.5 text-[10px] leading-relaxed text-slate-400">
                    Consolidated all-branch reporting is available inside Stock &amp; Reports.
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={syncNow}
              title={pending ? `${pending} bill(s) waiting to sync` : online ? 'Connected to central server' : 'Working offline'}
              className={cn(
                'hidden items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold sm:flex',
                !online
                  ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200'
                  : pending
                    ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200'
                    : 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200',
              )}
            >
              {syncing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : online ? (
                <Cloud className="h-3.5 w-3.5" />
              ) : (
                <CloudOff className="h-3.5 w-3.5" />
              )}
              {!online ? 'Offline' : pending ? `${pending} to sync` : 'Synced'}
            </button>

            {canOpen('/billing') ? (
              <button className="btn-primary hidden sm:inline-flex" onClick={() => navigate('/billing')}>
                <Receipt className="h-4 w-4" /> New bill
              </button>
            ) : null}

            {canOpen('/today') ? (
            <div className="relative">
              <button
                onClick={() => {
                  setBellOpen((v) => !v);
                  setBranchOpen(false);
                  setUserOpen(false);
                }}
                className="relative grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Notifications"
              >
                <Bell className="h-[18px] w-[18px]" />
                {alertItems.length ? (
                  <span className="absolute right-1 top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                    {alertItems.length}
                  </span>
                ) : null}
              </button>
              {bellOpen ? (
                <div className="absolute right-0 top-11 z-40 w-96 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <div className="text-sm font-bold">Needs attention</div>
                    <button className="text-slate-400 hover:text-slate-600" onClick={() => setBellOpen(false)}>
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="max-h-[380px] overflow-y-auto p-1.5">
                    {alertItems.length === 0 ? (
                      <div className="px-3 py-8 text-center text-sm text-slate-500">All clear. Nothing needs attention.</div>
                    ) : (
                      alertItems.map((a) => (
                        <button
                          key={a.key}
                          onClick={() => {
                            setBellOpen(false);
                            navigate(a.to);
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2.5 text-left hover:bg-slate-50"
                        >
                          <span
                            className={cn(
                              'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                              a.tone === 'red' ? 'bg-red-500' : a.tone === 'amber' ? 'bg-amber-500' : 'bg-brand-500',
                            )}
                          />
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-ink">{a.title}</div>
                            <div className="mt-0.5 text-[11px] leading-snug text-slate-500">{a.detail}</div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                  <button
                    onClick={() => {
                      setBellOpen(false);
                      navigate('/today');
                    }}
                    className="block w-full border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-center text-xs font-semibold text-brand-600 hover:bg-slate-50"
                  >
                    Open Today dashboard
                  </button>
                </div>
              ) : null}
            </div>
            ) : null}

            {canOpen('/settings') ? (
              <button
                onClick={() => navigate('/settings')}
                className={cn(
                  'grid h-9 w-9 place-items-center rounded-xl text-slate-500 hover:bg-slate-100',
                  location.pathname === '/settings' && 'bg-slate-100 text-ink',
                )}
                aria-label="Settings"
              >
                <Settings className="h-[18px] w-[18px]" />
              </button>
            ) : null}
          </div>
        </header>

        <main className="flex-1 px-4 py-5 sm:px-6 lg:px-8">{children}</main>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 px-6 py-3 text-[11px] text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5" /> PetZone ERP · GST-compliant billing · records are audited
          </span>
          <span>
            {organization?.name} · FY {organization?.fiscalYear || '—'}
          </span>
        </footer>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white px-1 py-1.5 lg:hidden">
        {visibleNav.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({ isActive }) =>
              cn('flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-semibold', isActive ? 'text-brand-600' : 'text-slate-400')
            }
          >
            <item.icon className="h-[18px] w-[18px]" />
            {item.label.split(' ')[0]}
          </NavLink>
        ))}
      </nav>

      {/* Profile modal */}
      {profileOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setProfileOpen(false)} />
          <div className="relative w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-pop">
            <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-3">
                <Avatar name={user?.name} size={44} />
                <div>
                  <div className="text-base font-bold text-ink">{user?.name}</div>
                  <div className="text-xs text-slate-500">{user?.email}</div>
                </div>
              </div>
              <button className="btn-ghost p-1" onClick={() => setProfileOpen(false)}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Role</span>
                <Badge tone="blue">{ROLE_LABEL[user?.role || ''] || user?.role}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Organization</span>
                <span className="font-semibold">{organization?.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">GSTIN</span>
                <span className="font-mono text-xs">{organization?.gstin || 'Not set'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Working branch</span>
                <span className="font-semibold">{branches.find((b) => b.id === branchId)?.name}</span>
              </div>
            </div>
            <div className="flex gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
              {canOpen('/settings') ? (
                <button
                  className="btn-secondary flex-1"
                  onClick={() => {
                    setProfileOpen(false);
                    navigate('/settings');
                  }}
                >
                  <Settings className="h-4 w-4" /> Settings
                </button>
              ) : null}
              <button className="btn-secondary flex-1 text-red-600" onClick={signOut}>
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
