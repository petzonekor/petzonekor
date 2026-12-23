import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Boxes,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Coins,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Loader2,
  Package,
  PackageMinus,
  PackagePlus,
  Pencil,
  Pill,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Stethoscope,
  Store,
  Tag,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { api, q, request } from '../lib/api';
import { useAuth } from '../lib/auth';
import { addDaysISO, dateFmt, dateTime, inr, num, todayISO } from '../lib/format';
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

type Tab = 'catalogue' | 'alerts' | 'purchases' | 'transfers' | 'reports' | 'ops';
type ReportKind = 'sales' | 'gst' | 'pnl' | 'stock' | 'staff' | 'branches' | 'services' | 'z';

const UNITS = ['pcs', 'kg', 'g', 'ml', 'l', 'pack', 'bag', 'box', 'bottle', 'strip'];
const ADJUST_TYPES = [
  { id: 'adjustment_out', label: 'Shrinkage / correction' },
  { id: 'damage', label: 'Damage' },
  { id: 'expired', label: 'Expired' },
];
const EXPENSE_METHODS = ['cash', 'upi', 'card', 'bank', 'other'];
const DELIVERY_STATUSES = ['pending', 'assigned', 'out_for_delivery', 'delivered', 'cancelled', 'returned'];

const blankProduct = {
  name: '',
  sku: '',
  barcode: '',
  category: 'Dog Food',
  brand: '',
  purchasePrice: '',
  mrp: '',
  sellingPrice: '',
  gstRate: 18,
  hsn: '',
  unit: 'pcs',
  minStock: 5,
  openingStock: '',
  batchNo: '',
  expiryDate: '',
  isBulk: false,
  bulkUnit: '',
  looseUnits: '',
  isService: false,
};

const blankSupplier = { name: '', phone: '', email: '', gstin: '', address: '' };

