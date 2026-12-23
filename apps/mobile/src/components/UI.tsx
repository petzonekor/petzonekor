import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, shadow } from '../lib/theme';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionTitle({
  title,
  subtitle,
  right,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionTitleRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {!!subtitle && <Text style={styles.sectionSubtitle}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

type BadgeTone = 'green' | 'amber' | 'red' | 'brand' | 'slate' | 'violet';
const toneMap: Record<BadgeTone, { bg: string; fg: string }> = {
  green: { bg: colors.greenSoft, fg: colors.green },
  amber: { bg: colors.amberSoft, fg: colors.amber },
  red: { bg: colors.redSoft, fg: colors.red },
  brand: { bg: colors.brandSoft, fg: colors.brand },
  slate: { bg: colors.soft, fg: colors.sub },
  violet: { bg: colors.violetSoft, fg: colors.violet },
};

export function Badge({ label, tone = 'slate' }: { label: string; tone?: BadgeTone }) {
  const t = toneMap[tone] || toneMap.slate;
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <Text style={[styles.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function Btn({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  small,
  style,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'soft' | 'ghost' | 'danger' | 'success';
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  small?: boolean;
  style?: ViewStyle | ViewStyle[];
}) {
  const palette: Record<string, { bg: string; fg: string; border?: string }> = {
    primary: { bg: colors.brand, fg: '#fff' },
    soft: { bg: colors.brandSoft, fg: colors.brand },
    ghost: { bg: '#fff', fg: colors.ink, border: colors.border },
    danger: { bg: colors.redSoft, fg: colors.red },
    success: { bg: colors.green, fg: '#fff' },
  };
  const p = palette[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: p.bg, borderColor: p.border || 'transparent', borderWidth: p.border ? 1 : 0 },
        pressed && { opacity: 0.75 },
        disabled && { opacity: 0.45 },
        style,
      ]}
    >
      {!!icon && <Ionicons name={icon} size={small ? 14 : 17} color={p.fg} />}
      <Text style={[styles.btnText, { color: p.fg, fontSize: small ? 12 : 14 }]}>{label}</Text>
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string }) {
  const { label, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      {!!label && <Text style={styles.inputLabel}>{label}</Text>}
      <TextInput
        placeholderTextColor={colors.faint}
        {...rest}
        style={[styles.input, rest.multiline && { height: 90, textAlignVertical: 'top' }, rest.style]}
      />
    </View>
  );
}

export function EmptyState({
  icon = 'paw-outline',
  title,
  body,
  action,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  action?: React.ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={24} color={colors.brand} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      {!!body && <Text style={styles.emptyBody}>{body}</Text>}
      {action}
    </View>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.brand} />
      <Text style={styles.loadingText}>{label}</Text>
    </View>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.errorNote}>
      <Ionicons name="alert-circle-outline" size={18} color={colors.red} />
      <Text style={styles.errorText}>{message}</Text>
      {!!onRetry && <Btn label="Retry" variant="ghost" small onPress={onRetry} />}
    </View>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function KV({ k, v, tone }: { k: string; v: string; tone?: 'ink' | 'green' | 'red' | 'sub' }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvKey}>{k}</Text>
      <Text
        style={[
          styles.kvValue,
          tone === 'green' && { color: colors.green },
          tone === 'red' && { color: colors.red },
          tone === 'sub' && { color: colors.sub },
        ]}
      >
        {v}
      </Text>
    </View>
  );
}

export function Sheet({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.sheetBackdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.sheetClose}>
              <Ionicons name="close" size={20} color={colors.sub} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {!!footer && <View style={styles.sheetFooter}>{footer}</View>}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 15,
    ...shadow.card,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  sectionSubtitle: { fontSize: 12, color: colors.sub, marginTop: 2 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '600' },
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  btnSmall: { paddingHorizontal: 11, paddingVertical: 7, borderRadius: 9 },
  btnText: { fontWeight: '600' },
  inputLabel: { fontSize: 11, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.5 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.ink,
    backgroundColor: '#fff',
  },
  empty: { alignItems: 'center', paddingVertical: 30, gap: 8 },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { fontSize: 15, fontWeight: '600', color: colors.ink },
  emptyBody: { fontSize: 12.5, color: colors.sub, textAlign: 'center', maxWidth: 260, lineHeight: 18 },
  loading: { paddingVertical: 40, alignItems: 'center', gap: 10 },
  loadingText: { fontSize: 12.5, color: colors.sub },
  errorNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.redSoft,
    borderRadius: radius.md,
    padding: 12,
    flexWrap: 'wrap',
  },
  errorText: { flex: 1, color: colors.red, fontSize: 12.5, lineHeight: 17 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 12 },
  kvKey: { fontSize: 13, color: colors.sub },
  kvValue: { fontSize: 13.5, fontWeight: '600', color: colors.ink, textAlign: 'right', flexShrink: 1 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1', marginTop: 8 },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 8,
  },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  sheetClose: { padding: 4 },
  sheetFooter: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: '#fff',
    flexDirection: 'row',
    gap: 10,
  },
});
