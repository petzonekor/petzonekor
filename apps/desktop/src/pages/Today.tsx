import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Baby,
  BellRing,
  CalendarDays,
  Cake,
  CheckCircle2,
  Clock,
  CreditCard,
  Dog,
  Gift,
  Loader2,
  Package,
  PawPrint,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Scissors,
  Stethoscope,
  Sunrise,
  Syringe,
  TrendingDown,
  TrendingUp,
  Truck,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt, inr, num, petAge, timeAgo } from '../lib/format';
import {
  Avatar,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  Progress,
  SectionTitle,
  Spinner,
  Stat,
  cn,
  prettyStatus,
  statusTone,
  useToast,
} from '../components/ui';

const greeting = () => {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};

export default function TodayPage() {
  const { user, branches, branchId, isOrgWide, organization } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [outstanding, setOutstanding] = useState<any[]>([]);
  const [reminders, setReminders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [consolidated, setConsolidated] = useState(false);
  const [reminderBusy, setReminderBusy] = useState('');

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const scope = consolidated && isOrgWide ? 'all' : branchId;
        const [dash, outs, rems] = await Promise.all([
          api.get<any>(`/dashboard?branchId=${scope}`),
          api.get<any[]>('/invoices/outstanding').catch(() => []),
          api.get<any[]>(`/reminders?status=pending&branchId=${scope}`).catch(() => []),
        ]);
        setData(dash);
        setOutstanding(outs || []);
        setReminders(rems || []);
      } catch (e: any) {
        toast({ title: 'Could not load Today', description: e?.message, tone: 'error' });
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [branchId, consolidated, isOrgWide, toast],
  );

  useEffect(() => {
    load();
  }, [load]);

  const rev = data?.revenue || {};
  const profit = data?.profit || {};
  const outstandingTotal = data?.outstanding?.amount || 0;

  const quickActions = useMemo(
    () => [
      { label: 'New bill', icon: Receipt, to: '/billing', primary: true },
      { label: 'Add customer', icon: Plus, to: '/customers?new=1' },
      { label: 'Book grooming', icon: Scissors, to: '/services?tab=grooming&new=1' },
      { label: 'Boarding check-in', icon: Dog, to: '/services?tab=boarding' },
      { label: 'Vet queue', icon: Stethoscope, to: '/services?tab=vet' },
      { label: 'Stock alerts', icon: Package, to: '/stock?tab=alerts' },
    ],
    [],
  );

  const sendReminder = async (r: any) => {
    if (r.customer?.optOut || r.customer?.consentWhatsapp === false) {
      toast({ title: 'Customer opted out', description: 'WhatsApp consent is not available for this customer.', tone: 'error' });
      return;
    }
    setReminderBusy(r.id);
    try {
      const res = await api.post<any>(`/reminders/${r.id}/whatsapp`);
      if (res?.url) window.open(res.url, '_blank');
      toast({
        title: 'WhatsApp chat opened',
        description: 'Delivery is not confirmed — mark the reminder done after the customer replies.',
        tone: 'info',
      });
    } catch (e: any) {
      toast({ title: 'Could not open WhatsApp', description: e?.message, tone: 'error' });
    } finally {
      setReminderBusy('');
    }
  };

  const wishBirthday = (b: any) => {
    const phone = (b.customer?.phone || '').replace(/\D/g, '');
    if (!phone) return toast({ title: 'No phone number', tone: 'error' });
    const text = encodeURIComponent(
      `Happy birthday ${b.name}! 🎂 Wishing your furry friend a wonderful day from all of us at ${organization?.name || 'PetZone'}.`,
    );
    window.open(`https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${text}`, '_blank');
  };

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <PageHeader title="Today" subtitle="Loading your daily overview…" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card h-[104px] animate-pulse bg-slate-100/60" />
          ))}
        </div>
        <Spinner label="Gathering appointments, stock and payments…" />
      </div>
    );
  }

  if (!data) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Dashboard unavailable"
        hint="Check that the PetZone server is running, then try again."
        action={
          <button className="btn-primary" onClick={() => load()}>
            <RefreshCw className="h-4 w-4" /> Retry
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-5 pb-16 lg:pb-0">
      <PageHeader
        eyebrow={dateFmt(new Date(), 'long')}
        title={`${greeting()}, ${user?.name?.split(' ')[0] || 'there'}`}
        subtitle={
          consolidated
            ? 'Consolidated view across all branches.'
            : `${branches.find((b) => b.id === branchId)?.name || 'Branch'} · ${user?.role === 'ORG_OWNER' ? 'Owner' : 'Staff'} workspace`
        }
        actions={
          <>
            {isOrgWide ? (
              <button
                className={cn('btn-secondary', consolidated && 'border-brand-300 bg-brand-50 text-brand-700')}
                onClick={() => setConsolidated((v) => !v)}
              >
                <TrendingUp className="h-4 w-4" /> {consolidated ? 'All branches' : 'This branch'}
              </button>
            ) : null}
            <button className="btn-secondary" onClick={() => load(true)} disabled={refreshing}>
              <RefreshCw className={cn('h-4 w-4', refreshing && 'animate-spin')} /> Refresh
            </button>
          </>
        }
      />

      {/* Revenue band */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Revenue today"
          value={inr(rev.total)}
          hint={`${rev.invoiceCount || 0} bills · ${inr(rev.netSales)} taxable`}
          icon={TrendingUp}
          tone="blue"
        />
        <Stat
          label="Collected today"
          value={inr(rev.collected)}
          hint={`Cash ${inr(rev.cash, { decimals: false })} · UPI ${inr(rev.upi, { decimals: false })} · Card ${inr(rev.card, { decimals: false })}`}
          icon={Wallet}
          tone="green"
        />
        <Stat
          label="Outstanding credit"
          value={inr(outstandingTotal)}
          hint={`${data.outstanding?.invoices || 0} unpaid bills · follow up`}
          icon={CreditCard}
          tone={outstandingTotal > 0 ? 'red' : 'green'}
        />
        <Stat
          label="Estimated profit"
          value={inr(profit.estimatedProfit)}
          hint={`Gross ${inr(profit.grossProfit)} · expenses ${inr(data.expenses?.today)}`}
          icon={TrendingDown}
          tone="violet"
        />
      </div>

      {/* Quick actions */}
      <Card className="p-3">
        <div className="flex flex-wrap gap-1.5">
          {quickActions.map((a) => (
            <button
              key={a.label}
              onClick={() => navigate(a.to)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition',
                a.primary
                  ? 'bg-brand-600 text-white hover:bg-brand-700'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              <a.icon className="h-3.5 w-3.5" />
              {a.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Service pulse */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-violet-50 text-violet-600">
                <Scissors className="h-4 w-4" />
              </span>
              Grooming
            </div>
            <button className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => navigate('/services?tab=grooming')}>
              Open calendar
            </button>
          </div>
          <div className="mt-3 flex items-end gap-4">
            <div>
              <div className="text-2xl font-extrabold">{data.grooming?.total || 0}</div>
              <div className="text-[11px] text-slate-500">appointments</div>
            </div>
            <div className="pb-0.5 text-[11px] text-slate-500">
              <div className="flex items-center gap-1">
                <CheckCircle2 className="h-3 w-3 text-emerald-500" /> {data.grooming?.completed || 0} completed
              </div>
              <div className="mt-0.5 flex items-center gap-1">
                <Clock className="h-3 w-3 text-amber-500" /> {data.grooming?.upcoming?.length || 0} upcoming
              </div>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {(data.grooming?.upcoming || []).slice(0, 2).map((a: any) => (
              <div key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[11px]">
                <span className="font-mono font-semibold text-slate-600">{a.startTime}</span>
                <span className="truncate font-semibold">{a.pet?.name}</span>
                <span className="truncate text-slate-500">{a.service?.name}</span>
              </div>
            ))}
            {!data.grooming?.upcoming?.length ? <div className="text-[11px] text-slate-400">No upcoming grooming appointments.</div> : null}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-50 text-amber-600">
                <Dog className="h-4 w-4" />
              </span>
              Boarding
            </div>
            <button className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => navigate('/services?tab=boarding')}>
              Manage kennels
            </button>
          </div>
          <div className="mt-3 flex items-end justify-between">
            <div>
              <div className="text-2xl font-extrabold">{data.boarding?.occupancy || 0}%</div>
              <div className="text-[11px] text-slate-500">
                {data.boarding?.occupied || 0} of {data.boarding?.capacity || 0} spaces
              </div>
            </div>
            <div className="text-right text-[11px] text-slate-500">
              <div>Check-ins {data.boarding?.checkInsToday || 0}</div>
              <div>Check-outs {data.boarding?.checkOutsToday || 0}</div>
            </div>
          </div>
          <div className="mt-2">
            <Progress value={data.boarding?.occupancy || 0} tone={(data.boarding?.occupancy || 0) > 85 ? 'red' : 'green'} />
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-[13px] font-bold">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                <Stethoscope className="h-4 w-4" />
              </span>
              Veterinary
            </div>
            <button className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => navigate('/services?tab=vet')}>
              Open queue
            </button>
          </div>
          <div className="mt-3 flex items-end gap-4">
            <div>
              <div className="text-2xl font-extrabold">{data.vet?.total || 0}</div>
              <div className="text-[11px] text-slate-500">appointments today</div>
            </div>
            <div className="pb-0.5 text-[11px] text-slate-500">
              <div>{data.vet?.waiting || 0} waiting / in consult</div>
              <div>{data.vet?.upcoming?.length || 0} booked later</div>
            </div>
          </div>
          <div className="mt-3 space-y-1.5">
            {(data.appointments?.vet || []).slice(0, 2).map((a: any) => (
              <div key={a.id} className="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-[11px]">
                <span className="font-mono font-semibold text-slate-600">{a.startTime}</span>
                <span className="truncate font-semibold">{a.pet?.name}</span>
                <Badge tone={statusTone(a.status)} className="ml-auto !px-1.5 !py-0.5 !text-[9px]">
                  {prettyStatus(a.status)}
                </Badge>
              </div>
            ))}
            {!data.appointments?.vet?.length ? <div className="text-[11px] text-slate-400">No vet appointments today.</div> : null}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {/* Left: appointments */}
        <div className="space-y-4 xl:col-span-2">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle
                icon={CalendarDays}
                title="Today’s appointments"
                subtitle={`${(data.appointments?.grooming || []).length + (data.appointments?.vet || []).length} scheduled`}
                actions={
                  <button className="btn-secondary !py-1.5" onClick={() => navigate('/services')}>
                    All services <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                }
              />
            </div>
            <div className="divide-y divide-slate-100">
              {[...(data.appointments?.grooming || []), ...(data.appointments?.vet || [])]
                .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''))
                .slice(0, 8)
                .map((a: any) => (
                  <div key={a.id} className="flex items-center gap-3 px-4 py-3">
                    <div className="w-14 shrink-0 text-center">
                      <div className="font-mono text-[13px] font-bold text-slate-700">{a.startTime || '—'}</div>
                      <div className="text-[9px] uppercase text-slate-400">{a.date ? dateFmt(a.date) : 'today'}</div>
                    </div>
                    <Avatar name={a.pet?.name || a.customer?.name} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-bold">{a.pet?.name || 'Pet'}</span>
                        {a.service ? <span className="text-slate-300">·</span> : null}
                        {a.service ? <span className="truncate text-[11px] text-slate-500">{a.service.name}</span> : null}
                        {!a.service ? (
                          <span className="truncate text-[11px] text-slate-500">
                            {a.reason || a.type || 'Consultation'}
                          </span>
                        ) : null}
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {a.customer?.name}
                        {a.groomer?.name ? ` · ${a.groomer.name}` : ''}
                        {a.vet?.name ? ` · Dr ${a.vet.name}` : ''}
                      </div>
                    </div>
                    <Badge tone={statusTone(a.status)}>{prettyStatus(a.status)}</Badge>
                  </div>
                ))}
              {!data.appointments?.grooming?.length && !data.appointments?.vet?.length ? (
                <EmptyState icon={CalendarDays} title="No appointments today" hint="Book grooming or a vet consult from the quick actions above." />
              ) : null}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle icon={Receipt} title="Recent bills" subtitle="Latest sales across the counter" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2">Invoice</th>
                    <th className="px-4 py-2">Customer</th>
                    <th className="px-4 py-2">Amount</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data.recentInvoices || []).map((inv: any) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-[11px] font-semibold text-slate-700">{inv.invoiceNo}</div>
                        <div className="text-[10px] text-slate-400">{dateFmt(inv.date)}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[12px]">{inv.customer?.name || 'Walk-in'}</td>
                      <td className="px-4 py-2.5 font-semibold">{inr(inv.total)}</td>
                      <td className="px-4 py-2.5">
                        <Badge tone={statusTone(inv.status)}>{prettyStatus(inv.status)}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          className="text-[11px] font-semibold text-brand-600 hover:underline"
                          onClick={() => navigate(`/billing?invoice=${inv.id}`)}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!data.recentInvoices?.length ? <EmptyState icon={Receipt} title="No bills yet" hint="The first bill of the day will appear here." /> : null}
            </div>
          </Card>
        </div>

        {/* Right rail */}
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle
                icon={CreditCard}
                title="Payment follow-ups"
                subtitle={`${inr(outstandingTotal)} across ${data.outstanding?.invoices || 0} bills`}
                actions={
                  <button className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => navigate('/billing?tab=unpaid')}>
                    View all
                  </button>
                }
              />
            </div>
            <div className="divide-y divide-slate-100">
              {outstanding.slice(0, 5).map((inv) => (
                <div key={inv.id} className="flex items-center gap-2.5 px-4 py-2.5">
                  <Avatar name={inv.customer?.name || 'Walk-in'} size={30} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold">{inv.customer?.name || 'Walk-in'}</div>
                    <div className="text-[10px] text-slate-500">
                      {inv.invoiceNo} · {timeAgo(inv.date)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[12px] font-bold text-red-600">{inr(inv.balance)}</div>
                    <button
                      className="text-[10px] font-semibold text-brand-600 hover:underline"
                      onClick={() => navigate(`/billing?invoice=${inv.id}&collect=1`)}
                    >
                      Collect
                    </button>
                  </div>
                </div>
              ))}
              {!outstanding.length ? (
                <EmptyState icon={CheckCircle2} title="No pending payments" hint="Every bill is settled." />
              ) : null}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle icon={Syringe} title="Vaccinations due" subtitle="Next 30 days — book reminders" />
            </div>
            <div className="divide-y divide-slate-100">
              {(data.due?.vaccinations || []).slice(0, 5).map((v: any) => (
                <div key={v.id} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600">
                    <Syringe className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold">
                      {v.pet?.name} <span className="font-normal text-slate-500">· {v.vaccine}</span>
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Due {dateFmt(v.nextDue)} · {v.pet?.customer?.name}
                    </div>
                  </div>
                  <Badge tone="amber">{dateFmt(v.nextDue)}</Badge>
                </div>
              ))}
              {!data.due?.vaccinations?.length ? (
                <EmptyState icon={Syringe} title="No vaccinations due" hint="All pets are up to date for the next 30 days." />
              ) : null}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle icon={Cake} title="Pet birthdays" subtitle="This month — send a wish" />
            </div>
            <div className="divide-y divide-slate-100">
              {(data.due?.birthdays || []).slice(0, 4).map((b: any) => (
                <div key={b.id} className="flex items-center gap-2.5 px-4 py-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-50 text-amber-600">
                    <Cake className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[12px] font-semibold">{b.name}</div>
                    <div className="text-[10px] text-slate-500">
                      {new Date(b.dob).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} · {petAge(b.dob)}
                    </div>
                  </div>
                  <button className="btn-secondary !px-2 !py-1 !text-[10px]" onClick={() => wishBirthday(b)}>
                    <Gift className="h-3 w-3" /> Wish
                  </button>
                </div>
              ))}
              {!data.due?.birthdays?.length ? <EmptyState icon={Cake} title="No birthdays this month" /> : null}
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b border-slate-100 p-4">
              <SectionTitle icon={BellRing} title="Reminders" subtitle="WhatsApp is opened — delivery is never auto-marked" />
            </div>
            <div className="divide-y divide-slate-100">
              {reminders.slice(0, 5).map((r) => (
                <div key={r.id} className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-700">{r.customer?.name || 'Customer'}</span>
                    <Badge tone="blue" className="!px-1.5 !py-0 !text-[9px]">
                      {prettyStatus(r.type)}
                    </Badge>
                    <span className="ml-auto text-[10px] text-slate-400">{dateFmt(r.dueDate)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500">{r.message}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button className="text-[10px] font-semibold text-emerald-600 hover:underline" onClick={() => sendReminder(r)} disabled={reminderBusy === r.id}>
                      {reminderBusy === r.id ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : null}
                      Send on WhatsApp
                    </button>
                    <button
                      className="text-[10px] font-semibold text-slate-500 hover:underline"
                      onClick={async () => {
                        await api.post(`/reminders/${r.id}/status`, { status: 'done' });
                        setReminders((prev) => prev.filter((x) => x.id !== r.id));
                      }}
                    >
                      Mark done
                    </button>
                  </div>
                </div>
              ))}
              {!reminders.length ? <EmptyState icon={BellRing} title="No pending reminders" hint="Generate reminders from Settings → Reminder templates." /> : null}
            </div>
          </Card>
        </div>
      </div>

      {/* Alerts row */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <SectionTitle
              icon={Package}
              title="Low stock"
              subtitle={`${data.lowStock?.length || 0} products at or below reorder level`}
              actions={
                <button className="text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => navigate('/stock?tab=alerts')}>
                  Reorder
                </button>
              }
            />
          </div>
          <div className="divide-y divide-slate-100">
            {(data.lowStock || []).map((l: any) => (
              <div key={l.productId} className="flex items-center gap-2 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold">{l.name}</div>
                  <div className="text-[10px] text-slate-500">{l.sku}</div>
                </div>
                <Badge tone={l.qty === 0 ? 'red' : 'amber'}>
                  {l.qty} / {l.minStock}
                </Badge>
              </div>
            ))}
            {!data.lowStock?.length ? <EmptyState icon={CheckCircle2} title="Stock levels healthy" /> : null}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <SectionTitle icon={AlertTriangle} title="Expiring soon" subtitle="Batches within 45 days" />
          </div>
          <div className="divide-y divide-slate-100">
            {(data.expiring || []).map((e: any) => (
              <div key={e.id} className="flex items-center gap-2 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold">{e.product}</div>
                  <div className="text-[10px] text-slate-500">
                    Batch {e.batchNo} · {e.qty} units
                  </div>
                </div>
                <Badge tone={(e.daysLeft ?? 99) <= 15 ? 'red' : 'amber'}>
                  {e.daysLeft}d
                </Badge>
              </div>
            ))}
            {!data.expiring?.length ? <EmptyState icon={CheckCircle2} title="No near-expiry batches" /> : null}
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-slate-100 p-4">
            <SectionTitle icon={Truck} title="Food reorder forecast" subtitle="Based on 30-day sales velocity" />
          </div>
          <div className="divide-y divide-slate-100">
            {(data.reorderPredictions || []).map((p: any) => (
              <div key={p.productId} className="flex items-center gap-2 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold">{p.name}</div>
                  <div className="text-[10px] text-slate-500">
                    {p.qty} in stock · sells {p.avgDaily}/day
                  </div>
                </div>
                <Badge tone={(p.daysCover ?? 99) <= 3 ? 'red' : 'amber'}>{p.daysCover}d cover</Badge>
              </div>
            ))}
            {!data.reorderPredictions?.length ? <EmptyState icon={CheckCircle2} title="No urgent food reorders" /> : null}
          </div>
        </Card>
      </div>

      {data.due?.reminders?.length ? (
        <div className="text-center text-[11px] text-slate-400">
          {data.due.reminders.length} reminder{data.due.reminders.length === 1 ? '' : 's'} due · {num(data.due.dewormingCount)} deworming due ·{' '}
          <button className="font-semibold text-brand-600 hover:underline" onClick={() => navigate('/services?tab=grooming')}>
            plan the day
          </button>
        </div>
      ) : null}
    </div>
  );
}
