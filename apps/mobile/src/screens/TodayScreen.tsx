import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../lib/api';
import { colors, radius } from '../lib/theme';
import { Badge, Btn, Card, ErrorNote, Loading, SectionTitle } from '../components/UI';
import { rupees, shortDate, timeText } from '../lib/format';
import type { ScreenProps } from '../lib/types';

const quickActions: { label: string; icon: keyof typeof Ionicons.glyphMap; tab: 'bill' | 'customers' | 'services' | 'stock' }[] = [
  { label: 'New bill', icon: 'receipt-outline', tab: 'bill' },
  { label: 'Add customer', icon: 'person-add-outline', tab: 'customers' },
  { label: 'Book grooming', icon: 'cut-outline', tab: 'services' },
  { label: 'Stock alerts', icon: 'cube-outline', tab: 'stock' },
];

export default function TodayScreen({ session, branchId, online, go, onQueueChange }: ScreenProps) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.get<any>('/dashboard');
      setData(res);
    } catch (e: any) {
      setError(e?.message || 'Could not load today');
    } finally {
      setRefreshing(false);
    }
  }, [branchId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data && error) {
    return (
      <ScrollView contentContainerStyle={styles.pad} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}>
        <ErrorNote message={error} onRetry={load} />
      </ScrollView>
    );
  }
  if (!data) return <Loading label="Loading today" />;

  const revenue = data.revenue || {};
  const profit = data.profit || {};
  const outstanding = data.outstanding || {};
  const grooming = data.grooming || {};
  const boarding = data.boarding || {};
  const vet = data.vet || {};
  const due = data.due || {};
  const branch = data.branch || session.branches.find((b: any) => b.id === branchId);

  return (
    <ScrollView
      contentContainerStyle={styles.pad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
    >
      <View style={styles.greetingRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello}>Hello, {session.user.name.split(' ')[0]}</Text>
          <Text style={styles.branch}>{branch?.name || 'Your branch'} · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</Text>
        </View>
        <View style={[styles.syncDot, { backgroundColor: online ? colors.greenSoft : colors.amberSoft }]}>
          <View style={[styles.dot, { backgroundColor: online ? colors.green : colors.amber }]} />
          <Text style={[styles.syncText, { color: online ? colors.green : colors.amber }]}>{online ? 'Live' : 'Offline'}</Text>
        </View>
      </View>

      <Card style={styles.heroCard}>
        <View style={styles.heroTop}>
          <Text style={styles.heroLabel}>COLLECTED TODAY</Text>
          <Badge label={`${revenue.invoiceCount || 0} bills`} tone="brand" />
        </View>
        <Text style={styles.heroValue}>{rupees(revenue.collected)}</Text>
        <View style={styles.heroSplit}>
          <Split icon="cash-outline" label="Cash" value={rupees(revenue.cash)} />
          <Split icon="phone-portrait-outline" label="UPI" value={rupees(revenue.upi)} />
          <Split icon="card-outline" label="Card" value={rupees(revenue.card)} />
        </View>
        <View style={styles.heroFooter}>
          <Text style={styles.heroFootText}>Est. profit {rupees(profit.estimatedProfit)}</Text>
          <Text style={styles.heroFootText}>Today's sales {rupees(revenue.total)}</Text>
        </View>
      </Card>

      <View style={styles.twoUp}>
        <Card style={styles.smallCard}>
          <View style={styles.smallTop}>
            <Ionicons name="alert-circle-outline" size={17} color={colors.amber} />
            <Text style={styles.smallLabel}>Credit due</Text>
          </View>
          <Text style={[styles.smallValue, { color: colors.amber }]}>{rupees(outstanding.amount)}</Text>
          <Text style={styles.smallFoot}>{outstanding.invoices || 0} invoices to follow up</Text>
        </Card>
        <Card style={styles.smallCard}>
          <View style={styles.smallTop}>
            <Ionicons name="calendar-outline" size={17} color={colors.brand} />
            <Text style={styles.smallLabel}>Care today</Text>
          </View>
          <Text style={styles.smallValue}>{grooming.total || 0} groom · {vet.total || 0} vet</Text>
          <Text style={styles.smallFoot}>{boarding.occupied || 0}/{boarding.capacity || 0} kennels · {boarding.occupancy || 0}%</Text>
        </Card>
      </View>

      <SectionTitle title="Quick actions" />
      <View style={styles.actions}>
        {quickActions.map((action) => (
          <Btn
            key={action.label}
            label={action.label}
            icon={action.icon}
            variant="ghost"
            small
            style={styles.actionBtn}
            onPress={() => go(action.tab)}
          />
        ))}
      </View>

      <SectionTitle
        title="Today's appointments"
        subtitle={`${grooming.upcoming?.length || 0} grooming · ${vet.upcoming?.length || 0} vet upcoming`}
        right={<Btn label="Open" small variant="soft" onPress={() => go('services')} />}
      />
      <Card style={{ gap: 0 }}>
        {(data.appointments?.grooming || []).length === 0 && (data.appointments?.vet || []).length === 0 ? (
          <View style={styles.none}>
            <Ionicons name="calendar-clear-outline" size={18} color={colors.faint} />
            <Text style={styles.noneText}>No appointments booked for today.</Text>
          </View>
        ) : (
          <>
            {(data.appointments.grooming || []).map((a: any) => (
              <View key={a.id} style={styles.apptRow}>
                <View style={styles.apptTime}><Text style={styles.apptTimeText}>{timeText(a.startTime)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.apptTitle}>{a.pet?.name} · {a.service?.name}</Text>
                  <Text style={styles.apptSub}>Grooming {a.groomer?.name ? `· ${a.groomer.name}` : ''}</Text>
                </View>
                <Badge label={a.status.replace('_', ' ')} tone={a.status === 'completed' ? 'green' : 'amber'} />
              </View>
            ))}
            {(data.appointments.vet || []).map((a: any) => (
              <View key={a.id} style={styles.apptRow}>
                <View style={[styles.apptTime, { backgroundColor: colors.violetSoft }]}><Text style={[styles.apptTimeText, { color: colors.violet }]}>{timeText(a.time || a.startTime)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.apptTitle}>{a.pet?.name} · Veterinary</Text>
                  <Text style={styles.apptSub}>{a.vet?.name ? `Dr. ${a.vet.name}` : 'Walk-in'} {a.reason ? `· ${a.reason}` : ''}</Text>
                </View>
                <Badge label={(a.status || 'booked').replace('_', ' ')} tone={a.status === 'completed' ? 'green' : 'violet'} />
              </View>
            ))}
          </>
        )}
      </Card>

      <SectionTitle title="Needs attention" subtitle="Vaccinations, stock and expiry" />
      <Card style={{ gap: 2 }}>
        <AlertRow icon="shield-checkmark-outline" tone={colors.brand} label="Vaccinations due" value={String(due.vaccinationCount || 0)} />
        <AlertRow icon="bug-outline" tone={colors.violet} label="Deworming due" value={String(due.dewormingCount || 0)} />
        <AlertRow icon="cube-outline" tone={colors.amber} label="Low stock items" value={String((data.lowStock || []).length)} />
        <AlertRow icon="time-outline" tone={colors.red} label="Batches expiring soon" value={String((data.expiring || []).length)} />
      </Card>

      {(data.lowStock || []).length > 0 && (
        <>
          <SectionTitle title="Low stock" right={<Btn label="Reorder" small variant="soft" onPress={() => go('stock')} />} />
          <Card>
            {data.lowStock.slice(0, 4).map((row: any) => (
              <View key={row.productId} style={styles.listRow}>
                <Text style={styles.listName} numberOfLines={1}>{row.name}</Text>
                <Text style={styles.listMeta}>{row.qty} left · min {row.minStock}</Text>
              </View>
            ))}
          </Card>
        </>
      )}

      {(due.birthdays || []).length > 0 && (
        <>
          <SectionTitle title="Pet birthdays this month" />
          <Card>
            {due.birthdays.slice(0, 4).map((b: any) => (
              <View key={b.id} style={styles.listRow}>
                <Text style={styles.listName}>{b.name} <Text style={styles.listMeta}>· {b.customer?.name}</Text></Text>
                <Text style={styles.listMeta}>{b.day} {new Date(2026, new Date(b.dob).getMonth()).toLocaleDateString('en-IN', { month: 'short' })}</Text>
              </View>
            ))}
          </Card>
        </>
      )}

      {!!error && <ErrorNote message={error} onRetry={load} />}

      <View style={styles.footerNote}>
        <Ionicons name="shield-checkmark-outline" size={14} color={colors.faint} />
        <Text style={styles.footerText}>Every bill, payment and medical record is audited and never overwritten.</Text>
      </View>
    </ScrollView>
  );
}

