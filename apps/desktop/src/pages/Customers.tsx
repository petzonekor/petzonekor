import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Cake,
  CalendarDays,
  Cat,
  ChevronRight,
  ClipboardList,
  Dog,
  FileText,
  Gift,
  HeartPulse,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  PawPrint,
  Pencil,
  Phone,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  Syringe,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { dateFmt, inr, num, petAge } from '../lib/format';
import InvoiceView, { InvoiceFormat } from '../components/InvoiceView';
import {
  Avatar,
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  Progress,
  SectionTitle,
  Spinner,
  Stat,
  Tabs,
  cn,
  prettyStatus,
  statusTone,
  useToast,
} from '../components/ui';

const SPECIES = ['Dog', 'Cat', 'Bird', 'Rabbit', 'Hamster', 'Guinea Pig', 'Fish', 'Turtle', 'Other'];
const MEMBERSHIPS = ['NONE', 'SILVER', 'GOLD', 'PLATINUM'];
const GENDERS = ['Male', 'Female', 'Unknown'];
const TEMPERAMENTS = ['Friendly', 'Playful', 'Calm', 'Shy', 'Anxious', 'Aggressive', 'Independent'];

const blankOwner = {
  name: '',
  phone: '',
  whatsapp: '',
  email: '',
  address: '',
  area: '',
  state: '',
  gstin: '',
  birthday: '',
  notes: '',
  membership: 'NONE',
  membershipExpiry: '',
  consentWhatsapp: true,
};

const blankPet = {
  name: '',
  customerId: '',
  species: 'Dog',
  breed: '',
  gender: 'Unknown',
  dob: '',
  weightKg: '',
  temperament: '',
  allergies: '',
  medicalNotes: '',
  microchip: '',
  photoUrl: '',
  emergencyContact: '',
  emergencyPhone: '',
  vetName: '',
  vetPhone: '',
};

const memberTone = (m?: string) =>
  m === 'PLATINUM' ? 'violet' : m === 'GOLD' ? 'amber' : m === 'SILVER' ? 'slate' : 'slate';

