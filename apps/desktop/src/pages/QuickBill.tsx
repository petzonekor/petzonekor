import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Barcode,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  History,
  Loader2,
  Minus,
  Package,
  PawPrint,
  PauseCircle,
  Pencil,
  Phone,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { amountInWords, calcLine, sumLines } from '../lib/gst';
import {
  enqueueInvoice,
  getCachedCatalogueFor,
  getOutbox,
  isOnline,
  removeFromOutbox,
  syncOutbox,
} from '../lib/offline';
import { dateFmt, inr, num } from '../lib/format';
import {
  Avatar,
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  KeyHint,
  Modal,
  PageHeader,
  Spinner,
  Tabs,
  cn,
  prettyStatus,
  statusTone,
  useToast,
} from '../components/ui';
import InvoiceView, { InvoiceFormat } from '../components/InvoiceView';

interface CartLine {
  key: string;
  productId?: string;
  description: string;
  hsn?: string;
  qty: number;
  unitPrice: number;
  gstRate: number;
  discount: number;
  refType?: string;
  refId?: string;
  isService?: boolean;
}

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const METHODS = [
  { id: 'cash', label: 'Cash', icon: Banknote },
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'bank', label: 'Bank', icon: Wallet },
  { id: 'advance', label: 'Advance', icon: Wallet },
];

