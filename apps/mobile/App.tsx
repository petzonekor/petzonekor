import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  api,
  KEYS,
  getApiBase,
  getOutbox,
  getToken,
  setApiBase,
  setSession,
  syncOutbox,
} from './src/lib/api';
import { colors, radius } from './src/lib/theme';
import { Badge, Btn, Card, EmptyState, Input, Loading, Sheet } from './src/components/UI';
import { initials, rupees, shortDate } from './src/lib/format';
import LoginScreen from './src/screens/LoginScreen';
import TodayScreen from './src/screens/TodayScreen';
import BillScreen from './src/screens/BillScreen';
import CustomersScreen from './src/screens/CustomersScreen';
import ServicesScreen from './src/screens/ServicesScreen';
import StockScreen from './src/screens/StockScreen';
import { canUseReminders, tabsForRole, type Session, type TabKey } from './src/lib/types';

const TABS: { key: TabKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'today', label: 'Today', icon: 'home-outline' },
  { key: 'bill', label: 'Quick Bill', icon: 'receipt-outline' },
  { key: 'customers', label: 'Customers', icon: 'paw-outline' },
  { key: 'services', label: 'Services', icon: 'sparkles-outline' },
  { key: 'stock', label: 'Stock', icon: 'cube-outline' },
];

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Root />
    </SafeAreaProvider>
  );
}

