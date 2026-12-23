import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, cacheBootstrap, enqueueInvoice, getOutbox, newClientId, readCachedBootstrap, syncOutbox } from '../lib/api';
import { colors, radius } from '../lib/theme';
import { Badge, Btn, Card, EmptyState, ErrorNote, Input, Loading, SectionTitle, Sheet } from '../components/UI';
import { calcLine, sumLines } from '../lib/gst';
import { rupees } from '../lib/format';
import type { ScreenProps } from '../lib/types';

type Line = {
  key: string;
  productId?: string;
  description: string;
  qty: number;
  unitPrice: number;
  gstRate: number;
  hsn?: string | null;
  stock?: number;
};

type Customer = { id: string; name: string; phone: string; pets?: any[]; membership?: string };

export default function BillScreen({ session, branchId, online, onQueueChange }: ScreenProps) {
  const [boot, setBoot] = useState<any>(null);
  const [cachedOnly, setCachedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerSearch, setCustomerSearch] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState({ description: '', price: '', gst: '18' });
  const [payMethod, setPayMethod] = useState<'cash' | 'upi' | 'card' | 'credit'>('upi');
  const [discount, setDiscount] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<any>(null);
  const [queued, setQueued] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const inclusive = !!boot?.organization?.gstInclusive;

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await api.get<any>('/sync/bootstrap');
      setBoot(data);
      setCachedOnly(false);
      await cacheBootstrap(branchId, data);
    } catch (e: any) {
      const cached = await readCachedBootstrap(branchId);
      if (cached?.data) {
        setBoot(cached.data);
        setCachedOnly(true);
      } else {
        setError(e?.message || 'Could not load catalogue');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setQueued((await getOutbox()).length);
    }
  }, [branchId]);

  useEffect(() => {
    load();
  }, [load]);

  const products = useMemo(() => (boot?.products || []).filter((p: any) => !p.isService), [boot]);
  const services = useMemo(() => (boot?.services || []).filter((s: any) => s.isActive !== false), [boot]);
  const customers: Customer[] = boot?.customers || [];
  const categories = useMemo(() => ['All', ...Array.from(new Set(products.map((p: any) => p.category).filter(Boolean)))], [products]);

  const visibleProducts = useMemo(() => {
    const term = search.trim().toLowerCase();
    return products
      .filter((p: any) => category === 'All' || p.category === category)
      .filter((p: any) => {
        if (!term) return true;
        return [p.name, p.sku, p.barcode, p.brand].filter(Boolean).some((v: string) => String(v).toLowerCase().includes(term));
      })
      .slice(0, 80);
  }, [products, search, category]);

  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLowerCase();
    return customers
      .filter((c) => !term || c.name.toLowerCase().includes(term) || c.phone.includes(term))
      .slice(0, 60);
  }, [customers, customerSearch]);

  const totals = useMemo(
    () => sumLines(cart.map((l) => calcLine({ qty: l.qty, unitPrice: l.unitPrice, discount: 0, gstRate: l.gstRate, inclusive })), Number(discount) || 0),
    [cart, discount, inclusive],
  );

  const addProduct = (p: any) => {
    const stock = Number(p.stock ?? 0);
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      if (existing) {
        if (stock > 0 && existing.qty >= stock) {
          Alert.alert('Stock limit', `Only ${stock} units available at this branch.`);
          return prev;
        }
        return prev.map((l) => (l.key === existing.key ? { ...l, qty: l.qty + 1 } : l));
      }
      if (stock <= 0) {
        Alert.alert('Out of stock', `${p.name} has no stock at this branch. Adjust stock from the Stock tab first.`);
        return prev;
      }
      return [
        ...prev,
        {
          key: newClientId(),
          productId: p.id,
          description: p.name,
          qty: 1,
          unitPrice: Number(p.sellingPrice),
          gstRate: Number(p.gstRate || 0),
          hsn: p.hsn,
          stock,
        },
      ];
    });
  };

  const addService = (s: any) => {
    setCart((prev) => [
      ...prev,
      {
        key: newClientId(),
        description: s.name,
        qty: 1,
        unitPrice: Number(s.price),
        gstRate: Number(s.gstRate ?? 18),
        hsn: s.sac || '9997',
      },
    ]);
  };

  const changeQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          const next = l.qty + delta;
          if (l.stock !== undefined && next > l.stock) {
            Alert.alert('Stock limit', `Only ${l.stock} units available.`);
            return l;
          }
          return { ...l, qty: next };
        })
        .filter((l) => l.qty > 0),
    );
  };

  const addCustom = () => {
    const price = Number(custom.price);
    if (!custom.description.trim() || !(price >= 0) || !custom.description.trim()) {
      Alert.alert('Add details', 'Enter a description and a valid price.');
      return;
    }
    setCart((prev) => [
      ...prev,
      {
        key: newClientId(),
        description: custom.description.trim(),
        qty: 1,
        unitPrice: price,
        gstRate: Number(custom.gst) || 0,
        hsn: '9997',
      },
    ]);
    setCustom({ description: '', price: '', gst: '18' });
    setCustomOpen(false);
  };

  const reset = () => {
    setCart([]);
    setDiscount('');
    setCustomer(null);
    setPayMethod('upi');
  };

  const createBill = async () => {
    if (!cart.length) return;
    if (payMethod === 'credit' && !customer) {
      Alert.alert('Customer required', 'Credit bills need a customer so the balance can be followed up.');
      return;
    }
    setBusy(true);
    const clientId = newClientId();
    const items = cart.map((l) => ({
      productId: l.productId,
      description: l.description,
      qty: l.qty,
      unitPrice: l.unitPrice,
      gstRate: l.gstRate,
      hsn: l.hsn,
    }));
    const payload: any = {
      clientId,
      customerId: customer?.id || null,
      items,
      orderDiscount: Number(discount) || 0,
      type: 'retail',
      payments:
        payMethod === 'credit'
          ? []
          : [{ method: payMethod, amount: totals.total, notes: 'Collected on Android' }],
    };
    try {
      const invoice = await api.post<any>('/invoices', payload);
      setReceipt(invoice);
      setReviewOpen(false);
      reset();
      load();
    } catch (e: any) {
      if (e?.status === 0) {
        await enqueueInvoice({
          clientId,
          branchId,
          payload,
          createdAt: new Date().toISOString(),
          customerName: customer?.name,
          total: totals.total,
        });
        onQueueChange();
        setQueued((await getOutbox()).length);
        setReviewOpen(false);
        reset();
        Alert.alert(
          'Saved offline',
          `Bill for ${rupees(totals.total)} is in the sync queue. It will be uploaded with the same invoice id, so it can never be billed twice.`,
        );
        return;
      }
      Alert.alert('Could not create bill', e?.message || 'Unknown error');
    } finally {
      setBusy(false);
    }
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await syncOutbox();
      setQueued(res.remaining);
      onQueueChange();
      if (res.synced || res.failed) {
        Alert.alert('Sync complete', `${res.synced} synced · ${res.failed} still pending\n${res.messages.slice(0, 3).join('\n')}`);
      } else {
        Alert.alert('Nothing to sync', 'The queue is empty.');
      }
      if (res.synced) load();
    } catch (e: any) {
      Alert.alert('Sync failed', e?.message || 'Check the connection and try again.');
    } finally {
      setSyncing(false);
    }
  };

  const shareReceipt = async () => {
    if (!receipt) return;
    const text = [
      `${receipt.organization?.name || session.organization.name}`,
      `Invoice ${receipt.invoiceNo}`,
      `Date ${new Date(receipt.date).toLocaleString('en-IN')}`,
      customer?.name ? `Customer ${customer.name}` : '',
      '',
      ...(receipt.items || []).map((i: any) => `${i.description} x${i.qty}  ${rupees(i.total)}`),
      '',
      `Taxable ${rupees(receipt.taxableValue)}`,
      `GST ${rupees(receipt.gstAmount)}`,
      `Total ${rupees(receipt.total)}`,
      `Paid ${rupees(receipt.paid)}`,
      receipt.balance > 0 ? `Balance ${rupees(receipt.balance)}` : 'Paid in full',
      '',
      `GSTIN ${receipt.organization?.gstin || ''}`,
    ]
      .filter(Boolean)
      .join('\n');
    await Share.share({ message: text });
  };

  if (loading) return <Loading label="Loading counter" />;
  if (!boot) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <ErrorNote message={error || 'Catalogue unavailable'} onRetry={load} />
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {(!online || cachedOnly) && (
          <View style={styles.offlineBar}>
            <Ionicons name="cloud-offline-outline" size={16} color={colors.amber} />
            <Text style={styles.offlineText}>
              Offline mode · showing the last catalogue{queued ? ` · ${queued} bill${queued > 1 ? 's' : ''} queued` : ''}
            </Text>
            {queued > 0 && <Btn label={syncing ? 'Syncing' : 'Sync'} small variant="soft" onPress={runSync} disabled={syncing} />}
          </View>
        )}

        <Pressable style={styles.customerRow} onPress={() => setCustomerOpen(true)}>
          <View style={[styles.avatar, customer ? { backgroundColor: colors.brand } : { backgroundColor: colors.soft }]}>
            <Ionicons name={customer ? 'person' : 'person-add-outline'} size={17} color={customer ? '#fff' : colors.sub} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.customerName}>{customer ? customer.name : 'Walk-in customer'}</Text>
            <Text style={styles.customerSub}>
              {customer ? `${customer.phone}${customer.membership && customer.membership !== 'none' ? ` · ${customer.membership}` : ''}` : 'Tap to attach a customer for credit or loyalty'}
            </Text>
          </View>
          {!!customer && (
            <Pressable hitSlop={8} onPress={() => setCustomer(null)}>
              <Ionicons name="close-circle" size={19} color={colors.faint} />
            </Pressable>
          )}
          <Ionicons name="chevron-forward" size={17} color={colors.faint} />
        </Pressable>

        <Input placeholder="Search products by name, SKU or barcode" value={search} onChangeText={setSearch} />

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {categories.map((c: any) => (
            <Pressable key={c} onPress={() => setCategory(c)} style={[styles.chip, category === c && styles.chipActive]}>
              <Text style={[styles.chipText, category === c && styles.chipTextActive]}>{c}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {services.length > 0 && (
          <>
            <SectionTitle title="Services" subtitle="Add a grooming or care service to this bill" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {services.slice(0, 12).map((s: any) => (
                <Pressable key={s.id} style={styles.serviceCard} onPress={() => addService(s)}>
                  <Text style={styles.serviceName} numberOfLines={2}>{s.name}</Text>
                  <Text style={styles.servicePrice}>{rupees(s.price)}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </>
        )}

        <SectionTitle
          title="Catalogue"
          subtitle={`${visibleProducts.length} items at this branch`}
          right={<Btn label="Custom item" small variant="soft" icon="add" onPress={() => setCustomOpen(true)} />}
        />

        {visibleProducts.length === 0 ? (
          <EmptyState title="No products match" body="Try another search or category." />
        ) : (
          <View style={styles.grid}>
            {visibleProducts.map((p: any) => {
              const stock = Number(p.stock ?? 0);
              return (
                <Pressable
                  key={p.id}
                  style={({ pressed }) => [styles.productCard, pressed && { opacity: 0.7 }]}
                  onPress={() => addProduct(p)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.productName} numberOfLines={2}>{p.name}</Text>
                    <Text style={styles.productBrand} numberOfLines={1}>{p.brand || p.category || 'Item'}</Text>
                  </View>
                  <View style={styles.productFoot}>
                    <Text style={styles.productPrice}>{rupees(p.sellingPrice)}</Text>
                    <Badge label={stock > 0 ? `${stock} left` : 'Out'} tone={stock > (p.minStock || 5) ? 'slate' : stock > 0 ? 'amber' : 'red'} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {!!error && <ErrorNote message={error} onRetry={load} />}
        <View style={{ height: cart.length ? 96 : 12 }} />
      </ScrollView>

      {cart.length > 0 && (
        <View style={styles.cartBar}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cartCount}>{cart.reduce((s, l) => s + l.qty, 0)} items · GST {inclusive ? 'incl.' : 'extra'}</Text>
            <Text style={styles.cartTotal}>{rupees(totals.total)}</Text>
          </View>
          <Btn label="Review bill" icon="arrow-forward" onPress={() => setReviewOpen(true)} />
        </View>
      )}

      <Sheet
        open={customerOpen}
        title="Attach customer"
        onClose={() => setCustomerOpen(false)}
        footer={<Btn label="Walk-in customer" variant="ghost" style={{ flex: 1 }} onPress={() => { setCustomer(null); setCustomerOpen(false); }} />}
      >
        <Input placeholder="Search name or phone" value={customerSearch} onChangeText={setCustomerSearch} />
        {visibleCustomers.length === 0 && <EmptyState icon="people-outline" title="No customers found" body="Add customers from the Customers tab." />}
        {visibleCustomers.map((c) => (
          <Pressable key={c.id} style={styles.customerOption} onPress={() => { setCustomer(c); setCustomerOpen(false); setCustomerSearch(''); }}>
            <View style={styles.avatarSmall}><Text style={styles.avatarInitial}>{c.name.slice(0, 1)}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionName}>{c.name}</Text>
              <Text style={styles.optionSub}>{c.phone}{(c.pets || []).length ? ` · ${c.pets!.length} pet${c.pets!.length > 1 ? 's' : ''}` : ''}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.faint} />
          </Pressable>
        ))}
      </Sheet>

      <Sheet
        open={reviewOpen}
        title="Review bill"
        onClose={() => setReviewOpen(false)}
        footer={
          <>
            <Btn label="Clear" variant="ghost" onPress={() => { reset(); setReviewOpen(false); }} />
            <Btn label={busy ? 'Saving…' : `${payMethod === 'credit' ? 'Save credit bill' : `Charge ${rupees(totals.total)}`}`} icon="checkmark" onPress={createBill} disabled={busy} style={{ flex: 1 }} />
          </>
        }
      >
        {customer && (
          <View style={styles.reviewCustomer}>
            <Ionicons name="person-circle-outline" size={20} color={colors.brand} />
            <Text style={styles.reviewCustomerText}>{customer.name} · {customer.phone}</Text>
          </View>
        )}

        <Card style={{ padding: 0 }}>
          {cart.map((l) => (
            <View key={l.key} style={styles.line}>
              <View style={{ flex: 1 }}>
                <Text style={styles.lineName} numberOfLines={2}>{l.description}</Text>
                <Text style={styles.lineSub}>{rupees(l.unitPrice)} · GST {l.gstRate}%</Text>
              </View>
              <View style={styles.stepper}>
                <Pressable onPress={() => changeQty(l.key, -1)} style={styles.stepBtn}><Ionicons name="remove" size={15} color={colors.ink} /></Pressable>
                <Text style={styles.stepValue}>{l.qty}</Text>
                <Pressable onPress={() => changeQty(l.key, 1)} style={styles.stepBtn}><Ionicons name="add" size={15} color={colors.ink} /></Pressable>
              </View>
              <Text style={styles.lineTotal}>{rupees(calcLine({ qty: l.qty, unitPrice: l.unitPrice, gstRate: l.gstRate, inclusive }).total)}</Text>
            </View>
          ))}
        </Card>

        <View style={styles.summary}>
          <SummaryRow label="Subtotal" value={rupees(totals.subtotal)} />
          <View style={styles.discountRow}>
            <Text style={styles.summaryLabel}>Discount (₹)</Text>
            <Input
              value={discount}
              onChangeText={setDiscount}
              keyboardType="decimal-pad"
              placeholder="0"
              style={{ width: 94, textAlign: 'right', paddingVertical: 7 }}
            />
          </View>
          <SummaryRow label={`GST ${inclusive ? '(included)' : ''}`} value={rupees(totals.gst)} />
          {totals.roundOff !== 0 && <SummaryRow label="Round off" value={rupees(totals.roundOff)} />}
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>{rupees(totals.total)}</Text>
          </View>
        </View>

        <Text style={styles.payLabel}>Payment</Text>
        <View style={styles.payGrid}>
          {([
            ['cash', 'Cash', 'cash-outline'],
            ['upi', 'UPI', 'phone-portrait-outline'],
            ['card', 'Card', 'card-outline'],
            ['credit', 'Credit', 'time-outline'],
          ] as const).map(([key, label, icon]) => (
            <Pressable
              key={key}
              style={[styles.payBtn, payMethod === key && styles.payBtnActive]}
              onPress={() => setPayMethod(key)}
            >
              <Ionicons name={icon} size={17} color={payMethod === key ? colors.brand : colors.sub} />
              <Text style={[styles.payText, payMethod === key && { color: colors.brand }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {payMethod === 'credit' && !customer && (
          <Text style={styles.warnText}>Attach a customer first — credit balances are followed up per owner.</Text>
        )}
      </Sheet>

      <Sheet
        open={customOpen}
        title="Custom item"
        onClose={() => setCustomOpen(false)}
        footer={<Btn label="Add to bill" icon="add" onPress={addCustom} style={{ flex: 1 }} />}
      >
        <Input label="Description" value={custom.description} onChangeText={(v) => setCustom({ ...custom, description: v })} placeholder="e.g. Home delivery charge" />
        <Input label="Price (₹)" value={custom.price} onChangeText={(v) => setCustom({ ...custom, price: v })} keyboardType="decimal-pad" placeholder="0" />
        <Input label="GST %" value={custom.gst} onChangeText={(v) => setCustom({ ...custom, gst: v })} keyboardType="number-pad" placeholder="18" />
      </Sheet>

      <Sheet
        open={!!receipt}
        title="Bill created"
        onClose={() => setReceipt(null)}
        footer={
          <>
            <Btn label="Share" variant="ghost" icon="share-outline" onPress={shareReceipt} />
            <Btn label="New bill" icon="add" onPress={() => setReceipt(null)} style={{ flex: 1 }} />
          </>
        }
      >
        {!!receipt && (
          <View style={{ gap: 12 }}>
            <View style={styles.receiptHero}>
              <Ionicons name="checkmark-circle" size={34} color={colors.green} />
              <Text style={styles.receiptNo}>{receipt.invoiceNo}</Text>
              <Text style={styles.receiptTotal}>{rupees(receipt.total)}</Text>
              <Badge label={receipt.balance > 0 ? `Balance ${rupees(receipt.balance)}` : 'Paid in full'} tone={receipt.balance > 0 ? 'amber' : 'green'} />
            </View>
            <Card style={{ gap: 2 }}>
              <SummaryRow label="Taxable value" value={rupees(receipt.taxableValue)} />
              <SummaryRow label="CGST" value={rupees(receipt.cgst)} />
              <SummaryRow label="SGST" value={rupees(receipt.sgst)} />
              {receipt.igst > 0 && <SummaryRow label="IGST" value={rupees(receipt.igst)} />}
              <SummaryRow label="Paid" value={rupees(receipt.paid)} />
            </Card>
            <Text style={styles.receiptFoot}>
              {receipt.organization?.name} · GSTIN {receipt.organization?.gstin || '—'}
              {'\n'}Stock, loyalty points and GST returns are updated from this invoice automatically.
            </Text>
          </View>
        )}
      </Sheet>
    </View>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryRow}>
      <Text style={styles.summaryLabel}>{label}</Text>
      <Text style={styles.summaryValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 30, gap: 11 },
  offlineBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.amberSoft, borderRadius: 12, padding: 10 },
  offlineText: { flex: 1, fontSize: 11.5, color: colors.amber, lineHeight: 16 },
  customerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 12 },
  avatar: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  customerName: { fontSize: 13.5, fontWeight: '600', color: colors.ink },
  customerSub: { fontSize: 10.5, color: colors.sub, marginTop: 1 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 12, color: colors.sub, fontWeight: '500' },
  chipTextActive: { color: '#fff' },
  serviceCard: { width: 132, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 11, gap: 6 },
  serviceName: { fontSize: 12, fontWeight: '600', color: colors.ink, minHeight: 30 },
  servicePrice: { fontSize: 12, fontWeight: '700', color: colors.brand },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  productCard: { width: '48.6%', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 11, minHeight: 104, justifyContent: 'space-between', gap: 6 },
  productName: { fontSize: 12.5, fontWeight: '600', color: colors.ink, lineHeight: 17 },
  productBrand: { fontSize: 10, color: colors.faint, marginTop: 2 },
  productFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  productPrice: { fontSize: 13, fontWeight: '700', color: colors.ink },
  cartBar: { position: 'absolute', left: 12, right: 12, bottom: 12, backgroundColor: colors.ink, borderRadius: 18, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  cartCount: { color: 'rgba(255,255,255,0.65)', fontSize: 10.5 },
  cartTotal: { color: '#fff', fontSize: 18, fontWeight: '700' },
  customerOption: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  avatarSmall: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 14, fontWeight: '700', color: colors.brand },
  optionName: { fontSize: 13.5, fontWeight: '600', color: colors.ink },
  optionSub: { fontSize: 11, color: colors.sub, marginTop: 1 },
  reviewCustomer: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.brandSoft, padding: 10, borderRadius: 10 },
  reviewCustomerText: { fontSize: 12.5, fontWeight: '600', color: colors.brandDark },
  line: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  lineName: { fontSize: 12.5, fontWeight: '600', color: colors.ink },
  lineSub: { fontSize: 10, color: colors.sub, marginTop: 1 },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.soft, borderRadius: 8 },
  stepBtn: { paddingHorizontal: 8, paddingVertical: 6 },
  stepValue: { fontSize: 12, fontWeight: '700', color: colors.ink, minWidth: 16, textAlign: 'center' },
  lineTotal: { width: 62, textAlign: 'right', fontSize: 12.5, fontWeight: '700', color: colors.ink },
  summary: { backgroundColor: '#fff', borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 13, gap: 2 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  summaryLabel: { fontSize: 12.5, color: colors.sub },
  summaryValue: { fontSize: 12.5, fontWeight: '600', color: colors.ink },
  discountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, marginTop: 6, paddingTop: 10 },
  totalLabel: { fontSize: 14, fontWeight: '700', color: colors.ink },
  totalValue: { fontSize: 22, fontWeight: '700', color: colors.ink },
  payLabel: { fontSize: 11, fontWeight: '700', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.6 },
  payGrid: { flexDirection: 'row', gap: 7 },
  payBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, borderRadius: 11, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  payBtnActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  payText: { fontSize: 11.5, fontWeight: '600', color: colors.sub },
  warnText: { fontSize: 11, color: colors.amber, lineHeight: 15 },
  receiptHero: { alignItems: 'center', gap: 6, paddingVertical: 8 },
  receiptNo: { fontSize: 13, fontWeight: '700', color: colors.ink, letterSpacing: 0.4 },
  receiptTotal: { fontSize: 30, fontWeight: '700', color: colors.ink },
  receiptFoot: { fontSize: 10.5, color: colors.faint, lineHeight: 15, textAlign: 'center' },
});
