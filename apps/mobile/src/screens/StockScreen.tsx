import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, q } from '../lib/api';
import { colors, radius } from '../lib/theme';
import { Badge, Btn, Card, EmptyState, ErrorNote, Input, Loading, SectionTitle, Sheet } from '../components/UI';
import { rupees, shortDate } from '../lib/format';
import type { ScreenProps } from '../lib/types';

type Tab = 'overview' | 'products' | 'expiry';

const REASONS: { key: string; label: string }[] = [
  { key: 'damage', label: 'Damaged' },
  { key: 'expired', label: 'Expired' },
  { key: 'adjustment_out', label: 'Shrinkage / correction' },
];

export default function StockScreen({ session }: ScreenProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const [stock, setStock] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [adjust, setAdjust] = useState<any>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('damage');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const canAdjust = ['ORG_OWNER', 'SUPER_ADMIN', 'BRANCH_MANAGER', 'INVENTORY_MANAGER'].includes(session.user.role);

  const load = useCallback(async () => {
    setError('');
    try {
      const [st, pr] = await Promise.all([
        api.get<any>('/reports/stock'),
        api.get<any[]>(`/products${q({ search: search.trim() || undefined })}`),
      ]);
      setStock(st);
      setProducts(pr || []);
    } catch (e: any) {
      setError(e?.message || 'Could not load stock');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(load, search ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const submitAdjust = async () => {
    const num = Math.abs(Math.trunc(Number(qty) || 0));
    if (!adjust || num <= 0) {
      Alert.alert('Enter quantity', 'Stock adjustments must remove at least one unit.');
      return;
    }
    if (num > Number(adjust.stock || 0)) {
      Alert.alert('Too many units', `Only ${adjust.stock} units are in stock at this branch.`);
      return;
    }
    setBusy(true);
    try {
      await api.post(`/products/${adjust.id}/adjust`, {
        qty: -num,
        type: reason,
        notes: notes.trim() || undefined,
      });
      setAdjust(null);
      setQty('');
      setNotes('');
      await load();
      Alert.alert('Stock updated', `${num} unit${num > 1 ? 's' : ''} removed and audited.`);
    } catch (e: any) {
      Alert.alert('Could not adjust', e?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Loading label="Loading stock" />;

  const summary = stock || {};
  const lowStock = summary.lowStock || [];
  const expiring = summary.expiring || [];
  const deadStock = summary.deadStock || [];
  const byCategory = summary.byCategory || [];
  const maxCat = Math.max(1, ...byCategory.map((c: any) => Number(c.retailValue) || 0));

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <View>
          <Text style={styles.title}>Stock & Reports</Text>
          <Text style={styles.sub}>Live branch stock, expiry and reorder signals</Text>
        </View>

        <View style={styles.segment}>
          {([
            ['overview', 'Overview', 'stats-chart-outline'],
            ['products', 'Catalogue', 'cube-outline'],
            ['expiry', 'Expiry', 'time-outline'],
          ] as const).map(([key, label, icon]) => (
            <Pressable key={key} onPress={() => setTab(key)} style={[styles.segmentBtn, tab === key && styles.segmentBtnActive]}>
              <Ionicons name={icon} size={14} color={tab === key ? colors.brand : colors.sub} />
              <Text style={[styles.segmentText, tab === key && { color: colors.brand }]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {!!error && <ErrorNote message={error} onRetry={load} />}

        {tab === 'overview' && (
          <>
            <View style={styles.statsRow}>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>STOCK VALUE</Text>
                <Text style={styles.statValue}>{rupees(summary.costValue)}</Text>
                <Text style={styles.statFoot}>at cost</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>RETAIL VALUE</Text>
                <Text style={[styles.statValue, { color: colors.green }]}>{rupees(summary.retailValue)}</Text>
                <Text style={styles.statFoot}>{summary.units || 0} units</Text>
              </View>
            </View>

            <View style={styles.alertGrid}>
              <AlertTile icon="warning-outline" tone={colors.amber} label="Low stock" value={lowStock.length} onPress={() => setTab('products')} />
              <AlertTile icon="time-outline" tone={colors.red} label="Expiring ≤45d" value={expiring.length} onPress={() => setTab('expiry')} />
              <AlertTile icon="trending-down-outline" tone={colors.violet} label="No sales 60d" value={deadStock.length} />
            </View>

            <SectionTitle title="Stock by category" subtitle="Retail value at this branch" />
            <Card style={{ gap: 9 }}>
              {byCategory.length === 0 && <Text style={styles.muted}>No stock records yet.</Text>}
              {byCategory.map((c: any) => (
                <View key={c.category} style={{ gap: 4 }}>
                  <View style={styles.catRow}>
                    <Text style={styles.catName}>{c.category}</Text>
                    <Text style={styles.catValue}>{rupees(c.retailValue)} <Text style={styles.catQty}>({c.qty})</Text></Text>
                  </View>
                  <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.max(3, (c.retailValue / maxCat) * 100)}%` }]} /></View>
                </View>
              ))}
            </Card>

            <SectionTitle title="Reorder now" subtitle="At or below minimum stock" right={<Btn label="All" small variant="soft" onPress={() => setTab('products')} />} />
            {lowStock.length === 0 ? (
              <EmptyState icon="checkmark-circle-outline" title="Everything stocked" body="No product is below its minimum level at this branch." />
            ) : (
              lowStock.slice(0, 8).map((l: any) => (
                <Card key={l.productId} style={styles.rowCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{l.name}</Text>
                    <Text style={styles.rowSub}>{l.sku} · min {l.minStock}</Text>
                  </View>
                  <Badge label={`${l.qty} left`} tone={l.qty === 0 ? 'red' : 'amber'} />
                </Card>
              ))
            )}

            {deadStock.length > 0 && (
              <>
                <SectionTitle title="Dead stock" subtitle="On hand but no sales in 60 days" />
                <Card>
                  {deadStock.slice(0, 5).map((d: any) => (
                    <View key={d.productId} style={styles.lineRow}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{d.name}</Text>
                      <Text style={styles.rowSub}>{d.qty} units · {rupees(d.value)}</Text>
                    </View>
                  ))}
                </Card>
              </>
            )}
          </>
        )}

        {tab === 'products' && (
          <>
            <Input placeholder="Search name, SKU or barcode" value={search} onChangeText={setSearch} />
            {products.length === 0 ? (
              <EmptyState icon="cube-outline" title="No products" body="Try another search." />
            ) : (
              products.map((p) => {
                const low = Number(p.stock || 0) <= Number(p.minStock || 0);
                return (
                  <Card key={p.id} style={{ gap: 7 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                      <View style={styles.productIcon}><Ionicons name="cube" size={16} color={colors.brand} /></View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle} numberOfLines={2}>{p.name}</Text>
                        <Text style={styles.rowSub}>{p.sku} · {p.category} · GST {p.gstRate}%</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.rowTitle}>{rupees(p.sellingPrice)}</Text>
                        <Badge label={`${p.stock ?? 0} in stock`} tone={Number(p.stock) === 0 ? 'red' : low ? 'amber' : 'green'} />
                      </View>
                    </View>
                    <View style={styles.prodFoot}>
                      <Text style={styles.rowSub}>
                        Min {p.minStock} · {p.nearestExpiry ? `Expiry ${shortDate(p.nearestExpiry)}` : 'No expiry'}
                      </Text>
                      {canAdjust && (
                        <Btn label="Adjust" small variant="ghost" icon="remove-circle-outline" onPress={() => { setAdjust(p); setQty(''); setReason('damage'); setNotes(''); }} />
                      )}
                    </View>
                  </Card>
                );
              })
            )}
          </>
        )}

        {tab === 'expiry' && (
          <>
            <SectionTitle title="Expiring in 45 days" subtitle="FIFO batches with stock remaining" />
            {expiring.length === 0 ? (
              <EmptyState icon="shield-checkmark-outline" title="No near expiry" body="No batch is expiring in the next 45 days." />
            ) : (
              expiring.map((b: any) => {
                const days = b.expiryDate ? Math.ceil((new Date(b.expiryDate).getTime() - Date.now()) / 86400000) : null;
                const overdue = days !== null && days < 0;
                return (
                  <Card key={b.id} style={styles.rowCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{b.product?.name || 'Product'}</Text>
                      <Text style={styles.rowSub}>Batch {b.batchNo || '—'} · {b.qty} units · {b.product?.sku || ''}</Text>
                    </View>
                    <Badge label={overdue ? 'Expired' : `${days}d`} tone={overdue || (days !== null && days < 15) ? 'red' : 'amber'} />
                  </Card>
                );
              })
            )}

            <SectionTitle title="Handling policy" />
            <Card style={{ gap: 6 }}>
              <Text style={styles.policyLine}>• Expired batches are removed through an <Text style={styles.policyStrong}>Expired</Text> adjustment, which is audited — never deleted.</Text>
              <Text style={styles.policyLine}>• Sales deduct stock FIFO, so the oldest batch is used first.</Text>
              <Text style={styles.policyLine}>• Purchases are the only way to add stock. Adjustments can only reduce it.</Text>
            </Card>
          </>
        )}

        <View style={{ height: 14 }} />
      </ScrollView>

      <Sheet
        open={!!adjust}
        title={adjust?.name || 'Adjust stock'}
        onClose={() => setAdjust(null)}
        footer={<Btn label={busy ? 'Saving…' : 'Remove stock'} icon="remove-circle" disabled={busy} onPress={submitAdjust} style={{ flex: 1 }} />}
      >
        <Card style={{ gap: 0 }}>
          <View style={styles.kvRow}><Text style={styles.rowSub}>In stock</Text><Text style={styles.rowTitle}>{adjust?.stock ?? 0} units</Text></View>
          <View style={styles.kvRow}><Text style={styles.rowSub}>Cost value</Text><Text style={styles.rowTitle}>{rupees((adjust?.stock || 0) * (adjust?.purchasePrice || 0))}</Text></View>
        </Card>
        <Input label="Units to remove" value={qty} onChangeText={setQty} keyboardType="number-pad" placeholder="0" />
        <View style={{ gap: 6 }}>
          <Text style={styles.selectLabel}>Reason</Text>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {REASONS.map((r) => (
              <Pressable key={r.key} onPress={() => setReason(r.key)} style={[styles.reasonChip, reason === r.key && styles.reasonChipActive]}>
                <Text style={[styles.reasonText, reason === r.key && { color: colors.brand }]}>{r.label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
        <Input label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional — batch, damage details" multiline />
        <Text style={styles.smallNote}>Stock can only be increased through a purchase, keeping supplier costs and GST input credit accurate.</Text>
      </Sheet>
    </View>
  );
}

function AlertTile({ icon, tone, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; tone: string; label: string; value: number; onPress?: () => void }) {
  return (
    <Pressable style={styles.alertTile} onPress={onPress}>
      <View style={[styles.alertIcon, { backgroundColor: `${tone}16` }]}><Ionicons name={icon} size={17} color={tone} /></View>
      <Text style={[styles.alertValue, { color: tone }]}>{value}</Text>
      <Text style={styles.alertLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 34, gap: 11 },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  sub: { fontSize: 11.5, color: colors.sub, marginTop: 2 },
  segment: { flexDirection: 'row', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 4, gap: 4 },
  segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, borderRadius: 10 },
  segmentBtnActive: { backgroundColor: colors.brandSoft },
  segmentText: { fontSize: 11.5, fontWeight: '600', color: colors.sub },
  statsRow: { flexDirection: 'row', gap: 9 },
  stat: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 13, gap: 3 },
  statLabel: { fontSize: 9, fontWeight: '700', letterSpacing: 0.7, color: colors.faint },
  statValue: { fontSize: 19, fontWeight: '700', color: colors.ink },
  statFoot: { fontSize: 10, color: colors.sub },
  alertGrid: { flexDirection: 'row', gap: 8 },
  alertTile: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 10, gap: 3 },
  alertIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  alertValue: { fontSize: 18, fontWeight: '700' },
  alertLabel: { fontSize: 9.5, color: colors.sub },
  catRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  catName: { fontSize: 12, color: colors.ink },
  catValue: { fontSize: 11.5, fontWeight: '600', color: colors.ink },
  catQty: { fontWeight: '400', color: colors.faint },
  bar: { height: 5, borderRadius: 3, backgroundColor: colors.soft, overflow: 'hidden' },
  barFill: { height: 5, borderRadius: 3, backgroundColor: colors.brand },
  rowCard: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowTitle: { fontSize: 13, fontWeight: '600', color: colors.ink },
  rowSub: { fontSize: 10.5, color: colors.sub, marginTop: 1 },
  lineRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  productIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  prodFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 7 },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  selectLabel: { fontSize: 10, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.5 },
  reasonChip: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  reasonChipActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  reasonText: { fontSize: 11.5, color: colors.sub, fontWeight: '500' },
  smallNote: { fontSize: 10.5, color: colors.faint, lineHeight: 15 },
  muted: { fontSize: 12, color: colors.sub },
  policyLine: { fontSize: 11.5, color: colors.sub, lineHeight: 17 },
  policyStrong: { fontWeight: '700', color: colors.ink },
});