function Root() {
  const insets = useSafeAreaInsets();
  const [phase, setPhase] = useState<'boot' | 'login' | 'app'>('boot');
  const [session, setSessionState] = useState<Session | null>(null);
  const [branchId, setBranchId] = useState('');
  const [tab, setTab] = useState<TabKey>('today');
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState(0);
  const [queueErrors, setQueueErrors] = useState<string[]>([]);
  const [branchSheet, setBranchSheet] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [reminders, setReminders] = useState<any[]>([]);
  const [remindersLoading, setRemindersLoading] = useState(false);
  const [apiBase, setApiBaseInput] = useState('');
  const [syncing, setSyncing] = useState(false);

  const pingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refreshQueue = useCallback(async () => {
    const items = await getOutbox();
    setQueued(items.length);
    setQueueErrors(items.map((i) => i.payload?.__error).filter((e): e is string => !!e));
  }, []);

  const persistSession = async (next: Session, preferredBranch?: string) => {
    const chosen =
      next.branches.find((b: any) => b.id === preferredBranch)?.id ||
      next.branches[0]?.id ||
      '';
    await AsyncStorage.setItem(KEYS.session, JSON.stringify(next));
    await setSession(chosen ? { token: next.token, branchId: chosen } : null);
    setSessionState(next);
    setBranchId(chosen);
    await refreshQueue();
    setPhase('app');
  };

  const boot = useCallback(async () => {
    const raw = await AsyncStorage.getItem(KEYS.session);
    const token = await getToken();
    if (!raw || !token) {
      setPhase('login');
      return;
    }
    let saved: Session;
    try {
      saved = JSON.parse(raw);
    } catch {
      setPhase('login');
      return;
    }
    const storedBranch = await AsyncStorage.getItem(KEYS.branchId);
    setSessionState(saved);
    setBranchId(saved.branches.find((b: any) => b.id === storedBranch)?.id || saved.branches[0]?.id || '');
    setPhase('app');
    await refreshQueue();
    try {
      const me = await api.get<any>('/auth/me');
      const merged: Session = {
        ...saved,
        user: me.user,
        organization: me.organization,
        branches: me.branches || saved.branches,
      };
      await AsyncStorage.setItem(KEYS.session, JSON.stringify(merged));
      setSessionState(merged);
      setOnline(true);
    } catch (e: any) {
      if (e?.status === 401) {
        await logout();
      } else {
        setOnline(false);
      }
    }
  }, [refreshQueue]);

  useEffect(() => {
    boot();
    getApiBase().then(setApiBaseInput);
  }, [boot]);

  const ping = useCallback(async (): Promise<boolean> => {
    try {
      await api.get('/health');
      setOnline(true);
      return true;
    } catch {
      setOnline(false);
      return false;
    }
  }, []);

  useEffect(() => {
    if (phase !== 'app') return;
    pingRef.current = setInterval(ping, 45000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') ping();
    });
    return () => {
      if (pingRef.current) clearInterval(pingRef.current);
      sub.remove();
    };
  }, [phase, ping]);

  const logout = async () => {
    await AsyncStorage.multiRemove([KEYS.session]);
    await setSession(null);
    setSessionState(null);
    setSettingsOpen(false);
    setPhase('login');
  };

  const switchBranch = async (id: string) => {
    await AsyncStorage.setItem(KEYS.branchId, id);
    setBranchId(id);
    setBranchSheet(false);
    setTab('today');
    ping();
  };

  const saveApiBase = async () => {
    const value = apiBase.trim();
    if (!/^https?:\/\//.test(value)) {
      Alert.alert('Check the address', 'Use a full URL such as http://10.0.2.2:4000/api');
      return;
    }
    await setApiBase(value);
    setApiBaseInput(value.replace(/\/+$/, ''));
    const ok = await ping();
    Alert.alert('Server address saved', ok ? 'Connected to the PetZone API.' : 'Saved, but the API did not respond yet. Check Wi-Fi and the server address.');
  };

  const openReminders = async () => {
    setRemindersOpen(true);
    setRemindersLoading(true);
    try {
      const rows = await api.get<any[]>('/reminders?status=pending');
      setReminders(rows || []);
      setOnline(true);
    } catch (e: any) {
      if (e?.status === 0) setOnline(false);
      setReminders([]);
    } finally {
      setRemindersLoading(false);
    }
  };

  const openWhatsApp = async (reminder: any) => {
    try {
      const res = await api.post<any>(`/reminders/${reminder.id}/whatsapp`);
      await Linking.openURL(res.url);
      setReminders((rows) => rows.filter((r) => r.id !== reminder.id));
      Alert.alert('WhatsApp opened', 'Delivery is never marked automatically. Confirm with the owner and then mark the reminder as done.');
    } catch (e: any) {
      Alert.alert('Could not open WhatsApp', e?.message || 'Check the customer phone number.');
    }
  };

  const markReminderDone = async (reminder: any) => {
    try {
      await api.post(`/reminders/${reminder.id}/status`, { status: 'done' });
      setReminders((rows) => rows.filter((r) => r.id !== reminder.id));
    } catch (e: any) {
      Alert.alert('Could not update', e?.message || 'Try again.');
    }
  };

  const runSync = async () => {
    setSyncing(true);
    try {
      const res = await syncOutbox();
      setQueued(res.remaining);
      Alert.alert(
        'Sync complete',
        res.synced || res.failed
          ? `${res.synced} bills synced · ${res.failed} failed\n${res.messages.slice(0, 3).join('\n')}`
          : 'The offline queue is empty.',
      );
    } catch (e: any) {
      Alert.alert('Sync failed', e?.message || 'Check the connection.');
    } finally {
      setSyncing(false);
    }
  };

  if (phase === 'boot') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 14 }}>
        <View style={styles.bootLogo}><Ionicons name="paw" size={30} color="#fff" /></View>
        <ActivityIndicator color={colors.brand} />
        <Text style={{ color: colors.sub, fontSize: 12 }}>Opening your workspace…</Text>
      </View>
    );
  }

  if (phase === 'login' || !session) {
    return <LoginScreen onLogin={(next) => persistSession(next)} />;
  }

  const branch = session.branches.find((b: any) => b.id === branchId) || session.branches[0];
  const allowedTabs = tabsForRole(session.user?.role);
  const activeTab = allowedTabs.includes(tab) ? tab : allowedTabs[0] || 'today';
  const visibleTabs = TABS.filter((item) => allowedTabs.includes(item.key));
  const screenProps = {
    session,
    branchId,
    online,
    go: (next: TabKey) => {
      if (allowedTabs.includes(next)) setTab(next);
    },
    onSessionUpdate: (next: Session) => setSessionState(next),
    onQueueChange: refreshQueue,
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={styles.header}>
        <View style={styles.brandMark}><Ionicons name="paw" size={16} color="#fff" /></View>
        <Pressable style={{ flex: 1 }} onPress={() => setBranchSheet(true)}>
          <Text style={styles.headerBrand}>PetZone</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={styles.headerBranch} numberOfLines={1}>{branch?.name || 'Branch'}</Text>
            <Ionicons name="chevron-down" size={12} color={colors.sub} />
          </View>
        </Pressable>
        {!online && (
          <View style={styles.offlinePill}>
            <Ionicons name="cloud-offline" size={12} color={colors.amber} />
            <Text style={styles.offlinePillText}>Offline</Text>
          </View>
        )}
        {canUseReminders(session.user?.role) ? (
          <Pressable style={styles.iconBtn} onPress={openReminders}>
            <Ionicons name="notifications-outline" size={19} color={colors.ink} />
            {queued > 0 && <View style={styles.queueDot}><Text style={styles.queueDotText}>{queued > 9 ? '9+' : queued}</Text></View>}
          </Pressable>
        ) : null}
        <Pressable style={styles.iconBtn} onPress={() => setSettingsOpen(true)}>
          <Ionicons name="settings-outline" size={19} color={colors.ink} />
        </Pressable>
      </View>

      <View style={{ flex: 1 }}>
        {activeTab === 'today' && <TodayScreen key={branchId} {...screenProps} />}
        {activeTab === 'bill' && <BillScreen key={`bill-${branchId}`} {...screenProps} />}
        {activeTab === 'customers' && <CustomersScreen key={`c-${branchId}`} {...screenProps} />}
        {activeTab === 'services' && <ServicesScreen key={`s-${branchId}`} {...screenProps} />}
        {activeTab === 'stock' && <StockScreen key={`st-${branchId}`} {...screenProps} />}
      </View>

      <View style={[styles.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {visibleTabs.map((item) => {
          const active = activeTab === item.key;
          return (
            <Pressable key={item.key} style={styles.tabItem} onPress={() => setTab(item.key)}>
              <View style={[styles.tabIcon, active && styles.tabIconActive]}>
                <Ionicons name={item.icon} size={19} color={active ? colors.brand : colors.faint} />
              </View>
              <Text style={[styles.tabLabel, active && { color: colors.brand, fontWeight: '700' }]} numberOfLines={1}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <Sheet open={branchSheet} title="Switch branch" onClose={() => setBranchSheet(false)}>
        <Text style={styles.sheetNote}>Stock, bills, appointments and numbering follow the selected branch.</Text>
        {session.branches.map((b: any) => (
          <Pressable key={b.id} style={[styles.branchRow, b.id === branchId && styles.branchRowActive]} onPress={() => switchBranch(b.id)}>
            <View style={[styles.branchIcon, b.id === branchId && { backgroundColor: colors.brand }]}>
              <Ionicons name="storefront" size={16} color={b.id === branchId ? '#fff' : colors.sub} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.branchName}>{b.name} {b.isHeadOffice ? <Text style={styles.branchTag}>· Head office</Text> : null}</Text>
              <Text style={styles.branchSub}>{b.city}{b.state ? `, ${b.state}` : ''} · GSTIN {b.gstin || '—'}</Text>
            </View>
            {b.id === branchId && <Ionicons name="checkmark-circle" size={20} color={colors.brand} />}
          </Pressable>
        ))}
      </Sheet>

      <Sheet open={settingsOpen} title="Settings" onClose={() => setSettingsOpen(false)} footer={<Btn label="Sign out" variant="danger" icon="log-out-outline" onPress={logout} style={{ flex: 1 }} />}>
        <View style={styles.profileRow}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{initials(session.user.name)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.profileName}>{session.user.name}</Text>
            <Text style={styles.profileSub}>{session.user.role.replace(/_/g, ' ')} · {session.user.email}</Text>
          </View>
        </View>

        <Card style={{ gap: 6 }}>
          <Text style={styles.settingLabel}>ORGANIZATION</Text>
          <Text style={styles.settingValue}>{session.organization.name}</Text>
          <Text style={styles.settingSub}>GSTIN {session.organization.gstin || '—'} · {session.organization.state || 'State not set'}</Text>
          <Text style={styles.settingSub}>GST prices are {session.organization.gstInclusive ? 'inclusive' : 'exclusive'} on bills.</Text>
        </Card>

        <Card style={{ gap: 6 }}>
          <Text style={styles.settingLabel}>OFFLINE QUEUE</Text>
          <Text style={styles.settingValue}>{queued} bill{queued === 1 ? '' : 's'} waiting to sync</Text>
          <Text style={styles.settingSub}>Each queued bill keeps its client id, so retries can never duplicate an invoice or deduct stock twice.</Text>
          {queueErrors.slice(0, 2).map((err, i) => (
            <Text key={i} style={styles.settingSub}>Last sync error: {err}</Text>
          ))}
          <Btn label={syncing ? 'Syncing…' : 'Sync now'} small variant="soft" icon="cloud-upload-outline" disabled={syncing || !queued} onPress={runSync} />
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={styles.settingLabel}>API SERVER</Text>
          <Text style={styles.settingSub}>The default is this PC's HTTPS tunnel. If the tunnel restarts, update the address from “PetZone Server URL.txt” on the server PC.</Text>
          <Input value={apiBase} onChangeText={setApiBaseInput} autoCapitalize="none" placeholder="https://your-tunnel.trycloudflare.com/api" />
          <Btn label="Save address" small variant="ghost" icon="save-outline" onPress={saveApiBase} />
        </Card>

        <Card style={{ gap: 6 }}>
          <Text style={styles.settingLabel}>BRANCHES</Text>
          {session.branches.map((b: any) => (
            <View key={b.id} style={styles.settingRow}>
              <Text style={styles.settingSub}>{b.name}</Text>
              <Badge label={b.code || '—'} tone={b.id === branchId ? 'brand' : 'slate'} />
            </View>
          ))}
          <Text style={styles.settingSub}>Head office can consolidate all branches from the desktop Today and Reports screens.</Text>
        </Card>

        <Text style={styles.version}>PetZone ERP mobile 1.0.0 · records are audited, never overwritten.</Text>
      </Sheet>

      <Sheet open={remindersOpen} title="Reminders" onClose={() => setRemindersOpen(false)}>
        <Text style={styles.sheetNote}>WhatsApp opens with a pre-filled message. Nothing is marked delivered unless you confirm it.</Text>
        {remindersLoading && <Loading label="Loading reminders" />}
        {!remindersLoading && reminders.length === 0 && (
          <EmptyState icon="notifications-off-outline" title="No pending reminders" body="Vaccination, deworming, birthday and payment reminders appear here when they are due." />
        )}
        {reminders.map((r) => (
          <Card key={r.id} style={{ gap: 7 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Ionicons name="notifications" size={15} color={colors.brand} />
              <Text style={styles.reminderTitle}>{r.customer?.name || r.pet?.name || 'Reminder'}</Text>
              <Badge label={(r.type || 'reminder').replace(/_/g, ' ')} tone="brand" />
              <Text style={styles.reminderDue}>{shortDate(r.dueDate)}</Text>
            </View>
            <Text style={styles.reminderBody}>{r.message || 'Open WhatsApp to send the reminder.'}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn label="WhatsApp" small variant="success" icon="logo-whatsapp" onPress={() => openWhatsApp(r)} />
              <Btn label="Mark done" small variant="ghost" icon="checkmark" onPress={() => markReminderDone(r)} />
            </View>
          </Card>
        ))}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  bootLogo: { width: 64, height: 64, borderRadius: 20, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: colors.border },
  brandMark: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  headerBrand: { fontSize: 15, fontWeight: '700', color: colors.ink, letterSpacing: -0.3 },
  headerBranch: { fontSize: 10.5, color: colors.sub, maxWidth: 190 },
  offlinePill: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.amberSoft, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 999 },
  offlinePillText: { fontSize: 9.5, fontWeight: '700', color: colors.amber },
  iconBtn: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  queueDot: { position: 'absolute', top: -2, right: -2, minWidth: 15, height: 15, borderRadius: 8, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  queueDotText: { color: '#fff', fontSize: 8.5, fontWeight: '700' },
  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, paddingHorizontal: 4 },
  tabItem: { flex: 1, alignItems: 'center', gap: 2 },
  tabIcon: { paddingHorizontal: 14, paddingVertical: 3, borderRadius: 10 },
  tabIconActive: { backgroundColor: colors.brandSoft },
  tabLabel: { fontSize: 9.5, color: colors.faint, fontWeight: '500' },
  sheetNote: { fontSize: 11.5, color: colors.sub, lineHeight: 16 },
  branchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 11 },
  branchRowActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  branchIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.soft, alignItems: 'center', justifyContent: 'center' },
  branchName: { fontSize: 13, fontWeight: '600', color: colors.ink },
  branchTag: { fontSize: 10, fontWeight: '400', color: colors.sub },
  branchSub: { fontSize: 10.5, color: colors.sub, marginTop: 2 },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 13 },
  avatar: { width: 40, height: 40, borderRadius: 13, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  profileName: { fontSize: 14.5, fontWeight: '700', color: colors.ink },
  profileSub: { fontSize: 10.5, color: colors.sub, marginTop: 2, textTransform: 'capitalize' },
  settingLabel: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: colors.faint },
  settingValue: { fontSize: 14, fontWeight: '600', color: colors.ink },
  settingSub: { fontSize: 11, color: colors.sub, lineHeight: 16 },
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  reminderTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.ink },
  reminderDue: { fontSize: 10, color: colors.faint },
  reminderBody: { fontSize: 11.5, color: colors.sub, lineHeight: 16 },
  version: { fontSize: 10, color: colors.faint, textAlign: 'center', marginTop: 6 },
});
