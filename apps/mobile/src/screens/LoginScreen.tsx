import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api, getApiBase, setApiBase } from '../lib/api';
import { colors, radius } from '../lib/theme';
import { Btn, Input } from '../components/UI';
import type { Session } from '../lib/types';

export default function LoginScreen({ onLogin }: { onLogin: (session: Session) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [serverMsg, setServerMsg] = useState('');

  useEffect(() => {
    getApiBase().then((url) => {
      setServerUrl(url);
      setSavedUrl(url);
    });
  }, []);

  const saveServer = async () => {
    const trimmed = serverUrl.trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      setServerMsg('Enter a full address, e.g. http://192.168.1.10:4000/api');
      return;
    }
    await setApiBase(trimmed);
    const stored = await getApiBase();
    setServerUrl(stored);
    setSavedUrl(stored);
    setServerMsg('Saved. Sign in to test the connection.');
  };

  const signIn = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.post<any>('/auth/login', { email: email.trim(), password });
      onLogin({
        token: res.token,
        user: res.user,
        organization: res.organization,
        branches: res.branches || [],
      });
    } catch (e: any) {
      setError(e?.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.brandRow}>
            <View style={styles.logo}>
              <Ionicons name="paw" size={24} color="#fff" />
            </View>
            <View>
              <Text style={styles.brand}>PetZone</Text>
              <Text style={styles.brandSub}>PET BUSINESS ERP</Text>
            </View>
          </View>

          <View style={styles.hero}>
            <Text style={styles.heroTitle}>Every pet service.{'\n'}One pocket counter.</Text>
            <Text style={styles.heroBody}>
              Bill, book and care for pets from the floor. Grooming, boarding, veterinary, stock and reminders —
              synced with your desktop and every branch.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitle}>Sign in</Text>
            <Text style={styles.cardBody}>Use your staff account. Access follows your role and branch.</Text>
            <View style={{ height: 16 }} />
            <View style={{ gap: 12 }}>
              <Input
                label="Email address"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                placeholder="you@business.in"
              />
              <Input
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Your password"
                onSubmitEditing={signIn}
              />
            </View>

            {!!error && (
              <View style={styles.error}>
                <Ionicons name="alert-circle" size={16} color={colors.red} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            <Btn
              label={busy ? 'Signing in…' : 'Sign in'}
              icon="log-in-outline"
              onPress={signIn}
              disabled={busy || !email.trim() || !password}
              style={{ marginTop: 16 }}
            />

            <Pressable
              onPress={() => {
                setShowServer((v) => !v);
                setServerMsg('');
              }}
              style={styles.serverToggle}
              accessibilityRole="button"
            >
              <Ionicons name="server-outline" size={14} color={colors.sub} />
              <Text style={styles.serverToggleText}>
                {showServer ? 'Hide server address' : 'Server address'}
              </Text>
              <Text style={styles.serverCurrent} numberOfLines={1}>
                {savedUrl || '…'}
              </Text>
            </Pressable>

            {showServer && (
              <View style={styles.serverBox}>
                <Input
                  label="API server"
                  value={serverUrl}
                  onChangeText={(v) => {
                    setServerUrl(v);
                    setServerMsg('');
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  placeholder="http://192.168.1.10:4000/api"
                />
                <Text style={styles.serverHint}>
                  The default is this PC's HTTPS tunnel. After a tunnel restart, copy the new address from
                  “PetZone Server URL.txt” on the server PC.
                </Text>
                {!!serverMsg && <Text style={styles.serverMsg}>{serverMsg}</Text>}
                <Btn
                  label="Save server"
                  icon="save-outline"
                  variant="soft"
                  onPress={saveServer}
                  disabled={!serverUrl.trim()}
                  style={{ marginTop: 10 }}
                />
              </View>
            )}
          </View>

          <View style={styles.demo}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Ionicons name="information-circle-outline" size={15} color={colors.brand} />
              <Text style={styles.demoTitle}>First-time setup</Text>
            </View>
            <Text style={styles.demoBody}>
              Sign in with the account created by your owner. New installation? Complete setup once from the PetZone desktop app on the server PC.
            </Text>
          </View>

          <Text style={styles.footer}>Financial and medical history is never overwritten. Every change is audited.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 22, paddingBottom: 40, maxWidth: 560, width: '100%', alignSelf: 'center' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 11, marginTop: 10 },
  logo: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontSize: 21, fontWeight: '700', color: colors.ink, letterSpacing: -0.3 },
  brandSub: { fontSize: 9.5, fontWeight: '700', letterSpacing: 1.6, color: colors.faint },
  hero: { marginTop: 34, marginBottom: 22 },
  heroTitle: { fontSize: 31, lineHeight: 37, fontWeight: '700', color: colors.ink, letterSpacing: -0.8 },
  heroBody: { marginTop: 12, fontSize: 14, lineHeight: 21, color: colors.sub },
  card: {
    backgroundColor: '#fff',
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  cardTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  cardBody: { fontSize: 12.5, color: colors.sub, marginTop: 4, lineHeight: 18 },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.redSoft,
    borderRadius: 10,
    padding: 11,
    marginTop: 14,
  },
  errorText: { flex: 1, color: colors.red, fontSize: 12.5 },
  demo: {
    marginTop: 16,
    backgroundColor: colors.brandSoft,
    borderRadius: radius.lg,
    padding: 15,
    gap: 7,
  },
  demoTitle: { fontSize: 13, fontWeight: '700', color: colors.brand },
  demoBody: { fontSize: 12.5, lineHeight: 19, color: colors.brandDark },
  footer: { marginTop: 26, fontSize: 11, lineHeight: 16, color: colors.faint, textAlign: 'center' },
  serverToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 14,
    paddingVertical: 6,
  },
  serverToggleText: { fontSize: 12, color: colors.sub, fontWeight: '600' },
  serverCurrent: { flex: 1, fontSize: 11, color: colors.faint, textAlign: 'right' },
  serverBox: {
    marginTop: 8,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  serverHint: { fontSize: 11, lineHeight: 16, color: colors.faint },
  serverMsg: { fontSize: 11.5, lineHeight: 16, color: colors.brand },
});