export default function StockReportsPage() {
  const { user, can, branches, branchId, isOrgWide } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('catalogue');

  /* ------------------------------- Catalogue ------------------------------- */
  const [products, setProducts] = useState<any[]>([]);
  const [allProducts, setAllProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [lowOnly, setLowOnly] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productModal, setProductModal] = useState<{ open: boolean; editing?: any }>({ open: false });
  const [productForm, setProductForm] = useState<any>({ ...blankProduct });
  const [adjustProduct, setAdjustProduct] = useState<any>(null);
  const [adjustForm, setAdjustForm] = useState<any>({ type: 'adjustment_out', qty: '', notes: '' });
  const [convertProduct, setConvertProduct] = useState<any>(null);
  const [convertForm, setConvertForm] = useState<any>({ bagQty: '', unitsPerBag: '', looseProductId: '' });

  /* --------------------------------- Alerts -------------------------------- */
  const [stockSummary, setStockSummary] = useState<any>(null);
  const [loadingStock, setLoadingStock] = useState(false);

  /* -------------------------------- Purchases ------------------------------- */
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [loadingPurchases, setLoadingPurchases] = useState(false);
  const [supplierModal, setSupplierModal] = useState(false);
  const [supplierForm, setSupplierForm] = useState<any>({ ...blankSupplier });
  const [purchaseModal, setPurchaseModal] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState<any>({ supplierId: '', invoiceNo: '', date: todayISO(), paid: '', notes: '', items: [] });
  const [purchaseItems, setPurchaseItems] = useState<any[]>([{ productId: '', qty: 1, unitCost: '', gstRate: 18, batchNo: '', expiryDate: '' }]);
  const [payPurchase, setPayPurchase] = useState<any>(null);
  const [payForm, setPayForm] = useState<any>({ amount: '' });
  const [returnPurchase, setReturnPurchase] = useState<any>(null);
  const [returnDetail, setReturnDetail] = useState<any>(null);
  const [returnItems, setReturnItems] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('');

  /* -------------------------------- Transfers ------------------------------- */
  const [transfers, setTransfers] = useState<any[]>([]);
  const [loadingTransfers, setLoadingTransfers] = useState(false);
  const [transferModal, setTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState<any>({ fromBranchId: '', toBranchId: '', notes: '', items: [{ productId: '', qty: 1 }] });
  const [transferAction, setTransferAction] = useState<{ transfer: any; action: 'approve' | 'dispatch' | 'receive' | 'cancel' } | null>(null);
  const [transferStatus, setTransferStatus] = useState('all');

  /* --------------------------------- Reports -------------------------------- */
  const [repFrom, setRepFrom] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [repTo, setRepTo] = useState(todayISO());
  const [reportBranch, setReportBranch] = useState('all');
  const [reportKind, setReportKind] = useState<ReportKind>('sales');
  const [report, setReport] = useState<any>(null);
  const [reportLoading, setReportLoading] = useState(false);

  /* ----------------------------------- Ops ---------------------------------- */
  const [expenses, setExpenses] = useState<any>({ rows: [], total: 0, categories: [] });
  const [expenseModal, setExpenseModal] = useState(false);
  const [expenseForm, setExpenseForm] = useState<any>({ category: 'Rent', amount: '', paidVia: 'cash', date: todayISO(), notes: '', ref: '' });
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [deliveryModal, setDeliveryModal] = useState(false);
  const [deliveryForm, setDeliveryForm] = useState<any>({ customerId: '', address: '', charges: '', scheduledAt: '', driverId: '', notes: '' });
  const [customers, setCustomers] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);

  const [busy, setBusy] = useState(false);

  /* --------------------------------- Loaders -------------------------------- */

  const loadProducts = useCallback(async () => {
    setLoadingProducts(true);
    try {
      const rows = await api.get<any[]>(
        `/products${q({ search: search || undefined, category, low: lowOnly ? 1 : undefined })}`,
      );
      setProducts(rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load products', description: e?.message, tone: 'error' });
    } finally {
      setLoadingProducts(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, category, lowOnly]);

  const loadAllProducts = useCallback(async () => {
    try {
      const rows = await api.get<any[]>('/products');
      setAllProducts(rows || []);
    } catch {
      /* optional */
    }
  }, []);

  const loadStock = useCallback(async () => {
    setLoadingStock(true);
    try {
      const data = await api.get<any>(`/reports/stock`);
      setStockSummary(data);
    } catch (e: any) {
      toast({ title: 'Could not load stock analytics', description: e?.message, tone: 'error' });
    } finally {
      setLoadingStock(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadPurchases = useCallback(async () => {
    setLoadingPurchases(true);
    try {
      const [purchasesData, supplierData] = await Promise.all([
        api.get<any[]>(`/purchases?from=${addDaysISO(-180)}&to=${todayISO()}`),
        api.get<any[]>('/suppliers'),
      ]);
      setPurchases(purchasesData || []);
      setSuppliers(supplierData || []);
    } catch (e: any) {
      toast({ title: 'Could not load purchases', description: e?.message, tone: 'error' });
    } finally {
      setLoadingPurchases(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadTransfers = useCallback(async () => {
    setLoadingTransfers(true);
    try {
      const rows = await api.get<any[]>(`/transfers${q({ status: transferStatus === 'all' ? undefined : transferStatus })}`);
      setTransfers(rows || []);
    } catch (e: any) {
      toast({ title: 'Could not load transfers', description: e?.message, tone: 'error' });
    } finally {
      setLoadingTransfers(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transferStatus]);

  const loadOps = useCallback(async () => {
    try {
      const [exp, del] = await Promise.all([
        api.get<any>(`/expenses?from=${repFrom}&to=${repTo}`),
        api.get<any[]>('/deliveries'),
      ]);
      setExpenses(exp || { rows: [], total: 0, categories: [] });
      setDeliveries(del || []);
    } catch (e: any) {
      toast({ title: 'Could not load operations data', description: e?.message, tone: 'error' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repFrom, repTo]);

  useEffect(() => {
    loadAllProducts();
    api.get<any[]>('/products/categories').then(setCategories).catch(() => setCategories([]));
    api.get<any[]>('/customers?take=500').then((d: any) => setCustomers(d.rows || d || [])).catch(() => setCustomers([]));
    api.get<any[]>('/users').then(setStaff).catch(() => setStaff([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (tab === 'catalogue') {
      loadProducts();
      if (!stockSummary) loadStock();
    }
    if (tab === 'alerts') loadStock();
    if (tab === 'purchases') loadPurchases();
    if (tab === 'transfers') loadTransfers();
    if (tab === 'ops') loadOps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, search, category, lowOnly, transferStatus]);

  useEffect(() => {
    if (tab === 'reports') runReport(reportKind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  /* -------------------------------- Helpers --------------------------------- */

  const refreshCatalogue = async () => {
    await Promise.all([loadProducts(), loadAllProducts()]);
    if (stockSummary) loadStock();
  };

  const reportParams = () => {
    const params: Record<string, string | number | undefined> = { from: repFrom, to: repTo };
    if (reportBranch) params.branchId = reportBranch;
    return q(params);
  };

  const runReport = async (kind: ReportKind) => {
    setReportKind(kind);
    setReportLoading(true);
    try {
      let data: any;
      if (kind === 'sales') data = await api.get<any>(`/reports/sales${reportParams()}`);
      else if (kind === 'gst') data = await api.get<any>(`/reports/gst${reportParams()}`);
      else if (kind === 'pnl') data = await api.get<any>(`/reports/pnl${reportParams()}`);
      else if (kind === 'stock') data = await api.get<any>(`/reports/stock${q({ branchId: reportBranch || undefined })}`);
      else if (kind === 'staff') data = await api.get<any[]>(`/reports/staff${reportParams()}`);
      else if (kind === 'branches') data = await api.get<any[]>(`/reports/branches?from=${repFrom}&to=${repTo}`);
      else if (kind === 'services') data = await api.get<any>(`/reports/services${reportParams()}`);
      else data = await api.get<any>(`/reports/z-report${q({ date: repTo, branchId: reportBranch || undefined })}`);
      setReport(data);
    } catch (e: any) {
      toast({ title: 'Could not run report', description: e?.message, tone: 'error' });
      setReport(null);
    } finally {
      setReportLoading(false);
    }
  };

  const exportCsv = async (type: string) => {
    try {
      const params = new URLSearchParams({ type, from: repFrom, to: repTo });
      if (reportBranch) params.set('branchId', reportBranch);
      const csvText = await request<string>(`/reports/export?${params.toString()}`, { raw: true });
      const filename = `petzone-${type}-${repFrom}-to-${repTo}.csv`;
      if ((window as any).petzone?.saveCsv) {
        await (window as any).petzone.saveCsv(filename, csvText);
        toast({ title: 'CSV exported', description: filename });
      } else {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        toast({ title: 'CSV downloaded', description: filename });
      }
    } catch (e: any) {
      toast({ title: 'Export failed', description: e?.message, tone: 'error' });
    }
  };

  /* -------------------------------- Products -------------------------------- */

  const openProductCreate = () => {
    setProductForm({ ...blankProduct, category: categories[0] || 'Dog Food' });
    setProductModal({ open: true });
  };

  const openProductEdit = (p: any) => {
    setProductForm({
      ...blankProduct,
      ...p,
      sku: p.sku || '',
      barcode: p.barcode || '',
      brand: p.brand || '',
      hsn: p.hsn || '',
      purchasePrice: p.purchasePrice ?? '',
      mrp: p.mrp ?? '',
      sellingPrice: p.sellingPrice ?? '',
      gstRate: p.gstRate ?? 18,
      unit: p.unit || 'pcs',
      minStock: p.minStock ?? 5,
      openingStock: '',
      expiryDate: '',
      isBulk: !!p.isBulk,
      bulkUnit: p.bulkUnit || '',
      looseUnits: p.looseUnits ?? '',
      isService: !!p.isService,
    });
    setProductModal({ open: true, editing: p });
  };

  const saveProduct = async () => {
    if (!productForm.name.trim()) return toast({ title: 'Product name is required', tone: 'error' });
    if (productForm.sellingPrice === '' || Number(productForm.sellingPrice) < 0)
      return toast({ title: 'Enter a selling price', tone: 'error' });
    setBusy(true);
    try {
      const body: any = {
        ...productForm,
        purchasePrice: Number(productForm.purchasePrice) || 0,
        mrp: Number(productForm.mrp) || Number(productForm.sellingPrice) || 0,
        sellingPrice: Number(productForm.sellingPrice) || 0,
        gstRate: Number(productForm.gstRate) || 0,
        minStock: Number(productForm.minStock) || 0,
        looseUnits: Number(productForm.looseUnits) || 0,
        openingStock: Number(productForm.openingStock) || 0,
        expiryDate: productForm.expiryDate || undefined,
      };
      if (productModal.editing) {
        delete body.openingStock;
        await api.patch(`/products/${productModal.editing.id}`, body);
        toast({ title: 'Product updated', description: productForm.name });
      } else {
        await api.post('/products', body);
        toast({ title: 'Product added', description: productForm.name });
      }
      setProductModal({ open: false });
      await refreshCatalogue();
    } catch (e: any) {
      toast({ title: 'Could not save product', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openAdjust = (p: any) => {
    setAdjustProduct(p);
    setAdjustForm({ type: 'adjustment_out', qty: '', notes: '' });
  };

  const saveAdjust = async () => {
    if (!adjustProduct) return;
    const entered = Math.abs(Math.trunc(Number(adjustForm.qty)));
    if (!entered) return toast({ title: 'Enter a quantity to reduce', tone: 'error' });
    if (entered > adjustProduct.stock)
      return toast({ title: 'Not enough stock', description: `Only ${adjustProduct.stock} units available.`, tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/products/${adjustProduct.id}/adjust`, {
        type: adjustForm.type,
        qty: -entered,
        notes: adjustForm.notes || undefined,
      });
      toast({ title: 'Stock adjusted', description: `${adjustProduct.name} Â· -${entered} ${adjustProduct.unit}` });
      setAdjustProduct(null);
      await refreshCatalogue();
    } catch (e: any) {
      toast({ title: 'Could not adjust stock', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openConvert = (p: any) => {
    setConvertProduct(p);
    setConvertForm({ bagQty: '', unitsPerBag: p.looseUnits || '', looseProductId: '' });
  };

  const saveConvert = async () => {
    if (!convertProduct) return;
    if (!Number(convertForm.bagQty) || !Number(convertForm.unitsPerBag))
      return toast({ title: 'Enter bags and units per bag', tone: 'error' });
    setBusy(true);
    try {
      const res = await api.post<any>(`/products/${convertProduct.id}/convert`, {
        bagQty: Number(convertForm.bagQty),
        unitsPerBag: Number(convertForm.unitsPerBag),
        looseProductId: convertForm.looseProductId || undefined,
      });
      toast({
        title: 'Bulk pack converted',
        description: `${convertForm.bagQty} bag(s) â†’ ${Number(convertForm.bagQty) * Number(convertForm.unitsPerBag)} loose units`,
      });
      void res;
      setConvertProduct(null);
      await refreshCatalogue();
    } catch (e: any) {
      toast({ title: 'Could not convert stock', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* -------------------------------- Suppliers ------------------------------- */

  const saveSupplier = async () => {
    if (!supplierForm.name.trim()) return toast({ title: 'Supplier name is required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/suppliers', supplierForm);
      toast({ title: 'Supplier added', description: supplierForm.name });
      setSupplierModal(false);
      setSupplierForm({ ...blankSupplier });
      await loadPurchases();
    } catch (e: any) {
      toast({ title: 'Could not add supplier', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* -------------------------------- Purchases ------------------------------- */

  const openPurchase = () => {
    setPurchaseForm({ supplierId: suppliers[0]?.id || '', invoiceNo: '', date: todayISO(), paid: '', notes: '', items: [] });
    setPurchaseItems([{ productId: '', qty: 1, unitCost: '', gstRate: 18, batchNo: '', expiryDate: '' }]);
    setPurchaseModal(true);
  };

  const updatePurchaseRow = (index: number, patch: any) =>
    setPurchaseItems((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const onPurchaseProduct = (index: number, productId: string) => {
    const p = allProducts.find((x) => x.id === productId);
    updatePurchaseRow(index, {
      productId,
      unitCost: p ? p.purchasePrice : '',
      gstRate: p ? p.gstRate : 18,
    });
  };

  const purchaseTotal = useMemo(
    () =>
      purchaseItems.reduce((sum, row) => {
        const base = Number(row.qty) * Number(row.unitCost);
        return sum + base + (base * Number(row.gstRate)) / 100;
      }, 0),
    [purchaseItems],
  );

  const savePurchase = async () => {
    if (!purchaseForm.supplierId) return toast({ title: 'Choose a supplier', tone: 'error' });
    if (!purchaseForm.invoiceNo.trim()) return toast({ title: 'Supplier invoice number is required', tone: 'error' });
    const valid = purchaseItems.filter((r) => r.productId && Number(r.qty) > 0 && Number(r.unitCost) > 0);
    if (!valid.length) return toast({ title: 'Add at least one valid item', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/purchases', {
        supplierId: purchaseForm.supplierId,
        invoiceNo: purchaseForm.invoiceNo.trim(),
        date: purchaseForm.date,
        paid: Number(purchaseForm.paid) || 0,
        notes: purchaseForm.notes || undefined,
        items: valid.map((r) => ({
          productId: r.productId,
          qty: Number(r.qty),
          unitCost: Number(r.unitCost),
          gstRate: Number(r.gstRate),
          batchNo: r.batchNo || undefined,
          expiryDate: r.expiryDate || undefined,
        })),
      });
      toast({ title: 'Purchase recorded', description: `${valid.length} line(s) Â· stock updated` });
      setPurchaseModal(false);
      await Promise.all([loadPurchases(), refreshCatalogue()]);
    } catch (e: any) {
      toast({ title: 'Could not record purchase', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openPay = (purchase: any) => {
    setPayPurchase(purchase);
    setPayForm({ amount: Math.max(0, Number((purchase.total - purchase.paid).toFixed(2))) });
  };

  const savePay = async () => {
    if (!payPurchase) return;
    const amount = Number(payForm.amount);
    if (!(amount > 0)) return toast({ title: 'Enter a payment amount', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/purchases/${payPurchase.id}/pay`, { amount });
      toast({ title: 'Supplier payment recorded', description: inr(amount) });
      setPayPurchase(null);
      await loadPurchases();
    } catch (e: any) {
      toast({ title: 'Could not record payment', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openReturn = async (purchase: any) => {
    setReturnPurchase(purchase);
    setReturnItems({});
    setReturnReason('');
    try {
      const detail = await api.get<any>(`/purchases/${purchase.id}`);
      setReturnDetail(detail);
    } catch (e: any) {
      toast({ title: 'Could not load purchase', description: e?.message, tone: 'error' });
      setReturnPurchase(null);
    }
  };

  const saveReturn = async () => {
    if (!returnPurchase || !returnDetail) return;
    const items = Object.entries(returnItems)
      .filter(([, qty]) => Number(qty) > 0)
      .map(([purchaseItemId, qty]) => ({ purchaseItemId, qty: Number(qty) }));
    if (!items.length) return toast({ title: 'Enter a return quantity', tone: 'error' });
    setBusy(true);
    try {
      await api.post(`/purchases/${returnPurchase.id}/return`, { reason: returnReason || undefined, items });
      toast({ title: 'Purchase return recorded', description: 'Stock reduced and supplier balance updated' });
      setReturnPurchase(null);
      setReturnDetail(null);
      await Promise.all([loadPurchases(), refreshCatalogue()]);
    } catch (e: any) {
      toast({ title: 'Could not record return', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* -------------------------------- Transfers ------------------------------- */

  const openTransfer = () => {
    const first = branchId || branches[0]?.id || '';
    const second = branches.find((b) => b.id !== first)?.id || '';
    setTransferForm({ fromBranchId: first, toBranchId: second, notes: '', items: [{ productId: '', qty: 1 }] });
    setTransferModal(true);
  };

  const saveTransfer = async () => {
    if (!transferForm.fromBranchId || !transferForm.toBranchId)
      return toast({ title: 'Choose source and destination branches', tone: 'error' });
    const valid = transferForm.items.filter((r: any) => r.productId && Number(r.qty) > 0);
    if (!valid.length) return toast({ title: 'Add at least one product', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/transfers', {
        fromBranchId: transferForm.fromBranchId,
        toBranchId: transferForm.toBranchId,
        notes: transferForm.notes || undefined,
        items: valid.map((r: any) => ({ productId: r.productId, qty: Number(r.qty) })),
      });
      toast({ title: 'Transfer requested', description: 'Awaiting manager approval' });
      setTransferModal(false);
      await loadTransfers();
    } catch (e: any) {
      toast({ title: 'Could not create transfer', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const runTransferAction = async () => {
    if (!transferAction) return;
    setBusy(true);
    try {
      const { transfer, action } = transferAction;
      if (action === 'receive') {
        await api.post(`/transfers/${transfer.id}/receive`, {
          items: transfer.items.map((i: any) => ({ id: i.id, receivedQty: i.qty })),
        });
        toast({ title: 'Transfer received', description: 'Destination stock updated' });
      } else {
        await api.post(`/transfers/${transfer.id}/${action}`);
        toast({ title: `Transfer ${action === 'cancel' ? 'cancelled' : action + 'd'}` });
      }
      setTransferAction(null);
      await Promise.all([loadTransfers(), refreshCatalogue()]);
    } catch (e: any) {
      toast({ title: 'Transfer action failed', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  /* ----------------------------------- Ops ---------------------------------- */

  const saveExpense = async () => {
    if (!expenseForm.amount || Number(expenseForm.amount) <= 0)
      return toast({ title: 'Enter a positive amount', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/expenses', {
        category: expenseForm.category,
        amount: Number(expenseForm.amount),
        paidVia: expenseForm.paidVia,
        date: expenseForm.date,
        notes: expenseForm.notes || undefined,
        ref: expenseForm.ref || undefined,
      });
      toast({ title: 'Expense recorded', description: `${expenseForm.category} Â· ${inr(Number(expenseForm.amount))}` });
      setExpenseModal(false);
      setExpenseForm({ category: 'Rent', amount: '', paidVia: 'cash', date: todayISO(), notes: '', ref: '' });
      await loadOps();
    } catch (e: any) {
      toast({ title: 'Could not record expense', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const saveDelivery = async () => {
    if (!deliveryForm.customerId) return toast({ title: 'Choose a customer', tone: 'error' });
    if (!deliveryForm.address.trim()) return toast({ title: 'Delivery address is required', tone: 'error' });
    setBusy(true);
    try {
      await api.post('/deliveries', {
        customerId: deliveryForm.customerId,
        address: deliveryForm.address.trim(),
        charges: Number(deliveryForm.charges) || 0,
        scheduledAt: deliveryForm.scheduledAt || undefined,
        driverId: deliveryForm.driverId || undefined,
        notes: deliveryForm.notes || undefined,
      });
      toast({ title: 'Delivery scheduled' });
      setDeliveryModal(false);
      setDeliveryForm({ customerId: '', address: '', charges: '', scheduledAt: '', driverId: '', notes: '' });
      await loadOps();
    } catch (e: any) {
      toast({ title: 'Could not schedule delivery', description: e?.message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const setDeliveryStatus = async (delivery: any, status: string) => {
    try {
      await api.patch(`/deliveries/${delivery.id}`, { status });
      toast({ title: `Delivery ${prettyStatus(status).toLowerCase()}` });
      await loadOps();
    } catch (e: any) {
      toast({ title: 'Could not update delivery', description: e?.message, tone: 'error' });
    }
  };

  /* --------------------------------- Computed -------------------------------- */

  const lowProducts = useMemo(() => products.filter((p) => p.lowStock), [products]);
  const activeCategories = categories.length ? categories : [];
  const drivers = staff.filter((s: any) => s.role === 'DELIVERY' || s.role === 'CASHIER' || s.role === 'BRANCH_MANAGER');
  const tabCounts = {
    alerts: stockSummary?.lowStock?.length || 0,
    purchases: purchases.filter((p) => p.status !== 'paid').length,
    transfers: transfers.filter((t) => ['pending_approval', 'approved', 'dispatched'].includes(t.status)).length,
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Inventory & Accounts"
        title="Stock & Reports"
        subtitle="Catalogue, purchase cycle, inter-branch transfers, GST reports and daily operations."
        actions={
          <>
            {tab === 'catalogue' ? (
              <>
                <button className="btn-secondary" onClick={refreshCatalogue}>
                  <RefreshCw className="h-4 w-4" /> Refresh
                </button>
                {can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER']) ? (
                  <button className="btn-primary" onClick={openProductCreate}>
                    <Plus className="h-4 w-4" /> New product
                  </button>
                ) : null}
              </>
            ) : null}
            {tab === 'purchases' ? (
              <>
                <button className="btn-secondary" onClick={() => setSupplierModal(true)}>
                  <Plus className="h-4 w-4" /> Supplier
                </button>
                <button className="btn-primary" onClick={openPurchase}>
                  <PackagePlus className="h-4 w-4" /> New purchase
                </button>
              </>
            ) : null}
            {tab === 'transfers' ? (
              <button className="btn-primary" onClick={openTransfer}>
                <ArrowDownUp className="h-4 w-4" /> New transfer
              </button>
            ) : null}
            {tab === 'reports' ? (
              <>
                <button className="btn-secondary" onClick={() => exportCsv(reportKind === 'z' ? 'sales' : reportKind)}>
                  <Download className="h-4 w-4" /> Export CSV
                </button>
                <button className="btn-primary" onClick={() => runReport(reportKind)}>
                  <BarChart3 className="h-4 w-4" /> Run report
                </button>
              </>
            ) : null}
            {tab === 'ops' ? (
              <>
                <button className="btn-secondary" onClick={() => setDeliveryModal(true)}>
                  <Truck className="h-4 w-4" /> New delivery
                </button>
                <button className="btn-primary" onClick={() => setExpenseModal(true)}>
                  <Plus className="h-4 w-4" /> Add expense
                </button>
              </>
            ) : null}
          </>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'catalogue', label: 'Catalogue', icon: Boxes },
          { id: 'alerts', label: 'Stock alerts', icon: AlertTriangle, count: tabCounts.alerts },
          { id: 'purchases', label: 'Purchases', icon: ShoppingCart, count: tabCounts.purchases },
          { id: 'transfers', label: 'Transfers', icon: ArrowDownUp, count: tabCounts.transfers },
          { id: 'reports', label: 'Reports', icon: BarChart3 },
          { id: 'ops', label: 'Expenses & delivery', icon: Truck },
        ]}
      />

      {/* -------------------------------- Catalogue ------------------------------- */}
      {tab === 'catalogue' ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Products" value={num(products.length)} icon={Package} tone="blue" hint="Active catalogue" />
            <Stat label="Low stock" value={num(lowProducts.length)} icon={AlertTriangle} tone={lowProducts.length ? 'red' : 'green'} hint="At or below minimum" />
            <Stat label="Stock value" value={inr(stockSummary?.costValue)} icon={Wallet} tone="green" hint="At cost price" />
            <Stat label="Retail value" value={inr(stockSummary?.retailValue)} icon={Coins} tone="violet" hint="At selling price" />
          </div>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  className="input pl-9"
                  placeholder="Search name, SKU, barcode or brandâ€¦"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="input w-auto" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="all">All categories</option>
                {activeCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-brand-600"
                  checked={lowOnly}
                  onChange={(e) => setLowOnly(e.target.checked)}
                />
                Low stock only
              </label>
            </div>
            {loadingProducts ? (
              <Spinner label="Loading catalogueâ€¦" />
            ) : products.length === 0 ? (
              <EmptyState
                icon={Package}
                title="No products found"
                hint="Adjust your search or add a new product to the catalogue."
                action={
                  can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER']) ? (
                    <button className="btn-primary" onClick={openProductCreate}>
                      <Plus className="h-4 w-4" /> New product
                    </button>
                  ) : null
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="px-4 py-2.5">Product</th>
                      <th className="px-2 py-2.5">Category</th>
                      <th className="px-2 py-2.5 text-right">Stock</th>
                      <th className="px-2 py-2.5 text-right">Min</th>
                      <th className="px-2 py-2.5 text-right">Cost</th>
                      <th className="px-2 py-2.5 text-right">MRP</th>
                      <th className="px-2 py-2.5 text-right">Sell</th>
                      <th className="px-2 py-2.5">Expiry</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {products.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-ink">{p.name}</div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span>{p.sku}</span>
                            {p.brand ? <span>Â· {p.brand}</span> : null}
                            {p.isBulk ? <Badge tone="violet">Bulk</Badge> : null}
                            {p.isService ? <Badge tone="blue">Service</Badge> : null}
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-xs text-slate-600">{p.category}</td>
                        <td className="px-2 py-2.5 text-right">
                          <span className={cn('font-semibold', p.lowStock ? 'text-red-600' : 'text-ink')}>
                            {num(p.stock)}
                          </span>
                          <span className="ml-1 text-[11px] text-slate-400">{p.unit}</span>
                        </td>
                        <td className="px-2 py-2.5 text-right text-xs text-slate-500">{num(p.minStock)}</td>
                        <td className="px-2 py-2.5 text-right text-xs">{inr(p.purchasePrice)}</td>
                        <td className="px-2 py-2.5 text-right text-xs">{inr(p.mrp)}</td>
                        <td className="px-2 py-2.5 text-right text-xs font-semibold">{inr(p.sellingPrice)}</td>
                        <td className="px-2 py-2.5 text-xs">
                          {p.nearestExpiry ? (
                            <span className={new Date(p.nearestExpiry).getTime() < Date.now() ? 'font-semibold text-red-600' : 'text-slate-500'}>
                              {dateFmt(p.nearestExpiry)}
                            </span>
                          ) : (
                            <span className="text-slate-300">â€”</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center justify-end gap-1">
                            {can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER']) ? (
                              <>
                                <button className="btn-ghost p-1.5" title="Adjust stock" onClick={() => openAdjust(p)}>
                                  <PackageMinus className="h-4 w-4" />
                                </button>
                                {p.isBulk ? (
                                  <button className="btn-ghost p-1.5" title="Convert bulk to loose" onClick={() => openConvert(p)}>
                                    <ArrowDownUp className="h-4 w-4" />
                                  </button>
                                ) : null}
                                <button className="btn-ghost p-1.5" title="Edit product" onClick={() => openProductEdit(p)}>
                                  <Pencil className="h-4 w-4" />
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* --------------------------------- Alerts --------------------------------- */}
      {tab === 'alerts' ? (
        <div className="space-y-4">
          {loadingStock && !stockSummary ? (
            <Card>
              <Spinner label="Calculating stock exposureâ€¦" />
            </Card>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Cost value" value={inr(stockSummary?.costValue)} icon={Warehouse} tone="blue" hint={`${num(stockSummary?.units)} units`} />
                <Stat label="Retail value" value={inr(stockSummary?.retailValue)} icon={Coins} tone="green" hint={`${stockSummary?.batchCount || 0} batches`} />
                <Stat label="Low stock" value={num(stockSummary?.lowStock?.length)} icon={AlertTriangle} tone={stockSummary?.lowStock?.length ? 'red' : 'green'} hint="Reorder soon" />
                <Stat label="Expiring (45d)" value={num(stockSummary?.expiring?.length)} icon={CalendarDays} tone={stockSummary?.expiring?.length ? 'amber' : 'green'} hint="Batches nearing expiry" />
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Low stock" subtitle="At or below the branch minimum" icon={TrendingDown} />
                  </div>
                  {!stockSummary?.lowStock?.length ? (
                    <EmptyState icon={BadgeCheck} title="Stock levels healthy" hint="No products are at or below minimum." />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {stockSummary.lowStock.map((l: any) => (
                        <li key={l.productId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold">{l.name}</div>
                            <div className="text-[11px] text-slate-500">{l.sku}</div>
                          </div>
                          <div className="text-right">
                            <Badge tone={l.qty === 0 ? 'red' : 'amber'}>{l.qty === 0 ? 'Out of stock' : `${l.qty} left`}</Badge>
                            <div className="mt-0.5 text-[10px] text-slate-400">min {l.minStock}</div>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Expiring batches" subtitle="FEFO consumption â€” sell these first" icon={CalendarDays} />
                  </div>
                  {!stockSummary?.expiring?.length ? (
                    <EmptyState icon={BadgeCheck} title="No near-expiry stock" hint="Nothing expires in the next 45 days." />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {stockSummary.expiring.map((b: any) => {
                        const expired = b.expiryDate && new Date(b.expiryDate).getTime() < Date.now();
                        return (
                          <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold">{b.product?.name}</div>
                              <div className="text-[11px] text-slate-500">
                                {b.batchNo || 'Batch'} Â· qty {num(b.qty)}
                              </div>
                            </div>
                            <Badge tone={expired ? 'red' : 'amber'}>
                              {expired ? 'Expired' : dateFmt(b.expiryDate)}
                            </Badge>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </Card>
              </div>

              <Card className="overflow-hidden">
                <div className="border-b border-slate-100 px-4 py-3">
                  <SectionTitle title="Dead stock" subtitle="No sales in the last 60 days" icon={Package} />
                </div>
                {!stockSummary?.deadStock?.length ? (
                  <EmptyState icon={BadgeCheck} title="No dead stock" hint="Every stocked product has moved recently." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="table-head">
                        <tr>
                          <th className="px-4 py-2">Product</th>
                          <th className="px-2 py-2">SKU</th>
                          <th className="px-2 py-2 text-right">Qty</th>
                          <th className="px-4 py-2 text-right">Tied-up value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {stockSummary.deadStock.map((d: any) => (
                          <tr key={d.productId}>
                            <td className="px-4 py-2 font-medium">{d.name}</td>
                            <td className="px-2 py-2 text-xs text-slate-500">{d.sku}</td>
                            <td className="px-2 py-2 text-right">{num(d.qty)}</td>
                            <td className="px-4 py-2 text-right font-semibold text-amber-700">{inr(d.value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      ) : null}

      {/* -------------------------------- Purchases ------------------------------- */}
      {tab === 'purchases' ? (
        <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Purchases" subtitle="Supplier invoices, stock receipts and payments" icon={ShoppingCart} />
              <button className="btn-ghost text-xs" onClick={loadPurchases}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            {loadingPurchases ? (
              <Spinner label="Loading purchasesâ€¦" />
            ) : purchases.length === 0 ? (
              <EmptyState icon={ShoppingCart} title="No purchases yet" hint="Record a supplier invoice to add stock." action={<button className="btn-primary" onClick={openPurchase}>New purchase</button>} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="table-head">
                    <tr>
                      <th className="px-4 py-2">Invoice</th>
                      <th className="px-2 py-2">Supplier</th>
                      <th className="px-2 py-2">Date</th>
                      <th className="px-2 py-2 text-right">Total</th>
                      <th className="px-2 py-2 text-right">Paid</th>
                      <th className="px-2 py-2 text-right">Balance</th>
                      <th className="px-2 py-2">Status</th>
                      <th className="px-4 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {purchases.map((p) => {
                      const balance = Math.max(0, p.total - p.paid);
                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <div className="font-semibold text-brand-700">{p.invoiceNo}</div>
                            <div className="text-[11px] text-slate-500">{p.items?.length || 0} line(s)</div>
                          </td>
                          <td className="px-2 py-2.5 text-xs">{p.supplier?.name}</td>
                          <td className="px-2 py-2.5 text-xs text-slate-500">{dateFmt(p.date)}</td>
                          <td className="px-2 py-2.5 text-right font-semibold">{inr(p.total)}</td>
                          <td className="px-2 py-2.5 text-right text-xs">{inr(p.paid)}</td>
                          <td className={cn('px-2 py-2.5 text-right text-xs font-semibold', balance > 0 ? 'text-red-600' : 'text-slate-400')}>{inr(balance)}</td>
                          <td className="px-2 py-2.5">
                            <Badge tone={statusTone(p.status)}>{prettyStatus(p.status)}</Badge>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              {balance > 0 ? (
                                <button className="btn-ghost text-xs" onClick={() => openPay(p)}>
                                  <Wallet className="h-3.5 w-3.5" /> Pay
                                </button>
                              ) : null}
                              <button className="btn-ghost text-xs" onClick={() => openReturn(p)}>
                                Return
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="h-fit overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Suppliers" subtitle={`${suppliers.length} active`} icon={Store} />
              <button className="btn-ghost p-1.5" onClick={() => setSupplierModal(true)} title="Add supplier">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <li key={s.id} className="px-4 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{s.name}</span>
                    <Badge tone={Number(s.outstanding) > 0 ? 'amber' : 'slate'}>{inr(s.outstanding)}</Badge>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {s.phone || 'No phone'} Â· {s._count?.purchases || 0} purchases
                  </div>
                </li>
              ))}
              {!suppliers.length ? <li className="px-4 py-4 text-xs text-slate-500">No suppliers yet.</li> : null}
            </ul>
          </Card>
        </div>
      ) : null}

      {/* -------------------------------- Transfers ------------------------------- */}
      {tab === 'transfers' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Tabs
              value={transferStatus}
              onChange={setTransferStatus}
              tabs={[
                { id: 'all', label: 'All' },
                { id: 'pending_approval', label: 'Pending' },
                { id: 'approved', label: 'Approved' },
                { id: 'dispatched', label: 'In transit' },
                { id: 'received', label: 'Received' },
              ]}
            />
            <button className="btn-ghost text-xs" onClick={loadTransfers}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </button>
          </div>
          <Card className="overflow-hidden">
            {loadingTransfers ? (
              <Spinner label="Loading transfersâ€¦" />
            ) : transfers.length === 0 ? (
              <EmptyState icon={ArrowDownUp} title="No stock transfers" hint="Move stock between branches with approval and dispatch tracking." action={<button className="btn-primary" onClick={openTransfer}>New transfer</button>} />
            ) : (
              <ul className="divide-y divide-slate-100">
                {transfers.map((t: any) => (
                  <li key={t.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-ink">{t.transferNo}</span>
                          <Badge tone={statusTone(t.status)}>{prettyStatus(t.status)}</Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> {t.fromBranch?.name}</span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                          <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> {t.toBranch?.name}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {t.items?.length} product(s) Â· {t.items?.map((i: any) => `${i.product?.name} Ã—${i.qty}`).join(', ')}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          Requested by {t.requestedBy?.name || 'â€”'} Â· {dateFmt(t.createdAt)}
                          {t.notes ? ` Â· ${t.notes}` : ''}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {t.status === 'pending_approval' && can(['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER']) ? (
                          <button className="btn-primary text-xs" onClick={() => setTransferAction({ transfer: t, action: 'approve' })}>
                            Approve
                          </button>
                        ) : null}
                        {t.status === 'approved' ? (
                          <button className="btn-primary text-xs" onClick={() => setTransferAction({ transfer: t, action: 'dispatch' })}>
                            Dispatch
                          </button>
                        ) : null}
                        {t.status === 'dispatched' ? (
                          <button className="btn-primary text-xs" onClick={() => setTransferAction({ transfer: t, action: 'receive' })}>
                            Receive
                          </button>
                        ) : null}
                        {['pending_approval', 'approved'].includes(t.status) ? (
                          <button className="btn-ghost text-xs" onClick={() => setTransferAction({ transfer: t, action: 'cancel' })}>
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {/* --------------------------------- Reports -------------------------------- */}
      {tab === 'reports' ? (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="From" className="w-[150px]">
                <input className="input" type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} />
              </Field>
              <Field label="To" className="w-[150px]">
                <input className="input" type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} />
              </Field>
              <Field label="Branch" className="w-[210px]">
                <select className="input" value={reportBranch} onChange={(e) => setReportBranch(e.target.value)}>
                  {isOrgWide ? <option value="all">All branches</option> : null}
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['sales', 'Sales'],
                    ['gst', 'GST'],
                    ['pnl', 'P&L'],
                    ['stock', 'Stock'],
                    ['staff', 'Staff'],
                    ['branches', 'Branches'],
                    ['services', 'Services'],
                    ['z', 'Day close'],
                  ] as [ReportKind, string][]
                ).map(([id, label]) => (
                  <button
                    key={id}
                    className={cn(
                      'rounded-lg px-3 py-2 text-xs font-semibold transition',
                      reportKind === id ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                    )}
                    onClick={() => runReport(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </Card>

          {reportLoading ? (
            <Card>
              <Spinner label="Building reportâ€¦" />
            </Card>
          ) : !report ? (
            <Card>
              <EmptyState icon={BarChart3} title="No report loaded" hint="Pick a report type and run it." />
            </Card>
          ) : (
            <>
              {reportKind === 'sales' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Stat label="Gross sales" value={inr(report.totals?.gross)} icon={TrendingUp} tone="green" hint={`${report.totals?.invoices || 0} invoices`} />
                    <Stat label="Collected" value={inr(report.totals?.collected)} icon={Wallet} tone="blue" hint="All payment modes" />
                    <Stat label="Credit" value={inr(report.totals?.credit)} icon={FileText} tone={report.totals?.credit ? 'amber' : 'green'} hint="Outstanding" />
                    <Stat label="Average bill" value={inr(report.totals?.avgBill)} icon={Coins} tone="violet" hint={`GST ${inr((report.totals?.cgst || 0) + (report.totals?.sgst || 0) + (report.totals?.igst || 0))}`} />
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    <Card className="overflow-hidden">
                      <div className="border-b border-slate-100 px-4 py-3">
                        <SectionTitle title="Daily sales" subtitle="Gross, tax and collection" icon={CalendarDays} />
                      </div>
                      <div className="max-h-[380px] overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="table-head sticky top-0">
                            <tr>
                              <th className="px-4 py-2">Date</th>
                              <th className="px-2 py-2 text-right">Bills</th>
                              <th className="px-2 py-2 text-right">Gross</th>
                              <th className="px-2 py-2 text-right">GST</th>
                              <th className="px-4 py-2 text-right">Credit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(report.byDay || []).map((d: any) => (
                              <tr key={d.date}>
                                <td className="px-4 py-2">{dateFmt(d.date)}</td>
                                <td className="px-2 py-2 text-right">{d.invoices}</td>
                                <td className="px-2 py-2 text-right font-medium">{inr(d.gross)}</td>
                                <td className="px-2 py-2 text-right text-xs">{inr(d.gst)}</td>
                                <td className={cn('px-4 py-2 text-right text-xs', d.credit > 0 ? 'text-amber-700' : 'text-slate-400')}>{inr(d.credit)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                    <div className="space-y-4">
                      <Card className="p-4">
                        <SectionTitle title="Payment mix" icon={Wallet} />
                        <div className="mt-3 space-y-2">
                          {Object.entries(report.byMethod || {}).map(([method, amount]) => {
                            const total = report.totals?.collected || 1;
                            return (
                              <div key={method}>
                                <div className="mb-1 flex items-center justify-between text-xs">
                                  <span className="font-medium capitalize">{method}</span>
                                  <span className="text-slate-500">{inr(Number(amount))}</span>
                                </div>
                                <Progress value={(Number(amount) / total) * 100} tone={method === 'cash' ? 'green' : method === 'upi' ? 'blue' : 'violet'} />
                              </div>
                            );
                          })}
                          {!Object.keys(report.byMethod || {}).length ? <div className="text-xs text-slate-500">No payments in this period.</div> : null}
                        </div>
                      </Card>
                      <Card className="p-4">
                        <SectionTitle title="Sales by type" icon={Tag} />
                        <ul className="mt-2 space-y-1.5 text-sm">
                          {(report.byType || []).map((t: any) => (
                            <li key={t.type} className="flex items-center justify-between">
                              <span className="capitalize text-slate-600">{prettyStatus(t.type)}</span>
                              <span className="font-semibold">{inr(t.gross)} <span className="text-[11px] font-normal text-slate-400">({t.count})</span></span>
                            </li>
                          ))}
                          {!(report.byType || []).length ? <li className="text-xs text-slate-500">No sales.</li> : null}
                        </ul>
                      </Card>
                    </div>
                  </div>
                </div>
              ) : null}

              {reportKind === 'gst' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    <Stat label="Taxable value" value={inr(report.totals?.taxable)} icon={FileSpreadsheet} tone="blue" />
                    <Stat label="CGST" value={inr(report.totals?.cgst)} icon={Coins} tone="green" />
                    <Stat label="SGST" value={inr(report.totals?.sgst)} icon={Coins} tone="green" />
                    <Stat label="IGST" value={inr(report.totals?.igst)} icon={Coins} tone="violet" />
                    <Stat label="Credit notes" value={inr(report.totals?.creditNotes)} icon={FileText} tone="amber" />
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    <Card className="overflow-hidden">
                      <div className="border-b border-slate-100 px-4 py-3">
                        <SectionTitle title="GST by rate" subtitle="Output tax summary" icon={BarChart3} />
                      </div>
                      <table className="w-full text-sm">
                        <thead className="table-head">
                          <tr>
                            <th className="px-4 py-2">Rate</th>
                            <th className="px-2 py-2 text-right">Taxable</th>
                            <th className="px-2 py-2 text-right">CGST</th>
                            <th className="px-2 py-2 text-right">SGST</th>
                            <th className="px-4 py-2 text-right">Total GST</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(report.byRate || []).map((r: any) => (
                            <tr key={r.rate}>
                              <td className="px-4 py-2 font-semibold">{r.rate}%</td>
                              <td className="px-2 py-2 text-right">{inr(r.taxable)}</td>
                              <td className="px-2 py-2 text-right text-xs">{inr(r.cgst)}</td>
                              <td className="px-2 py-2 text-right text-xs">{inr(r.sgst)}</td>
                              <td className="px-4 py-2 text-right font-semibold">{inr(r.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </Card>
                    <Card className="overflow-hidden">
                      <div className="border-b border-slate-100 px-4 py-3">
                        <SectionTitle title="HSN / SAC summary" subtitle="For GSTR-1 preparation" icon={Tag} />
                      </div>
                      <div className="max-h-[380px] overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="table-head sticky top-0">
                            <tr>
                              <th className="px-4 py-2">HSN/SAC</th>
                              <th className="px-2 py-2 text-right">Qty</th>
                              <th className="px-2 py-2 text-right">Taxable</th>
                              <th className="px-4 py-2 text-right">GST</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(report.byHsn || []).map((h: any) => (
                              <tr key={h.hsn}>
                                <td className="px-4 py-2 font-mono text-xs">{h.hsn}</td>
                                <td className="px-2 py-2 text-right">{num(h.qty)}</td>
                                <td className="px-2 py-2 text-right">{inr(h.taxable)}</td>
                                <td className="px-4 py-2 text-right">{inr(h.gst)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  </div>
                </div>
              ) : null}

              {reportKind === 'pnl' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Stat label="Revenue" value={inr(report.revenue)} icon={TrendingUp} tone="green" hint={`${report.invoiceCount || 0} invoices`} />
                    <Stat label="COGS" value={inr(report.cogs)} icon={PackageMinus} tone="amber" hint="Product cost" />
                    <Stat label="Gross profit" value={inr(report.grossProfit)} icon={Coins} tone="blue" hint="Revenue âˆ’ COGS" />
                    <Stat label="Net operating profit" value={inr(report.netOperatingProfit)} icon={Wallet} tone={report.netOperatingProfit >= 0 ? 'green' : 'red'} hint={`After ${inr(report.expenses)} expenses`} />
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    <Card className="p-4">
                      <SectionTitle title="Expenses by category" icon={FileText} />
                      <ul className="mt-3 space-y-2">
                        {Object.entries(report.expensesByCategory || {}).map(([cat, amount]) => (
                          <li key={cat} className="flex items-center justify-between text-sm">
                            <span className="text-slate-600">{cat}</span>
                            <span className="font-semibold">{inr(Number(amount))}</span>
                          </li>
                        ))}
                        {!Object.keys(report.expensesByCategory || {}).length ? <li className="text-xs text-slate-500">No expenses recorded.</li> : null}
                      </ul>
                    </Card>
                    <Card className="p-4">
                      <SectionTitle title="GST position" subtitle="Output tax collected in period" icon={FileSpreadsheet} />
                      <div className="mt-4 space-y-2 text-sm">
                        <div className="flex justify-between"><span className="text-slate-500">GST collected</span><span className="font-semibold">{inr(report.gstCollected)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500">Revenue (taxable)</span><span className="font-semibold">{inr(report.revenue)}</span></div>
                        <div className="flex justify-between"><span className="text-slate-500">Expenses</span><span className="font-semibold">{inr(report.expenses)}</span></div>
                        <div className="mt-2 flex justify-between border-t border-slate-100 pt-2 text-base"><span className="font-bold">Net operating profit</span><span className={cn('font-extrabold', report.netOperatingProfit >= 0 ? 'text-emerald-600' : 'text-red-600')}>{inr(report.netOperatingProfit)}</span></div>
                      </div>
                    </Card>
                  </div>
                </div>
              ) : null}

              {reportKind === 'stock' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Stat label="Cost value" value={inr(report.costValue)} icon={Warehouse} tone="blue" hint={`${num(report.units)} units`} />
                    <Stat label="Retail value" value={inr(report.retailValue)} icon={Coins} tone="green" />
                    <Stat label="Low stock" value={num(report.lowStock?.length)} icon={AlertTriangle} tone={report.lowStock?.length ? 'amber' : 'green'} />
                    <Stat label="Expiring" value={num(report.expiring?.length)} icon={CalendarDays} tone={report.expiring?.length ? 'red' : 'green'} hint="Within 45 days" />
                  </div>
                  <Card className="overflow-hidden">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <SectionTitle title="Stock by category" icon={Boxes} />
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="table-head">
                          <tr>
                            <th className="px-4 py-2">Category</th>
                            <th className="px-2 py-2 text-right">Units</th>
                            <th className="px-2 py-2 text-right">Cost value</th>
                            <th className="px-4 py-2 text-right">Retail value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(report.byCategory || []).map((c: any) => (
                            <tr key={c.category}>
                              <td className="px-4 py-2 font-medium">{c.category}</td>
                              <td className="px-2 py-2 text-right">{num(c.qty)}</td>
                              <td className="px-2 py-2 text-right">{inr(c.costValue)}</td>
                              <td className="px-4 py-2 text-right font-semibold">{inr(c.retailValue)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                </div>
              ) : null}

              {reportKind === 'staff' ? (
                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Staff performance" subtitle="Sales, grooming and veterinary activity" icon={Users} />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="table-head">
                        <tr>
                          <th className="px-4 py-2">Staff</th>
                          <th className="px-2 py-2">Role</th>
                          <th className="px-2 py-2">Branch</th>
                          <th className="px-2 py-2 text-right">Bills</th>
                          <th className="px-2 py-2 text-right">Sales</th>
                          <th className="px-2 py-2 text-right">Grooming</th>
                          <th className="px-4 py-2 text-right">Vet visits</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(report as any[]).map((s: any) => (
                          <tr key={s.id}>
                            <td className="px-4 py-2">
                              <div className="flex items-center gap-2">
                                <Avatar name={s.name} size={28} />
                                <span className="font-semibold">{s.name}</span>
                              </div>
                            </td>
                            <td className="px-2 py-2 text-xs text-slate-600">{prettyStatus(s.role)}</td>
                            <td className="px-2 py-2 text-xs text-slate-500">{s.branch}</td>
                            <td className="px-2 py-2 text-right">{s.invoices}</td>
                            <td className="px-2 py-2 text-right font-semibold">{inr(s.sales)}</td>
                            <td className="px-2 py-2 text-right text-xs">{s.groomingSessions} Â· {inr(s.groomingRevenue)}</td>
                            <td className="px-4 py-2 text-right">{s.vetVisits}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}

              {reportKind === 'branches' ? (
                <Card className="overflow-hidden">
                  <div className="border-b border-slate-100 px-4 py-3">
                    <SectionTitle title="Consolidated branch performance" subtitle="Head-office comparison" icon={Building2} />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="table-head">
                        <tr>
                          <th className="px-4 py-2">Branch</th>
                          <th className="px-2 py-2 text-right">Bills</th>
                          <th className="px-2 py-2 text-right">Sales</th>
                          <th className="px-2 py-2 text-right">GST</th>
                          <th className="px-2 py-2 text-right">Cash</th>
                          <th className="px-2 py-2 text-right">UPI</th>
                          <th className="px-2 py-2 text-right">Credit</th>
                          <th className="px-4 py-2 text-right">Expenses</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(report as any[]).map((b: any) => (
                          <tr key={b.id}>
                            <td className="px-4 py-2">
                              <div className="font-semibold">{b.name}</div>
                              <div className="text-[10px] text-slate-500">{b.code}{b.gstin ? ` Â· ${b.gstin}` : ''}</div>
                            </td>
                            <td className="px-2 py-2 text-right">{b.invoices}</td>
                            <td className="px-2 py-2 text-right font-semibold">{inr(b.sales)}</td>
                            <td className="px-2 py-2 text-right text-xs">{inr(b.gst)}</td>
                            <td className="px-2 py-2 text-right text-xs">{inr(b.cash)}</td>
                            <td className="px-2 py-2 text-right text-xs">{inr(b.upi)}</td>
                            <td className={cn('px-2 py-2 text-right text-xs', b.outstanding > 0 ? 'text-amber-700' : 'text-slate-400')}>{inr(b.outstanding)}</td>
                            <td className="px-4 py-2 text-right text-xs">{inr(b.expenses)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : null}

              {reportKind === 'services' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Stat label="Grooming sessions" value={num(report.grooming?.sessions)} icon={FlaskConical} tone="violet" hint={inr(report.grooming?.revenue)} />
                    <Stat label="Boarding stays" value={num(report.boarding?.stays)} icon={TentIcon} tone="blue" hint={inr(report.boarding?.revenue)} />
                    <Stat label="Vet visits" value={num(report.veterinary?.visits)} icon={Stethoscope} tone="green" />
                    <Stat label="Service revenue" value={inr((report.grooming?.revenue || 0) + (report.boarding?.revenue || 0))} icon={Coins} tone="amber" />
                  </div>
                  <Card className="overflow-hidden">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <SectionTitle title="Grooming by service" icon={FlaskConical} />
                    </div>
                    <table className="w-full text-sm">
                      <thead className="table-head">
                        <tr>
                          <th className="px-4 py-2">Service</th>
                          <th className="px-2 py-2 text-right">Sessions</th>
                          <th className="px-4 py-2 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(report.grooming?.byService || []).map((s: any) => (
                          <tr key={s.name}>
                            <td className="px-4 py-2 font-medium">{s.name}</td>
                            <td className="px-2 py-2 text-right">{s.count}</td>
                            <td className="px-4 py-2 text-right font-semibold">{inr(s.revenue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>
                </div>
              ) : null}

              {reportKind === 'z' ? (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    <Stat label="Collected" value={inr(report.totalCollected)} icon={Wallet} tone="green" hint={`${report.invoiceCount || 0} invoices`} />
                    <Stat label="Sales" value={inr(report.sales)} icon={TrendingUp} tone="blue" />
                    <Stat label="Credit" value={inr(report.credit)} icon={FileText} tone="amber" />
                    <Stat label="Expenses" value={inr(report.expenses)} icon={PackageMinus} tone="red" />
                    <Stat label="Refunds" value={inr(report.refunds)} icon={RefreshCw} tone="violet" />
                  </div>
                  <div className="grid gap-4 xl:grid-cols-2">
                    <Card className="p-4">
                      <SectionTitle title="Cash-up by payment mode" subtitle={dateFmt(report.date, 'long')} icon={Coins} />
                      <ul className="mt-3 space-y-2">
                        {Object.entries(report.byMethod || {}).map(([method, amount]) => (
                          <li key={method} className="flex items-center justify-between text-sm">
                            <span className="capitalize text-slate-600">{method}</span>
                            <span className="font-bold">{inr(Number(amount))}</span>
                          </li>
                        ))}
                        {!Object.keys(report.byMethod || {}).length ? <li className="text-xs text-slate-500">No collections.</li> : null}
                      </ul>
                    </Card>
                    <Card className="overflow-hidden">
                      <div className="border-b border-slate-100 px-4 py-3">
                        <SectionTitle title="Payments" subtitle="Who collected what" icon={Users} />
                      </div>
                      <div className="max-h-[320px] overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="table-head sticky top-0">
                            <tr>
                              <th className="px-4 py-2">Cashier</th>
                              <th className="px-2 py-2">Method</th>
                              <th className="px-4 py-2 text-right">Amount</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(report.payments || []).map((p: any) => (
                              <tr key={p.id}>
                                <td className="px-4 py-2 text-xs">{p.user?.name || 'System'}</td>
                                <td className="px-2 py-2 text-xs capitalize">{p.method}</td>
                                <td className="px-4 py-2 text-right font-semibold">{inr(p.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* ----------------------------------- Ops ---------------------------------- */}
      {tab === 'ops' ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Expenses" subtitle={`${dateFmt(repFrom)} â†’ ${dateFmt(repTo)}`} icon={FileText} />
              <Badge tone="amber">{inr(expenses.total)}</Badge>
            </div>
            <div className="max-h-[520px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="table-head sticky top-0">
                  <tr>
                    <th className="px-4 py-2">Category</th>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2">By</th>
                    <th className="px-4 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(expenses.rows || []).map((e: any) => (
                    <tr key={e.id}>
                      <td className="px-4 py-2">
                        <div className="font-medium">{e.category}</div>
                        {e.notes ? <div className="text-[11px] text-slate-500">{e.notes}</div> : null}
                      </td>
                      <td className="px-2 py-2 text-xs text-slate-500">{dateFmt(e.date)}</td>
                      <td className="px-2 py-2 text-xs text-slate-500">{e.user?.name || 'â€”'}</td>
                      <td className="px-4 py-2 text-right font-semibold">{inr(e.amount)}</td>
                    </tr>
                  ))}
                  {!(expenses.rows || []).length ? (
                    <tr>
                      <td colSpan={4}>
                        <EmptyState icon={FileText} title="No expenses" hint="Record rent, salaries and other operating costs." />
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <SectionTitle title="Deliveries" subtitle="Driver assignment and status" icon={Truck} />
              <button className="btn-ghost text-xs" onClick={loadOps}>
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>
            {deliveries.length === 0 ? (
              <EmptyState icon={Truck} title="No deliveries" hint="Schedule a delivery for a customer order." action={<button className="btn-primary" onClick={() => setDeliveryModal(true)}>New delivery</button>} />
            ) : (
              <ul className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
                {deliveries.map((d: any) => (
                  <li key={d.id} className="p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{d.customer?.name}</div>
                        <div className="text-[11px] text-slate-500">{d.address}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400">
                          {d.invoice?.invoiceNo ? `Invoice ${d.invoice.invoiceNo} Â· ` : ''}
                          {d.scheduledAt ? dateTime(d.scheduledAt) : 'No schedule'} Â· {inr(d.charges)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-400">Driver: {d.driver?.name || 'Unassigned'}</div>
                      </div>
                      <Badge tone={statusTone(d.status)}>{prettyStatus(d.status)}</Badge>
                    </div>
                    {d.status !== 'delivered' && d.status !== 'cancelled' ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {d.status === 'pending' ? (
                          <button className="btn-secondary text-xs" onClick={() => setDeliveryStatus(d, 'assigned')}>Assign</button>
                        ) : null}
                        {['pending', 'assigned'].includes(d.status) ? (
                          <button className="btn-secondary text-xs" onClick={() => setDeliveryStatus(d, 'out_for_delivery')}>Dispatch</button>
                        ) : null}
                        {d.status === 'out_for_delivery' ? (
                          <button className="btn-primary text-xs" onClick={() => setDeliveryStatus(d, 'delivered')}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Delivered
                          </button>
                        ) : null}
                        <button className="btn-ghost text-xs" onClick={() => setDeliveryStatus(d, 'cancelled')}>Cancel</button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {/* -------------------------------- Product modal ---------------------------- */}
      <Modal
        open={productModal.open}
        onClose={() => setProductModal({ open: false })}
        title={productModal.editing ? `Edit ${productModal.editing.name}` : 'New product'}
        subtitle="Prices are tax-exclusive. GST is applied at billing time."
        width="max-w-3xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setProductModal({ open: false })} disabled={busy}>
              Cancel
            </button>
            <button className="btn-primary" onClick={saveProduct} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {productModal.editing ? 'Save changes' : 'Create product'}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Product name" required className="sm:col-span-2">
            <input className="input" value={productForm.name} onChange={(e) => setProductForm({ ...productForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Category" required>
            <select className="input" value={productForm.category} onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}>
              {activeCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="SKU" hint="Auto-generated if blank">
            <input className="input uppercase" value={productForm.sku} onChange={(e) => setProductForm({ ...productForm, sku: e.target.value })} disabled={!!productModal.editing} />
          </Field>
          <Field label="Barcode">
            <input className="input" value={productForm.barcode} onChange={(e) => setProductForm({ ...productForm, barcode: e.target.value })} />
          </Field>
          <Field label="Brand">
            <input className="input" value={productForm.brand} onChange={(e) => setProductForm({ ...productForm, brand: e.target.value })} />
          </Field>
          <Field label="Purchase price (â‚¹)">
            <input className="input" type="number" step="0.01" value={productForm.purchasePrice} onChange={(e) => setProductForm({ ...productForm, purchasePrice: e.target.value })} />
          </Field>
          <Field label="MRP (â‚¹)">
            <input className="input" type="number" step="0.01" value={productForm.mrp} onChange={(e) => setProductForm({ ...productForm, mrp: e.target.value })} />
          </Field>
          <Field label="Selling price (â‚¹)" required>
            <input className="input" type="number" step="0.01" value={productForm.sellingPrice} onChange={(e) => setProductForm({ ...productForm, sellingPrice: e.target.value })} />
          </Field>
          <Field label="GST %">
            <input className="input" type="number" value={productForm.gstRate} onChange={(e) => setProductForm({ ...productForm, gstRate: e.target.value })} />
          </Field>
          <Field label="HSN / SAC">
            <input className="input" value={productForm.hsn} onChange={(e) => setProductForm({ ...productForm, hsn: e.target.value })} />
          </Field>
          <Field label="Unit">
            <select className="input" value={productForm.unit} onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}>
              {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </Field>
          <Field label="Minimum stock" hint="Low-stock alerts trigger at or below this level">
            <input className="input" type="number" value={productForm.minStock} onChange={(e) => setProductForm({ ...productForm, minStock: e.target.value })} />
          </Field>
          <Field label="Opening stock" hint="Only for new products">
            <input className="input" type="number" value={productForm.openingStock} onChange={(e) => setProductForm({ ...productForm, openingStock: e.target.value })} disabled={!!productModal.editing} />
          </Field>
          <Field label="Batch number">
            <input className="input" value={productForm.batchNo} onChange={(e) => setProductForm({ ...productForm, batchNo: e.target.value })} disabled={!!productModal.editing} />
          </Field>
          <Field label="Expiry date">
            <input className="input" type="date" value={productForm.expiryDate} onChange={(e) => setProductForm({ ...productForm, expiryDate: e.target.value })} disabled={!!productModal.editing} />
          </Field>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={!!productForm.isBulk} onChange={(e) => setProductForm({ ...productForm, isBulk: e.target.checked })} />
            Bulk / bag pack
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2.5 text-sm">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-brand-600" checked={!!productForm.isService} onChange={(e) => setProductForm({ ...productForm, isService: e.target.checked })} />
            Service item (no stock)
          </label>
          {productForm.isBulk ? (
            <>
              <Field label="Bulk unit">
                <input className="input" value={productForm.bulkUnit} onChange={(e) => setProductForm({ ...productForm, bulkUnit: e.target.value })} placeholder="e.g. 15kg bag" />
              </Field>
              <Field label="Loose units per bag">
                <input className="input" type="number" value={productForm.looseUnits} onChange={(e) => setProductForm({ ...productForm, looseUnits: e.target.value })} />
              </Field>
            </>
          ) : null}
        </div>
      </Modal>

      {/* -------------------------------- Adjust modal ----------------------------- */}
      <Modal
        open={!!adjustProduct}
        onClose={() => setAdjustProduct(null)}
        title="Adjust stock"
        subtitle={adjustProduct ? `${adjustProduct.name} Â· ${adjustProduct.stock} ${adjustProduct.unit} on hand` : ''}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setAdjustProduct(null)} disabled={busy}>Cancel</button>
            <button className="btn-danger" onClick={saveAdjust} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageMinus className="h-4 w-4" />} Reduce stock
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            Adjustments only reduce stock. Use a purchase invoice or stock transfer to add stock, so the movement is traceable.
          </div>
          <Field label="Reason">
            <select className="input" value={adjustForm.type} onChange={(e) => setAdjustForm({ ...adjustForm, type: e.target.value })}>
              {ADJUST_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Quantity to remove" required>
            <input className="input" type="number" value={adjustForm.qty} onChange={(e) => setAdjustForm({ ...adjustForm, qty: e.target.value })} autoFocus />
          </Field>
          <Field label="Notes">
            <input className="input" value={adjustForm.notes} onChange={(e) => setAdjustForm({ ...adjustForm, notes: e.target.value })} placeholder="e.g. broken during handling" />
          </Field>
        </div>
      </Modal>

      {/* -------------------------------- Convert modal ---------------------------- */}
      <Modal
        open={!!convertProduct}
        onClose={() => setConvertProduct(null)}
        title="Convert bulk to loose"
        subtitle={convertProduct ? `${convertProduct.name} Â· ${convertProduct.stock} bag(s) on hand` : ''}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setConvertProduct(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveConvert} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownUp className="h-4 w-4" />} Convert
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-500">
            Each bag is deducted and the equivalent loose units are added, with linked movements for reconciliation.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Bags to break" required>
              <input className="input" type="number" value={convertForm.bagQty} onChange={(e) => setConvertForm({ ...convertForm, bagQty: e.target.value })} autoFocus />
            </Field>
            <Field label="Units per bag" required>
              <input className="input" type="number" value={convertForm.unitsPerBag} onChange={(e) => setConvertForm({ ...convertForm, unitsPerBag: e.target.value })} />
            </Field>
          </div>
          <Field label="Loose product" hint="Defaults to the product with SKU <code>-L</code>">
            <select className="input" value={convertForm.looseProductId} onChange={(e) => setConvertForm({ ...convertForm, looseProductId: e.target.value })}>
              <option value="">Auto-detect / create</option>
              {allProducts.filter((p) => p.id !== convertProduct?.id && !p.isBulk).map((p) => (
                <option key={p.id} value={p.id}>{p.name} Â· {p.sku}</option>
              ))}
            </select>
          </Field>
        </div>
      </Modal>

      {/* -------------------------------- Supplier modal --------------------------- */}
      <Modal
        open={supplierModal}
        onClose={() => setSupplierModal(false)}
        title="New supplier"
        width="max-w-lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setSupplierModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveSupplier} disabled={busy}>Add supplier</button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2">
            <input className="input" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} autoFocus />
          </Field>
          <Field label="Phone">
            <input className="input" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} />
          </Field>
          <Field label="Email">
            <input className="input" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} />
          </Field>
          <Field label="GSTIN" className="sm:col-span-2">
            <input className="input uppercase" value={supplierForm.gstin} onChange={(e) => setSupplierForm({ ...supplierForm, gstin: e.target.value })} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input className="input" value={supplierForm.address} onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* -------------------------------- Purchase modal --------------------------- */}
      <Modal
        open={purchaseModal}
        onClose={() => setPurchaseModal(false)}
        title="Record purchase"
        subtitle="Stock and batches are updated when the invoice is saved."
        width="max-w-4xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPurchaseModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={savePurchase} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Save purchase Â· {inr(purchaseTotal)}
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-4">
          <Field label="Supplier" required className="sm:col-span-2">
            <select className="input" value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })}>
              <option value="">Select supplierâ€¦</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Invoice number" required>
            <input className="input" value={purchaseForm.invoiceNo} onChange={(e) => setPurchaseForm({ ...purchaseForm, invoiceNo: e.target.value })} />
          </Field>
          <Field label="Date">
            <input className="input" type="date" value={purchaseForm.date} onChange={(e) => setPurchaseForm({ ...purchaseForm, date: e.target.value })} />
          </Field>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="table-head">
              <tr>
                <th className="px-2 py-2">Product</th>
                <th className="px-2 py-2 w-20 text-right">Qty</th>
                <th className="px-2 py-2 w-28 text-right">Unit cost</th>
                <th className="px-2 py-2 w-20 text-right">GST %</th>
                <th className="px-2 py-2 w-28">Batch</th>
                <th className="px-2 py-2 w-32">Expiry</th>
                <th className="px-2 py-2 w-24 text-right">Total</th>
                <th className="px-2 py-2 w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchaseItems.map((row, i) => {
                const base = Number(row.qty) * Number(row.unitCost);
                const total = base + (base * Number(row.gstRate)) / 100;
                return (
                  <tr key={i}>
                    <td className="px-2 py-1.5">
                      <select className="input py-1.5" value={row.productId} onChange={(e) => onPurchaseProduct(i, e.target.value)}>
                        <option value="">Select productâ€¦</option>
                        {allProducts.map((p) => <option key={p.id} value={p.id}>{p.name} Â· {p.sku}</option>)}
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5 text-right" type="number" value={row.qty} onChange={(e) => updatePurchaseRow(i, { qty: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5 text-right" type="number" step="0.01" value={row.unitCost} onChange={(e) => updatePurchaseRow(i, { unitCost: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5 text-right" type="number" value={row.gstRate} onChange={(e) => updatePurchaseRow(i, { gstRate: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5" value={row.batchNo} onChange={(e) => updatePurchaseRow(i, { batchNo: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className="input py-1.5" type="date" value={row.expiryDate} onChange={(e) => updatePurchaseRow(i, { expiryDate: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5 text-right font-semibold">{inr(total)}</td>
                    <td className="px-2 py-1.5">
                      <button className="btn-ghost p-1" onClick={() => setPurchaseItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <button className="btn-secondary mt-2 text-xs" onClick={() => setPurchaseItems((prev) => [...prev, { productId: '', qty: 1, unitCost: '', gstRate: 18, batchNo: '', expiryDate: '' }])}>
          <Plus className="h-3.5 w-3.5" /> Add line
        </button>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <Field label="Amount paid now (â‚¹)">
            <input className="input" type="number" value={purchaseForm.paid} onChange={(e) => setPurchaseForm({ ...purchaseForm, paid: e.target.value })} placeholder="0 for credit" />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <input className="input" value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* -------------------------------- Pay purchase ----------------------------- */}
      <Modal
        open={!!payPurchase}
        onClose={() => setPayPurchase(null)}
        title="Supplier payment"
        subtitle={payPurchase ? `${payPurchase.invoiceNo} Â· ${payPurchase.supplier?.name}` : ''}
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setPayPurchase(null)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={savePay} disabled={busy}>Record payment</button>
          </>
        }
      >
        {payPurchase ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
              <div className="flex justify-between"><span className="text-slate-500">Invoice total</span><span className="font-semibold">{inr(payPurchase.total)}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Already paid</span><span className="font-semibold">{inr(payPurchase.paid)}</span></div>
            </div>
            <Field label="Amount (â‚¹)" required>
              <input className="input" type="number" step="0.01" value={payForm.amount} onChange={(e) => setPayForm({ amount: e.target.value })} autoFocus />
            </Field>
          </div>
        ) : null}
      </Modal>

      {/* ------------------------------- Return purchase --------------------------- */}
      <Modal
        open={!!returnPurchase}
        onClose={() => { setReturnPurchase(null); setReturnDetail(null); }}
        title="Purchase return"
        subtitle={returnPurchase ? `${returnPurchase.invoiceNo} Â· ${returnPurchase.supplier?.name}` : ''}
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => { setReturnPurchase(null); setReturnDetail(null); }} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveReturn} disabled={busy}>Record return</button>
          </>
        }
      >
        {returnDetail ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              Returned quantities are removed from stock and the purchase balance is adjusted. This cannot be undone.
            </div>
            <table className="w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-2 py-2">Item</th>
                  <th className="px-2 py-2 text-right">Purchased</th>
                  <th className="px-2 py-2 text-right">Return qty</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(returnDetail.items || []).map((it: any) => (
                  <tr key={it.id}>
                    <td className="px-2 py-2">
                      <div className="font-medium">{it.product?.name}</div>
                      <div className="text-[11px] text-slate-500">{it.batchNo || ''} {it.expiryDate ? `Â· expires ${dateFmt(it.expiryDate)}` : ''}</div>
                    </td>
                    <td className="px-2 py-2 text-right">{it.qty}</td>
                    <td className="px-2 py-2 text-right">
                      <input
                        className="input w-24 py-1.5 text-right"
                        type="number"
                        min={0}
                        max={it.qty}
                        value={returnItems[it.id] ?? ''}
                        onChange={(e) => setReturnItems((prev) => ({ ...prev, [it.id]: Math.min(it.qty, Math.max(0, Number(e.target.value) || 0)) }))}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Field label="Reason">
              <input className="input" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="Damaged, near expiry, wrong itemâ€¦" />
            </Field>
          </div>
        ) : (
          <Spinner label="Loading purchase detailsâ€¦" />
        )}
      </Modal>

      {/* -------------------------------- Transfer modal --------------------------- */}
      <Modal
        open={transferModal}
        onClose={() => setTransferModal(false)}
        title="New stock transfer"
        subtitle="Transfers need approval, then dispatch, then receipt at the destination."
        width="max-w-2xl"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setTransferModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveTransfer} disabled={busy}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowDownUp className="h-4 w-4" />} Request transfer
            </button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From branch" required>
            <select className="input" value={transferForm.fromBranchId} onChange={(e) => setTransferForm({ ...transferForm, fromBranchId: e.target.value })}>
              <option value="">Select branchâ€¦</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="To branch" required>
            <select className="input" value={transferForm.toBranchId} onChange={(e) => setTransferForm({ ...transferForm, toBranchId: e.target.value })}>
              <option value="">Select branchâ€¦</option>
              {branches.filter((b) => b.id !== transferForm.fromBranchId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-3 space-y-2">
          {transferForm.items.map((row: any, i: number) => (
            <div key={i} className="flex items-end gap-2">
              <Field label={i === 0 ? 'Product' : undefined} className="flex-1">
                <select
                  className="input"
                  value={row.productId}
                  onChange={(e) => setTransferForm({ ...transferForm, items: transferForm.items.map((r: any, idx: number) => (idx === i ? { ...r, productId: e.target.value } : r)) })}
                >
                  <option value="">Select productâ€¦</option>
                  {allProducts.map((p) => <option key={p.id} value={p.id}>{p.name} Â· {p.sku} Â· {p.stock} in stock</option>)}
                </select>
              </Field>
              <Field label={i === 0 ? 'Qty' : undefined} className="w-24">
                <input
                  className="input text-right"
                  type="number"
                  value={row.qty}
                  onChange={(e) => setTransferForm({ ...transferForm, items: transferForm.items.map((r: any, idx: number) => (idx === i ? { ...r, qty: e.target.value } : r)) })}
                />
              </Field>
              <button
                className="btn-ghost mb-0.5 p-2"
                onClick={() => setTransferForm({ ...transferForm, items: transferForm.items.length > 1 ? transferForm.items.filter((_: any, idx: number) => idx !== i) : transferForm.items })}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button className="btn-secondary text-xs" onClick={() => setTransferForm({ ...transferForm, items: [...transferForm.items, { productId: '', qty: 1 }] })}>
            <Plus className="h-3.5 w-3.5" /> Add product
          </button>
        </div>
        <Field label="Notes" className="mt-3">
          <input className="input" value={transferForm.notes} onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })} />
        </Field>
      </Modal>

      <ConfirmDialog
        open={!!transferAction}
        title={
          transferAction?.action === 'approve'
            ? 'Approve transfer'
            : transferAction?.action === 'dispatch'
              ? 'Dispatch transfer'
              : transferAction?.action === 'receive'
                ? 'Receive transfer'
                : 'Cancel transfer'
        }
        message={
          transferAction
            ? transferAction.action === 'dispatch'
              ? `Stock will be deducted from ${transferAction.transfer.fromBranch?.name}.`
              : transferAction.action === 'receive'
                ? `Stock will be added to ${transferAction.transfer.toBranch?.name}.`
                : `${transferAction.transfer.transferNo} Â· ${transferAction.transfer.items?.length || 0} product(s).`
            : ''
        }
        confirmLabel={transferAction?.action === 'cancel' ? 'Cancel transfer' : prettyStatus(transferAction?.action)}
        danger={transferAction?.action === 'cancel'}
        busy={busy}
        onConfirm={runTransferAction}
        onClose={() => setTransferAction(null)}
      />

      {/* --------------------------------- Expense modal --------------------------- */}
      <Modal
        open={expenseModal}
        onClose={() => setExpenseModal(false)}
        title="Record expense"
        width="max-w-md"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setExpenseModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveExpense} disabled={busy}>Save expense</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Category" required>
            <select className="input" value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
              {(expenses.categories?.length ? expenses.categories : ['Rent', 'Salaries', 'Utilities', 'Other']).map((c: string) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Amount (â‚¹)" required>
              <input className="input" type="number" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })} autoFocus />
            </Field>
            <Field label="Paid via">
              <select className="input" value={expenseForm.paidVia} onChange={(e) => setExpenseForm({ ...expenseForm, paidVia: e.target.value })}>
                {EXPENSE_METHODS.map((m) => <option key={m} value={m}>{prettyStatus(m)}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Date">
              <input className="input" type="date" value={expenseForm.date} onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })} />
            </Field>
            <Field label="Reference">
              <input className="input" value={expenseForm.ref} onChange={(e) => setExpenseForm({ ...expenseForm, ref: e.target.value })} />
            </Field>
          </div>
          <Field label="Notes">
            <input className="input" value={expenseForm.notes} onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })} />
          </Field>
        </div>
      </Modal>

      {/* -------------------------------- Delivery modal --------------------------- */}
      <Modal
        open={deliveryModal}
        onClose={() => setDeliveryModal(false)}
        title="Schedule delivery"
        width="max-w-lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setDeliveryModal(false)} disabled={busy}>Cancel</button>
            <button className="btn-primary" onClick={saveDelivery} disabled={busy}>Schedule</button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Customer" required>
            <select className="input" value={deliveryForm.customerId} onChange={(e) => setDeliveryForm({ ...deliveryForm, customerId: e.target.value })}>
              <option value="">Select customerâ€¦</option>
              {customers.map((c: any) => <option key={c.id} value={c.id}>{c.name} Â· {c.phone}</option>)}
            </select>
          </Field>
          <Field label="Address" required>
            <textarea className="input min-h-[60px]" value={deliveryForm.address} onChange={(e) => setDeliveryForm({ ...deliveryForm, address: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Charges (â‚¹)">
              <input className="input" type="number" value={deliveryForm.charges} onChange={(e) => setDeliveryForm({ ...deliveryForm, charges: e.target.value })} />
            </Field>
            <Field label="Scheduled at">
              <input className="input" type="datetime-local" value={deliveryForm.scheduledAt} onChange={(e) => setDeliveryForm({ ...deliveryForm, scheduledAt: e.target.value })} />
            </Field>
          </div>
          <Field label="Assign driver">
            <select className="input" value={deliveryForm.driverId} onChange={(e) => setDeliveryForm({ ...deliveryForm, driverId: e.target.value })}>
              <option value="">Unassigned</option>
              {drivers.map((d: any) => <option key={d.id} value={d.id}>{d.name} Â· {prettyStatus(d.role)}</option>)}
            </select>
          </Field>
          <Field label="Notes">
            <input className="input" value={deliveryForm.notes} onChange={(e) => setDeliveryForm({ ...deliveryForm, notes: e.target.value })} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

function TentIcon({ className }: { className?: string }) {
  return <CalendarDays className={className} />;
}
