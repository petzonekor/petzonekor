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
import { Badge, Btn, Card, EmptyState, ErrorNote, Input, KV, Loading, SectionTitle, Sheet } from '../components/UI';
import { ageLabel, initials, rupees, shortDate } from '../lib/format';
import type { ScreenProps } from '../lib/types';

export default function CustomersScreen({ session }: ScreenProps) {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<any>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [petDetail, setPetDetail] = useState<any>(null);
  const [petBusy, setPetBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addPetOpen, setAddPetOpen] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', notes: '' });
  const [petForm, setPetForm] = useState({ name: '', species: 'Dog', breed: '', gender: '', dob: '', weightKg: '', allergies: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await api.get<any>(`/customers${q({ search: search.trim() || undefined })}`);
      setRows(res.rows || []);
      setTotal(res.total || 0);
    } catch (e: any) {
      setError(e?.message || 'Could not load customers');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const openCustomer = async (id: string) => {
    setDetailBusy(true);
    setDetail({ id });
    try {
      const res = await api.get<any>(`/customers/${id}`);
      setDetail(res);
    } catch (e: any) {
      setDetail(null);
      Alert.alert('Could not open customer', e?.message || 'Try again');
    } finally {
      setDetailBusy(false);
    }
  };

  const openPet = async (id: string) => {
    setPetBusy(true);
    setPetDetail({ id });
    try {
      const res = await api.get<any>(`/pets/${id}`);
      setPetDetail(res);
    } catch (e: any) {
      setPetDetail(null);
      Alert.alert('Could not open pet', e?.message || 'Try again');
    } finally {
      setPetBusy(false);
    }
  };

  const createCustomer = async () => {
    if (!form.name.trim() || form.phone.replace(/\D/g, '').length < 10) {
      Alert.alert('Check details', 'Enter the owner name and a 10-digit phone number.');
      return;
    }
    setSaving(true);
    try {
      const created = await api.post<any>('/customers', {
        name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || undefined,
        address: form.address.trim() || undefined,
        notes: form.notes.trim() || undefined,
      });
      setForm({ name: '', phone: '', email: '', address: '', notes: '' });
      setAddOpen(false);
      await load();
      setDetail(created);
      Alert.alert('Customer added', `${created.name} is ready to bill. Add a pet from the profile.`);
    } catch (e: any) {
      Alert.alert('Could not add customer', e?.message || 'Try again');
    } finally {
      setSaving(false);
    }
  };

  const createPet = async () => {
    if (!petForm.name.trim() || !detail?.id) {
      Alert.alert('Pet name required', 'Give the pet a name.');
      return;
    }
    setSaving(true);
    try {
      await api.post('/pets', {
        customerId: detail.id,
        name: petForm.name.trim(),
        species: petForm.species.trim() || 'Dog',
        breed: petForm.breed.trim() || undefined,
        gender: petForm.gender.trim() || undefined,
        dob: petForm.dob.trim() || undefined,
        weightKg: petForm.weightKg.trim() || undefined,
        allergies: petForm.allergies.trim() || undefined,
      });
      setPetForm({ name: '', species: 'Dog', breed: '', gender: '', dob: '', weightKg: '', allergies: '' });
      setAddPetOpen(false);
      const res = await api.get<any>(`/customers/${detail.id}`);
      setDetail(res);
      load();
    } catch (e: any) {
      Alert.alert('Could not add pet', e?.message || 'Try again');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Loading label="Loading customers" />;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Customers & Pets</Text>
            <Text style={styles.sub}>{total} owners in {session.organization.name}</Text>
          </View>
          <Btn label="Add" icon="person-add-outline" small onPress={() => setAddOpen(true)} />
        </View>

        <Input placeholder="Search owner, phone or pet name" value={search} onChangeText={setSearch} />

        {!!error && <ErrorNote message={error} onRetry={load} />}

        {rows.length === 0 ? (
          <EmptyState icon="people-outline" title="No owners found" body="Try a different search, or add the owner and their pets." action={<Btn label="Add customer" small variant="soft" onPress={() => setAddOpen(true)} />} />
        ) : (
          <View style={{ gap: 9 }}>
            {rows.map((c) => {
              const pets = c.pets || [];
              return (
                <Pressable key={c.id} onPress={() => openCustomer(c.id)} style={({ pressed }) => [styles.customerCard, pressed && { opacity: 0.75 }]}>
                  <View style={styles.avatar}><Text style={styles.avatarText}>{initials(c.name)}</Text></View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
                      {c.membership && c.membership !== 'NONE' && <Badge label={c.membership} tone={c.membership === 'GOLD' ? 'amber' : c.membership === 'PLATINUM' ? 'violet' : 'slate'} />}
                    </View>
                    <Text style={styles.meta}>{c.phone} · {pets.length} pet{pets.length === 1 ? '' : 's'}</Text>
                    {pets.length > 0 && (
                      <Text style={styles.petNames} numberOfLines={1}>
                        {pets.map((p: any) => p.name).join(', ')}
                      </Text>
                    )}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    {c.balance > 0 ? (
                      <>
                        <Text style={styles.balance}>{rupees(c.balance)}</Text>
                        <Text style={styles.balanceLabel}>due</Text>
                      </>
                    ) : (
                      <Badge label={`${c._count?.invoices || 0} bills`} tone="slate" />
                    )}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.faint} />
                </Pressable>
              );
            })}
          </View>
        )}
        <View style={{ height: 12 }} />
      </ScrollView>

      <Sheet
        open={!!detail}
        title={detail?.name || 'Customer'}
        onClose={() => setDetail(null)}
        footer={
          <>
            <Btn label="Add pet" variant="ghost" icon="paw-outline" onPress={() => setAddPetOpen(true)} />
            <Btn label="Close" variant="soft" onPress={() => setDetail(null)} style={{ flex: 1 }} />
          </>
        }
      >
        {detailBusy || !detail?.id ? (
          <Loading label="Loading profile" />
        ) : (
          <>
            <View style={styles.detailHead}>
              <View style={[styles.avatar, { width: 48, height: 48, borderRadius: 15 }]}>
                <Text style={[styles.avatarText, { fontSize: 17 }]}>{initials(detail.name)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailName}>{detail.name}</Text>
                <Text style={styles.meta}>{detail.phone} {detail.email ? `· ${detail.email}` : ''}</Text>
                <View style={{ flexDirection: 'row', gap: 5, marginTop: 5 }}>
                  <Badge label={(detail.membership || 'NONE').toLowerCase()} tone={detail.membership === 'GOLD' ? 'amber' : detail.membership === 'PLATINUM' ? 'violet' : 'slate'} />
                  {detail.loyaltyPoints > 0 && <Badge label={`${detail.loyaltyPoints} pts`} tone="brand" />}
                </View>
              </View>
            </View>

            <Card style={{ gap: 0 }}>
              <KV k="Lifetime value" v={rupees(detail.stats?.lifetimeValue)} />
              <KV k="Outstanding" v={rupees(detail.stats?.outstanding)} tone={detail.stats?.outstanding > 0 ? 'red' : 'green'} />
              <KV k="Invoices" v={String(detail.stats?.invoices || 0)} />
              <KV k="Advance balance" v={rupees(detail.advanceBalance)} tone="green" />
              {!!detail.address && <KV k="Address" v={detail.address} />}
            </Card>

            <SectionTitle title="Pets" subtitle={`${(detail.pets || []).length} in this family`} />
            {(detail.pets || []).length === 0 ? (
              <EmptyState icon="paw-outline" title="No pets yet" body="Add a pet to start the health passport, grooming and boarding records." action={<Btn label="Add pet" small variant="soft" onPress={() => setAddPetOpen(true)} />} />
            ) : (
              (detail.pets || []).map((p: any) => (
                <Pressable key={p.id} style={styles.petRow} onPress={() => openPet(p.id)}>
                  <View style={styles.petIcon}><Ionicons name="paw" size={16} color={colors.brand} /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.petName}>{p.name}</Text>
                    <Text style={styles.meta}>{p.species}{p.breed ? ` · ${p.breed}` : ''} · {ageLabel(p)}</Text>
                    {(p.allergies || p.temperament) && <Text style={styles.petAlert} numberOfLines={1}>{p.allergies ? `Allergy: ${p.allergies}` : p.temperament}</Text>}
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.faint} />
                </Pressable>
              ))
            )}

            {(detail.invoices || []).length > 0 && (
              <>
                <SectionTitle title="Recent bills" />
                <Card style={{ gap: 0 }}>
                  {detail.invoices.slice(0, 6).map((inv: any) => (
                    <View key={inv.id} style={styles.invRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.invNo}>{inv.invoiceNo}</Text>
                        <Text style={styles.meta}>{shortDate(inv.date)} · {inv.status}</Text>
                      </View>
                      <Text style={styles.invTotal}>{rupees(inv.total)}</Text>
                      {inv.balance > 0 && <Badge label={`${rupees(inv.balance)} due`} tone="amber" />}
                    </View>
                  ))}
                </Card>
              </>
            )}
          </>
        )}
      </Sheet>

      <Sheet
        open={!!petDetail}
        title={petDetail?.name || 'Health passport'}
        onClose={() => setPetDetail(null)}
        footer={<Btn label="Close" variant="soft" onPress={() => setPetDetail(null)} style={{ flex: 1 }} />}
      >
        {petBusy || !petDetail?.id ? (
          <Loading label="Loading health passport" />
        ) : (
          <>
            <View style={styles.detailHead}>
              <View style={[styles.petIcon, { width: 46, height: 46, borderRadius: 14 }]}>
                <Ionicons name="paw" size={22} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.detailName}>{petDetail.name}</Text>
                <Text style={styles.meta}>{petDetail.species}{petDetail.breed ? ` · ${petDetail.breed}` : ''} · {ageLabel(petDetail)} {petDetail.weightKg ? `· ${petDetail.weightKg} kg` : ''}</Text>
                <Text style={styles.meta}>{petDetail.customer?.name} · {petDetail.customer?.phone}</Text>
              </View>
            </View>

            {(petDetail.allergies || petDetail.medicalNotes) && (
              <Card style={{ backgroundColor: colors.amberSoft, borderColor: '#FDE68A', gap: 4 }}>
                <Text style={styles.alertTitle}>Medical alerts</Text>
                {!!petDetail.allergies && <Text style={styles.alertBody}>Allergies: {petDetail.allergies}</Text>}
                {!!petDetail.medicalNotes && <Text style={styles.alertBody}>{petDetail.medicalNotes}</Text>}
              </Card>
            )}

            <SectionTitle title="Vaccinations" subtitle={`${(petDetail.vaccinations || []).length} recorded`} />
            {(petDetail.vaccinations || []).length === 0 ? (
              <Text style={styles.mutedNote}>No vaccinations recorded yet. Veterinary staff add certificates from the desktop or Services tab.</Text>
            ) : (
              <Card style={{ gap: 0 }}>
                {petDetail.vaccinations.map((v: any) => {
                  const overdue = v.nextDue && new Date(v.nextDue) < new Date();
                  return (
                    <View key={v.id} style={styles.vaccRow}>
                      <Ionicons name="shield-checkmark" size={17} color={overdue ? colors.red : colors.green} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.vaccName}>{v.vaccine}</Text>
                        <Text style={styles.meta}>{shortDate(v.date)}{v.nextDue ? ` · next ${shortDate(v.nextDue)}` : ''}{v.batchNo ? ` · ${v.batchNo}` : ''}</Text>
                      </View>
                      {overdue ? <Badge label="Overdue" tone="red" /> : <Badge label="Recorded" tone="green" />}
                    </View>
                  );
                })}
              </Card>
            )}

            <SectionTitle title="Medical history" subtitle="Decisions are recorded, never overwritten" />
            {(petDetail.medical || []).length === 0 ? (
              <Text style={styles.mutedNote}>No clinical records yet.</Text>
            ) : (
              petDetail.medical.map((m: any) => (
                <Card key={m.id} style={{ gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={styles.vaccName}>{shortDate(m.visitDate)} · {m.vet?.name ? `Dr. ${m.vet.name}` : 'Veterinary'}</Text>
                  </View>
                  {!!m.diagnosis && <Text style={styles.recordLine}><Text style={styles.recordKey}>Diagnosis: </Text>{m.diagnosis}</Text>}
                  {!!m.prescription && <Text style={styles.recordLine}><Text style={styles.recordKey}>Prescription: </Text>{m.prescription}</Text>}
                  {!!m.treatment && <Text style={styles.recordLine}><Text style={styles.recordKey}>Treatment: </Text>{m.treatment}</Text>}
                  {!!m.notes && <Text style={styles.recordLine}>{m.notes}</Text>}
                </Card>
              ))
            )}

            {(petDetail.stays || []).length > 0 && (
              <>
                <SectionTitle title="Boarding history" />
                <Card style={{ gap: 0 }}>
                  {petDetail.stays.map((s: any) => (
                    <View key={s.id} style={styles.invRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.invNo}>{s.kennel?.name || 'Kennel'}</Text>
                        <Text style={styles.meta}>{shortDate(s.checkIn)} → {shortDate(s.checkOut)}</Text>
                      </View>
                      <Badge label={s.status.replace('_', ' ')} tone={s.status === 'checked_out' ? 'green' : 'amber'} />
                    </View>
                  ))}
                </Card>
              </>
            )}
          </>
        )}
      </Sheet>

      <Sheet
        open={addOpen}
        title="New customer"
        onClose={() => setAddOpen(false)}
        footer={<Btn label={saving ? 'Saving…' : 'Add customer'} icon="checkmark" disabled={saving} onPress={createCustomer} style={{ flex: 1 }} />}
      >
        <Input label="Owner name *" value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Full name" />
        <Input label="Phone *" value={form.phone} onChangeText={(v) => setForm({ ...form, phone: v })} keyboardType="phone-pad" placeholder="10-digit mobile" />
        <Input label="Email" value={form.email} onChangeText={(v) => setForm({ ...form, email: v })} keyboardType="email-address" autoCapitalize="none" placeholder="Optional" />
        <Input label="Address" value={form.address} onChangeText={(v) => setForm({ ...form, address: v })} placeholder="Area, city" />
        <Input label="Notes" value={form.notes} onChangeText={(v) => setForm({ ...form, notes: v })} placeholder="Preferences, delivery notes" multiline />
        <Text style={styles.smallNote}>WhatsApp consent is on by default. Opt-outs are respected before any reminder is opened.</Text>
      </Sheet>

      <Sheet
        open={addPetOpen}
        title="Add a pet"
        onClose={() => setAddPetOpen(false)}
        footer={<Btn label={saving ? 'Saving…' : 'Add pet'} icon="checkmark" disabled={saving} onPress={createPet} style={{ flex: 1 }} />}
      >
        <Input label="Pet name *" value={petForm.name} onChangeText={(v) => setPetForm({ ...petForm, name: v })} placeholder="e.g. Simba" />
        <Input label="Species" value={petForm.species} onChangeText={(v) => setPetForm({ ...petForm, species: v })} placeholder="Dog, Cat, Bird…" />
        <Input label="Breed" value={petForm.breed} onChangeText={(v) => setPetForm({ ...petForm, breed: v })} placeholder="e.g. Labrador" />
        <Input label="Gender" value={petForm.gender} onChangeText={(v) => setPetForm({ ...petForm, gender: v })} placeholder="Male / Female" />
        <Input label="Date of birth" value={petForm.dob} onChangeText={(v) => setPetForm({ ...petForm, dob: v })} placeholder="YYYY-MM-DD" />
        <Input label="Weight (kg)" value={petForm.weightKg} onChangeText={(v) => setPetForm({ ...petForm, weightKg: v })} keyboardType="decimal-pad" placeholder="Optional" />
        <Input label="Allergies" value={petForm.allergies} onChangeText={(v) => setPetForm({ ...petForm, allergies: v })} placeholder="Chicken, pollen…" />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 30, gap: 11 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  sub: { fontSize: 12, color: colors.sub, marginTop: 2 },
  customerCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 12 },
  avatar: { width: 40, height: 40, borderRadius: 13, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 14, fontWeight: '700', color: colors.brand },
  name: { fontSize: 14, fontWeight: '600', color: colors.ink, flexShrink: 1 },
  meta: { fontSize: 11, color: colors.sub, marginTop: 2 },
  petNames: { fontSize: 11, color: colors.faint, marginTop: 2 },
  balance: { fontSize: 12.5, fontWeight: '700', color: colors.red },
  balanceLabel: { fontSize: 9.5, color: colors.faint },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  detailName: { fontSize: 17, fontWeight: '700', color: colors.ink },
  petRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 11 },
  petIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  petName: { fontSize: 13.5, fontWeight: '600', color: colors.ink },
  petAlert: { fontSize: 10.5, color: colors.amber, marginTop: 2 },
  invRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  invNo: { fontSize: 12, fontWeight: '600', color: colors.ink },
  invTotal: { fontSize: 12, fontWeight: '700', color: colors.ink },
  alertTitle: { fontSize: 11, fontWeight: '700', color: colors.amber, textTransform: 'uppercase', letterSpacing: 0.5 },
  alertBody: { fontSize: 12, color: '#92400E', lineHeight: 17 },
  mutedNote: { fontSize: 12, color: colors.sub, lineHeight: 18, paddingHorizontal: 4 },
  vaccRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  vaccName: { fontSize: 12.5, fontWeight: '600', color: colors.ink },
  recordLine: { fontSize: 12, color: colors.sub, lineHeight: 17 },
  recordKey: { fontWeight: '600', color: colors.ink },
  smallNote: { fontSize: 10.5, color: colors.faint, lineHeight: 15 },
});
