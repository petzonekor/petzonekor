import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock,
  Dog,
  DoorOpen,
  HeartPulse,
  Loader2,
  MessageCircle,
  Moon,
  Package,
  PawPrint,
  Pencil,
  Plus,
  Scissors,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Sun,
  Syringe,
  Tent,
  UserRound,
  UtensilsCrossed,
  ClipboardList,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { serviceTabsForRole, useAuth } from '../lib/auth';
import { dateFmt, inr, num, petAge, todayISO } from '../lib/format';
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

type Tab = 'grooming' | 'boarding' | 'vet';
const CARE_TYPES = ['feeding', 'medication', 'walk', 'play', 'grooming', 'note', 'photo'];
const VET_TYPES = ['consultation', 'vaccination', 'deworming', 'surgery', 'emergency', 'follow_up', 'lab'];
const VET_STATUSES = ['booked', 'waiting', 'in_consultation', 'completed', 'cancelled', 'no_show'];

const petLabel = (p: any) => `${p.name}${p.customer ? ` · ${p.customer.name}` : ''}`;

const shiftDate = (date: string, days: number) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const dtLocal = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16);
};

export default function ServicesPage() {
  const { user, can, branchId } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const allowedServiceTabs = useMemo(() => serviceTabsForRole(user?.role), [user?.role]);
  const defaultServiceTab = allowedServiceTabs[0] || 'grooming';
  const requestedTab = params.get('tab') as Tab;
  const [tab, setTab] = useState<Tab>(
    allowedServiceTabs.includes(requestedTab) ? requestedTab : defaultServiceTab,
  );
  const [pets, setPets] = useState<any[]>([]);
  const [loadingPets, setLoadingPets] = useState(true);

  const [groomDate, setGroomDate] = useState(todayISO());
  const [groomAvail, setGroomAvail] = useState<any>(null);
  const [groomPackages, setGroomPackages] = useState<any[]>([]);
  const [groomLoading, setGroomLoading] = useState(false);
  const [bookOpen, setBookOpen] = useState(false);
  const [bookForm, setBookForm] = useState<any>({
    petId: '',
    serviceId: '',
    groomerId: '',
    date: todayISO(),
    startTime: '10:00',
    price: '',
    notes: '',
    consent: false,
    packageBuyId: '',
  });
  const [petPackages, setPetPackages] = useState<any[]>([]);
  const [completeAppt, setCompleteAppt] = useState<any>(null);
  const [completeForm, setCompleteForm] = useState<any>({ price: '', paid: true, method: 'cash', staffNotes: '', feedback: '', rating: 5, usePackage: false, notes: '' });
  const [serviceModal, setServiceModal] = useState<null | 'service' | 'package'>(null);
  const [serviceForm, setServiceForm] = useState<any>({ name: '', durationMin: 60, price: '', gstRate: 18, sac: '9997' });
  const [packageForm, setPackageForm] = useState<any>({ name: '', sessions: 5, price: '', validityDays: 365, serviceId: '' });

  const [boarding, setBoarding] = useState<any>(null);
  const [boardingLoading, setBoardingLoading] = useState(false);
  const [stayOpen, setStayOpen] = useState(false);
  const [stayForm, setStayForm] = useState<any>({
    petId: '',
    kennelId: '',
    checkIn: dtLocal(new Date().toISOString()),
    checkOut: dtLocal(new Date(Date.now() + 2 * 86400000).toISOString()),
    dailyRate: '',
    deposit: '',
    foodPlan: '',
    medicationPlan: '',
    specialInstructions: '',
    emergencyContact: '',
    consent: false,
    vaccinationVerified: false,
  });
  const [stayDetail, setStayDetail] = useState<any>(null);
  const [careForm, setCareForm] = useState<any>({ type: 'feeding', notes: '', photoUrl: '' });
  const [checkoutStay, setCheckoutStay] = useState<any>(null);
  const [checkoutForm, setCheckoutForm] = useState<any>({ checkOut: dtLocal(new Date().toISOString()), extraCharges: '', extraNotes: '', depositApplied: '', paid: true, method: 'cash' });
  const [kennelModal, setKennelModal] = useState(false);
  const [kennelForm, setKennelForm] = useState<any>({ name: '', type: 'kennel', capacity: 1, dailyRate: '', notes: '' });

  const [vetDate, setVetDate] = useState(todayISO());
  const [vetData, setVetData] = useState<any>({ appointments: [], vets: [] });
  const [vetLoading, setVetLoading] = useState(false);
  const [vetOpen, setVetOpen] = useState(false);
  const [vetForm, setVetForm] = useState<any>({
    petId: '',
    vetId: '',
    date: todayISO(),
    startTime: '10:00',
    type: 'consultation',
    reason: '',
    isWalkIn: false,
  });
  const [visitComplete, setVisitComplete] = useState<any>(null);
  const [visitForm, setVisitForm] = useState<any>({ consultationFee: 500, gstRate: 18, paid: true, method: 'cash', notes: '' });
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordForm, setRecordForm] = useState<any>({
    petId: '',
    visitDate: todayISO(),
    type: 'consultation',
    chiefComplaint: '',
    examination: '',
    temperature: '',
    weightKg: '',
    diagnosis: '',
    prescription: '',
    treatment: '',
    labReport: '',
    followUpDate: '',
    notes: '',
  });
  const [historyPetId, setHistoryPetId] = useState('');
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [bill, setBill] = useState<any>(null);
  const [billFormat, setBillFormat] = useState<InvoiceFormat>('a4');
  const [busy, setBusy] = useState(false);
  const [cancelAppt, setCancelAppt] = useState<any>(null);

  const selectedPet = useMemo(() => pets.find((p) => p.id === bookForm.petId), [pets, bookForm.petId]);
  const selectedStayPet = useMemo(() => pets.find((p) => p.id === stayForm.petId), [pets, stayForm.petId]);

  useEffect(() => {
    setLoadingPets(true);
    api
      .get<any[]>('/pets')
      .then((rows) => setPets(rows || []))
      .catch((e: any) => toast({ title: 'Could not load pets', description: e?.message, tone: 'error' }))
      .finally(() => setLoadingPets(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadGrooming = useCallback(
    async (date = groomDate) => {
      setGroomLoading(true);
      try {
        const [avail, packages] = await Promise.all([
          api.get<any>(`/grooming/availability?date=${date}`),
          api.get<any[]>('/grooming/packages').catch(() => []),
        ]);
        setGroomAvail(avail);
        setGroomPackages(packages || []);
      } catch (e: any) {
        toast({ title: 'Could not load grooming', description: e?.message, tone: 'error' });
      } finally {
        setGroomLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groomDate, toast],
  );

  const loadBoarding = useCallback(async () => {
    setBoardingLoading(true);
    try {
      const occ = await api.get<any>('/boarding/occupancy');
      setBoarding(occ);
    } catch (e: any) {
      toast({ title: 'Could not load boarding', description: e?.message, tone: 'error' });
    } finally {
      setBoardingLoading(false);
    }
  }, [toast]);

  const loadVet = useCallback(
    async (date = vetDate) => {
      setVetLoading(true);
      try {
        const [appts, vets] = await Promise.all([
          api.get<any[]>(`/vet/appointments?date=${date}`),
          api.get<any[]>('/vet/vets').catch(() => []),
        ]);
        setVetData({ appointments: appts || [], vets: vets || [] });
      } catch (e: any) {
        toast({ title: 'Could not load veterinary queue', description: e?.message, tone: 'error' });
      } finally {
        setVetLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vetDate, toast],
  );

  useEffect(() => {
    if (!allowedServiceTabs.includes(tab)) setTab(defaultServiceTab);
  }, [allowedServiceTabs, tab, defaultServiceTab]);

  useEffect(() => {
    if (tab === 'grooming' && allowedServiceTabs.includes('grooming')) loadGrooming(groomDate);
    if (tab === 'boarding' && allowedServiceTabs.includes('boarding')) loadBoarding();
    if (tab === 'vet' && allowedServiceTabs.includes('vet')) loadVet(vetDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, groomDate, vetDate, allowedServiceTabs]);

  useEffect(() => {
    if (params.get('new') === '1') {
      if (tab === 'grooming') openBooking();
      if (tab === 'boarding') openStay();
      if (tab === 'vet') openVet();
      const next = new URLSearchParams(params);
      next.delete('new');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const changeTab = (next: Tab) => {
    setTab(next);
    const p = new URLSearchParams(params);
    p.set('tab', next);
    setParams(p, { replace: true });
  };

  /* ------------------------------- Grooming ------------------------------- */

  const openBooking = () => {
    const services = groomAvail?.services || [];
    setBookForm({
      petId: '',
      serviceId: services[0]?.id || '',
      groomerId: '',
      date: groomDate,
      startTime: '10:00',
      price: services[0]?.price ?? '',
      notes: '',
      consent: false,
      packageBuyId: '',
    });
    setPetPackages([]);
    setBookOpen(true);
  };

  const onBookPet = async (petId: string) => {
    const pet = pets.find((p) => p.id === petId);
    setBookForm((f: any) => ({ ...f, petId, packageBuyId: '' }));
    setPetPackages([]);
    if (pet?.customerId) {
      try {
        const detail = await api.get<any>(`/customers/${pet.customerId}`);
        setPetPackages((detail.packageBuys || []).filter((b: any) => b.status === 'active'));
      } catch {
        /* optional */
      }
    }
  };

  const onBookService = (serviceId: string) => {
    const svc = (groomAvail?.services || []).find((s: any) => s.id === serviceId);
    setBookForm((f: any) => ({ ...f, serviceId, price: svc ? svc.price : f.price }));
  };

  const saveBooking = async () => {
    if (!bookForm.petId) return toast({ title: 'Choose a pet', tone: 'error' });
    if (!bookForm.serviceId) return toast({ title: 'Choose a service', tone: 'error' });
    if (!bookForm.date || !bookForm.startTime) return toast({ title: 'Choose a date and time', tone: 'error' });
    const pet = pets.find((p) => p.id === bookForm.petId);
    if (!pet?.customerId) return toast({ title: 'Pet has no owner', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/grooming/appointments', {
        customerId: pet.customerId,
        petId: bookForm.petId,
        serviceId: bookForm.serviceId,
        groomerId: bookForm.groomerId || undefined,
        date: bookForm.date,
        startTime: bookForm.startTime,
        price: bookForm.price === '' ? undefined : Number(bookForm.price),
        notes: bookForm.notes || undefined,
        consent: !!bookForm.consent,
        packageBuyId: bookForm.packageBuyId || undefined,
      });
      toast({ title: 'Grooming booked', description: `${pet.name} · ${bookForm.date} ${bookForm.startTime}` });
      setBookOpen(false);
      setGroomDate(bookForm.date);
      await loadGrooming(bookForm.date);
    } catch (e: any) {
      toast({ title: 'Could not book grooming', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openComplete = (appt: any) => {
    setCompleteAppt(appt);
    setCompleteForm({
      price: appt.price ?? '',
      paid: true,
      method: 'cash',
      staffNotes: appt.staffNotes || '',
      feedback: appt.feedback || '',
      rating: appt.rating || 5,
      usePackage: !!appt.packageBuyId,
      notes: '',
    });
  };

  const finishGrooming = async () => {
    if (!completeAppt) return;
    if (!completeAppt.consent) return toast({ title: 'Consent is missing', description: 'Edit the appointment and record consent first.', tone: 'error' });
    setBusy(true);
    try {
      const res = await api.post<any>(`/grooming/appointments/${completeAppt.id}/complete`, {
        price: Number(completeForm.price) || 0,
        discount: 0,
        staffNotes: completeForm.staffNotes || undefined,
        feedback: completeForm.feedback || undefined,
        rating: Number(completeForm.rating) || undefined,
        usePackage: !!completeForm.usePackage,
        notes: completeForm.notes || undefined,
        payments: completeForm.paid && !completeForm.usePackage ? [{ method: completeForm.method, amount: Number(completeForm.price) || 0 }] : [],
      });
      toast({ title: 'Grooming completed', description: res.invoice?.invoiceNo || (completeForm.usePackage ? 'Package session deducted' : 'Saved') });
      setCompleteAppt(null);
      if (res.invoice) {
        setBill(res.invoice);
        setBillFormat('a4');
      }
      await loadGrooming(groomDate);
    } catch (e: any) {
      toast({ title: 'Could not complete service', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const setGroomConsent = async (appt: any) => {
    try {
      await api.patch(`/grooming/appointments/${appt.id}`, { consent: true });
      toast({ title: 'Consent recorded' });
      await loadGrooming(groomDate);
    } catch (e: any) {
      toast({ title: 'Could not record consent', description: e?.message, tone: 'error' });
    }
  };

  const cancelGroom = async () => {
    if (!cancelAppt) return;
    setBusy(true);
    try {
      await api.patch(`/grooming/appointments/${cancelAppt.id}`, { status: 'cancelled' });
      toast({ title: 'Appointment cancelled' });
      setCancelAppt(null);
      await loadGrooming(groomDate);
    } catch (e: any) {
      toast({ title: 'Could not cancel', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const saveService = async () => {
    if (!serviceForm.name.trim() || serviceForm.price === '') return toast({ title: 'Service name and price are required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/grooming/services', {
        ...serviceForm,
        durationMin: Number(serviceForm.durationMin) || 60,
        price: Number(serviceForm.price),
        gstRate: Number(serviceForm.gstRate),
      });
      toast({ title: 'Service added', description: serviceForm.name });
      setServiceModal(null);
      setServiceForm({ name: '', durationMin: 60, price: '', gstRate: 18, sac: '9997' });
      await loadGrooming(groomDate);
    } catch (e: any) {
      toast({ title: 'Could not add service', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const savePackage = async () => {
    if (!packageForm.name || packageForm.price === '') return toast({ title: 'Package name and price are required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/grooming/packages', {
        ...packageForm,
        sessions: Number(packageForm.sessions),
        price: Number(packageForm.price),
        validityDays: Number(packageForm.validityDays),
        serviceId: packageForm.serviceId || undefined,
      });
      toast({ title: 'Package added', description: packageForm.name });
      setServiceModal(null);
      setPackageForm({ name: '', sessions: 5, price: '', validityDays: 365, serviceId: '' });
      await loadGrooming(groomDate);
    } catch (e: any) {
      toast({ title: 'Could not add package', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* ------------------------------- Boarding ------------------------------- */

  const openStay = () => {
    setStayForm({
      petId: '',
      kennelId: boarding?.kennels?.find((k: any) => k.isActive !== false)?.id || '',
      checkIn: dtLocal(new Date().toISOString()),
      checkOut: dtLocal(new Date(Date.now() + 2 * 86400000).toISOString()),
      dailyRate: '',
      deposit: '',
      foodPlan: '',
      medicationPlan: '',
      specialInstructions: '',
      emergencyContact: '',
      consent: false,
      vaccinationVerified: false,
    });
    setStayOpen(true);
  };

  const onStayKennel = (id: string) => {
    const k = boarding?.kennels?.find((x: any) => x.id === id);
    setStayForm((f: any) => ({ ...f, kennelId: id, dailyRate: f.dailyRate === '' ? k?.dailyRate ?? '' : f.dailyRate }));
  };

  const saveStay = async () => {
    const pet = pets.find((p) => p.id === stayForm.petId);
    if (!pet) return toast({ title: 'Choose a pet', tone: 'error' });
    if (!stayForm.kennelId) return toast({ title: 'Choose a kennel or room', tone: 'error' });
    if (!stayForm.checkIn || !stayForm.checkOut) return toast({ title: 'Check-in and check-out are required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/boarding/stays', {
        customerId: pet.customerId,
        petId: pet.id,
        kennelId: stayForm.kennelId,
        checkIn: stayForm.checkIn,
        checkOut: stayForm.checkOut,
        dailyRate: stayForm.dailyRate === '' ? undefined : Number(stayForm.dailyRate),
        deposit: Number(stayForm.deposit) || 0,
        foodPlan: stayForm.foodPlan || undefined,
        medicationPlan: stayForm.medicationPlan || undefined,
        specialInstructions: stayForm.specialInstructions || undefined,
        emergencyContact: stayForm.emergencyContact || undefined,
        consent: !!stayForm.consent,
        vaccinationVerified: !!stayForm.vaccinationVerified,
      });
      toast({ title: 'Boarding reserved', description: `${pet.name} · ${dateFmt(stayForm.checkIn)}` });
      setStayOpen(false);
      await loadBoarding();
    } catch (e: any) {
      toast({ title: 'Could not reserve boarding', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const checkInStay = async (stay: any) => {
    setBusy(true);
    try {
      await api.post(`/boarding/stays/${stay.id}/check-in`);
      toast({ title: 'Checked in', description: `${stay.pet?.name} in ${stay.kennel?.name || 'kennel'}` });
      await loadBoarding();
    } catch (e: any) {
      toast({ title: 'Check-in blocked', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openStayDetail = async (stay: any) => {
    try {
      const detail = await api.get<any>(`/boarding/stays/${stay.id}`);
      setStayDetail(detail);
      setCareForm({ type: 'feeding', notes: '', photoUrl: '' });
    } catch (e: any) {
      toast({ title: 'Could not load stay', description: e?.message, tone: 'error' });
    }
  };

  const addCareLog = async () => {
    if (!stayDetail) return;
    if (!careForm.type) return toast({ title: 'Choose a care log type', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/boarding/stays/${stayDetail.id}/care-logs`, careForm);
      toast({ title: 'Care log added' });
      const detail = await api.get<any>(`/boarding/stays/${stayDetail.id}`);
      setStayDetail(detail);
      setCareForm({ type: 'feeding', notes: '', photoUrl: '' });
      await loadBoarding();
    } catch (e: any) {
      toast({ title: 'Could not add care log', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openCheckout = (stay: any) => {
    const days = Math.max(1, Math.ceil((Date.now() - new Date(stay.checkIn).getTime()) / 86400000));
    setCheckoutStay(stay);
    setCheckoutForm({
      checkOut: dtLocal(new Date().toISOString()),
      extraCharges: stay.extraCharges || '',
      extraNotes: stay.extraNotes || '',
      depositApplied: stay.deposit || '',
      paid: true,
      method: 'cash',
    });
    void days;
  };

  const checkoutTotal = useMemo(() => {
    if (!checkoutStay) return { days: 0, board: 0, extras: 0, deposit: 0, due: 0 };
    const out = checkoutForm.checkOut ? new Date(checkoutForm.checkOut) : new Date();
    const days = Math.max(1, Math.ceil((out.getTime() - new Date(checkoutStay.checkIn).getTime()) / 86400000));
    const board = days * Number(checkoutStay.dailyRate || 0);
    const extras = Number(checkoutForm.extraCharges) || 0;
    const deposit = Math.min(Number(checkoutForm.depositApplied) || 0, board + extras);
    return { days, board, extras, deposit, due: Math.max(0, board + extras - deposit) };
  }, [checkoutStay, checkoutForm]);

  const finishCheckout = async () => {
    if (!checkoutStay) return;
    setBusy(true);
    try {
      const res = await api.post<any>(`/boarding/stays/${checkoutStay.id}/check-out`, {
        checkOut: checkoutForm.checkOut,
        extraCharges: Number(checkoutForm.extraCharges) || 0,
        extraNotes: checkoutForm.extraNotes || undefined,
        depositApplied: Number(checkoutForm.depositApplied) || 0,
        payments: checkoutForm.paid ? [{ method: checkoutForm.method, amount: checkoutTotal.due }] : [],
      });
      toast({ title: 'Checked out', description: res.invoice?.invoiceNo ? `Invoice ${res.invoice.invoiceNo}` : 'Stay closed' });
      setCheckoutStay(null);
      setStayDetail(null);
      if (res.invoice) {
        setBill(res.invoice);
        setBillFormat('a4');
      }
      await loadBoarding();
    } catch (e: any) {
      toast({ title: 'Check-out failed', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const saveKennel = async () => {
    if (!kennelForm.name.trim()) return toast({ title: 'Kennel name is required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/boarding/kennels', { ...kennelForm, capacity: Number(kennelForm.capacity) || 1, dailyRate: Number(kennelForm.dailyRate) || 0 });
      toast({ title: 'Kennel added', description: kennelForm.name });
      setKennelModal(false);
      setKennelForm({ name: '', type: 'kennel', capacity: 1, dailyRate: '', notes: '' });
      await loadBoarding();
    } catch (e: any) {
      toast({ title: 'Could not add kennel', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------- Vet ---------------------------------- */

  const openVet = () => {
    setVetForm({ petId: '', vetId: '', date: vetDate, startTime: '10:00', type: 'consultation', reason: '', isWalkIn: false });
    setVetOpen(true);
  };

  const saveVetAppt = async () => {
    const pet = pets.find((p) => p.id === vetForm.petId);
    if (!pet) return toast({ title: 'Choose a pet', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/vet/appointments', {
        customerId: pet.customerId,
        petId: pet.id,
        vetId: vetForm.vetId || undefined,
        date: vetForm.date,
        startTime: vetForm.isWalkIn ? undefined : vetForm.startTime,
        type: vetForm.type,
        reason: vetForm.reason || undefined,
        isWalkIn: !!vetForm.isWalkIn,
      });
      toast({ title: vetForm.isWalkIn ? 'Added to walk-in queue' : 'Vet appointment booked', description: pet.name });
      setVetOpen(false);
      setVetDate(vetForm.date);
      await loadVet(vetForm.date);
    } catch (e: any) {
      toast({ title: 'Could not book vet visit', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const setVetStatus = async (appt: any, status: string) => {
    try {
      await api.patch(`/vet/appointments/${appt.id}`, { status });
      toast({ title: `Marked ${prettyStatus(status)}` });
      await loadVet(vetDate);
    } catch (e: any) {
      toast({ title: 'Could not update status', description: e?.message, tone: 'error' });
    }
  };

  const openVisitComplete = (appt: any) => {
    setVisitComplete(appt);
    setVisitForm({ consultationFee: 500, gstRate: 18, paid: true, method: 'cash', notes: '' });
  };

  const finishVisit = async () => {
    if (!visitComplete) return;
    setBusy(true);
    try {
      const fee = Number(visitForm.consultationFee) || 0;
      const res = await api.post<any>(`/vet/appointments/${visitComplete.id}/complete`, {
        consultationFee: fee,
        gstRate: Number(visitForm.gstRate) || 18,
        notes: visitForm.notes || undefined,
        payments: visitForm.paid && fee > 0 ? [{ method: visitForm.method, amount: fee }] : [],
      });
      toast({ title: 'Visit completed', description: res.invoice?.invoiceNo ? `Invoice ${res.invoice.invoiceNo}` : 'No consultation fee' });
      setVisitComplete(null);
      if (res.invoice) {
        setBill(res.invoice);
        setBillFormat('a4');
      }
      await loadVet(vetDate);
    } catch (e: any) {
      toast({ title: 'Could not complete visit', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openRecord = (appt?: any) => {
    const petId = appt?.petId || historyPetId || '';
    const pet = pets.find((p) => p.id === petId);
    setRecordForm({
      petId,
      visitDate: todayISO(),
      type: 'consultation',
      chiefComplaint: '',
      examination: '',
      temperature: '',
      weightKg: pet?.weightKg ?? '',
      diagnosis: '',
      prescription: '',
      treatment: '',
      labReport: '',
      followUpDate: '',
      notes: appt ? `Visit for ${appt.pet?.name || ''}` : '',
    });
    setRecordOpen(true);
  };

  const saveRecord = async () => {
    if (!recordForm.petId) return toast({ title: 'Choose a pet', tone: 'error' });
    if (!recordForm.chiefComplaint && !recordForm.diagnosis && !recordForm.prescription)
      return toast({ title: 'Enter a complaint, diagnosis or prescription', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/vet/records', recordForm);
      toast({ title: 'Clinical record saved' });
      setRecordOpen(false);
      if (historyPetId) await loadHistory(historyPetId);
    } catch (e: any) {
      toast({ title: 'Could not save record', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const loadHistory = async (petId = historyPetId) => {
    if (!petId) return;
    setHistoryLoading(true);
    try {
      const rows = await api.get<any[]>(`/vet/pets/${petId}/history`);
      setHistory(rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load history', description: e?.message, tone: 'error' });
    } finally {
      setHistoryLoading(false);
    }
  };

  const groomingAppts = groomAvail?.appointments || [];
  const groomers = groomAvail?.groomers || [];
  const groomServices = groomAvail?.services || [];
  const activeStays = boarding?.active || [];
  const upcoming = boarding?.upcoming || [];
  const kennels = boarding?.kennels || [];
  const kennelOccupied = (k: any) => activeStays.find((s: any) => s.kennelId === k.id);
  const appts = vetData.appointments || [];
  const vets = vetData.vets || [];
  const queue = appts.filter((a: any) => ['waiting', 'booked', 'in_consultation'].includes(a.status));
  const historyPet = pets.find((p) => p.id === historyPetId);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations"
        title="Services"
        subtitle="Grooming diary, boarding occupancy and the veterinary queue in one workspace."
        actions={
          <>
            {tab === 'grooming' ? (
              <button className="btn-primary" onClick={openBooking}>
                <Plus className="h-4 w-4" /> Book grooming
              </button>
            ) : null}
            {tab === 'boarding' ? (
              <>
                <button className="btn-secondary" onClick={() => setKennelModal(true)}>
                  <DoorOpen className="h-4 w-4" /> Add kennel
                </button>
                <button className="btn-primary" onClick={openStay}>
                  <Plus className="h-4 w-4" /> New reservation
                </button>
              </>
            ) : null}
            {tab === 'vet' ? (
              <>
                <button className="btn-secondary" onClick={() => openRecord()}>
                  <ClipboardList className="h-4 w-4" /> Clinical record
                </button>
                <button className="btn-primary" onClick={openVet}>
                  <Plus className="h-4 w-4" /> New visit
                </button>
              </>
            ) : null}
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={tab}
          onChange={changeTab}
          tabs={([
            { id: 'grooming', label: 'Grooming', icon: Scissors, count: groomingAppts.length },
            { id: 'boarding', label: 'Boarding', icon: Tent, count: activeStays.length },
            { id: 'vet', label: 'Veterinary', icon: Stethoscope, count: queue.length },
          ] as { id: Tab; label: string; icon: typeof Scissors; count: number }[]).filter((item) =>
            allowedServiceTabs.includes(item.id),
          )}
        />
        {tab === 'grooming' || tab === 'vet' ? (
          <div className="flex items-center gap-2">
            <button
              className="btn-secondary px-2"
              onClick={() => (tab === 'grooming' ? setGroomDate(shiftDate(groomDate, -1)) : setVetDate(shiftDate(vetDate, -1)))}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              className="input w-auto"
              value={tab === 'grooming' ? groomDate : vetDate}
              onChange={(e) => (tab === 'grooming' ? setGroomDate(e.target.value) : setVetDate(e.target.value))}
            />
            <button
              className="btn-secondary px-2"
              onClick={() => (tab === 'grooming' ? setGroomDate(shiftDate(groomDate, 1)) : setVetDate(shiftDate(vetDate, 1)))}
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              className="btn-ghost text-xs"
              onClick={() => (tab === 'grooming' ? setGroomDate(todayISO()) : setVetDate(todayISO()))}
            >
              Today
            </button>
          </div>
        ) : null}
      </div>

      {/* --------------------------------- Grooming tab -------------------------------- */}
      {tab === 'grooming' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
              <SectionTitle title={dateFmt(groomDate, 'long')} subtitle={`${groomingAppts.length} appointments`} icon={CalendarDays} />
              <button className="btn-ghost text-xs" onClick={() => loadGrooming(groomDate)}>
                Refresh
              </button>
            </div>
            {groomLoading ? (
              <Spinner label="Loading diary…" />
            ) : groomingAppts.length === 0 ? (
              <EmptyState icon={Scissors} title="No grooming appointments" hint="Book a service to fill the diary." action={<button className="btn-primary" onClick={openBooking}>Book grooming</button>} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {groomingAppts.map((a: any) => (
                  <li key={a.id} className={cn('p-4 transition', a.status === 'cancelled' && 'opacity-60')}>
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="grid h-14 w-14 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                        <div className="text-sm font-extrabold">{a.startTime}</div>
                        <div className="text-[9px] font-semibold uppercase">{a.service?.durationMin || 60} min</div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-ink">{a.pet?.name}</span>
                          <span className="text-xs text-slate-500">{a.pet?.breed || a.pet?.species}</span>
                          <Badge tone={statusTone(a.status)}>{prettyStatus(a.status)}</Badge>
                          {a.packageBuyId ? <Badge tone="violet">Package</Badge> : null}
                          {!a.consent ? <Badge tone="amber"><AlertTriangle className="h-3 w-3" /> Consent missing</Badge> : null}
                        </div>
                        <div className="mt-1 text-xs text-slate-600">
                          {a.service?.name} · {a.customer?.name} {a.customer?.phone ? `· ${a.customer.phone}` : ''}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1"><UserRound className="h-3 w-3" /> {a.groomer?.name || 'Unassigned'}</span>
                          <span className="inline-flex items-center gap-1"><IndianRupeeIcon /> {inr(a.price)}</span>
                          {a.pet?.allergies ? <span className="text-red-600">Allergy: {a.pet.allergies}</span> : null}
                        </div>
                        {a.notes || a.staffNotes ? <div className="mt-1 text-[11px] text-slate-500">{a.notes || a.staffNotes}</div> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {!a.consent && a.status !== 'completed' && a.status !== 'cancelled' ? (
                          <button className="btn-secondary text-xs" onClick={() => setGroomConsent(a)}>
                            <ShieldCheck className="h-3.5 w-3.5" /> Consent
                          </button>
                        ) : null}
                        {['booked', 'in_progress', 'waiting'].includes(a.status) ? (
                          <button className="btn-primary text-xs" onClick={() => openComplete(a)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                          </button>
                        ) : null}
                        {!['completed', 'cancelled'].includes(a.status) ? (
                          <button className="btn-ghost text-xs" onClick={() => setCancelAppt(a)}>
                            <X className="h-3.5 w-3.5" /> Cancel
                          </button>
                        ) : null}
                        {a.invoice?.invoiceNo ? <Badge tone="green">{a.invoice.invoiceNo}</Badge> : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="space-y-4">
            <Card className="p-4">
              <SectionTitle title="Groomers on duty" subtitle="Bookings per groomer today" icon={UserRound} />
              <ul className="mt-3 space-y-2">
                {groomers.map((g: any) => {
                  const count = groomingAppts.filter((a: any) => a.groomerId === g.id && !['cancelled', 'no_show'].includes(a.status)).length;
                  return (
                    <li key={g.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <Avatar name={g.name} size={28} /> {g.name}
                      </span>
                      <Badge tone={count >= 5 ? 'amber' : count ? 'blue' : 'slate'}>{count} booked</Badge>
                    </li>
                  );
                })}
                {!groomers.length ? <li className="text-xs text-slate-500">No groomers assigned to this branch.</li> : null}
              </ul>
            </Card>
            <Card className="p-4">
              <SectionTitle title="Catalogue" subtitle="Services and prepaid packages" icon={Sparkles} />
              <div className="mt-3 space-y-2">
                {groomServices.map((s: any) => (
                  <div key={s.id} className="flex items-center justify-between text-sm">
                    <span className="truncate">
                      {s.name} <span className="text-[11px] text-slate-500">· {s.durationMin}m</span>
                    </span>
                    <span className="font-semibold">{inr(s.price)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Packages</div>
                <ul className="mt-2 space-y-1.5">
                  {groomPackages.map((p: any) => (
                    <li key={p.id} className="flex items-center justify-between text-sm">
                      <span className="truncate">
                        {p.name} <span className="text-[11px] text-slate-500">· {p.sessions} sessions</span>
                      </span>
                      <span className="font-semibold">{inr(p.price)}</span>
                    </li>
                  ))}
                  {!groomPackages.length ? <li className="text-xs text-slate-500">No packages yet.</li> : null}
                </ul>
              </div>
              {can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER']) ? (
                <div className="mt-3 flex gap-2">
                  <button className="btn-secondary flex-1 text-xs" onClick={() => setServiceModal('service')}>
                    <Plus className="h-3.5 w-3.5" /> Service
                  </button>
                  <button className="btn-secondary flex-1 text-xs" onClick={() => setServiceModal('package')}>
                    <Plus className="h-3.5 w-3.5" /> Package
                  </button>
                </div>
              ) : null}
            </Card>
          </div>
        </div>
      ) : null}

      {/* -------------------------------- Boarding tab --------------------------------- */}
      {tab === 'boarding' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Kennel capacity" value={boarding?.capacity || 0} icon={Tent} tone="blue" hint={`${kennels.length} units`} />
            <Stat label="Pets staying" value={boarding?.occupied || 0} icon={Dog} tone="green" hint="Currently checked in" />
            <Stat label="Occupancy" value={`${boarding?.occupancyPct || 0}%`} icon={Moon} tone={boarding?.occupancyPct >= 85 ? 'red' : 'amber'} hint="Live occupancy" />
            <Stat label="Upcoming" value={upcoming.length} icon={CalendarDays} tone="violet" hint="Reserved check-ins" />
          </div>

          <div className="grid gap-4 xl:grid-cols-[1fr_360px]">
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
                <SectionTitle title="Kennels & rooms" subtitle="Live occupancy, allergies and care logs" icon={DoorOpen} />
                <button className="btn-ghost text-xs" onClick={loadBoarding}>
                  Refresh
                </button>
              </div>
              {boardingLoading ? (
                <Spinner label="Loading occupancy…" />
              ) : kennels.length === 0 ? (
                <EmptyState icon={Tent} title="No kennels configured" hint="Add a kennel or room to start boarding." action={<button className="btn-primary" onClick={() => setKennelModal(true)}>Add kennel</button>} />
              ) : (
                <div className="grid gap-3 p-4 sm:grid-cols-2">
                  {kennels.map((k: any) => {
                    const stay = kennelOccupied(k);
                    return (
                      <div key={k.id} className={cn('rounded-2xl border p-3.5', stay ? 'border-brand-200 bg-brand-50/40' : 'border-slate-200 bg-white')}>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-bold text-ink">{k.name}</div>
                            <div className="text-[11px] text-slate-500">
                              {prettyStatus(k.type)} · capacity {k.capacity} · {inr(k.dailyRate)}/night
                            </div>
                          </div>
                          <Badge tone={stay ? 'green' : 'slate'}>{stay ? 'Occupied' : 'Available'}</Badge>
                        </div>
                        {stay ? (
                          <div className="mt-3">
                            <div className="text-xs font-semibold">{stay.pet?.name} <span className="font-normal text-slate-500">· {stay.customer?.name}</span></div>
                            <div className="mt-0.5 text-[11px] text-slate-500">
                              In {dateFmt(stay.checkIn)} · out {dateFmt(stay.checkOut)}
                            </div>
                            <div className="mt-2 flex gap-1.5">
                              <button className="btn-secondary flex-1 text-xs" onClick={() => openStayDetail(stay)}>
                                <ClipboardList className="h-3.5 w-3.5" /> Care
                              </button>
                              <button className="btn-primary flex-1 text-xs" onClick={() => openCheckout(stay)}>
                                Check out
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="mt-3 flex items-center justify-between">
                            <span className="text-[11px] text-slate-500">Ready for check-in</span>
                            <button className="btn-ghost text-xs" onClick={openStay}>
                              <Plus className="h-3.5 w-3.5" /> Reserve
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-slate-100 px-4 py-3">
                <SectionTitle title="Reservations" subtitle="Consent and vaccination checks before check-in" icon={CalendarDays} />
              </div>
              {upcoming.length === 0 ? (
                <EmptyState icon={CalendarDays} title="No upcoming stays" hint="New reservations appear here." />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {upcoming.map((s: any) => (
                    <li key={s.id} className="p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold">{s.pet?.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.customer?.name} · {s.kennel?.name || kennels.find((k: any) => k.id === s.kennelId)?.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {dateFmt(s.checkIn)} → {dateFmt(s.checkOut)}
                          </div>
                        </div>
                        <Badge tone={statusTone(s.status)}>{prettyStatus(s.status)}</Badge>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {s.consent ? <Badge tone="green">Consent</Badge> : <Badge tone="amber">Consent needed</Badge>}
                        {s.vaccinationVerified ? <Badge tone="green">Vaccines verified</Badge> : <Badge tone="amber">Vaccines unverified</Badge>}
                      </div>
                      <div className="mt-2 flex gap-1.5">
                        <button className="btn-secondary flex-1 text-xs" onClick={() => openStayDetail(s)}>
                          Details
                        </button>
                        <button className="btn-primary flex-1 text-xs" onClick={() => checkInStay(s)} disabled={busy}>
                          Check in
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      ) : null}

      {/* --------------------------------- Vet tab ------------------------------------ */}
      {tab === 'vet' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3">
              <SectionTitle
                title={dateFmt(vetDate, 'long')}
                subtitle={`${queue.length} in queue · ${appts.filter((a: any) => a.status === 'completed').length} completed`}
                icon={Stethoscope}
              />
              <div className="flex gap-2">
                <button className="btn-secondary text-xs" onClick={() => setVetStatus({ id: '' }, '')} style={{ display: 'none' }} />
                <button className="btn-ghost text-xs" onClick={() => loadVet(vetDate)}>
                  Refresh
                </button>
                <button className="btn-primary text-xs" onClick={() => { setVetForm((f: any) => ({ ...f, isWalkIn: true, date: vetDate })); openVet(); }}>
                  <Plus className="h-3.5 w-3.5" /> Walk-in
                </button>
              </div>
            </div>
            {vetLoading ? (
              <Spinner label="Loading queue…" />
            ) : appts.length === 0 ? (
              <EmptyState icon={Stethoscope} title="No vet appointments" hint="Book a consultation or add a walk-in." action={<button className="btn-primary" onClick={openVet}>New visit</button>} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {appts.map((a: any) => (
                  <li key={a.id} className="p-4">
                    <div className="flex flex-wrap items-start gap-3">
                      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-700">
                        {a.queueNo ? <span className="text-base font-extrabold">#{a.queueNo}</span> : <Clock className="h-5 w-5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-ink">{a.pet?.name}</span>
                          <span className="text-xs text-slate-500">{a.pet?.species}{a.pet?.breed ? ` · ${a.pet.breed}` : ''}</span>
                          <Badge tone={statusTone(a.status)}>{prettyStatus(a.status)}</Badge>
                          {a.isWalkIn ? <Badge tone="amber">Walk-in</Badge> : null}
                          <Badge tone="slate">{prettyStatus(a.type)}</Badge>
                        </div>
                        <div className="mt-1 text-xs text-slate-600">
                          {a.customer?.name} · {a.customer?.phone} · {a.startTime}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span>Vet: {a.vet?.name || 'Unassigned'}</span>
                          {a.pet?.allergies ? <span className="text-red-600">Allergy: {a.pet.allergies}</span> : null}
                          {a.pet?.weightKg ? <span>{a.pet.weightKg} kg</span> : null}
                        </div>
                        {a.reason ? <div className="mt-1 text-[11px] text-slate-500">Reason: {a.reason}</div> : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {a.status === 'waiting' || a.status === 'booked' ? (
                          <button className="btn-secondary text-xs" onClick={() => setVetStatus(a, 'in_consultation')}>
                            <Stethoscope className="h-3.5 w-3.5" /> Start
                          </button>
                        ) : null}
                        {['waiting', 'booked', 'in_consultation'].includes(a.status) ? (
                          <button className="btn-primary text-xs" onClick={() => openVisitComplete(a)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                          </button>
                        ) : null}
                        {user?.role === 'VETERINARIAN' && a.status !== 'completed' ? (
                          <button className="btn-secondary text-xs" onClick={() => openRecord(a)}>
                            <ClipboardList className="h-3.5 w-3.5" /> Record
                          </button>
                        ) : null}
                        {a.status !== 'completed' && a.status !== 'cancelled' ? (
                          <button className="btn-ghost text-xs" onClick={() => setVetStatus(a, 'cancelled')}>
                            <X className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="space-y-4">
            <Card className="p-4">
              <SectionTitle title="Clinical history" subtitle="Review a pet's records and vitals" icon={ClipboardList} />
              <div className="mt-3 space-y-2">
                <select className="input" value={historyPetId} onChange={(e) => { setHistoryPetId(e.target.value); setHistory([]); if (e.target.value) loadHistory(e.target.value); }}>
                  <option value="">Select a pet…</option>
                  {pets.map((p) => (
                    <option key={p.id} value={p.id}>{petLabel(p)}</option>
                  ))}
                </select>
                {historyPet ? (
                  <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <div className="font-semibold text-ink">{historyPet.name}</div>
                    <div>{petAge(historyPet.dob)} · {historyPet.species} {historyPet.breed || ''}</div>
                    {historyPet.allergies ? <div className="text-red-600">Allergies: {historyPet.allergies}</div> : null}
                  </div>
                ) : null}
                {user?.role === 'VETERINARIAN' ? (
                  <button className="btn-primary w-full text-xs" onClick={() => openRecord()} disabled={!historyPetId && !pets.length}>
                    <Plus className="h-3.5 w-3.5" /> Add clinical record
                  </button>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                    Clinical records can be created or amended only by an authorized veterinarian.
                  </div>
                )}
              </div>
              {historyLoading ? (
                <Spinner label="Loading history…" />
              ) : history.length ? (
                <ul className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {history.map((m: any) => (
                    <li key={m.id} className="rounded-xl border border-slate-100 p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-semibold">{m.diagnosis || prettyStatus(m.type)}</div>
                        <span className="text-[10px] text-slate-500">{dateFmt(m.visitDate)}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">{m.vet?.name || 'Vet'} · {m.branch?.name || ''}</div>
                      {m.chiefComplaint ? <div className="mt-1 text-[11px]"><span className="text-slate-500">Complaint:</span> {m.chiefComplaint}</div> : null}
                      {m.prescription ? <div className="mt-0.5 text-[11px]"><span className="text-slate-500">Rx:</span> {m.prescription}</div> : null}
                      {m.followUpDate ? <div className="mt-1"><Badge tone="amber">Follow-up {dateFmt(m.followUpDate)}</Badge></div> : null}
                    </li>
                  ))}
                </ul>
              ) : historyPetId && !historyLoading ? (
                <div className="mt-3 text-xs text-slate-500">No clinical records for this pet.</div>
              ) : null}
            </Card>
            <Card className="p-4">
              <SectionTitle title="Veterinarians" subtitle="Consultation team" icon={Stethoscope} />
              <ul className="mt-3 space-y-2">
                {vets.map((v: any) => (
                  <li key={v.id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
                    <Avatar name={v.name} size={28} />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold">{v.name}</div>
                      <div className="truncate text-[10px] text-slate-500">{v.qualification || v.clinicalRegistration || v.branch?.name || ''}</div>
                    </div>
                  </li>
                ))}
                {!vets.length ? <li className="text-xs text-slate-500">No veterinarians configured.</li> : null}
              </ul>
            </Card>
          </div>
        </div>
      ) : null}

      {/* ------------------------------- Booking modal ------------------------------- */}
      <Modal
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        title="Book grooming"
        subtitle="Double-booking is blocked per groomer and time slot."
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setBookOpen(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveBooking} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Scissors className="h-4 w-4" />} Book appointment
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pet" required className="sm:col-span-2">
            <select className="input" value={bookForm.petId} onChange={(e) => onBookPet(e.target.value)}>
              <option value="">Select pet…</option>
              {pets.map((p) => (
                <option key={p.id} value={p.id}>{petLabel(p)}</option>
              ))}
            </select>
            {selectedPet?.allergies ? <p className="mt-1 text-[11px] font-medium text-red-600">Allergy alert: {selectedPet.allergies}</p> : null}
          </Field>
          <Field label="Service" required>
            <select className="input" value={bookForm.serviceId} onChange={(e) => onBookService(e.target.value)}>
              <option value="">Select service…</option>
              {groomServices.map((s: any) => (
                <option key={s.id} value={s.id}>{s.name} · {inr(s.price)} · {s.durationMin}m</option>
              ))}
            </select>
          </Field>
          <Field label="Groomer">
            <select className="input" value={bookForm.groomerId} onChange={(e) => setBookForm({ ...bookForm, groomerId: e.target.value })}>
              <option value="">Any available</option>
              {groomers.map((g: any) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Date" required>
            <input className="input" type="date" value={bookForm.date} onChange={(e) => setBookForm({ ...bookForm, date: e.target.value })} />
          </Field>
          <Field label="Start time" required>
            <input className="input" type="time" value={bookForm.startTime} onChange={(e) => setBookForm({ ...bookForm, startTime: e.target.value })} />
          </Field>
          <Field label="Price (₹)">
            <input className="input" type="number" value={bookForm.price} onChange={(e) => setBookForm({ ...bookForm, price: e.target.value })} />
          </Field>
          <Field label="Use prepaid package" hint={petPackages.length ? 'Active packages for this owner' : 'No active packages'}>
            <select className="input" value={bookForm.packageBuyId} onChange={(e) => setBookForm({ ...bookForm, packageBuyId: e.target.value })}>
              <option value="">Pay per session</option>
              {petPackages.map((b: any) => (
                <option key={b.id} value={b.id}>
                  {b.package?.name} · {b.sessionsTotal - b.sessionsUsed} left
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <textarea className="input min-h-[60px]" value={bookForm.notes} onChange={(e) => setBookForm({ ...bookForm, notes: e.target.value })} placeholder="Coat condition, matting, behavioural notes…" />
          </Field>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
            <input type="checkbox" checked={!!bookForm.consent} onChange={(e) => setBookForm({ ...bookForm, consent: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" />
            <span>
              <span className="font-medium">Grooming consent recorded</span>
              <span className="ml-1 text-xs text-slate-500">Owner agrees to grooming, handling and photos. Required before completion.</span>
            </span>
          </label>
        </div>
      </Modal>

      {/* ------------------------------- Complete modal ------------------------------- */}
      <Modal
        open={!!completeAppt}
        onClose={() => setCompleteAppt(null)}
        title="Complete grooming"
        subtitle={completeAppt ? `${completeAppt.pet?.name} · ${completeAppt.service?.name}` : ''}
        width="max-w-xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setCompleteAppt(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={finishGrooming} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Complete & bill
            </button>
          </>
        }
      >
        {completeAppt ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Owner: {completeAppt.customer?.name} · Consent: {completeAppt.consent ? 'recorded' : 'missing'}
            </div>
            {completeAppt.packageBuyId ? (
              <label className="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-sm">
                <input type="checkbox" checked={!!completeForm.usePackage} onChange={(e) => setCompleteForm({ ...completeForm, usePackage: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-violet-600" />
                Deduct one session from the prepaid package (no invoice)
              </label>
            ) : null}
            <Field label="Service price (₹)">
              <input className="input" type="number" value={completeForm.price} onChange={(e) => setCompleteForm({ ...completeForm, price: e.target.value })} />
            </Field>
            {!completeForm.usePackage ? (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={!!completeForm.paid} onChange={(e) => setCompleteForm({ ...completeForm, paid: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
                  Collect payment now
                </label>
                {completeForm.paid ? (
                  <Field label="Payment method">
                    <select className="input" value={completeForm.method} onChange={(e) => setCompleteForm({ ...completeForm, method: e.target.value })}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                      <option value="advance">Advance balance</option>
                    </select>
                  </Field>
                ) : null}
              </>
            ) : null}
            <Field label="Staff notes">
              <textarea className="input min-h-[60px]" value={completeForm.staffNotes} onChange={(e) => setCompleteForm({ ...completeForm, staffNotes: e.target.value })} />
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Owner feedback">
                <input className="input" value={completeForm.feedback} onChange={(e) => setCompleteForm({ ...completeForm, feedback: e.target.value })} />
              </Field>
              <Field label="Rating (1–5)">
                <select className="input" value={completeForm.rating} onChange={(e) => setCompleteForm({ ...completeForm, rating: e.target.value })}>
                  {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{r} star{r > 1 ? 's' : ''}</option>)}
                </select>
              </Field>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* ------------------------------ Service modals ------------------------------- */}
      <Modal
        open={serviceModal === 'service'}
        onClose={() => setServiceModal(null)}
        title="New grooming service"
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setServiceModal(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveService} disabled={busy}>Add service</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name" required><input className="input" value={serviceForm.name} onChange={(e) => setServiceForm({ ...serviceForm, name: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Duration (min)"><input className="input" type="number" value={serviceForm.durationMin} onChange={(e) => setServiceForm({ ...serviceForm, durationMin: e.target.value })} /></Field>
            <Field label="Price (₹)" required><input className="input" type="number" value={serviceForm.price} onChange={(e) => setServiceForm({ ...serviceForm, price: e.target.value })} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="GST %"><input className="input" type="number" value={serviceForm.gstRate} onChange={(e) => setServiceForm({ ...serviceForm, gstRate: e.target.value })} /></Field>
            <Field label="SAC"><input className="input" value={serviceForm.sac} onChange={(e) => setServiceForm({ ...serviceForm, sac: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      <Modal
        open={serviceModal === 'package'}
        onClose={() => setServiceModal(null)}
        title="New prepaid package"
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setServiceModal(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={savePackage} disabled={busy}>Add package</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Package name" required><input className="input" value={packageForm.name} onChange={(e) => setPackageForm({ ...packageForm, name: e.target.value })} placeholder="e.g. 5-session bath pack" /></Field>
          <Field label="Service">
            <select className="input" value={packageForm.serviceId} onChange={(e) => setPackageForm({ ...packageForm, serviceId: e.target.value })}>
              <option value="">Any grooming service</option>
              {groomServices.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Sessions"><input className="input" type="number" value={packageForm.sessions} onChange={(e) => setPackageForm({ ...packageForm, sessions: e.target.value })} /></Field>
            <Field label="Price (₹)"><input className="input" type="number" value={packageForm.price} onChange={(e) => setPackageForm({ ...packageForm, price: e.target.value })} /></Field>
            <Field label="Validity days"><input className="input" type="number" value={packageForm.validityDays} onChange={(e) => setPackageForm({ ...packageForm, validityDays: e.target.value })} /></Field>
          </div>
        </div>
      </Modal>

      {/* ------------------------------- Boarding modals ------------------------------ */}
      <Modal
        open={stayOpen}
        onClose={() => setStayOpen(false)}
        title="New boarding reservation"
        subtitle="Overlapping stays are blocked per kennel."
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setStayOpen(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveStay} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Tent className="h-4 w-4" />} Reserve stay
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pet" required className="sm:col-span-2">
            <select className="input" value={stayForm.petId} onChange={(e) => setStayForm({ ...stayForm, petId: e.target.value })}>
              <option value="">Select pet…</option>
              {pets.map((p) => <option key={p.id} value={p.id}>{petLabel(p)}</option>)}
            </select>
            {selectedStayPet?.allergies ? <p className="mt-1 text-[11px] font-medium text-red-600">Allergy alert: {selectedStayPet.allergies}</p> : null}
          </Field>
          <Field label="Kennel / room" required>
            <select className="input" value={stayForm.kennelId} onChange={(e) => onStayKennel(e.target.value)}>
              <option value="">Select kennel…</option>
              {kennels.filter((k: any) => k.isActive !== false).map((k: any) => (
                <option key={k.id} value={k.id}>{k.name} · {prettyStatus(k.type)} · {inr(k.dailyRate)}/night</option>
              ))}
            </select>
          </Field>
          <Field label="Daily rate (₹)">
            <input className="input" type="number" value={stayForm.dailyRate} onChange={(e) => setStayForm({ ...stayForm, dailyRate: e.target.value })} />
          </Field>
          <Field label="Check-in" required>
            <input className="input" type="datetime-local" value={stayForm.checkIn} onChange={(e) => setStayForm({ ...stayForm, checkIn: e.target.value })} />
          </Field>
          <Field label="Check-out" required>
            <input className="input" type="datetime-local" value={stayForm.checkOut} onChange={(e) => setStayForm({ ...stayForm, checkOut: e.target.value })} />
          </Field>
          <Field label="Deposit (₹)">
            <input className="input" type="number" value={stayForm.deposit} onChange={(e) => setStayForm({ ...stayForm, deposit: e.target.value })} />
          </Field>
          <Field label="Emergency contact">
            <input className="input" value={stayForm.emergencyContact} onChange={(e) => setStayForm({ ...stayForm, emergencyContact: e.target.value })} placeholder="Defaults to owner phone" />
          </Field>
          <Field label="Food plan" className="sm:col-span-2">
            <textarea className="input min-h-[55px]" value={stayForm.foodPlan} onChange={(e) => setStayForm({ ...stayForm, foodPlan: e.target.value })} placeholder="Brand, quantity, timing, treats…" />
          </Field>
          <Field label="Medication plan" className="sm:col-span-2">
            <textarea className="input min-h-[55px]" value={stayForm.medicationPlan} onChange={(e) => setStayForm({ ...stayForm, medicationPlan: e.target.value })} />
          </Field>
          <Field label="Special instructions" className="sm:col-span-2">
            <textarea className="input min-h-[55px]" value={stayForm.specialInstructions} onChange={(e) => setStayForm({ ...stayForm, specialInstructions: e.target.value })} />
          </Field>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
            <input type="checkbox" checked={!!stayForm.consent} onChange={(e) => setStayForm({ ...stayForm, consent: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" />
            <span><span className="font-medium">Boarding consent signed</span><span className="block text-[11px] text-slate-500">Required before check-in.</span></span>
          </label>
          <label className="flex items-start gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
            <input type="checkbox" checked={!!stayForm.vaccinationVerified} onChange={(e) => setStayForm({ ...stayForm, vaccinationVerified: e.target.checked })} className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600" />
            <span><span className="font-medium">Vaccinations verified</span><span className="block text-[11px] text-slate-500">Records checked and valid.</span></span>
          </label>
        </div>
      </Modal>

      <Modal
        open={!!stayDetail}
        onClose={() => setStayDetail(null)}
        title={stayDetail ? `${stayDetail.pet?.name} · ${stayDetail.kennel?.name}` : 'Stay'}
        subtitle={stayDetail ? `${stayDetail.customer?.name} · ${dateFmt(stayDetail.checkIn)} → ${dateFmt(stayDetail.checkOut)} · ${prettyStatus(stayDetail.status)}` : ''}
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setStayDetail(null)}>Close</button>
            {stayDetail?.status === 'reserved' ? (
              <button className="btn-primary" onClick={() => { checkInStay(stayDetail); setStayDetail(null); }} disabled={busy}>Check in</button>
            ) : null}
            {stayDetail?.status === 'checked_in' ? (
              <button className="btn-primary" onClick={() => { openCheckout(stayDetail); setStayDetail(null); }}>Check out & bill</button>
            ) : null}
          </>
        }
      >
        {stayDetail ? (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Daily rate</div>
                <div className="text-sm font-semibold">{inr(stayDetail.dailyRate)}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Deposit</div>
                <div className="text-sm font-semibold">{inr(stayDetail.deposit)} {stayDetail.depositReceived ? '· received' : ''}</div>
              </div>
              <div className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Vaccines</div>
                <div className="text-sm font-semibold">{stayDetail.vaccinationVerified ? 'Verified' : 'Not verified'}</div>
              </div>
            </div>
            {stayDetail.pet?.allergies ? <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">Allergy: {stayDetail.pet.allergies}</div> : null}
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Food plan</div><div>{stayDetail.foodPlan || '—'}</div></div>
              <div><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Medication</div><div>{stayDetail.medicationPlan || '—'}</div></div>
              <div className="sm:col-span-2"><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Special instructions</div><div>{stayDetail.specialInstructions || '—'}</div></div>
              <div><div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Emergency contact</div><div>{stayDetail.emergencyContact || '—'}</div></div>
            </div>
            <div>
              <SectionTitle title="Care logs" subtitle="Feeding, medication, walks and photos" icon={ClipboardList} />
              <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto pr-1">
                {(stayDetail.careLogs || []).map((l: any) => (
                  <li key={l.id} className="rounded-xl border border-slate-100 px-3 py-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold capitalize">{l.type}</span>
                      <span className="text-[10px] text-slate-500">{dateFmt(l.createdAt, 'time')} · {dateFmt(l.createdAt)}</span>
                    </div>
                    {l.notes ? <div className="text-[11px] text-slate-600">{l.notes}</div> : null}
                    {l.photoUrl ? <a className="text-[11px] font-semibold text-brand-600" href={l.photoUrl} target="_blank" rel="noreferrer">View photo</a> : null}
                  </li>
                ))}
                {!(stayDetail.careLogs || []).length ? <li className="text-xs text-slate-500">No care logs yet.</li> : null}
              </ul>
              {stayDetail.status === 'checked_in' ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-[130px_1fr_auto]">
                  <select className="input" value={careForm.type} onChange={(e) => setCareForm({ ...careForm, type: e.target.value })}>
                    {CARE_TYPES.map((t) => <option key={t} value={t}>{prettyStatus(t)}</option>)}
                  </select>
                  <input className="input" value={careForm.notes} onChange={(e) => setCareForm({ ...careForm, notes: e.target.value })} placeholder="Notes for this care log…" />
                  <button className="btn-primary" onClick={addCareLog} disabled={busy}><Plus className="h-4 w-4" /> Add</button>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!checkoutStay}
        onClose={() => setCheckoutStay(null)}
        title="Check out & bill"
        subtitle={checkoutStay ? `${checkoutStay.pet?.name} · ${checkoutStay.kennel?.name}` : ''}
        width="max-w-lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setCheckoutStay(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={finishCheckout} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Check out
            </button>
          </>
        }
      >
        {checkoutStay ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 p-3 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">{checkoutTotal.days} nights × {inr(checkoutStay.dailyRate)}</span><span className="font-semibold">{inr(checkoutTotal.board)}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-slate-500">Extras</span><span className="font-semibold">{inr(checkoutTotal.extras)}</span></div>
              <div className="mt-1 flex justify-between"><span className="text-slate-500">Deposit applied</span><span className="font-semibold text-emerald-600">− {inr(checkoutTotal.deposit)}</span></div>
              <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base"><span className="font-bold">Balance due</span><span className="font-extrabold">{inr(checkoutTotal.due)}</span></div>
            </div>
            <Field label="Check-out date & time"><input className="input" type="datetime-local" value={checkoutForm.checkOut} onChange={(e) => setCheckoutForm({ ...checkoutForm, checkOut: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Extra charges (₹)"><input className="input" type="number" value={checkoutForm.extraCharges} onChange={(e) => setCheckoutForm({ ...checkoutForm, extraCharges: e.target.value })} /></Field>
              <Field label="Deposit applied (₹)"><input className="input" type="number" value={checkoutForm.depositApplied} onChange={(e) => setCheckoutForm({ ...checkoutForm, depositApplied: e.target.value })} /></Field>
            </div>
            <Field label="Extras description"><input className="input" value={checkoutForm.extraNotes} onChange={(e) => setCheckoutForm({ ...checkoutForm, extraNotes: e.target.value })} placeholder="Food, medication, grooming…" /></Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!checkoutForm.paid} onChange={(e) => setCheckoutForm({ ...checkoutForm, paid: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
              Collect balance now
            </label>
            {checkoutForm.paid ? (
              <Field label="Payment method">
                <select className="input" value={checkoutForm.method} onChange={(e) => setCheckoutForm({ ...checkoutForm, method: e.target.value })}>
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="advance">Advance balance</option>
                </select>
              </Field>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        open={kennelModal}
        onClose={() => setKennelModal(false)}
        title="Add kennel / room"
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setKennelModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveKennel} disabled={busy}>Add</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Name" required><input className="input" value={kennelForm.name} onChange={(e) => setKennelForm({ ...kennelForm, name: e.target.value })} placeholder="e.g. Suite 1" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Type">
              <select className="input" value={kennelForm.type} onChange={(e) => setKennelForm({ ...kennelForm, type: e.target.value })}>
                <option value="kennel">Kennel</option>
                <option value="room">Room</option>
                <option value="suite">Suite</option>
                <option value="cattery">Cattery</option>
              </select>
            </Field>
            <Field label="Capacity"><input className="input" type="number" value={kennelForm.capacity} onChange={(e) => setKennelForm({ ...kennelForm, capacity: e.target.value })} /></Field>
          </div>
          <Field label="Daily rate (₹)"><input className="input" type="number" value={kennelForm.dailyRate} onChange={(e) => setKennelForm({ ...kennelForm, dailyRate: e.target.value })} /></Field>
          <Field label="Notes"><input className="input" value={kennelForm.notes} onChange={(e) => setKennelForm({ ...kennelForm, notes: e.target.value })} /></Field>
        </div>
      </Modal>

      {/* --------------------------------- Vet modals -------------------------------- */}
      <Modal
        open={vetOpen}
        onClose={() => setVetOpen(false)}
        title="New veterinary visit"
        subtitle="Walk-ins receive a queue number automatically."
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setVetOpen(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveVetAppt} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Stethoscope className="h-4 w-4" />} {vetForm.isWalkIn ? 'Add walk-in' : 'Book visit'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pet" required className="sm:col-span-2">
            <select className="input" value={vetForm.petId} onChange={(e) => setVetForm({ ...vetForm, petId: e.target.value })}>
              <option value="">Select pet…</option>
              {pets.map((p) => <option key={p.id} value={p.id}>{petLabel(p)}</option>)}
            </select>
          </Field>
          <Field label="Veterinarian">
            <select className="input" value={vetForm.vetId} onChange={(e) => setVetForm({ ...vetForm, vetId: e.target.value })}>
              <option value="">Unassigned</option>
              {vets.map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
          <Field label="Type">
            <select className="input" value={vetForm.type} onChange={(e) => setVetForm({ ...vetForm, type: e.target.value })}>
              {VET_TYPES.map((t) => <option key={t} value={t}>{prettyStatus(t)}</option>)}
            </select>
          </Field>
          <Field label="Date" required><input className="input" type="date" value={vetForm.date} onChange={(e) => setVetForm({ ...vetForm, date: e.target.value })} /></Field>
          <Field label="Time"><input className="input" type="time" value={vetForm.startTime} onChange={(e) => setVetForm({ ...vetForm, startTime: e.target.value })} disabled={vetForm.isWalkIn} /></Field>
          <Field label="Reason" className="sm:col-span-2"><textarea className="input min-h-[60px]" value={vetForm.reason} onChange={(e) => setVetForm({ ...vetForm, reason: e.target.value })} placeholder="Symptoms, duration, owner concerns…" /></Field>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm sm:col-span-2">
            <input type="checkbox" checked={!!vetForm.isWalkIn} onChange={(e) => setVetForm({ ...vetForm, isWalkIn: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
            <span><span className="font-medium">Walk-in</span><span className="ml-1 text-xs text-slate-500">Add to today's queue with the next number.</span></span>
          </label>
        </div>
      </Modal>

      <Modal
        open={!!visitComplete}
        onClose={() => setVisitComplete(null)}
        title="Complete visit"
        subtitle={visitComplete ? `${visitComplete.pet?.name} · ${visitComplete.customer?.name}` : ''}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setVisitComplete(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={finishVisit} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Complete
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            Clinical notes are saved separately from billing. Only a veterinarian can add or amend clinical records.
          </div>
          <Field label="Consultation fee (₹)"><input className="input" type="number" value={visitForm.consultationFee} onChange={(e) => setVisitForm({ ...visitForm, consultationFee: e.target.value })} /></Field>
          <Field label="GST %"><input className="input" type="number" value={visitForm.gstRate} onChange={(e) => setVisitForm({ ...visitForm, gstRate: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!!visitForm.paid} onChange={(e) => setVisitForm({ ...visitForm, paid: e.target.checked })} className="h-4 w-4 rounded border-slate-300 text-brand-600" />
            Collect consultation fee now
          </label>
          {visitForm.paid ? (
            <Field label="Payment method">
              <select className="input" value={visitForm.method} onChange={(e) => setVisitForm({ ...visitForm, method: e.target.value })}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="advance">Advance balance</option>
              </select>
            </Field>
          ) : null}
          {user?.role === 'VETERINARIAN' ? (
            <button className="btn-secondary w-full" onClick={() => { setVisitComplete(null); openRecord(visitComplete); }}>
              <ClipboardList className="h-4 w-4" /> Add clinical record instead
            </button>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        title="Clinical record"
        subtitle="Restricted to authorized veterinarians. Amendments are audit-logged."
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setRecordOpen(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveRecord} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardList className="h-4 w-4" />} Save record
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pet" required>
            <select className="input" value={recordForm.petId} onChange={(e) => setRecordForm({ ...recordForm, petId: e.target.value })}>
              <option value="">Select pet…</option>
              {pets.map((p) => <option key={p.id} value={p.id}>{petLabel(p)}</option>)}
            </select>
          </Field>
          <Field label="Visit date"><input className="input" type="date" value={recordForm.visitDate} onChange={(e) => setRecordForm({ ...recordForm, visitDate: e.target.value })} /></Field>
          <Field label="Visit type">
            <select className="input" value={recordForm.type} onChange={(e) => setRecordForm({ ...recordForm, type: e.target.value })}>
              {VET_TYPES.map((t) => <option key={t} value={t}>{prettyStatus(t)}</option>)}
            </select>
          </Field>
          <Field label="Follow-up date"><input className="input" type="date" value={recordForm.followUpDate} onChange={(e) => setRecordForm({ ...recordForm, followUpDate: e.target.value })} /></Field>
          <Field label="Chief complaint" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.chiefComplaint} onChange={(e) => setRecordForm({ ...recordForm, chiefComplaint: e.target.value })} /></Field>
          <Field label="Examination" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.examination} onChange={(e) => setRecordForm({ ...recordForm, examination: e.target.value })} /></Field>
          <Field label="Temperature (°C)"><input className="input" type="number" step="0.1" value={recordForm.temperature} onChange={(e) => setRecordForm({ ...recordForm, temperature: e.target.value })} /></Field>
          <Field label="Weight (kg)"><input className="input" type="number" step="0.1" value={recordForm.weightKg} onChange={(e) => setRecordForm({ ...recordForm, weightKg: e.target.value })} /></Field>
          <Field label="Diagnosis" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.diagnosis} onChange={(e) => setRecordForm({ ...recordForm, diagnosis: e.target.value })} /></Field>
          <Field label="Prescription" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.prescription} onChange={(e) => setRecordForm({ ...recordForm, prescription: e.target.value })} placeholder="Medicine, dose, frequency, duration…" /></Field>
          <Field label="Treatment" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.treatment} onChange={(e) => setRecordForm({ ...recordForm, treatment: e.target.value })} /></Field>
          <Field label="Lab report / findings" className="sm:col-span-2"><textarea className="input min-h-[55px]" value={recordForm.labReport} onChange={(e) => setRecordForm({ ...recordForm, labReport: e.target.value })} /></Field>
          <Field label="Notes" className="sm:col-span-2"><textarea className="input min-h-[45px]" value={recordForm.notes} onChange={(e) => setRecordForm({ ...recordForm, notes: e.target.value })} /></Field>
        </div>
      </Modal>

      {/* ---------------------------------- Confirm ---------------------------------- */}
      <ConfirmDialog
        open={!!cancelAppt}
        title="Cancel grooming appointment"
        message={cancelAppt ? `${cancelAppt.pet?.name} · ${cancelAppt.service?.name} at ${cancelAppt.startTime}. The slot will be released.` : ''}
        confirmLabel="Cancel appointment"
        danger
        busy={busy}
        onConfirm={cancelGroom}
        onClose={() => setCancelAppt(null)}
      />

      {/* ---------------------------------- Invoice ---------------------------------- */}
      <Modal
        open={!!bill}
        onClose={() => setBill(null)}
        title={bill ? `Invoice ${bill.invoiceNo}` : 'Invoice'}
        width="max-w-5xl"
        footer={
          <>
            <div className="mr-auto flex items-center gap-1 rounded-xl bg-slate-100 p-1">
              {(['80mm', 'a5', 'a4'] as InvoiceFormat[]).map((f) => (
                <button key={f} className={cn('rounded-lg px-2.5 py-1 text-xs font-semibold', billFormat === f ? 'bg-white shadow-sm' : 'text-slate-500')} onClick={() => setBillFormat(f)}>
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <button className="btn-secondary" onClick={() => setBill(null)}>Close</button>
            <button className="btn-primary" onClick={() => { if ((window as any).petzone?.print) (window as any).petzone.print(); else window.print(); }}>Print</button>
          </>
        }
      >
        {bill ? <InvoiceView invoice={bill} format={billFormat} /> : null}
      </Modal>
    </div>
  );
}

function IndianRupeeIcon() {
  return <span className="text-[10px] font-bold">₹</span>;
}