export default function CustomersPage() {
  const { user, can } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState<string>('');
  const [detail, setDetail] = useState<any>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [ownerModal, setOwnerModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [ownerForm, setOwnerForm] = useState<any>(blankOwner);
  const [petModal, setPetModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [petForm, setPetForm] = useState<any>(blankPet);
  const [passport, setPassport] = useState<any>(null);
  const [passportTab, setPassportTab] = useState<'overview' | 'health' | 'clinical' | 'timeline'>('overview');
  const [passportLoading, setPassportLoading] = useState(false);
  const [vaccForm, setVaccForm] = useState<any>({ vaccine: '', date: new Date().toISOString().slice(0, 10), nextDue: '', batchNo: '', vetName: '', certificateNo: '', notes: '' });
  const [dewormForm, setDewormForm] = useState<any>({ product: '', date: new Date().toISOString().slice(0, 10), nextDue: '', notes: '' });
  const [loyaltyModal, setLoyaltyModal] = useState(false);
  const [loyaltyForm, setLoyaltyForm] = useState<any>({ points: 100, type: 'adjust_credit', notes: '' });
  const [invoiceModal, setInvoiceModal] = useState<any>(null);
  const [invoiceFormat, setInvoiceFormat] = useState<InvoiceFormat>('a4');
  const [busy, setBusy] = useState(false);
  const [deleteOwner, setDeleteOwner] = useState<any>(null);
  const searchTimer = useRef<any>(null);

  const loadList = useCallback(
    async (term = search) => {
      setLoadingList(true);
      try {
        const data = await api.get<any>(`/customers?search=${encodeURIComponent(term)}`);
        setRows(data.rows || []);
        setTotal(data.total || 0);
        if (!selectedId && data.rows?.length) setSelectedId((prev) => prev || data.rows[0].id);
      } catch (e: any) {
        toast({ title: 'Could not load customers', description: e?.message, tone: 'error' });
      } finally {
        setLoadingList(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [search, selectedId, toast],
  );

  useEffect(() => {
    loadList(search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    if (params.get('new') === '1') {
      openOwnerCreate();
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDetail = useCallback(
    async (id: string, silent = false) => {
      if (!id) return;
      if (!silent) setLoadingDetail(true);
      try {
        const data = await api.get<any>(`/customers/${id}`);
        setDetail(data);
      } catch (e: any) {
        toast({ title: 'Could not load profile', description: e?.message, tone: 'error' });
      } finally {
        setLoadingDetail(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const select = (row: any) => {
    setSelectedId(row.id);
    setDetail(null);
  };

  function openOwnerCreate() {
    setOwnerForm({ ...blankOwner });
    setOwnerModal({ open: true });
  }

  function openOwnerEdit() {
    if (!detail) return;
    setOwnerForm({
      ...blankOwner,
      ...detail,
      birthday: detail.birthday ? String(detail.birthday).slice(0, 10) : '',
      membershipExpiry: detail.membershipExpiry ? String(detail.membershipExpiry).slice(0, 10) : '',
    });
    setOwnerModal({ open: true, editing: detail });
  }

  const saveOwner = async () => {
    if (!ownerForm.name.trim()) return toast({ title: 'Owner name is required', tone: 'error' });
    if (String(ownerForm.phone).replace(/\D/g, '').length < 10)
      return toast({ title: 'Enter a valid 10-digit phone', tone: 'error' });
    setBusy(true);
    try {
      const body: any = { ...ownerForm };
      if (!body.birthday) body.birthday = null;
      if (!body.membershipExpiry) body.membershipExpiry = null;
      if (ownerModal.editing) {
        const updated = await api.patch<any>(`/customers/${ownerModal.editing.id}`, body);
        toast({ title: 'Owner updated', description: updated.name });
        await loadDetail(ownerModal.editing.id, true);
      } else {
        const created = await api.post<any>('/customers', body);
        toast({ title: 'Owner added', description: `${created.name} · ${created.phone}` });
        setSelectedId(created.id);
        await loadList(search);
      }
      setOwnerModal({ open: false });
    } catch (e: any) {
      toast({ title: 'Could not save owner', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  function openPetCreate() {
    setPetForm({ ...blankPet, customerId: detail?.id || '' });
    setPetModal({ open: true });
  }

  function openPetEdit(pet: any) {
    setPetForm({
      ...blankPet,
      ...pet,
      customerId: pet.customerId || detail?.id || '',
      dob: pet.dob ? String(pet.dob).slice(0, 10) : '',
      weightKg: pet.weightKg ?? '',
    });
    setPetModal({ open: true, editing: pet });
  }

  const savePet = async () => {
    if (!petForm.name.trim()) return toast({ title: 'Pet name is required', tone: 'error' });
    if (!petForm.customerId) return toast({ title: 'Choose an owner for this pet', tone: 'error' });
    setBusy(true);
    try {
      if (petModal.editing) {
        await api.patch(`/pets/${petModal.editing.id}`, petForm);
        toast({ title: 'Pet updated', description: petForm.name });
      } else {
        await api.post('/pets', petForm);
        toast({ title: 'Pet added', description: petForm.name });
      }
      setPetModal({ open: false });
      await loadDetail(petForm.customerId, true);
      await loadList(search);
      if (passport) await openPassport(passport.id, passportTab);
    } catch (e: any) {
      toast({ title: 'Could not save pet', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openPassport = async (petId: string, tab?: typeof passportTab) => {
    setPassportLoading(true);
    if (tab) setPassportTab(tab);
    try {
      const data = await api.get<any>(`/pets/${petId}`);
      setPassport(data);
      if (!tab) setPassportTab('overview');
    } catch (e: any) {
      toast({ title: 'Could not open health passport', description: e?.message, tone: 'error' });
    } finally {
      setPassportLoading(false);
    }
  };

  const addVaccination = async () => {
    if (!passport) return;
    if (!vaccForm.vaccine.trim() || !vaccForm.date)
      return toast({ title: 'Vaccine name and date are required', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/pets/${passport.id}/vaccinations`, vaccForm);
      toast({ title: 'Vaccination recorded', description: vaccForm.nextDue ? 'Booster reminder scheduled' : undefined });
      setVaccForm({ vaccine: '', date: new Date().toISOString().slice(0, 10), nextDue: '', batchNo: '', vetName: '', certificateNo: '', notes: '' });
      await openPassport(passport.id, 'health');
    } catch (e: any) {
      toast({ title: 'Could not record vaccination', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const addDeworming = async () => {
    if (!passport) return;
    if (!dewormForm.product.trim()) return toast({ title: 'Deworming product is required', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/pets/${passport.id}/dewormings`, dewormForm);
      toast({ title: 'Deworming recorded' });
      setDewormForm({ product: '', date: new Date().toISOString().slice(0, 10), nextDue: '', notes: '' });
      await openPassport(passport.id, 'health');
    } catch (e: any) {
      toast({ title: 'Could not record deworming', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const adjustLoyalty = async () => {
    if (!detail) return;
    if (!Number(loyaltyForm.points)) return toast({ title: 'Enter non-zero points', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/customers/${detail.id}/loyalty`, {
        points: Number(loyaltyForm.points),
        type: loyaltyForm.type,
        notes: loyaltyForm.notes,
      });
      toast({ title: 'Loyalty points updated' });
      setLoyaltyModal(false);
      await loadDetail(detail.id, true);
    } catch (e: any) {
      toast({ title: 'Could not adjust points', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openInvoice = async (invoiceId: string) => {
    try {
      const inv = await api.get<any>(`/invoices/${invoiceId}`);
      setInvoiceModal(inv);
      setInvoiceFormat('a4');
    } catch (e: any) {
      toast({ title: 'Could not load invoice', description: e?.message, tone: 'error' });
    }
  };

  const whatsappOwner = () => {
    if (!detail) return;
    if (detail.optOut || detail.consentWhatsapp === false) {
      toast({ title: 'Customer opted out', description: 'WhatsApp consent is not available.', tone: 'error' });
      return;
    }
    let phone = String(detail.whatsapp || detail.phone || '').replace(/\D/g, '');
    if (phone.length === 10) phone = `91${phone}`;
    const text = `Hi ${detail.name}, greetings from PetZone. How can we help you and ${detail.pets?.[0]?.name || 'your pet'} today?`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const pets = detail?.pets || [];
  const stats = detail?.stats || {};
  const activePets = pets.filter((p: any) => p.isActive !== false);

  const membershipProgress = useMemo(() => {
    if (!detail) return 0;
    const next = detail.membership === 'PLATINUM' ? 100 : detail.membership === 'GOLD' ? 66 : detail.membership === 'SILVER' ? 33 : 5;
    return next;
  }, [detail]);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="CRM"
        title="Customers & Pets"
        subtitle="Owners, pets, health passports and the full relationship timeline."
        actions={
          <>
            <button className="btn-secondary" onClick={() => loadList(search)}>
              <Search className="h-4 w-4" /> Refresh
            </button>
            <button className="btn-primary" onClick={openOwnerCreate}>
              <Plus className="h-4 w-4" /> New owner
            </button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
        <Card className="flex max-h-[calc(100vh-13rem)] min-h-[420px] flex-col overflow-hidden">
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                className="input pl-9"
                placeholder="Search owner, phone or pet…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <div className="mt-2 flex items-center justify-between px-1 text-[11px] font-medium text-slate-500">
              <span>{total} owners</span>
              <span>{rows.length} shown</span>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loadingList ? (
              <Spinner label="Loading owners…" />
            ) : rows.length === 0 ? (
              <EmptyState icon={Users} title="No owners found" hint="Try a different search or add a new owner." />
            ) : (
              <ul className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <li key={row.id}>
                    <button
                      onClick={() => select(row)}
                      className={cn(
                        'flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-slate-50',
                        selectedId === row.id && 'bg-brand-50/60 hover:bg-brand-50/70',
                      )}
                    >
                      <Avatar name={row.name} size={38} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-ink">{row.name}</span>
                          {row.membership !== 'NONE' ? (
                            <Badge tone={memberTone(row.membership) as any} className="px-1.5 py-0.5 text-[9px]">
                              {row.membership}
                            </Badge>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                          <span>{row.phone}</span>
                          <span>·</span>
                          <span>
                            {row.pets?.length || 0} pet{row.pets?.length === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">
                          {row.pets?.map((p: any) => p.name).join(', ') || 'No pets yet'}
                        </div>
                      </div>
                      <ChevronRight className={cn('h-4 w-4 shrink-0', selectedId === row.id ? 'text-brand-500' : 'text-slate-300')} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="min-w-0 space-y-4">
          {loadingDetail && !detail ? (
            <Card className="grid min-h-[420px] place-items-center">
              <Spinner label="Loading profile…" />
            </Card>
          ) : !detail ? (
            <Card>
              <EmptyState icon={PawPrint} title="Select a customer" hint="Choose an owner to see pets, billing history and loyalty." />
            </Card>
          ) : (
            <>
              <Card className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-brand-50/70 via-white to-white p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <Avatar name={detail.name} size={54} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-xl font-extrabold tracking-tight text-ink">{detail.name}</h2>
                        <Badge tone={memberTone(detail.membership) as any}>{prettyStatus(detail.membership || 'NONE')}</Badge>
                        {detail.optOut || detail.consentWhatsapp === false ? (
                          <Badge tone="red">
                            <AlertTriangle className="h-3 w-3" /> WhatsApp opt-out
                          </Badge>
                        ) : (
                          <Badge tone="green">
                            <MessageCircle className="h-3 w-3" /> WhatsApp OK
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" /> {detail.phone}
                        </span>
                        {detail.email ? (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3.5 w-3.5" /> {detail.email}
                          </span>
                        ) : null}
                        {detail.area || detail.address ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" /> {[detail.area, detail.address].filter(Boolean).join(', ')}
                          </span>
                        ) : null}
                        {detail.birthday ? (
                          <span className="inline-flex items-center gap-1">
                            <Cake className="h-3.5 w-3.5" /> {dateFmt(detail.birthday, 'long')}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className="btn-secondary" onClick={() => navigate('/billing')}>
                      <Receipt className="h-4 w-4" /> New bill
                    </button>
                    <button className="btn-secondary" onClick={whatsappOwner}>
                      <MessageCircle className="h-4 w-4" /> WhatsApp
                    </button>
                    <button className="btn-secondary" onClick={openOwnerEdit}>
                      <Pencil className="h-4 w-4" /> Edit
                    </button>
                    <button className="btn-primary" onClick={openPetCreate}>
                      <Plus className="h-4 w-4" /> Add pet
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
                  <Stat label="Lifetime value" value={inr(stats.lifetimeValue)} icon={Wallet} tone="green" hint={`${stats.invoices || 0} invoices`} />
                  <Stat label="Outstanding" value={inr(stats.outstanding)} icon={FileText} tone={stats.outstanding > 0 ? 'red' : 'slate'} />
                  <Stat label="Loyalty points" value={num(detail.loyaltyPoints)} icon={Star} tone="amber" hint={`${prettyStatus(detail.membership)} member`} />
                  <Stat label="Pets" value={activePets.length} icon={PawPrint} tone="violet" hint={`${pets.length} total`} />
                </div>
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-3">
                  <div className="min-w-[180px] flex-1">
                    <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-slate-500">
                      <span>Membership tier</span>
                      <span>
                        {prettyStatus(detail.membership)}
                        {detail.membershipExpiry ? ` · expires ${dateFmt(detail.membershipExpiry)}` : ''}
                      </span>
                    </div>
                    <Progress value={membershipProgress} tone={detail.membership === 'PLATINUM' ? 'violet' : detail.membership === 'GOLD' ? 'amber' : 'blue'} />
                  </div>
                  <button className="btn-ghost text-xs" onClick={() => setLoyaltyModal(true)}>
                    <Sparkles className="h-3.5 w-3.5" /> Adjust points
                  </button>
                  {detail.notes ? (
                    <div className="w-full rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-200">
                      <span className="font-semibold">Note:</span> {detail.notes}
                    </div>
                  ) : null}
                </div>
              </Card>

              <div className="grid gap-4 xl:grid-cols-2">
                <Card className="overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Pets" subtitle="Health passports and service history" icon={PawPrint} />
                    <button className="btn-ghost text-xs" onClick={openPetCreate}>
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                  {pets.length === 0 ? (
                    <EmptyState icon={Dog} title="No pets yet" hint="Add the first pet to start grooming, boarding and clinical records." action={<button className="btn-primary" onClick={openPetCreate}>Add pet</button>} />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {pets.map((pet: any) => (
                        <li key={pet.id}>
                          <button onClick={() => openPassport(pet.id)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600">
                              {pet.species === 'Cat' ? <Cat className="h-5 w-5" /> : <Dog className="h-5 w-5" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-ink">{pet.name}</span>
                                {pet.isActive === false ? <Badge tone="slate">Inactive</Badge> : null}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {[pet.species, pet.breed, pet.gender].filter(Boolean).join(' · ')} · {petAge(pet.dob)}
                              </div>
                              {pet.allergies ? (
                                <div className="mt-0.5 text-[11px] font-medium text-red-600">Allergies: {pet.allergies}</div>
                              ) : null}
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] text-slate-500">{pet.weightKg ? `${pet.weightKg} kg` : 'Weight not set'}</div>
                              <span className="mt-1 inline-flex text-[11px] font-semibold text-brand-600">Passport →</span>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Recent invoices" subtitle="Bills, balances and quick reprint" icon={Receipt} />
                  </div>
                  {!(detail.invoices || []).length ? (
                    <EmptyState icon={Receipt} title="No invoices yet" hint="Create a Quick Bill for this owner." />
                  ) : (
                    <div className="max-h-[330px] overflow-y-auto">
                      <table className="w-full text-sm">
                        <thead className="table-head sticky top-0">
                          <tr>
                            <th className="px-4 py-2">Invoice</th>
                            <th className="px-2 py-2">Date</th>
                            <th className="px-2 py-2 text-right">Total</th>
                            <th className="px-2 py-2 text-right">Balance</th>
                            <th className="px-4 py-2 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {detail.invoices.map((inv: any) => (
                            <tr key={inv.id} className="cursor-pointer hover:bg-slate-50" onClick={() => openInvoice(inv.id)}>
                              <td className="px-4 py-2.5 font-semibold text-brand-700">{inv.invoiceNo}</td>
                              <td className="px-2 py-2.5 text-xs text-slate-500">{dateFmt(inv.date)}</td>
                              <td className="px-2 py-2.5 text-right">{inr(inv.total)}</td>
                              <td className={cn('px-2 py-2.5 text-right', inv.balance > 0 ? 'font-semibold text-red-600' : 'text-slate-400')}>{inr(inv.balance)}</td>
                              <td className="px-4 py-2.5 text-right">
                                <Badge tone={statusTone(inv.status)}>{prettyStatus(inv.status)}</Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Prepaid packages" subtitle="Grooming sessions and validity" icon={Gift} />
                  </div>
                  {!(detail.packageBuys || []).length ? (
                    <EmptyState icon={Gift} title="No packages" hint="Sell a grooming package from Services." />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {detail.packageBuys.map((buy: any) => (
                        <li key={buy.id} className="px-4 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{buy.package?.name}</div>
                              <div className="text-[11px] text-slate-500">
                                Bought {dateFmt(buy.purchasedAt)} · expires {dateFmt(buy.expiresAt)}
                              </div>
                            </div>
                            <Badge tone={statusTone(buy.status)}>{prettyStatus(buy.status)}</Badge>
                          </div>
                          <div className="mt-2 flex items-center gap-3">
                            <Progress value={(buy.sessionsUsed / Math.max(1, buy.sessionsTotal)) * 100} tone={buy.status === 'active' ? 'green' : 'slate'} />
                            <span className="shrink-0 text-[11px] font-semibold text-slate-600">
                              {buy.sessionsTotal - buy.sessionsUsed}/{buy.sessionsTotal} left
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Loyalty ledger" subtitle="Points earned and redeemed" icon={Star} />
                  </div>
                  {!(detail.loyalty || []).length ? (
                    <EmptyState icon={Star} title="No loyalty activity" hint="Points are earned on paid invoices." />
                  ) : (
                    <ul className="max-h-[260px] divide-y divide-slate-100 overflow-y-auto">
                      {detail.loyalty.map((l: any) => (
                        <li key={l.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                          <div>
                            <div className="font-medium">{prettyStatus(l.type)}</div>
                            <div className="text-[11px] text-slate-500">
                              {dateFmt(l.createdAt)}
                              {l.notes ? ` · ${l.notes}` : ''}
                            </div>
                          </div>
                          <span className={cn('font-bold', l.points >= 0 ? 'text-emerald-600' : 'text-red-600')}>
                            {l.points >= 0 ? '+' : ''}
                            {l.points}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Owner modal */}
      <Modal
        open={ownerModal.open}
        onClose={() => setOwnerModal({ open: false })}
        title={ownerModal.editing ? 'Edit owner' : 'New owner'}
        subtitle="Phone is the unique customer key in this organization."
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setOwnerModal({ open: false })} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveOwner} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {ownerModal.editing ? 'Save changes' : 'Create owner'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner name" required>
            <input className="input" value={ownerForm.name} onChange={(e) => setOwnerForm({ ...ownerForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Phone" required hint="10-digit mobile number">
            <input className="input" value={ownerForm.phone} onChange={(e) => setOwnerForm({ ...ownerForm, phone: e.target.value })} />
          </Field>
          <Field label="WhatsApp number">
            <input className="input" value={ownerForm.whatsapp} onChange={(e) => setOwnerForm({ ...ownerForm, whatsapp: e.target.value })} placeholder="Same as phone if blank" />
          </Field>
          <Field label="Email">
            <input className="input" type="email" value={ownerForm.email} onChange={(e) => setOwnerForm({ ...ownerForm, email: e.target.value })} />
          </Field>
          <Field label="Area / locality">
            <input className="input" value={ownerForm.area} onChange={(e) => setOwnerForm({ ...ownerForm, area: e.target.value })} />
          </Field>
          <Field label="State">
            <input className="input" value={ownerForm.state} onChange={(e) => setOwnerForm({ ...ownerForm, state: e.target.value })} placeholder="e.g. Karnataka" />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input className="input" value={ownerForm.address} onChange={(e) => setOwnerForm({ ...ownerForm, address: e.target.value })} />
          </Field>
          <Field label="GSTIN (optional)">
            <input className="input uppercase" value={ownerForm.gstin} onChange={(e) => setOwnerForm({ ...ownerForm, gstin: e.target.value })} />
          </Field>
          <Field label="Birthday">
            <input className="input" type="date" value={ownerForm.birthday} onChange={(e) => setOwnerForm({ ...ownerForm, birthday: e.target.value })} />
          </Field>
          <Field label="Membership">
            <select className="input" value={ownerForm.membership} onChange={(e) => setOwnerForm({ ...ownerForm, membership: e.target.value })}>
              {MEMBERSHIPS.map((m) => (
                <option key={m} value={m}>
                  {prettyStatus(m)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Membership expiry">
            <input className="input" type="date" value={ownerForm.membershipExpiry} onChange={(e) => setOwnerForm({ ...ownerForm, membershipExpiry: e.target.value })} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="input min-h-[70px]" value={ownerForm.notes} onChange={(e) => setOwnerForm({ ...ownerForm, notes: e.target.value })} />
          </Field>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={!!ownerForm.consentWhatsapp}
              onChange={(e) => setOwnerForm({ ...ownerForm, consentWhatsapp: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-brand-600"
            />
            <span>
              <span className="font-medium">WhatsApp consent</span>
              <span className="ml-1 text-xs text-slate-500">Customer agrees to service reminders and payment follow-ups.</span>
            </span>
          </label>
        </div>
      </Modal>

      {/* Pet modal */}
      <Modal
        open={petModal.open}
        onClose={() => setPetModal({ open: false })}
        title={petModal.editing ? `Edit ${petModal.editing.name}` : 'Add pet'}
        subtitle="One owner can have many pets. Medical notes stay attached to the pet."
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPetModal({ open: false })} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary" onClick={savePet} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {petModal.editing ? 'Save pet' : 'Add pet'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pet name" required>
            <input className="input" value={petForm.name} onChange={(e) => setPetForm({ ...petForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Owner" required>
            <select className="input" value={petForm.customerId} onChange={(e) => setPetForm({ ...petForm, customerId: e.target.value })}>
              <option value="">Select owner…</option>
              {rows.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} · {r.phone}
                </option>
              ))}
              {detail && !rows.some((r) => r.id === detail.id) ? <option value={detail.id}>{detail.name} · {detail.phone}</option> : null}
            </select>
          </Field>
          <Field label="Species">
            <select className="input" value={petForm.species} onChange={(e) => setPetForm({ ...petForm, species: e.target.value })}>
              {SPECIES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Breed">
            <input className="input" value={petForm.breed} onChange={(e) => setPetForm({ ...petForm, breed: e.target.value })} placeholder="e.g. Labrador Retriever" />
          </Field>
          <Field label="Gender">
            <select className="input" value={petForm.gender} onChange={(e) => setPetForm({ ...petForm, gender: e.target.value })}>
              {GENDERS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="Date of birth">
            <input className="input" type="date" value={petForm.dob} onChange={(e) => setPetForm({ ...petForm, dob: e.target.value })} />
          </Field>
          <Field label="Weight (kg)">
            <input className="input" type="number" step="0.1" value={petForm.weightKg} onChange={(e) => setPetForm({ ...petForm, weightKg: e.target.value })} />
          </Field>
          <Field label="Temperament">
            <select className="input" value={petForm.temperament} onChange={(e) => setPetForm({ ...petForm, temperament: e.target.value })}>
              <option value="">Not set</option>
              {TEMPERAMENTS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Allergies" className="sm:col-span-2" hint="Shown prominently for grooming, boarding and veterinary staff">
            <input className="input" value={petForm.allergies} onChange={(e) => setPetForm({ ...petForm, allergies: e.target.value })} placeholder="e.g. Chicken, pollen, certain shampoos" />
          </Field>
          <Field label="Medical notes" className="sm:col-span-2">
            <textarea className="input min-h-[70px]" value={petForm.medicalNotes} onChange={(e) => setPetForm({ ...petForm, medicalNotes: e.target.value })} placeholder="Chronic conditions, ongoing medication, surgeries…" />
          </Field>
          <Field label="Microchip no.">
            <input className="input" value={petForm.microchip} onChange={(e) => setPetForm({ ...petForm, microchip: e.target.value })} />
          </Field>
          <Field label="Photo URL">
            <input className="input" value={petForm.photoUrl} onChange={(e) => setPetForm({ ...petForm, photoUrl: e.target.value })} placeholder="https://…" />
          </Field>
          <Field label="Emergency contact">
            <input className="input" value={petForm.emergencyContact} onChange={(e) => setPetForm({ ...petForm, emergencyContact: e.target.value })} />
          </Field>
          <Field label="Emergency phone">
            <input className="input" value={petForm.emergencyPhone} onChange={(e) => setPetForm({ ...petForm, emergencyPhone: e.target.value })} />
          </Field>
          <Field label="Regular vet">
            <input className="input" value={petForm.vetName} onChange={(e) => setPetForm({ ...petForm, vetName: e.target.value })} />
          </Field>
          <Field label="Vet phone">
            <input className="input" value={petForm.vetPhone} onChange={(e) => setPetForm({ ...petForm, vetPhone: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* Health passport */}
      <Modal
        open={!!passport}
        onClose={() => setPassport(null)}
        title={passport ? `${passport.name} · Health passport` : 'Health passport'}
        subtitle={passport ? `${[passport.species, passport.breed, passport.gender].filter(Boolean).join(' · ')} · ${petAge(passport.dob)} · Owner ${passport.customer?.name || ''}` : ''}
        width="max-w-4xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPassport(null)}>
              Close
            </button>
            <button className="btn-secondary" onClick={() => passport && openPetEdit(passport)}>
              <Pencil className="h-4 w-4" /> Edit pet
            </button>
            {can(['GROOMER'] as any) ? null : null}
          </>
        }
      >
        {passportLoading ? (
          <Spinner label="Loading passport…" />
        ) : passport ? (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-4">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Species</div>
                <div className="text-sm font-semibold">{passport.species}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Weight</div>
                <div className="text-sm font-semibold">{passport.weightKg ? `${passport.weightKg} kg` : '—'}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Microchip</div>
                <div className="truncate text-sm font-semibold">{passport.microchip || '—'}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Temperament</div>
                <div className="text-sm font-semibold">{passport.temperament || '—'}</div>
              </div>
            </div>
            {passport.allergies ? (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-semibold">Allergies:</span> {passport.allergies}
                </div>
              </div>
            ) : null}
            {passport.medicalNotes ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <span className="font-semibold">Medical notes:</span> {passport.medicalNotes}
              </div>
            ) : null}

            <Tabs
              value={passportTab}
              onChange={setPassportTab}
              tabs={[
                { id: 'overview', label: 'Overview', icon: ClipboardList },
                { id: 'health', label: 'Vaccines & deworming', icon: Syringe },
                { id: 'clinical', label: 'Clinical history', icon: Stethoscope },
                { id: 'timeline', label: 'Timeline', icon: CalendarDays },
              ]}
            />

            {passportTab === 'overview' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <Card className="p-4">
                  <SectionTitle title="Care profile" icon={HeartPulse} />
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Date of birth</dt>
                      <dd className="mt-0.5">{dateFmt(passport.dob, 'long')}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Age</dt>
                      <dd className="mt-0.5">{petAge(passport.dob)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Regular vet</dt>
                      <dd className="mt-0.5">{passport.vetName || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Vet phone</dt>
                      <dd className="mt-0.5">{passport.vetPhone || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Emergency contact</dt>
                      <dd className="mt-0.5">{passport.emergencyContact || passport.customer?.name || '—'}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Emergency phone</dt>
                      <dd className="mt-0.5">{passport.emergencyPhone || passport.customer?.phone || '—'}</dd>
                    </div>
                  </dl>
                </Card>
                <Card className="p-4">
                  <SectionTitle title="Latest activity" icon={CalendarDays} />
                  <ul className="mt-3 space-y-2">
                    {(passport.timeline?.events || []).slice(0, 7).map((ev: any) => (
                      <li key={ev.id} className="flex items-start justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{ev.title}</div>
                          <div className="text-[11px] text-slate-500">{dateFmt(ev.date, 'long')}</div>
                        </div>
                        {ev.status ? <Badge tone={statusTone(ev.status)}>{prettyStatus(ev.status)}</Badge> : null}
                      </li>
                    ))}
                    {!(passport.timeline?.events || []).length ? <li className="text-xs text-slate-500">No activity yet.</li> : null}
                  </ul>
                </Card>
              </div>
            ) : null}

            {passportTab === 'health' ? (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <Card className="p-4">
                    <SectionTitle title="Vaccinations" subtitle={`${passport.vaccinations?.length || 0} recorded`} icon={Syringe} />
                    <ul className="mt-3 space-y-2">
                      {(passport.vaccinations || []).map((v: any) => (
                        <li key={v.id} className="rounded-xl border border-slate-100 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold">{v.vaccine}</span>
                            <Badge tone={v.nextDue && new Date(v.nextDue) < new Date() ? 'red' : 'green'}>
                              {v.nextDue ? `Due ${dateFmt(v.nextDue)}` : 'Recorded'}
                            </Badge>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            Given {dateFmt(v.date)}
                            {v.batchNo ? ` · batch ${v.batchNo}` : ''}
                            {v.vetName ? ` · ${v.vetName}` : ''}
                            {v.certificateNo ? ` · cert ${v.certificateNo}` : ''}
                          </div>
                        </li>
                      ))}
                      {!(passport.vaccinations || []).length ? <li className="text-xs text-slate-500">No vaccinations recorded.</li> : null}
                    </ul>
                  </Card>
                  <Card className="p-4">
                    <SectionTitle title="Add vaccination" subtitle="A booster reminder is created when next due is set" icon={ShieldCheck} />
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Field label="Vaccine">
                        <input className="input" value={vaccForm.vaccine} onChange={(e) => setVaccForm({ ...vaccForm, vaccine: e.target.value })} placeholder="e.g. Rabies" />
                      </Field>
                      <Field label="Date given">
                        <input className="input" type="date" value={vaccForm.date} onChange={(e) => setVaccForm({ ...vaccForm, date: e.target.value })} />
                      </Field>
                      <Field label="Next due">
                        <input className="input" type="date" value={vaccForm.nextDue} onChange={(e) => setVaccForm({ ...vaccForm, nextDue: e.target.value })} />
                      </Field>
                      <Field label="Batch no.">
                        <input className="input" value={vaccForm.batchNo} onChange={(e) => setVaccForm({ ...vaccForm, batchNo: e.target.value })} />
                      </Field>
                      <Field label="Vet name">
                        <input className="input" value={vaccForm.vetName} onChange={(e) => setVaccForm({ ...vaccForm, vetName: e.target.value })} />
                      </Field>
                      <Field label="Certificate no.">
                        <input className="input" value={vaccForm.certificateNo} onChange={(e) => setVaccForm({ ...vaccForm, certificateNo: e.target.value })} />
                      </Field>
                    </div>
                    <button className="btn-primary mt-3 w-full" onClick={addVaccination} disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Record vaccination
                    </button>
                  </Card>
                </div>
                <div className="space-y-3">
                  <Card className="p-4">
                    <SectionTitle title="Deworming" subtitle={`${passport.dewormings?.length || 0} recorded`} icon={HeartPulse} />
                    <ul className="mt-3 space-y-2">
                      {(passport.dewormings || []).map((d: any) => (
                        <li key={d.id} className="rounded-xl border border-slate-100 px-3 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold">{d.product}</span>
                            <Badge tone={d.nextDue && new Date(d.nextDue) < new Date() ? 'red' : 'green'}>
                              {d.nextDue ? `Due ${dateFmt(d.nextDue)}` : 'Recorded'}
                            </Badge>
                          </div>
                          <div className="text-[11px] text-slate-500">Given {dateFmt(d.date)}</div>
                        </li>
                      ))}
                      {!(passport.dewormings || []).length ? <li className="text-xs text-slate-500">No deworming recorded.</li> : null}
                    </ul>
                  </Card>
                  <Card className="p-4">
                    <SectionTitle title="Add deworming" icon={HeartPulse} />
                    <div className="mt-3 grid gap-2">
                      <Field label="Product">
                        <input className="input" value={dewormForm.product} onChange={(e) => setDewormForm({ ...dewormForm, product: e.target.value })} placeholder="e.g. Drontal Plus" />
                      </Field>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Field label="Date">
                          <input className="input" type="date" value={dewormForm.date} onChange={(e) => setDewormForm({ ...dewormForm, date: e.target.value })} />
                        </Field>
                        <Field label="Next due">
                          <input className="input" type="date" value={dewormForm.nextDue} onChange={(e) => setDewormForm({ ...dewormForm, nextDue: e.target.value })} />
                        </Field>
                      </div>
                    </div>
                    <button className="btn-primary mt-3 w-full" onClick={addDeworming} disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Record deworming
                    </button>
                  </Card>
                </div>
              </div>
            ) : null}

            {passportTab === 'clinical' ? (
              <div className="space-y-3">
                {user?.role !== 'VETERINARIAN' ? (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                    Clinical records are restricted to authorized veterinarians. Ask a vet to review or amend this history.
                  </div>
                ) : null}
                {(passport.medical || []).map((m: any) => (
                  <Card key={m.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold">{m.diagnosis || prettyStatus(m.type)}</div>
                        <div className="text-[11px] text-slate-500">
                          {dateFmt(m.visitDate, 'long')} · {m.vet?.name || 'Veterinarian'} · {prettyStatus(m.type)}
                        </div>
                      </div>
                      {m.followUpDate ? <Badge tone="amber">Follow-up {dateFmt(m.followUpDate)}</Badge> : null}
                    </div>
                    <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      {m.chiefComplaint ? <div><span className="text-slate-500">Complaint:</span> {m.chiefComplaint}</div> : null}
                      {m.examination ? <div><span className="text-slate-500">Examination:</span> {m.examination}</div> : null}
                      {m.temperature ? <div><span className="text-slate-500">Temperature:</span> {m.temperature}°C</div> : null}
                      {m.weightKg ? <div><span className="text-slate-500">Weight:</span> {m.weightKg} kg</div> : null}
                      {m.prescription ? <div className="sm:col-span-2"><span className="text-slate-500">Prescription:</span> {m.prescription}</div> : null}
                      {m.treatment ? <div className="sm:col-span-2"><span className="text-slate-500">Treatment:</span> {m.treatment}</div> : null}
                      {m.labReport ? <div className="sm:col-span-2"><span className="text-slate-500">Labs:</span> {m.labReport}</div> : null}
                    </div>
                  </Card>
                ))}
                {!(passport.medical || []).length ? (
                  <EmptyState icon={Stethoscope} title="No clinical records" hint="Clinical notes appear here after a veterinary consultation." />
                ) : null}
              </div>
            ) : null}

            {passportTab === 'timeline' ? (
              <div className="relative ml-2 border-l border-slate-200 pl-4">
                {(passport.timeline?.events || []).map((ev: any) => (
                  <div key={ev.id} className="relative pb-4">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-brand-500 ring-4 ring-white" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold">{ev.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {dateFmt(ev.date, 'long')} · {prettyStatus(ev.type)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {ev.amount !== undefined ? <span className="text-sm font-semibold">{inr(ev.amount)}</span> : null}
                        {ev.status ? <Badge tone={statusTone(ev.status)}>{prettyStatus(ev.status)}</Badge> : null}
                      </div>
                    </div>
                  </div>
                ))}
                {!(passport.timeline?.events || []).length ? <div className="text-sm text-slate-500">No events yet.</div> : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Loyalty modal */}
      <Modal
        open={loyaltyModal}
        onClose={() => setLoyaltyModal(false)}
        title="Adjust loyalty points"
        subtitle={`${detail?.name || ''} · current balance ${num(detail?.loyaltyPoints || 0)}`}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setLoyaltyModal(false)} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary" onClick={adjustLoyalty} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save points
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Points" hint="Positive adds, negative redeems">
            <input className="input" type="number" value={loyaltyForm.points} onChange={(e) => setLoyaltyForm({ ...loyaltyForm, points: e.target.value })} />
          </Field>
          <Field label="Type">
            <select className="input" value={loyaltyForm.type} onChange={(e) => setLoyaltyForm({ ...loyaltyForm, type: e.target.value })}>
              <option value="adjust_credit">Manual credit</option>
              <option value="adjust_debit">Manual debit</option>
              <option value="redeem">Redeem</option>
              <option value="bonus">Bonus</option>
            </select>
          </Field>
          <Field label="Notes">
            <input className="input" value={loyaltyForm.notes} onChange={(e) => setLoyaltyForm({ ...loyaltyForm, notes: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* Invoice preview */}
      <Modal
        open={!!invoiceModal}
        onClose={() => setInvoiceModal(null)}
        title={invoiceModal ? `Invoice ${invoiceModal.invoiceNo}` : 'Invoice'}
        width="max-w-5xl"
        footer={
          <>
            <div className="mr-auto flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(['80mm', 'a5', 'a4'] as InvoiceFormat[]).map((f) => (
                <button
                  key={f}
                  className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold', invoiceFormat === f ? 'bg-white shadow-sm' : 'text-slate-500')}
                  onClick={() => setInvoiceFormat(f)}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <button className="btn-secondary" onClick={() => setInvoiceModal(null)}>
              Close
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                if ((window as any).petzone?.print) (window as any).petzone.print();
                else window.print();
              }}
            >
              Print
            </button>
          </>
        }
      >
        {invoiceModal ? <InvoiceView invoice={invoiceModal} format={invoiceFormat} /> : null}
      </Modal>

      <ConfirmDialog
        open={!!deleteOwner}
        title="Archive owner"
        message="Owners with financial or medical history cannot be deleted. Archive support is limited to inactive records."
        confirmLabel="Close"
        onConfirm={() => setDeleteOwner(null)}
        onClose={() => setDeleteOwner(null)}
      />
    </div>
  );
}