export default function QuickBillPage() {
  const { branchId, organization } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const [tab, setTab] = useState<'bill' | 'unpaid' | 'history' | 'parked'>('bill');
  const [catalogue, setCatalogue] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [loadingCat, setLoadingCat] = useState(true);
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const custRef = useRef<HTMLInputElement>(null);
  const payRef = useRef<HTMLInputElement>(null);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<any>(null);
  const [custQuery, setCustQuery] = useState('');
  const [custResults, setCustResults] = useState<any[]>([]);
  const [custOpen, setCustOpen] = useState(false);
  const [custLoading, setCustLoading] = useState(false);
  const [inclusive, setInclusive] = useState<boolean>(!!organization?.gstInclusive);
  const [orderDiscount, setOrderDiscount] = useState<number | string>('');
  const [notes, setNotes] = useState('');
  const [payments, setPayments] = useState<{ method: string; amount: number | string; ref?: string }[]>([
    { method: 'cash', amount: '' },
  ]);
  const [creditMode, setCreditMode] = useState(false);
  const [busy, setBusy] = useState(false);

  const [successInvoice, setSuccessInvoice] = useState<any>(null);
  const [successFormat, setSuccessFormat] = useState<InvoiceFormat>('a4');
  const [printFormat, setPrintFormat] = useState<InvoiceFormat>('a4');

  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState({ description: '', price: '', gstRate: '18', qty: '1' });

  const [newCustOpen, setNewCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({ name: '', phone: '', email: '', petName: '', species: 'Dog', breed: '' });

  const [unpaid, setUnpaid] = useState<any[]>([]);
  const [unpaidLoading, setUnpaidLoading] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatus, setHistoryStatus] = useState('all');
  const [parked, setParked] = useState<any[]>([]);
  const [parkedLoading, setParkedLoading] = useState(false);
  const [parkLabel, setParkLabel] = useState('');

  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailFormat, setDetailFormat] = useState<InvoiceFormat>('a4');

  const [collectInvoice, setCollectInvoice] = useState<any>(null);
  const [collect, setCollect] = useState({ amount: '', method: 'cash', ref: '' });
  const [collectBusy, setCollectBusy] = useState(false);

  const [returnInvoice, setReturnInvoice] = useState<any>(null);
  const [returnQty, setReturnQty] = useState<Record<string, number | string>>({});
  const [returnReason, setReturnReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [returnBusy, setReturnBusy] = useState(false);

  const [voidInvoice, setVoidInvoice] = useState<any>(null);
  const [voidBusy, setVoidBusy] = useState(false);

  const pending = getOutbox().length;

  /* ------------------------------- catalogue ------------------------------ */
  const loadCatalogue = useCallback(async () => {
    setLoadingCat(true);
    try {
      const [products, svcs] = await Promise.all([
        api.get<any[]>(`/products?take=500&branchId=${branchId}`),
        api.get<any[]>('/grooming/services').catch(() => []),
      ]);
      setCatalogue(Array.isArray(products) ? products : (products as any)?.rows || []);
      setServices(Array.isArray(svcs) ? svcs : []);
    } catch {
      const cached = getCachedCatalogueFor(branchId);
      if (cached) {
        setCatalogue(cached.products || []);
        setServices(cached.services || []);
        toast({ title: 'Using offline catalogue', description: 'Bills will queue and sync when the connection returns.', tone: 'info' });
      }
    } finally {
      setLoadingCat(false);
    }
  }, [branchId, toast]);

  useEffect(() => {
    loadCatalogue();
    setInclusive(!!organization?.gstInclusive);
  }, [loadCatalogue, organization?.gstInclusive]);

  const loadUnpaid = useCallback(async () => {
    setUnpaidLoading(true);
    try {
      const rows = await api.get<any[]>('/invoices/outstanding');
      setUnpaid(rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load unpaid bills', description: e?.message, tone: 'error' });
    } finally {
      setUnpaidLoading(false);
    }
  }, [toast]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await api.get<any>(`/invoices?take=100&branchId=${branchId}`);
      setHistory(res?.rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load bill history', description: e?.message, tone: 'error' });
    } finally {
      setHistoryLoading(false);
    }
  }, [branchId, toast]);

  const loadParked = useCallback(async () => {
    setParkedLoading(true);
    try {
      setParked((await api.get<any[]>(`/invoices/parked?branchId=${branchId}`)) || []);
    } catch {
      setParked([]);
    } finally {
      setParkedLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    if (tab === 'unpaid') loadUnpaid();
    if (tab === 'history') loadHistory();
    if (tab === 'parked') loadParked();
  }, [tab, loadUnpaid, loadHistory, loadParked]);

  /* ------------------------------ customer search ------------------------- */
  useEffect(() => {
    if (!custQuery.trim()) {
      setCustResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setCustLoading(true);
      try {
        const res = await api.get<any>(`/customers?search=${encodeURIComponent(custQuery.trim())}&take=12`);
        setCustResults(res?.rows || []);
      } catch {
        const cached = getCachedCatalogueFor(branchId);
        setCustResults(
          (cached?.customers || []).filter((c: any) =>
            `${c.name} ${c.phone}`.toLowerCase().includes(custQuery.toLowerCase()),
          ).slice(0, 12),
        );
      } finally {
        setCustLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [custQuery, branchId]);

  /* -------------------------------- cart math ----------------------------- */
  const totals = useMemo(() => {
    const lines = cart.map((l) =>
      calcLine({
        qty: l.qty,
        unitPrice: l.unitPrice,
        discount: l.discount,
        gstRate: l.gstRate,
        inclusive,
      }),
    );
    return sumLines(lines, Number(orderDiscount) || 0);
  }, [cart, inclusive, orderDiscount]);

  const paid = useMemo(
    () => (creditMode ? 0 : payments.reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    [creditMode, payments],
  );
  const balance = Math.max(0, Number((totals.total - paid).toFixed(2)));
  const change = Math.max(0, Number((paid - totals.total).toFixed(2)));

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalogue) if (p.category) set.add(p.category);
    return ['all', ...Array.from(set).sort()];
  }, [catalogue]);

  const filtered = useMemo(() => {
    let rows = catalogue.filter((p) => !p.isService);
    if (category !== 'all') rows = rows.filter((p) => p.category === category);
    const term = search.trim().toLowerCase();
    if (term) {
      rows = rows.filter((p) =>
        `${p.name} ${p.sku || ''} ${p.barcode || ''} ${p.brand || ''}`.toLowerCase().includes(term),
      );
    }
    return rows.slice(0, 60);
  }, [catalogue, category, search]);

  const serviceRows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return services
      .filter((s) => s.isActive !== false && (!term || s.name.toLowerCase().includes(term)))
      .slice(0, 20);
  }, [services, search]);

  const addProduct = (p: any, qty = 1) => {
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === p.id && !l.refType);
      if (existing) {
        return prev.map((l) => (l.key === existing.key ? { ...l, qty: Number((l.qty + qty).toFixed(2)) } : l));
      }
      return [
        ...prev,
        {
          key: uid(),
          productId: p.id,
          description: p.name,
          hsn: p.hsn || undefined,
          qty,
          unitPrice: Number(p.sellingPrice) || 0,
          gstRate: Number(p.gstRate) || 0,
          discount: 0,
          isService: !!p.isService,
        },
      ];
    });
  };

  const addService = (s: any) => {
    setCart((prev) => {
      const existing = prev.find((l) => l.refType === 'grooming_service' && l.refId === s.id);
      if (existing) {
        return prev.map((l) => (l.key === existing.key ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        {
          key: uid(),
          description: s.name,
          hsn: s.sac || undefined,
          qty: 1,
          unitPrice: Number(s.price) || 0,
          gstRate: Number(s.gstRate ?? 18),
          discount: 0,
          refType: 'grooming_service',
          refId: s.id,
          isService: true,
        },
      ];
    });
  };

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    setCart((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const removeLine = (key: string) => setCart((prev) => prev.filter((l) => l.key !== key));

  const handleSearchKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const term = search.trim().toLowerCase();
    if (!term) return;
    const exact = catalogue.find(
      (p) =>
        (p.barcode || '').toLowerCase() === term ||
        (p.sku || '').toLowerCase() === term ||
        (p.name || '').toLowerCase() === term,
    );
    if (exact) {
      addProduct(exact);
      setSearch('');
      return;
    }
    const exactService = services.find((s) => s.name.toLowerCase() === term);
    if (exactService) {
      addService(exactService);
      setSearch('');
      return;
    }
    if (filtered.length === 1) {
      addProduct(filtered[0]);
      setSearch('');
      return;
    }
    if (!filtered.length) toast({ title: 'No match', description: `Nothing found for “${search}”.`, tone: 'error' });
  };

  /* --------------------------------- checkout ----------------------------- */
  const resetBill = () => {
    setCart([]);
    setCustomer(null);
    setCustQuery('');
    setPayments([{ method: 'cash', amount: '' }]);
    setOrderDiscount('');
    setNotes('');
    setCreditMode(false);
  };

  const checkout = async () => {
    if (!cart.length) return toast({ title: 'Bill is empty', description: 'Scan or search a product to begin.', tone: 'error' });
    if (balance > 0 && !customer) {
      return toast({ title: 'Customer required', description: 'Select a customer for a credit or partial-payment bill.', tone: 'error' });
    }
    if (paid > totals.total + 0.01) {
      return toast({ title: 'Payment exceeds total', description: `Tendered ${inr(paid)} for a ${inr(totals.total)} bill.`, tone: 'error' });
    }
    const clientId = uid();
    const payload = {
      clientId,
      customerId: customer?.id || null,
      items: cart.map((l) => ({
        productId: l.productId || undefined,
        description: l.description,
        hsn: l.hsn || undefined,
        qty: l.qty,
        unitPrice: l.unitPrice,
        gstRate: l.gstRate,
        discount: l.discount || 0,
        inclusive,
        refType: l.refType || undefined,
        refId: l.refId || undefined,
      })),
      orderDiscount: Number(orderDiscount) || 0,
      inclusive,
      notes: notes || undefined,
      payments: creditMode ? [] : payments.filter((p) => Number(p.amount) > 0).map((p) => ({
        method: p.method,
        amount: Number(p.amount),
        ref: p.ref || undefined,
      })),
    };
    setBusy(true);
    try {
      const invoice = await api.post<any>('/invoices', payload);
      setSuccessInvoice(invoice);
      toast({ title: invoice.duplicate ? 'Bill already saved' : 'Bill saved', description: invoice.invoiceNo, tone: 'success' });
      resetBill();
      loadCatalogue();
    } catch (e: any) {
      if (e?.status === 0) {
        enqueueInvoice({ clientId, label: `${customer?.name || 'Walk-in'} · ${inr(totals.total)}`, branchId, queuedAt: new Date().toISOString(), payload });
        const offlineInvoice = {
          id: clientId,
          invoiceNo: 'PENDING-SYNC',
          date: new Date().toISOString(),
          docType: 'tax_invoice',
          customer: customer || null,
          items: payload.items.map((l, i) => ({
            id: `offline-${i}`,
            description: l.description,
            hsn: l.hsn,
            qty: l.qty,
            unitPrice: l.unitPrice,
            gstRate: l.gstRate,
            ...calcLine({ qty: l.qty, unitPrice: l.unitPrice, discount: l.discount, gstRate: l.gstRate, inclusive }),
          })),
          ...totals,
          total: totals.total,
          paid,
          balance,
          status: balance > 0 ? 'unpaid' : 'paid',
          payments: payload.payments,
          amountInWords: amountInWords(totals.total),
          organization: organization,
          branch: { name: 'Offline bill', upiId: null, code: '—' },
          offline: true,
        };
        setSuccessInvoice(offlineInvoice);
        toast({
          title: 'Saved offline',
          description: 'This bill is in the sync queue. Stock will deduct when the server receives it.',
          tone: 'info',
        });
        resetBill();
      } else {
        toast({ title: 'Bill not saved', description: e?.message, tone: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const parkBill = async () => {
    if (!cart.length) return toast({ title: 'Nothing to park', tone: 'error' });
    const label = parkLabel.trim() || `${customer?.name || 'Walk-in'} · ${inr(totals.total)}`;
    try {
      await api.post('/invoices/parked', {
        label,
        payload: { cart, customerId: customer?.id || null, customerName: customer?.name || null, orderDiscount, notes, inclusive },
      });
      setParkLabel('');
      resetBill();
      toast({ title: 'Bill parked', description: label, tone: 'success' });
      if (tab === 'parked') loadParked();
    } catch (e: any) {
      toast({ title: 'Could not park bill', description: e?.message, tone: 'error' });
    }
  };

  const recallParked = (p: any) => {
    let payload: any = p.payload;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = null;
      }
    }
    if (!payload?.cart) return toast({ title: 'Parked bill is unreadable', tone: 'error' });
    setCart(payload.cart);
    setOrderDiscount(payload.orderDiscount || '');
    setNotes(payload.notes || '');
    setInclusive(!!payload.inclusive);
    setCustomer(payload.customerId ? { id: payload.customerId, name: payload.customerName || 'Customer' } : null);
    setTab('bill');
    api.post(`/invoices/parked/${p.id}/delete`).then(loadParked).catch(() => {});
    toast({ title: 'Bill recalled', description: p.label, tone: 'success' });
  };

  /* -------------------------------- invoice view -------------------------- */
  const openInvoice = async (id: string, collectMode = false) => {
    setDetailLoading(true);
    setDetail({ id });
    try {
      const invoice = await api.get<any>(`/invoices/${id}`);
      setDetail(invoice);
      if (collectMode) {
        setCollectInvoice(invoice);
        setCollect({ amount: String(invoice.balance), method: 'cash', ref: '' });
      }
    } catch (e: any) {
      toast({ title: 'Could not open invoice', description: e?.message, tone: 'error' });
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => {
    const invoiceId = params.get('invoice');
    if (invoiceId) {
      openInvoice(invoiceId, params.get('collect') === '1');
      setParams({}, { replace: true });
    }
    if (params.get('tab') === 'unpaid') setTab('unpaid');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doCollect = async () => {
    if (!collectInvoice) return;
    setCollectBusy(true);
    try {
      const updated = await api.post<any>(`/invoices/${collectInvoice.id}/payments`, {
        method: collect.method,
        amount: Number(collect.amount),
        ref: collect.ref || undefined,
      });
      setCollectInvoice(null);
      if (detail?.id === updated.id) setDetail(updated);
      setUnpaid((rows) => rows.filter((r) => r.id !== updated.id || updated.balance > 0).map((r) => (r.id === updated.id ? updated : r)));
      toast({ title: 'Payment recorded', description: `${inr(Number(collect.amount))} via ${prettyStatus(collect.method)}.`, tone: 'success' });
      if (tab === 'unpaid') loadUnpaid();
    } catch (e: any) {
      toast({ title: 'Payment failed', description: e?.message, tone: 'error' });
    } finally {
      setCollectBusy(false);
    }
  };

  const openReturn = (invoice: any) => {
    setReturnInvoice(invoice);
    setReturnQty({});
    setReturnReason('');
    setRestock(true);
  };

  const doReturn = async () => {
    if (!returnInvoice) return;
    const items = Object.entries(returnQty)
      .map(([invoiceItemId, qty]) => ({ invoiceItemId, qty: Number(qty) }))
      .filter((i) => i.qty > 0);
    if (!items.length) return toast({ title: 'Choose quantity to return', tone: 'error' });
    setReturnBusy(true);
    try {
      const res = await api.post<any>(`/invoices/${returnInvoice.id}/return`, {
        clientId: uid(),
        reason: returnReason || undefined,
        restock,
        items,
      });
      toast({ title: 'Credit note created', description: `${res.returnNo} · ${inr(res.total)}`, tone: 'success' });
      setReturnInvoice(null);
      openInvoice(returnInvoice.id);
      loadCatalogue();
    } catch (e: any) {
      toast({ title: 'Return failed', description: e?.message, tone: 'error' });
    } finally {
      setReturnBusy(false);
    }
  };

  const doVoid = async () => {
    if (!voidInvoice) return;
    setVoidBusy(true);
    try {
      await api.post(`/invoices/${voidInvoice.id}/void`);
      toast({ title: 'Invoice voided', description: 'Stock has been restored for product lines.', tone: 'success' });
      setVoidInvoice(null);
      setDetail(null);
      loadHistory();
      loadCatalogue();
    } catch (e: any) {
      toast({ title: 'Could not void invoice', description: e?.message, tone: 'error' });
    } finally {
      setVoidBusy(false);
    }
  };

  const saveCustomer = async () => {
    if (!newCust.name.trim() || !newCust.phone.trim()) {
      return toast({ title: 'Name and phone are required', tone: 'error' });
    }
    try {
      const created = await api.post<any>('/customers', {
        name: newCust.name.trim(),
        phone: newCust.phone.trim(),
        email: newCust.email || undefined,
      });
      if (newCust.petName.trim()) {
        await api.post('/pets', {
          customerId: created.id,
          name: newCust.petName.trim(),
          species: newCust.species,
          breed: newCust.breed || undefined,
        });
      }
      setCustomer(created);
      setNewCustOpen(false);
      setNewCust({ name: '', phone: '', email: '', petName: '', species: 'Dog', breed: '' });
      toast({ title: 'Customer added', description: created.name, tone: 'success' });
    } catch (e: any) {
      toast({ title: 'Could not add customer', description: e?.message, tone: 'error' });
    }
  };

  const addCustom = () => {
    const price = Number(custom.price);
    if (!custom.description.trim() || !(price >= 0)) return toast({ title: 'Enter a description and price', tone: 'error' });
    setCart((prev) => [
      ...prev,
      {
        key: uid(),
        description: custom.description.trim(),
        qty: Number(custom.qty) || 1,
        unitPrice: price,
        gstRate: Number(custom.gstRate) || 0,
        discount: 0,
        isService: true,
      },
    ]);
    setCustomOpen(false);
    setCustom({ description: '', price: '', gstRate: '18', qty: '1' });
  };

  const printNow = () => {
    setTimeout(() => {
      if ((window as any).petzone?.print) (window as any).petzone.print();
      else window.print();
    }, 120);
  };

  const shareWhatsApp = (invoice: any) => {
    const phone = (invoice?.customer?.phone || '').replace(/\D/g, '');
    const text = [
      `*${invoice.organization?.name || organization?.name || 'PetZone'}*`,
      `Invoice ${invoice.invoiceNo}`,
      `Date: ${dateFmt(invoice.date)}`,
      `Total: ${inr(invoice.total)}`,
      invoice.balance > 0 ? `Balance due: ${inr(invoice.balance)}` : 'Paid in full',
      invoice.upiLink ? `Pay via UPI: ${invoice.upiLink}` : '',
      'Thank you for visiting! 🐾',
    ]
      .filter(Boolean)
      .join('\n');
    if (!phone) {
      navigator.clipboard?.writeText(text);
      toast({ title: 'Invoice copied', description: 'No phone on file — the bill text was copied to the clipboard.', tone: 'info' });
      return;
    }
    window.open(`https://wa.me/${phone.length === 10 ? '91' + phone : phone}?text=${encodeURIComponent(text)}`, '_blank');
  };

  /* ------------------------------- shortcuts ------------------------------ */
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        custRef.current?.focus();
      } else if (e.key === 'F6') {
        e.preventDefault();
        payRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        parkBill();
      } else if (e.key === 'F12') {
        e.preventDefault();
        checkout();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const selectedMethod = (id: string) => METHODS.find((m) => m.id === id) || METHODS[0];

  return (
    <div className="space-y-4 pb-16 lg:pb-0">
      <PageHeader
        eyebrow="Point of sale"
        title="Quick Bill"
        subtitle="Scan, bill and collect — GST invoice generated instantly."
        actions={
          <>
            {pending ? (
              <button
                className="btn-secondary border-amber-200 bg-amber-50 text-amber-800"
                onClick={async () => {
                  const res = await syncOutbox();
                  toast({ title: `${res.synced} bill(s) synced`, description: res.failed ? `${res.failed} still failing.` : undefined, tone: res.failed ? 'error' : 'success' });
                  loadCatalogue();
                }}
              >
                <RefreshCw className="h-4 w-4" /> Sync {pending}
              </button>
            ) : null}
            <button className="btn-secondary" onClick={loadCatalogue} disabled={loadingCat}>
              <RefreshCw className={cn('h-4 w-4', loadingCat && 'animate-spin')} /> Catalogue
            </button>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: 'bill', label: 'New bill', icon: ShoppingCart },
          { id: 'unpaid', label: 'Unpaid', icon: CreditCard, count: unpaid.length || undefined },
          { id: 'history', label: 'Bill history', icon: History },
          { id: 'parked', label: 'Parked', icon: PauseCircle, count: parked.length || undefined },
        ]}
        value={tab}
        onChange={(t) => setTab(t as any)}
      />

      {tab === 'bill' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_448px]">
          {/* Catalogue */}
          <div className="space-y-3">
            <Card className="p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchRef}
                  className="input h-11 pl-9 pr-24 text-sm"
                  placeholder="Search or scan barcode / SKU…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKey}
                />
                <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                  <KeyHint>F2</KeyHint>
                  <Barcode className="h-4 w-4 text-slate-400" />
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setCategory('all')}
                  className={cn(
                    'rounded-lg px-2.5 py-1 text-[11px] font-semibold',
                    category === 'all' ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                  )}
                >
                  All products
                </button>
                {categories.slice(1).map((c) => (
                  <button
                    key={c}
                    onClick={() => setCategory(c)}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11px] font-semibold',
                      category === c ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    )}
                  >
                    {c}
                  </button>
                ))}
                <button
                  onClick={() => setCustomOpen(true)}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-dashed border-brand-300 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-50"
                >
                  <Plus className="h-3 w-3" /> Custom item
                </button>
              </div>
            </Card>

            <Card className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  {search ? `Results for “${search}”` : category === 'all' ? 'Catalogue' : category}
                </div>
                <span className="text-[10px] text-slate-400">{filtered.length} items</span>
              </div>
              {loadingCat ? (
                <Spinner label="Loading products…" />
              ) : filtered.length ? (
                <div className="grid max-h-[430px] grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                  {filtered.map((p) => {
                    const out = !p.isService && Number(p.stock ?? 0) <= 0;
                    return (
                      <button
                        key={p.id}
                        onClick={() => addProduct(p)}
                        disabled={out}
                        className={cn(
                          'group relative flex flex-col rounded-xl border p-2.5 text-left transition',
                          out
                            ? 'cursor-not-allowed border-slate-100 bg-slate-50 opacity-60'
                            : 'border-slate-200 bg-white hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-card',
                        )}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="grid h-7 w-7 place-items-center rounded-lg bg-slate-100 text-slate-500 group-hover:bg-brand-50 group-hover:text-brand-600">
                            <Package className="h-3.5 w-3.5" />
                          </span>
                          {!p.isService ? (
                            <span className={cn('rounded-md px-1.5 py-0.5 text-[9px] font-bold', out ? 'bg-red-100 text-red-600' : Number(p.stock) <= Number(p.minStock ?? 0) ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>
                              {out ? 'Out' : `${p.stock} left`}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-1.5 line-clamp-2 min-h-[30px] text-[11.5px] font-semibold leading-snug text-ink">{p.name}</div>
                        <div className="mt-0.5 truncate text-[9.5px] text-slate-400">{p.brand || p.category || p.sku}</div>
                        <div className="mt-auto flex items-baseline justify-between pt-1.5">
                          <span className="text-[13px] font-extrabold">{inr(p.sellingPrice, { decimals: false })}</span>
                          <span className="text-[9px] text-slate-400">{p.gstRate}% GST</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <EmptyState icon={Package} title="No products match" hint="Try a different search or add a custom item." />
              )}
            </Card>

            {serviceRows.length ? (
              <Card className="p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  <Sparkles className="h-3.5 w-3.5 text-violet-500" /> Grooming &amp; services
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {serviceRows.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => addService(s)}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-semibold text-slate-700 hover:border-violet-300 hover:bg-violet-50/50"
                    >
                      {s.name}
                      <span className="ml-1.5 font-bold text-slate-500">{inr(s.price, { decimals: false })}</span>
                    </button>
                  ))}
                </div>
              </Card>
            ) : null}
          </div>

          {/* Cart */}
          <div className="space-y-3">
            <Card className="p-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  <Users className="h-3.5 w-3.5" /> Customer
                </div>
                <button className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline" onClick={() => setNewCustOpen(true)}>
                  <UserPlus className="h-3 w-3" /> New
                </button>
              </div>
              {customer ? (
                <div className="mt-2 flex items-center gap-2.5 rounded-xl border border-brand-100 bg-brand-50/50 p-2.5">
                  <Avatar name={customer.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-bold">{customer.name}</div>
                    <div className="truncate text-[11px] text-slate-500">
                      {customer.phone}
                      {customer.pets?.length ? ` · ${customer.pets.map((p: any) => p.name).join(', ')}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    {Number(customer.creditBalance) > 0 ? (
                      <div className="text-[10px] font-semibold text-red-600">{inr(customer.creditBalance)} due</div>
                    ) : null}
                    {Number(customer.loyaltyPoints) > 0 ? (
                      <div className="text-[10px] text-amber-600">{customer.loyaltyPoints} pts</div>
                    ) : null}
                  </div>
                  <button className="text-slate-400 hover:text-slate-600" onClick={() => setCustomer(null)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    ref={custRef}
                    className="input h-9 pl-8 text-[12px]"
                    placeholder="Search name or phone (F4)"
                    value={custQuery}
                    onChange={(e) => {
                      setCustQuery(e.target.value);
                      setCustOpen(true);
                    }}
                    onFocus={() => setCustOpen(true)}
                  />
                  {custOpen && custQuery.trim() ? (
                    <div className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-pop">
                      {custLoading ? (
                        <div className="flex items-center gap-2 px-3 py-2 text-[11px] text-slate-500">
                          <Loader2 className="h-3 w-3 animate-spin" /> Searching…
                        </div>
                      ) : custResults.length ? (
                        custResults.map((c) => (
                          <button
                            key={c.id}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-slate-50"
                            onClick={() => {
                              setCustomer(c);
                              setCustOpen(false);
                              setCustQuery('');
                            }}
                          >
                            <Avatar name={c.name} size={26} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] font-semibold">{c.name}</div>
                              <div className="truncate text-[10px] text-slate-500">
                                {c.phone}
                                {c.pets?.length ? ` · ${c.pets.map((p: any) => p.name).join(', ')}` : ''}
                              </div>
                            </div>
                            {Number(c.creditBalance) > 0 ? <span className="text-[9px] font-bold text-red-500">{inr(c.creditBalance, { decimals: false })}</span> : null}
                          </button>
                        ))
                      ) : (
                        <button
                          className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-[11px] font-semibold text-brand-600 hover:bg-brand-50"
                          onClick={() => {
                            setNewCust((f) => ({ ...f, name: custQuery }));
                            setNewCustOpen(true);
                          }}
                        >
                          <UserPlus className="h-3.5 w-3.5" /> Add “{custQuery}” as a new customer
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              )}
            </Card>

            <Card className="flex flex-col overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  <ShoppingCart className="h-3.5 w-3.5" /> Bill items
                </div>
                <Badge tone={inclusive ? 'blue' : 'slate'}>{inclusive ? 'GST inclusive' : 'GST extra'}</Badge>
              </div>

              <div className="max-h-[290px] min-h-[120px] overflow-y-auto">
                {cart.length ? (
                  <div className="divide-y divide-slate-100">
                    {cart.map((line) => {
                      const calc = calcLine({ qty: line.qty, unitPrice: line.unitPrice, discount: line.discount, gstRate: line.gstRate, inclusive });
                      return (
                        <div key={line.key} className="group px-3 py-2">
                          <div className="flex items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[12px] font-semibold">{line.description}</div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-400">
                                <span>{inr(line.unitPrice)}</span>
                                <span>· {line.gstRate}% GST</span>
                                {line.hsn ? <span>· HSN {line.hsn}</span> : null}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[12px] font-bold">{inr(calc.total)}</div>
                              {line.discount > 0 ? <div className="text-[9px] text-emerald-600">−{inr(line.discount)}</div> : null}
                            </div>
                            <button className="text-slate-300 hover:text-red-500" onClick={() => removeLine(line.key)}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <div className="inline-flex items-center rounded-lg border border-slate-200">
                              <button className="grid h-6 w-6 place-items-center text-slate-500 hover:bg-slate-50" onClick={() => updateLine(line.key, { qty: Math.max(0.01, Number((line.qty - 1).toFixed(2))) })}>
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                className="w-10 border-x border-slate-200 py-0.5 text-center text-[11px] font-semibold outline-none"
                                value={line.qty}
                                onChange={(e) => updateLine(line.key, { qty: Math.max(0.01, Number(e.target.value) || 0.01) })}
                              />
                              <button className="grid h-6 w-6 place-items-center text-slate-500 hover:bg-slate-50" onClick={() => updateLine(line.key, { qty: Number((line.qty + 1).toFixed(2)) })}>
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="relative">
                              <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 text-[9px] text-slate-400">₹</span>
                              <input
                                className="h-6 w-20 rounded-lg border border-slate-200 pl-4 pr-1 text-right text-[11px] outline-none focus:border-brand-400"
                                value={line.unitPrice}
                                onChange={(e) => updateLine(line.key, { unitPrice: Number(e.target.value) || 0 })}
                              />
                            </div>
                            <select
                              className="h-6 rounded-lg border border-slate-200 px-1 text-[10px] text-slate-600 outline-none"
                              value={line.gstRate}
                              onChange={(e) => updateLine(line.key, { gstRate: Number(e.target.value) })}
                            >
                              {[0, 5, 12, 18, 28].map((r) => (
                                <option key={r} value={r}>
                                  {r}%
                                </option>
                              ))}
                            </select>
                            <input
                              className="h-6 w-16 rounded-lg border border-slate-200 px-1 text-right text-[10px] outline-none focus:border-brand-400"
                              placeholder="Disc ₹"
                              value={line.discount || ''}
                              onChange={(e) => updateLine(line.key, { discount: Number(e.target.value) || 0 })}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <EmptyState icon={ScanLine} title="Scan to start" hint="Scan a barcode, search a product, or tap a popular service on the left." />
                )}
              </div>

              <div className="border-t border-slate-100 px-3 py-2.5 text-[11px]">
                <div className="space-y-1">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-700">{inr(totals.subtotal)}</span>
                  </div>
                  {totals.discount > 0 ? (
                    <div className="flex justify-between text-emerald-600">
                      <span>Discount</span>
                      <span className="font-semibold">− {inr(totals.discount)}</span>
                    </div>
                  ) : null}
                  <div className="flex justify-between text-slate-500">
                    <span>Taxable value</span>
                    <span className="font-semibold text-slate-700">{inr(totals.taxableValue)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>CGST + SGST {totals.igst > 0 ? '/ IGST' : ''}</span>
                    <span>{totals.igst > 0 ? inr(totals.igst) : `${inr(totals.cgst)} + ${inr(totals.sgst)}`}</span>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Order discount</span>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">₹</span>
                      <input
                        className="h-6 w-20 rounded-lg border border-slate-200 pl-5 pr-1 text-right text-[11px] outline-none focus:border-brand-400"
                        value={orderDiscount}
                        onChange={(e) => setOrderDiscount(e.target.value)}
                        placeholder="0"
                      />
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex items-end justify-between border-t border-dashed border-slate-200 pt-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total payable</div>
                  <div className="text-[22px] font-extrabold tracking-tight">{inr(totals.total)}</div>
                </div>
                <div className="mt-0.5 text-right text-[9px] text-slate-400">{amountInWords(totals.total)}</div>
              </div>

              <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-2.5">
                <div className="mb-2 flex items-center justify-between">
                  <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Payment</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      className={cn('rounded-md px-2 py-1 text-[10px] font-semibold', inclusive ? 'bg-brand-600 text-white' : 'bg-white ring-1 ring-slate-200')}
                      onClick={() => setInclusive(true)}
                    >
                      Incl. GST
                    </button>
                    <button
                      className={cn('rounded-md px-2 py-1 text-[10px] font-semibold', !inclusive ? 'bg-brand-600 text-white' : 'bg-white ring-1 ring-slate-200')}
                      onClick={() => setInclusive(false)}
                    >
                      + GST
                    </button>
                  </div>
                </div>

                {!creditMode ? (
                  <div className="space-y-1.5">
                    {payments.map((p, idx) => {
                      const M = selectedMethod(p.method);
                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <div className="relative flex-1">
                            <select
                              className="h-8 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-7 pr-2 text-[11px] font-semibold outline-none"
                              value={p.method}
                              onChange={(e) => setPayments((rows) => rows.map((r, i) => (i === idx ? { ...r, method: e.target.value } : r)))}
                            >
                              {METHODS.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.label}
                                </option>
                              ))}
                            </select>
                            <M.icon className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                          </div>
                          <div className="relative w-24">
                            <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">₹</span>
                            <input
                              ref={idx === 0 ? payRef : undefined}
                              className="h-8 w-full rounded-lg border border-slate-200 pl-5 pr-1.5 text-right text-[12px] font-semibold outline-none focus:border-brand-400"
                              value={p.amount}
                              placeholder="0"
                              onChange={(e) => setPayments((rows) => rows.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))}
                            />
                          </div>
                          {payments.length > 1 ? (
                            <button className="text-slate-300 hover:text-red-500" onClick={() => setPayments((rows) => rows.filter((_, i) => i !== idx))}>
                              <X className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                    <div className="flex items-center gap-1.5">
                      <button
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-50"
                        onClick={() => setPayments((rows) => [...rows, { method: 'upi', amount: '' }])}
                      >
                        <Plus className="mr-0.5 inline h-2.5 w-2.5" /> Split
                      </button>
                      <button className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-50" onClick={() => setPayments([{ method: 'cash', amount: String(totals.total) }])}>
                        Exact cash
                      </button>
                      <button className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 hover:bg-slate-50" onClick={() => setPayments([{ method: 'upi', amount: String(totals.total) }])}>
                        Exact UPI
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10px]">
                      <span className={cn('font-semibold', balance > 0 ? 'text-red-600' : 'text-emerald-600')}>
                        {balance > 0 ? `${inr(balance)} balance` : change > 0 ? `${inr(change)} change` : 'Fully paid'}
                      </span>
                      <label className="inline-flex cursor-pointer items-center gap-1 text-slate-500">
                        <input type="checkbox" className="h-3 w-3 rounded border-slate-300 text-brand-600" checked={creditMode} onChange={(e) => setCreditMode(e.target.checked)} />
                        Credit bill
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-800">
                    <div className="font-semibold">Credit bill — no payment now</div>
                    The full {inr(totals.total)} will be added to the customer’s outstanding balance.
                  </div>
                )}
              </div>

              <div className="border-t border-slate-100 p-3">
                <div className="mb-2 flex items-center gap-1.5">
                  <input className="input h-8 flex-1 text-[11px]" placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
                  <input className="input h-8 w-28 text-[11px]" placeholder="Park label" value={parkLabel} onChange={(e) => setParkLabel(e.target.value)} />
                  <button className="btn-secondary !px-2 !py-1.5" title="Park bill (F8)" onClick={parkBill}>
                    <PauseCircle className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button className="btn-primary w-full py-2.5 text-[13px]" onClick={checkout} disabled={busy || !cart.length}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                  {creditMode ? 'Save credit bill' : balance > 0 ? `Save bill · ${inr(balance)} due` : 'Save & print bill'}
                  <KeyHint>F12</KeyHint>
                </button>
                <div className="mt-1.5 flex justify-between text-[9px] text-slate-400">
                  <span>F2 search · F4 customer · F6 payment · F8 park · F12 save</span>
                  <button className="font-semibold text-slate-500 hover:text-red-500" onClick={resetBill} disabled={!cart.length && !customer}>
                    Clear
                  </button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {tab === 'unpaid' ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 p-4">
            <div>
              <div className="text-sm font-bold">Outstanding &amp; credit bills</div>
              <div className="text-xs text-slate-500">Collect part-payments without editing the original bill.</div>
            </div>
            <button className="btn-secondary" onClick={loadUnpaid} disabled={unpaidLoading}>
              <RefreshCw className={cn('h-4 w-4', unpaidLoading && 'animate-spin')} /> Refresh
            </button>
          </div>
          {unpaidLoading ? (
            <Spinner label="Loading unpaid bills…" />
          ) : unpaid.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2.5">Invoice</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Paid</th>
                    <th className="px-4 py-2.5 text-right">Balance</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {unpaid.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold">{inv.invoiceNo}</td>
                      <td className="px-4 py-2.5">
                        <div className="text-[12px] font-semibold">{inv.customer?.name || 'Walk-in'}</div>
                        <div className="text-[10px] text-slate-500">{inv.customer?.phone}</div>
                      </td>
                      <td className="px-4 py-2.5 text-[11px] text-slate-500">{dateFmt(inv.date)}</td>
                      <td className="px-4 py-2.5 text-right">{inr(inv.total)}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600">{inr(inv.paid)}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-red-600">{inr(inv.balance)}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1">
                          <button className="btn-secondary !px-2 !py-1 !text-[10px]" onClick={() => openInvoice(inv.id)}>
                            Open
                          </button>
                          <button
                            className="btn-primary !px-2 !py-1 !text-[10px]"
                            onClick={() => {
                              setCollectInvoice(inv);
                              setCollect({ amount: String(inv.balance), method: 'cash', ref: '' });
                            }}
                          >
                            Collect
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={CheckCircle2} title="Nothing outstanding" hint="Every bill is settled. Nice work." />
          )}
        </Card>
      ) : null}

      {tab === 'history' ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input className="input h-9 pl-8 text-[12px]" placeholder="Search invoice no or customer…" value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} />
            </div>
            <select className="input h-9 w-32 text-[12px]" value={historyStatus} onChange={(e) => setHistoryStatus(e.target.value)}>
              {['all', 'paid', 'partial', 'unpaid', 'void'].map((s) => (
                <option key={s} value={s}>
                  {prettyStatus(s)}
                </option>
              ))}
            </select>
            <button className="btn-secondary !py-1.5" onClick={loadHistory} disabled={historyLoading}>
              <RefreshCw className={cn('h-4 w-4', historyLoading && 'animate-spin')} /> Refresh
            </button>
          </div>
          {historyLoading ? (
            <Spinner label="Loading bills…" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="table-head">
                  <tr>
                    <th className="px-4 py-2.5">Invoice</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Items</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history
                    .filter((inv) => {
                      if (historyStatus !== 'all' && inv.status !== historyStatus) return false;
                      if (!historySearch.trim()) return true;
                      const t = historySearch.toLowerCase();
                      return `${inv.invoiceNo} ${inv.customer?.name || ''} ${inv.customer?.phone || ''}`.toLowerCase().includes(t);
                    })
                    .map((inv) => (
                      <tr key={inv.id} className="cursor-pointer hover:bg-slate-50/60" onClick={() => openInvoice(inv.id)}>
                        <td className="px-4 py-2.5 font-mono text-[11px] font-semibold">{inv.invoiceNo}</td>
                        <td className="px-4 py-2.5 text-[12px]">{inv.customer?.name || 'Walk-in'}</td>
                        <td className="px-4 py-2.5 text-[11px] text-slate-500">{dateFmt(inv.date)}</td>
                        <td className="px-4 py-2.5 text-[11px] text-slate-500">{inv._count?.items ?? '—'}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{inr(inv.total)}</td>
                        <td className="px-4 py-2.5">
                          <Badge tone={statusTone(inv.status)}>{prettyStatus(inv.status)}</Badge>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <ArrowRight className="ml-auto h-3.5 w-3.5 text-slate-300" />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              {!history.length ? <EmptyState icon={Receipt} title="No bills yet" hint="Create the first bill from the New bill tab." /> : null}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'parked' ? (
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 p-4">
            <div>
              <div className="text-sm font-bold">Parked bills</div>
              <div className="text-xs text-slate-500">Recall a held bill without losing the customer or items.</div>
            </div>
            <button className="btn-secondary" onClick={loadParked} disabled={parkedLoading}>
              <RefreshCw className={cn('h-4 w-4', parkedLoading && 'animate-spin')} /> Refresh
            </button>
          </div>
          {parkedLoading ? (
            <Spinner label="Loading parked bills…" />
          ) : parked.length ? (
            <div className="divide-y divide-slate-100">
              {parked.map((p) => (
                <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-50 text-amber-600">
                    <PauseCircle className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold">{p.label}</div>
                    <div className="text-[10px] text-slate-500">
                      {p.user?.name} · {dateFmt(p.createdAt)} · {p.branch?.name}
                    </div>
                  </div>
                  <button className="btn-secondary !py-1.5" onClick={() => recallParked(p)}>
                    Recall
                  </button>
                  <button
                    className="btn-ghost !px-2 !py-1.5 text-red-500"
                    onClick={async () => {
                      await api.post(`/invoices/parked/${p.id}/delete`);
                      loadParked();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={PauseCircle} title="No parked bills" hint="Use the park button in the bill panel to hold a sale for later." />
          )}
        </Card>
      ) : null}

      {/* Custom item */}
      <Modal open={customOpen} onClose={() => setCustomOpen(false)} title="Add a custom item" subtitle="One-off service, delivery charge or manual product" width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setCustomOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={addCustom}>Add to bill</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Description" required>
            <input className="input" value={custom.description} onChange={(e) => setCustom({ ...custom, description: e.target.value })} placeholder="e.g. Home delivery charge" autoFocus />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Price ₹" required>
              <input className="input" type="number" min={0} value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value })} placeholder="0" />
            </Field>
            <Field label="Qty">
              <input className="input" type="number" min={1} value={custom.qty} onChange={(e) => setCustom({ ...custom, qty: e.target.value })} />
            </Field>
            <Field label="GST %">
              <select className="input" value={custom.gstRate} onChange={(e) => setCustom({ ...custom, gstRate: e.target.value })}>
                {[0, 5, 12, 18, 28].map((r) => (
                  <option key={r} value={r}>{r}%</option>
                ))}
              </select>
            </Field>
          </div>
        </div>
      </Modal>

      {/* New customer */}
      <Modal open={newCustOpen} onClose={() => setNewCustOpen(false)} title="New customer" subtitle="Owner profile — add a pet now or later" width="max-w-lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setNewCustOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={saveCustomer}>Save customer</button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Owner name" required className="sm:col-span-2">
            <input className="input" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} placeholder="Full name" autoFocus />
          </Field>
          <Field label="Phone" required>
            <input className="input" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} placeholder="10-digit mobile" />
          </Field>
          <Field label="Email">
            <input className="input" value={newCust.email} onChange={(e) => setNewCust({ ...newCust, email: e.target.value })} placeholder="Optional" />
          </Field>
          <div className="sm:col-span-2 mt-1 border-t border-slate-100 pt-3 text-[11px] font-bold uppercase tracking-wide text-slate-400">First pet (optional)</div>
          <Field label="Pet name">
            <input className="input" value={newCust.petName} onChange={(e) => setNewCust({ ...newCust, petName: e.target.value })} placeholder="e.g. Simba" />
          </Field>
          <Field label="Species">
            <select className="input" value={newCust.species} onChange={(e) => setNewCust({ ...newCust, species: e.target.value })}>
              {['Dog', 'Cat', 'Bird', 'Rabbit', 'Fish', 'Other'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field label="Breed" className="sm:col-span-2">
            <input className="input" value={newCust.breed} onChange={(e) => setNewCust({ ...newCust, breed: e.target.value })} placeholder="e.g. Golden Retriever" />
          </Field>
        </div>
      </Modal>

      {/* Success */}
      <Modal
        open={!!successInvoice}
        onClose={() => setSuccessInvoice(null)}
        title={successInvoice?.offline ? 'Bill saved offline' : 'Bill saved'}
        subtitle={successInvoice?.invoiceNo}
        width="max-w-3xl"
        footer={
          <>
            <div className="mr-auto flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              {(['80mm', 'a5', 'a4'] as InvoiceFormat[]).map((f) => (
                <button key={f} className={cn('rounded-md px-2 py-1 text-[10px] font-semibold uppercase', successFormat === f ? 'bg-white shadow-sm' : 'text-slate-500')} onClick={() => setSuccessFormat(f)}>
                  {f}
                </button>
              ))}
            </div>
            <button className="btn-secondary" onClick={() => shareWhatsApp(successInvoice)}>
              <Send className="h-4 w-4" /> WhatsApp
            </button>
            <button className="btn-secondary" onClick={printNow}>
              <Printer className="h-4 w-4" /> Print / PDF
            </button>
            <button
              className="btn-primary"
              onClick={() => {
                setSuccessInvoice(null);
                searchRef.current?.focus();
              }}
            >
              <Plus className="h-4 w-4" /> New bill
            </button>
          </>
        }
      >
        {successInvoice?.offline ? (
          <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-800">
            This bill is queued on this device and will sync automatically. It is not yet in head-office reports.
          </div>
        ) : null}
        {successInvoice ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-2">
            <div className="mx-auto max-h-[65vh] overflow-y-auto bg-white shadow-sm">
              <InvoiceView invoice={successInvoice} format={successFormat} />
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Invoice detail */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.invoiceNo ? `Invoice ${detail.invoiceNo}` : 'Invoice'}
        subtitle={detail?.customer?.name || detail?.status ? `${detail?.customer?.name || 'Walk-in'} · ${prettyStatus(detail?.status)}` : undefined}
        width="max-w-4xl"
        footer={
          <>
            <div className="mr-auto flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              {(['80mm', 'a5', 'a4'] as InvoiceFormat[]).map((f) => (
                <button key={f} className={cn('rounded-md px-2 py-1 text-[10px] font-semibold uppercase', detailFormat === f ? 'bg-white shadow-sm' : 'text-slate-500')} onClick={() => setDetailFormat(f)}>
                  {f}
                </button>
              ))}
            </div>
            {detail?.upiLink ? (
              <button className="btn-secondary" onClick={() => shareWhatsApp(detail)}>
                <Send className="h-4 w-4" /> WhatsApp
              </button>
            ) : null}
            <button className="btn-secondary" onClick={printNow}>
              <Printer className="h-4 w-4" /> Print / PDF
            </button>
            {detail?.status !== 'void' && Number(detail?.balance) > 0 ? (
              <button
                className="btn-primary"
                onClick={() => {
                  setCollectInvoice(detail);
                  setCollect({ amount: String(detail.balance), method: 'cash', ref: '' });
                }}
              >
                <Wallet className="h-4 w-4" /> Collect {inr(detail.balance)}
              </button>
            ) : null}
            {detail?.status !== 'void' ? (
              <button className="btn-secondary text-amber-700" onClick={() => openReturn(detail)}>
                <RotateCcw className="h-4 w-4" /> Return
              </button>
            ) : null}
          </>
        }
      >
        {detailLoading ? (
          <Spinner label="Loading invoice…" />
        ) : detail?.items ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-2">
            <div className="mx-auto max-h-[68vh] overflow-y-auto bg-white shadow-sm">
              <InvoiceView invoice={detail} format={detailFormat} />
            </div>
            {detail.returns?.length ? (
              <div className="mt-2 rounded-lg border border-violet-200 bg-violet-50 p-2.5 text-[11px] text-violet-800">
                <div className="font-bold">Credit notes on this invoice</div>
                {detail.returns.map((r: any) => (
                  <div key={r.id} className="mt-1 flex justify-between">
                    <span className="font-mono">{r.returnNo}</span>
                    <span>{inr(r.total)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {detail.status !== 'void' ? (
              <button className="mt-2 text-[10px] font-semibold text-red-500 hover:underline" onClick={() => setVoidInvoice(detail)}>
                Void this invoice (manager only)
              </button>
            ) : null}
          </div>
        ) : (
          <EmptyState icon={Receipt} title="Invoice not available" />
        )}
      </Modal>

      {/* Collect */}
      <Modal
        open={!!collectInvoice}
        onClose={() => setCollectInvoice(null)}
        title="Collect payment"
        subtitle={collectInvoice ? `${collectInvoice.invoiceNo} · balance ${inr(collectInvoice.balance)}` : undefined}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setCollectInvoice(null)} disabled={collectBusy}>Cancel</button>
            <button className="btn-primary" onClick={doCollect} disabled={collectBusy}>
              {collectBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />} Record payment
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {METHODS.map((m) => (
              <button
                key={m.id}
                className={cn('inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold', collect.method === m.id ? 'border-brand-300 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600')}
                onClick={() => setCollect({ ...collect, method: m.id })}
              >
                <m.icon className="h-3 w-3" /> {m.label}
              </button>
            ))}
          </div>
          <Field label="Amount ₹" required hint="Part payments are allowed; the balance updates immediately.">
            <input className="input text-right text-lg font-bold" type="number" min={0} step="0.01" value={collect.amount} onChange={(e) => setCollect({ ...collect, amount: e.target.value })} />
          </Field>
          <Field label="Reference / UPI transaction ID">
            <input className="input" value={collect.ref} onChange={(e) => setCollect({ ...collect, ref: e.target.value })} placeholder="Optional" />
          </Field>
        </div>
      </Modal>

      {/* Return */}
      <Modal
        open={!!returnInvoice}
        onClose={() => setReturnInvoice(null)}
        title="Create credit note"
        subtitle={returnInvoice ? `${returnInvoice.invoiceNo} · choose items and quantities` : undefined}
        width="max-w-xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setReturnInvoice(null)} disabled={returnBusy}>Cancel</button>
            <button className="btn-primary" onClick={doReturn} disabled={returnBusy}>
              {returnBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Create credit note
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="grid grid-cols-[1fr_80px_90px] bg-slate-50 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
              <span>Item</span>
              <span className="text-right">Sold</span>
              <span className="text-right">Return</span>
            </div>
            {(returnInvoice?.items || []).map((item: any) => (
              <div key={item.id} className="grid grid-cols-[1fr_80px_90px] items-center border-t border-slate-100 px-3 py-2 text-[12px]">
                <div className="min-w-0">
                  <div className="truncate font-semibold">{item.description}</div>
                  <div className="text-[10px] text-slate-400">{inr(item.unitPrice)} · GST {item.gstRate}%</div>
                </div>
                <div className="text-right text-slate-500">{item.qty}</div>
                <input
                  className="h-7 w-full rounded-lg border border-slate-200 px-1.5 text-right text-[12px] outline-none focus:border-brand-400"
                  type="number"
                  min={0}
                  max={item.qty}
                  placeholder="0"
                  value={returnQty[item.id] ?? ''}
                  onChange={(e) => setReturnQty((q) => ({ ...q, [item.id]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <Field label="Reason">
            <input className="input" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="e.g. Wrong size / damaged pack" />
          </Field>
          <label className="flex items-center gap-2 text-[12px] text-slate-600">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={restock} onChange={(e) => setRestock(e.target.checked)} />
            Put returned products back into stock
          </label>
          <div className="rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
            Returns reduce the invoice balance first. Any extra value becomes a refund due and is recorded on the credit note.
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!voidInvoice}
        onClose={() => setVoidInvoice(null)}
        title="Void this invoice?"
        message={`${voidInvoice?.invoiceNo || ''} will be marked void and product stock restored. Invoices with credit notes cannot be voided. This action is audited.`}
        confirmLabel="Void invoice"
        danger
        busy={voidBusy}
        onConfirm={doVoid}
      />

      {pending ? (
        <div className="fixed bottom-16 right-4 z-30 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800 shadow-card lg:bottom-4">
          <AlertTriangle className="mr-1 inline h-3.5 w-3.5" /> {pending} bill(s) waiting to sync —{' '}
          <button className="underline" onClick={async () => { await syncOutbox(); loadCatalogue(); }}>
            retry now
          </button>
        </div>
      ) : null}
    </div>
  );
}