function Split({ icon, label, value }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }) {
  return (
    <View style={styles.split}>
      <Ionicons name={icon} size={15} color="rgba(255,255,255,0.85)" />
      <Text style={styles.splitLabel}>{label}</Text>
      <Text style={styles.splitValue}>{value}</Text>
    </View>
  );
}

function AlertRow({ icon, tone, label, value }: { icon: keyof typeof Ionicons.glyphMap; tone: string; label: string; value: string }) {
  return (
    <View style={styles.alertRow}>
      <View style={[styles.alertIcon, { backgroundColor: `${tone}18` }]}>
        <Ionicons name={icon} size={16} color={tone} />
      </View>
      <Text style={styles.alertLabel}>{label}</Text>
      <Text style={styles.alertValue}>{value}</Text>
      <Ionicons name="chevron-forward" size={15} color={colors.faint} />
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 40, gap: 10 },
  greetingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  hello: { fontSize: 22, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  branch: { fontSize: 12.5, color: colors.sub, marginTop: 2 },
  syncDot: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  syncText: { fontSize: 10.5, fontWeight: '700' },
  heroCard: { backgroundColor: colors.brand, borderColor: colors.brand, padding: 18 },
  heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroLabel: { color: 'rgba(255,255,255,0.75)', fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  heroValue: { color: '#fff', fontSize: 36, fontWeight: '700', letterSpacing: -1, marginTop: 6 },
  heroSplit: { flexDirection: 'row', gap: 8, marginTop: 14 },
  split: { flex: 1, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 12, padding: 9, gap: 2 },
  splitLabel: { color: 'rgba(255,255,255,0.72)', fontSize: 9.5, marginTop: 2 },
  splitValue: { color: '#fff', fontSize: 13, fontWeight: '600' },
  heroFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 13 },
  heroFootText: { color: 'rgba(255,255,255,0.78)', fontSize: 10.5 },
  twoUp: { flexDirection: 'row', gap: 10 },
  smallCard: { flex: 1, padding: 13, gap: 4 },
  smallTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  smallLabel: { fontSize: 11, color: colors.sub, fontWeight: '600' },
  smallValue: { fontSize: 16, fontWeight: '700', color: colors.ink, marginTop: 2 },
  smallFoot: { fontSize: 10, color: colors.faint, lineHeight: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: { flexGrow: 1, flexBasis: '46%' },
  apptRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  apptTime: { width: 58, paddingVertical: 5, borderRadius: 8, backgroundColor: colors.brandSoft, alignItems: 'center' },
  apptTimeText: { fontSize: 10.5, fontWeight: '700', color: colors.brand },
  apptTitle: { fontSize: 13, fontWeight: '600', color: colors.ink },
  apptSub: { fontSize: 11, color: colors.sub, marginTop: 2 },
  none: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  noneText: { fontSize: 12.5, color: colors.sub },
  alertRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  alertIcon: { width: 30, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  alertLabel: { flex: 1, fontSize: 13, color: colors.ink },
  alertValue: { fontSize: 13, fontWeight: '700', color: colors.ink },
  listRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  listName: { flex: 1, fontSize: 13, color: colors.ink, fontWeight: '500' },
  listMeta: { fontSize: 11.5, color: colors.sub },
  footerNote: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingHorizontal: 4 },
  footerText: { flex: 1, fontSize: 10.5, color: colors.faint, lineHeight: 15 },
});
