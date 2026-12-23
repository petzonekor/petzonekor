import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api, q } from '../lib/api';
import { colors, radius } from '../lib/theme';
import { Badge, Btn, Card, EmptyState, ErrorNote, Input, Loading, SectionTitle, Sheet } from '../components/UI';
import { rupees, shortDate, timeText, todayISO } from '../lib/format';
import { serviceSegmentsForRole, type ScreenProps } from '../lib/types';

type Segment = 'grooming' | 'boarding' | 'vet';
type Method = 'cash' | 'upi' | 'card' | 'credit';

export default function ServicesScreen({ session }: ScreenProps) {
  const allowedSegments = useMemo(() => serviceSegmentsForRole(session.user?.role), [session.user?.role]);
  const defaultSegment = allowedSegments[0] || 'grooming';
  const [segment, setSegment] = useState<Segment>(defaultSegment);
  const [boot, setBoot] = useState<any>(null);
  const [grooming, setGrooming] = useState<any[]>([]);
  const [stays, setStays] = useState<any[]>([]);
  const [occupancy, setOccupancy] = useState<any>(null);
  const [kennels, setKennels] = useState<any[]>([]);
  const [vetAppts, setVetAppts] = useState<any[]>([]);
  const [vets, setVets] = useState<any[]>([]);
  const [date, setDate] = useState(todayISO());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [sheet, setSheet] = useState<null | 'book-grooming' | 'book-boarding' | 'book-vet' | 'complete-grooming' | 'checkout' | 'complete-vet'>(null);
  const [target, setTarget] = useState<any>(null);
  const [method, setMethod] = useState<Method>('upi');
  const [amount, setAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [booking, setBooking] = useState<any>({});
  const [picker, setPicker] = useState<null | { title: string; options: { id: string; label: string; sub?: string }[]; onPick: (id: string) => void }>(null);

  const load = useCallback(async () => {
    setError('');
    const keys: string[] = ['boot'];
    const tasks: Promise<any>[] = [api.get<any>('/sync/bootstrap')];
    if (allowedSegments.includes('grooming')) {
      keys.push('grooming');
      tasks.push(api.get<any[]>(`/grooming/appointments${q({ from: date, to: date })}`));
    }
    if (allowedSegments.includes('boarding')) {
      keys.push('occupancy', 'stays', 'kennels');
      tasks.push(
        api.get<any>(`/boarding/occupancy`),
        api.get<any[]>(`/boarding/stays`),
        api.get<any[]>(`/boarding/kennels`),
      );
    }
    if (allowedSegments.includes('vet')) {
      keys.push('vetAppts', 'vets');
      tasks.push(api.get<any[]>(`/vet/appointments${q({ date })}`), api.get<any[]>('/vet/vets'));
    }
    const results = await Promise.allSettled(tasks);
    const value = (key: string) => results[keys.indexOf(key)];
    const b = value('boot');
    if (b && b.status === 'fulfilled') setBoot(b.value);
    const g = value('grooming');
    setGrooming(g && g.status === 'fulfilled' ? g.value || [] : []);
    const occ = value('occupancy');
    setOccupancy(occ && occ.status === 'fulfilled' ? occ.value : null);
    const st = value('stays');
    setStays(st && st.status === 'fulfilled' ? st.value || [] : []);
    const ken = value('kennels');
    setKennels(ken && ken.status === 'fulfilled' ? ken.value || [] : []);
    const va = value('vetAppts');
    setVetAppts(va && va.status === 'fulfilled' ? va.value || [] : []);
    const v = value('vets');
    setVets(v && v.status === 'fulfilled' ? v.value || [] : []);
    const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) setError(failed.reason?.message || 'Some service data could not be loaded');
    setLoading(false);
    setRefreshing(false);
  }, [date, allowedSegments]);

  useEffect(() => {
    if (!allowedSegments.includes(segment)) setSegment(defaultSegment);
  }, [allowedSegments, segment, defaultSegment]);

  useEffect(() => {
    load();
  }, [load]);

  const pets = useMemo(() => {
    const list: any[] = [];
    for (const c of boot?.customers || []) {
      for (const p of c.pets || []) list.push({ ...p, customer: { id: c.id, name: c.name, phone: c.phone } });
    }
    return list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [boot]);

  const groomingServices = boot?.services || [];
  const groomers = (boot?.staff || []).filter((u: any) => ['GROOMER', 'BRANCH_MANAGER', 'ORG_OWNER'].includes(u.role));

  const openPicker = (title: string, options: { id: string; label: string; sub?: string }[], onPick: (id: string) => void) =>
    setPicker({ title, options, onPick });

  const pickPet = () =>
    openPicker(
      'Choose pet',
      pets.map((p) => ({ id: p.id, label: p.name, sub: `${p.species}${p.breed ? ` · ${p.breed}` : ''} · ${p.customer.name}` })),
      (id) => {
        const pet = pets.find((p) => p.id === id);
        setBooking((b: any) => ({ ...b, petId: id, customerId: pet?.customer?.id }));
      },
    );

  const beginGrooming = () => {
    setBooking({ date, startTime: '10:00', consent: false });
    setSheet('book-grooming');
  };
  const beginBoarding = () => {
    setBooking({
      checkIn: new Date().toISOString().slice(0, 10),
      checkOut: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      consent: false,
      vaccinationVerified: false,
    });
    setSheet('book-boarding');
  };
  const beginVet = () => {
    setBooking({ date, startTime: '11:00', isWalkIn: false });
    setSheet('book-vet');
  };

  const createGrooming = async () => {
    if (!booking.petId || !booking.serviceId) {
      Alert.alert('Select pet and service', 'Both are needed to reserve a groomer.');
      return;
    }
    if (!booking.consent) {
      Alert.alert('Consent needed', 'Record the owner’s grooming consent before booking.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/grooming/appointments', {
        customerId: booking.customerId,
        petId: booking.petId,
        serviceId: booking.serviceId,
        groomerId: booking.groomerId || undefined,
        date: booking.date,
        startTime: booking.startTime,
        consent: true,
        notes: booking.notes || undefined,
      });
      setSheet(null);
      await load();
      Alert.alert('Appointment booked', 'The groomer’s calendar is reserved. Conflicting slots are rejected by the server.');
    } catch (e: any) {
      Alert.alert('Could not book', e?.message || 'Try another slot.');
    } finally {
      setBusy(false);
    }
  };

  const createBoarding = async () => {
    if (!booking.petId || !booking.kennelId) {
      Alert.alert('Select pet and kennel', 'Both are needed to reserve a stay.');
      return;
    }
    if (!booking.consent || !booking.vaccinationVerified) {
      Alert.alert('Checks required', 'Boarding cannot be reserved without signed consent and verified vaccinations.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/boarding/stays', {
        customerId: booking.customerId,
        petId: booking.petId,
        kennelId: booking.kennelId,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        dailyRate: booking.dailyRate ? Number(booking.dailyRate) : undefined,
        deposit: booking.deposit ? Number(booking.deposit) : undefined,
        specialInstructions: booking.specialInstructions || undefined,
        consent: true,
        vaccinationVerified: true,
      });
      setSheet(null);
      await load();
      Alert.alert('Stay reserved', 'Kennel availability is checked for overlapping dates, so double booking is impossible.');
    } catch (e: any) {
      Alert.alert('Could not reserve', e?.message || 'Check dates and kennel.');
    } finally {
      setBusy(false);
    }
  };

  const createVet = async () => {
    if (!booking.petId || !booking.date) {
      Alert.alert('Select a pet', 'A visit needs a pet and a date.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/vet/appointments', {
        customerId: booking.customerId,
        petId: booking.petId,
        vetId: booking.vetId || undefined,
        date: booking.date,
        startTime: booking.isWalkIn ? undefined : booking.startTime,
        isWalkIn: !!booking.isWalkIn,
        reason: booking.reason || undefined,
      });
      setSheet(null);
      await load();
      Alert.alert('Visit added', booking.isWalkIn ? 'Added to the walk-in queue.' : 'Consultation booked.');
    } catch (e: any) {
      Alert.alert('Could not add visit', e?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const openCompleteGrooming = (appt: any) => {
    setTarget(appt);
    setAmount(String(appt.price ?? ''));
    setMethod('upi');
    setNotes('');
    setSheet('complete-grooming');
  };

  const completeGrooming = async () => {
    if (!target) return;
    if (!target.consent) {
      Alert.alert('Consent missing', 'Record consent on the appointment before completing.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.post<any>(`/grooming/appointments/${target.id}/complete`, {
        price: Number(amount) || 0,
        payments: method === 'credit' ? [] : [{ method, amount: Number(amount) || 0 }],
        notes: notes || undefined,
      });
      setSheet(null);
      await load();
      Alert.alert('Grooming completed', res.invoice?.invoiceNo ? `Invoice ${res.invoice.invoiceNo} created.` : 'Session saved.');
    } catch (e: any) {
      Alert.alert('Could not complete', e?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const checkIn = (stay: any) => {
    Alert.alert(
      'Check in pet',
      'Confirm the owner has signed boarding consent and the vaccination certificate is verified and in date.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm check-in',
          onPress: async () => {
            setBusy(true);
            try {
              await api.patch(`/boarding/stays/${stay.id}`, { consent: true, vaccinationVerified: true });
              await api.post(`/boarding/stays/${stay.id}/check-in`);
              await load();
              Alert.alert('Checked in', `${stay.pet?.name} is in ${stay.kennel?.name}.`);
            } catch (e: any) {
              Alert.alert('Check-in blocked', e?.message || 'Vaccination or consent check failed.');
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  const openCheckout = (stay: any) => {
    const days = Math.max(1, Math.ceil((Date.now() - new Date(stay.checkIn).getTime()) / 86400000));
    const estimate = Math.max(0, days * Number(stay.dailyRate) - Number(stay.deposit || 0));
    setTarget({ ...stay, __days: days, __estimate: estimate });
    setAmount(String(Math.round(estimate)));
    setMethod('upi');
    setSheet('checkout');
  };

  const checkOut = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const res = await api.post<any>(`/boarding/stays/${target.id}/check-out`, {
        payments: method === 'credit' ? [] : [{ method, amount: Math.min(Number(amount) || 0, target.__estimate) }],
      });
      setSheet(null);
      await load();
      Alert.alert('Checked out', res.invoice?.invoiceNo ? `Invoice ${res.invoice.invoiceNo} created for ${rupees(res.invoice.total)}.` : 'Stay closed.');
    } catch (e: any) {
      Alert.alert('Could not check out', e?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const openCompleteVet = (appt: any) => {
    setTarget(appt);
    setAmount('500');
    setMethod('upi');
    setNotes(appt.reason || '');
    setSheet('complete-vet');
  };

  const completeVet = async () => {
    if (!target) return;
    setBusy(true);
    try {
      const fee = Number(amount) || 0;
      const res = await api.post<any>(`/vet/appointments/${target.id}/complete`, {
        consultationFee: fee,
        payments: fee > 0 && method !== 'credit' ? [{ method, amount: fee }] : [],
        notes: notes || undefined,
      });
      setSheet(null);
      await load();
      Alert.alert('Visit completed', res.invoice?.invoiceNo ? `Invoice ${res.invoice.invoiceNo} created.` : 'Saved. Clinical notes stay with the vet role.');
    } catch (e: any) {
      Alert.alert('Could not complete visit', e?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  const activeStays = stays.filter((s) => ['reserved', 'checked_in'].includes(s.status));
  const groomingUpcoming = grooming.filter((a) => ['booked', 'confirmed', 'in_progress'].includes(a.status));
  const vetUpcoming = vetAppts.filter((a) => ['booked', 'waiting', 'in_consultation', 'confirmed'].includes(a.status));

  if (loading) return <Loading label="Loading services" />;

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={styles.pad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Services</Text>
            <Text style={styles.sub}>Grooming, boarding and veterinary for {session.branches.find((b: any) => b.id === session.user.branchId)?.name || 'this branch'}</Text>
          </View>
        </View>

        <View style={styles.segment}>
          {([
            ['grooming', 'Grooming', 'cut-outline'],
            ['boarding', 'Boarding', 'home-outline'],
            ['vet', 'Veterinary', 'medkit-outline'],
          ] as const).filter(([key]) => allowedSegments.includes(key as Segment)).map(([key, label, icon]) => (
            <Pressable key={key} onPress={() => setSegment(key)} style={[styles.segmentBtn, segment === key && styles.segmentBtnActive]}>
              <Ionicons name={icon} size={15} color={segment === key ? colors.brand : colors.sub} />
              <Text style={[styles.segmentText, segment === key && { color: colors.brand }]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {!!error && <ErrorNote message={error} onRetry={load} />}

        {segment !== 'boarding' && (
          <View style={styles.dateBar}>
            <Pressable style={styles.dateBtn} onPress={() => setDate(new Date(new Date(date).getTime() - 86400000).toISOString().slice(0, 10))}>
              <Ionicons name="chevron-back" size={17} color={colors.ink} />
            </Pressable>
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.dateText}>{date === todayISO() ? 'Today' : new Date(date).toLocaleDateString('en-IN', { weekday: 'short' })}</Text>
              <Text style={styles.dateSub}>{new Date(date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</Text>
            </View>
            <Pressable style={styles.dateBtn} onPress={() => setDate(new Date(new Date(date).getTime() + 86400000).toISOString().slice(0, 10))}>
              <Ionicons name="chevron-forward" size={17} color={colors.ink} />
            </Pressable>
            {date !== todayISO() && <Btn label="Today" small variant="ghost" onPress={() => setDate(todayISO())} />}
          </View>
        )}

        {segment === 'grooming' && (
          <>
            <View style={styles.statsRow}>
              <Stat label="Today" value={String(grooming.length)} />
              <Stat label="Upcoming" value={String(groomingUpcoming.length)} tone={colors.amber} />
              <Stat label="Done" value={String(grooming.filter((a) => a.status === 'completed').length)} tone={colors.green} />
            </View>
            <Btn label="Book grooming" icon="add" onPress={beginGrooming} />
            <SectionTitle title="Groomer calendar" subtitle="Double bookings are blocked per groomer" />
            {grooming.length === 0 ? (
              <EmptyState icon="cut-outline" title="No appointments" body="Book a bath, haircut or spa for this day." action={<Btn label="Book grooming" small variant="soft" onPress={beginGrooming} />} />
            ) : (
              grooming.map((a) => (
                <Card key={a.id} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <View style={styles.timeBox}><Text style={styles.timeText}>{timeText(a.startTime)}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{a.pet?.name} <Text style={styles.itemMuted}>· {a.customer?.name}</Text></Text>
                      <Text style={styles.itemSub}>{a.service?.name} {a.groomer?.name ? `· ${a.groomer.name}` : ''}</Text>
                    </View>
                    <Badge label={a.status.replace('_', ' ')} tone={a.status === 'completed' ? 'green' : a.status === 'cancelled' ? 'red' : 'amber'} />
                  </View>
                  <View style={styles.cardFoot}>
                    <Text style={styles.price}>{rupees(a.price)}</Text>
                    <View style={{ flexDirection: 'row', gap: 7 }}>
                      {a.consent ? <Badge label="Consent ✓" tone="green" /> : <Badge label="No consent" tone="red" />}
                      {a.status !== 'completed' && a.status !== 'cancelled' && (
                        <Btn label="Complete" small variant="soft" onPress={() => openCompleteGrooming(a)} />
                      )}
                    </View>
                  </View>
                </Card>
              ))
            )}
          </>
        )}

        {segment === 'boarding' && (
          <>
            <Card style={styles.occCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.occIcon}><Ionicons name="home" size={19} color={colors.brand} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle}>Kennel occupancy</Text>
                  <Text style={styles.itemSub}>{occupancy?.occupied ?? activeStays.filter((s) => s.status === 'checked_in').length} of {occupancy?.capacity ?? kennels.reduce((s: number, k: any) => s + (k.capacity || 1), 0)} spaces in use</Text>
                </View>
                <Text style={styles.occPct}>{occupancy?.occupancy ?? 0}%</Text>
              </View>
              <View style={styles.occBar}><View style={[styles.occFill, { width: `${Math.min(100, occupancy?.occupancy ?? 0)}%` }]} /></View>
              <View style={styles.occFoot}>
                <Text style={styles.itemSub}>{occupancy?.checkInsToday || 0} check-ins today · {occupancy?.checkOutsToday || 0} check-outs</Text>
                <Text style={styles.itemSub}>{kennels.filter((k: any) => k.isActive !== false).length} kennels</Text>
              </View>
            </Card>

            <Btn label="Reserve a stay" icon="add" onPress={beginBoarding} />
            <SectionTitle title="Stays" subtitle="Consent and vaccination checks gate check-in" />
            {activeStays.length === 0 ? (
              <EmptyState icon="home-outline" title="No active stays" body="Reserve a kennel for a pet; overlapping dates are rejected automatically." />
            ) : (
              activeStays.map((s) => {
                const days = Math.max(1, Math.ceil((new Date(s.checkOut).getTime() - new Date(s.checkIn).getTime()) / 86400000));
                return (
                  <Card key={s.id} style={{ gap: 9 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                      <View style={[styles.timeBox, { backgroundColor: colors.violetSoft, width: 64 }]}>
                        <Text style={[styles.timeText, { color: colors.violet }]}>{s.kennel?.name || 'Kennel'}</Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.itemTitle}>{s.pet?.name} <Text style={styles.itemMuted}>· {s.customer?.name}</Text></Text>
                        <Text style={styles.itemSub}>{shortDate(s.checkIn)} → {shortDate(s.checkOut)} · {days} night{days > 1 ? 's' : ''} · {rupees(s.dailyRate)}/night</Text>
                      </View>
                      <Badge label={s.status.replace('_', ' ')} tone={s.status === 'checked_in' ? 'green' : 'amber'} />
                    </View>
                    <View style={styles.cardFoot}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {s.consent ? <Badge label="Consent ✓" tone="green" /> : <Badge label="Consent needed" tone="red" />}
                        {s.vaccinationVerified ? <Badge label="Vaccines ✓" tone="green" /> : <Badge label="Verify vaccines" tone="amber" />}
                      </View>
                      {s.status === 'reserved' ? (
                        <Btn label="Check in" small variant="soft" onPress={() => checkIn(s)} disabled={busy} />
                      ) : (
                        <Btn label="Check out & bill" small variant="success" onPress={() => openCheckout(s)} disabled={busy} />
                      )}
                    </View>
                  </Card>
                );
              })
            )}
          </>
        )}

        {segment === 'vet' && (
          <>
            <View style={styles.statsRow}>
              <Stat label="Visits" value={String(vetAppts.length)} />
              <Stat label="Waiting" value={String(vetAppts.filter((a) => ['waiting', 'in_consultation'].includes(a.status)).length)} tone={colors.amber} />
              <Stat label="Vets" value={String(vets.length)} tone={colors.violet} />
            </View>
            <Btn label="Add visit / walk-in" icon="add" onPress={beginVet} />
            <SectionTitle title="Consultation queue" subtitle="Clinical notes are restricted to veterinarians" />
            {vetAppts.length === 0 ? (
              <EmptyState icon="medkit-outline" title="No visits" body="Book a consultation or add a walk-in to the queue." />
            ) : (
              vetAppts.map((a) => (
                <Card key={a.id} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <View style={[styles.timeBox, { backgroundColor: colors.violetSoft, width: 60 }]}>
                      <Text style={[styles.timeText, { color: colors.violet }]}>{a.isWalkIn ? `Q${a.queueNo || '—'}` : timeText(a.time || a.startTime)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>{a.pet?.name} <Text style={styles.itemMuted}>· {a.customer?.name}</Text></Text>
                      <Text style={styles.itemSub}>{a.vet?.name ? `Dr. ${a.vet.name}` : 'Unassigned'} {a.reason ? `· ${a.reason}` : ''}</Text>
                    </View>
                    <Badge label={a.status.replace('_', ' ')} tone={a.status === 'completed' ? 'green' : 'violet'} />
                  </View>
                  {a.status !== 'completed' && a.status !== 'cancelled' && (
                    <View style={styles.cardFoot}>
                      <Text style={styles.itemSub}>{a.isWalkIn ? 'Walk-in' : 'Booked'}</Text>
                      <Btn label="Complete & bill" small variant="soft" onPress={() => openCompleteVet(a)} />
                    </View>
                  )}
                </Card>
              ))
            )}
          </>
        )}

        <View style={{ height: 14 }} />
      </ScrollView>

      <PickerSheet picker={picker} onClose={() => setPicker(null)} />

      <Sheet
        open={sheet === 'book-grooming'}
        title="Book grooming"
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Booking…' : 'Reserve slot'} icon="checkmark" disabled={busy} onPress={createGrooming} style={{ flex: 1 }} />}
      >
        <SelectRow label="Pet" value={pets.find((p) => p.id === booking.petId)?.name} placeholder="Choose pet" onPress={pickPet} />
        <SelectRow
          label="Service"
          value={groomingServices.find((s: any) => s.id === booking.serviceId)?.name}
          placeholder="Choose service"
          onPress={() => openPicker('Grooming service', groomingServices.map((s: any) => ({ id: s.id, label: s.name, sub: `${rupees(s.price)} · ${s.durationMin} min` })), (id) => setBooking((b: any) => ({ ...b, serviceId: id })))}
        />
        <SelectRow
          label="Groomer"
          value={groomers.find((g: any) => g.id === booking.groomerId)?.name}
          placeholder="Any available"
          onPress={() => openPicker('Groomer', groomers.map((g: any) => ({ id: g.id, label: g.name, sub: g.role })), (id) => setBooking((b: any) => ({ ...b, groomerId: id })))}
        />
        <Input label="Date" value={booking.date} onChangeText={(v) => setBooking({ ...booking, date: v })} placeholder="YYYY-MM-DD" />
        <Input label="Start time" value={booking.startTime} onChangeText={(v) => setBooking({ ...booking, startTime: v })} placeholder="10:00" />
        <Input label="Notes" value={booking.notes} onChangeText={(v) => setBooking({ ...booking, notes: v })} placeholder="Temperament, allergies, style" />
        <ConsentRow label="Owner consent recorded" value={!!booking.consent} onChange={(v) => setBooking({ ...booking, consent: v })} />
      </Sheet>

      <Sheet
        open={sheet === 'book-boarding'}
        title="Reserve boarding"
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Reserving…' : 'Reserve kennel'} icon="checkmark" disabled={busy} onPress={createBoarding} style={{ flex: 1 }} />}
      >
        <SelectRow label="Pet" value={pets.find((p) => p.id === booking.petId)?.name} placeholder="Choose pet" onPress={pickPet} />
        <SelectRow
          label="Kennel"
          value={kennels.find((k: any) => k.id === booking.kennelId)?.name}
          placeholder="Choose kennel"
          onPress={() => openPicker('Kennel', kennels.filter((k: any) => k.isActive !== false).map((k: any) => ({ id: k.id, label: k.name, sub: `${k.type} · ${rupees(k.dailyRate)}/night · ${k.capacity} space(s)` })), (id) => setBooking((b: any) => ({ ...b, kennelId: id })))}
        />
        <Input label="Check-in" value={booking.checkIn} onChangeText={(v) => setBooking({ ...booking, checkIn: v })} placeholder="YYYY-MM-DD" />
        <Input label="Check-out" value={booking.checkOut} onChangeText={(v) => setBooking({ ...booking, checkOut: v })} placeholder="YYYY-MM-DD" />
        <Input label="Daily rate override (₹)" value={booking.dailyRate} onChangeText={(v) => setBooking({ ...booking, dailyRate: v })} keyboardType="decimal-pad" placeholder="Kennel rate" />
        <Input label="Deposit (₹)" value={booking.deposit} onChangeText={(v) => setBooking({ ...booking, deposit: v })} keyboardType="decimal-pad" placeholder="0" />
        <Input label="Care instructions" value={booking.specialInstructions} onChangeText={(v) => setBooking({ ...booking, specialInstructions: v })} placeholder="Food, medication, walks" multiline />
        <ConsentRow label="Boarding consent signed" value={!!booking.consent} onChange={(v) => setBooking({ ...booking, consent: v })} />
        <ConsentRow label="Vaccination records verified" value={!!booking.vaccinationVerified} onChange={(v) => setBooking({ ...booking, vaccinationVerified: v })} />
      </Sheet>

      <Sheet
        open={sheet === 'book-vet'}
        title="Veterinary visit"
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Saving…' : 'Add visit'} icon="checkmark" disabled={busy} onPress={createVet} style={{ flex: 1 }} />}
      >
        <SelectRow label="Pet" value={pets.find((p) => p.id === booking.petId)?.name} placeholder="Choose pet" onPress={pickPet} />
        <SelectRow
          label="Veterinarian"
          value={vets.find((v: any) => v.id === booking.vetId)?.name}
          placeholder="Any available"
          onPress={() => openPicker('Veterinarian', vets.map((v: any) => ({ id: v.id, label: `Dr. ${v.name}`, sub: v.specialization || '' })), (id) => setBooking((b: any) => ({ ...b, vetId: id })))}
        />
        <ConsentRow label="Walk-in (queue number)" value={!!booking.isWalkIn} onChange={(v) => setBooking({ ...booking, isWalkIn: v })} />
        <Input label="Date" value={booking.date} onChangeText={(v) => setBooking({ ...booking, date: v })} placeholder="YYYY-MM-DD" />
        {!booking.isWalkIn && <Input label="Time" value={booking.startTime} onChangeText={(v) => setBooking({ ...booking, startTime: v })} placeholder="11:00" />}
        <Input label="Reason" value={booking.reason} onChangeText={(v) => setBooking({ ...booking, reason: v })} placeholder="Vaccination, check-up, skin issue" multiline />
      </Sheet>

      <Sheet
        open={sheet === 'complete-grooming'}
        title={`Complete · ${target?.pet?.name || ''}`}
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Saving…' : method === 'credit' ? 'Save on credit' : `Collect ${rupees(Number(amount) || 0)}`} icon="checkmark" disabled={busy} onPress={completeGrooming} style={{ flex: 1 }} />}
      >
        <Input label="Service price (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <Input label="Staff notes" value={notes} onChangeText={setNotes} placeholder="Style, products used" multiline />
        <MethodPicker value={method} onChange={setMethod} />
      </Sheet>

      <Sheet
        open={sheet === 'checkout'}
        title={`Check out · ${target?.pet?.name || ''}`}
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Billing…' : method === 'credit' ? 'Bill to account' : `Collect ${rupees(Number(amount) || 0)}`} icon="checkmark" disabled={busy} onPress={checkOut} style={{ flex: 1 }} />}
      >
        <Card style={{ gap: 0 }}>
          <View style={styles.summaryRow}><Text style={styles.itemSub}>Nights</Text><Text style={styles.itemTitle}>{target?.__days}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.itemSub}>Rate</Text><Text style={styles.itemTitle}>{rupees(target?.dailyRate)}/night</Text></View>
          <View style={styles.summaryRow}><Text style={styles.itemSub}>Deposit applied</Text><Text style={styles.itemTitle}>{rupees(target?.deposit)}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.itemSub}>Due now</Text><Text style={styles.price}>{rupees(target?.__estimate)}</Text></View>
        </Card>
        <Input label="Collect now (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
        <MethodPicker value={method} onChange={setMethod} />
        <Text style={styles.smallNote}>Choosing Credit creates the invoice and keeps the balance on the owner’s account for follow-up.</Text>
      </Sheet>

      <Sheet
        open={sheet === 'complete-vet'}
        title={`Complete visit · ${target?.pet?.name || ''}`}
        onClose={() => setSheet(null)}
        footer={<Btn label={busy ? 'Saving…' : 'Complete visit'} icon="checkmark" disabled={busy} onPress={completeVet} style={{ flex: 1 }} />}
      >
        <Input label="Consultation fee (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="500" />
        <Input label="Notes" value={notes} onChangeText={setNotes} placeholder="Reason for visit" multiline />
        <MethodPicker value={method} onChange={setMethod} />
        <Text style={styles.smallNote}>Diagnosis and prescriptions can only be written by a veterinarian in the clinical record — this flow bills the consultation.</Text>
      </Sheet>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, tone ? { color: tone } : null]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function SelectRow({ label, value, placeholder, onPress }: { label: string; value?: string; placeholder: string; onPress: () => void }) {
  return (
    <Pressable style={styles.select} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={styles.selectLabel}>{label}</Text>
        <Text style={[styles.selectValue, !value && { color: colors.faint }]}>{value || placeholder}</Text>
      </View>
      <Ionicons name="chevron-down" size={16} color={colors.faint} />
    </Pressable>
  );
}

function ConsentRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.consent}>
      <Text style={styles.consentText}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.brand, false: '#CBD5E1' }} />
    </View>
  );
}

function MethodPicker({ value, onChange }: { value: Method; onChange: (m: Method) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.selectLabel}>Payment</Text>
      <View style={{ flexDirection: 'row', gap: 7 }}>
        {(['cash', 'upi', 'card', 'credit'] as const).map((m) => (
          <Pressable key={m} onPress={() => onChange(m)} style={[styles.methodBtn, value === m && styles.methodBtnActive]}>
            <Text style={[styles.methodText, value === m && { color: colors.brand }]}>{m === 'credit' ? 'Credit' : m.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function PickerSheet({ picker, onClose }: { picker: any; onClose: () => void }) {
  const [search, setSearch] = useState('');
  useEffect(() => {
    setSearch('');
  }, [picker?.title]);
  const options = (picker?.options || []).filter((o: any) => !search || o.label.toLowerCase().includes(search.toLowerCase()) || (o.sub || '').toLowerCase().includes(search.toLowerCase()));
  return (
    <Sheet open={!!picker} title={picker?.title || ''} onClose={onClose}>
      <Input placeholder="Search" value={search} onChangeText={setSearch} />
      {options.length === 0 && <EmptyState icon="search-outline" title="Nothing found" />}
      {options.map((o: any) => (
        <Pressable key={o.id} style={styles.pickerRow} onPress={() => { picker.onPick(o.id); onClose(); }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.itemTitle}>{o.label}</Text>
            {!!o.sub && <Text style={styles.itemSub}>{o.sub}</Text>}
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.faint} />
        </Pressable>
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pad: { padding: 16, paddingBottom: 34, gap: 11 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 22, fontWeight: '700', color: colors.ink, letterSpacing: -0.5 },
  sub: { fontSize: 11.5, color: colors.sub, marginTop: 2 },
  segment: { flexDirection: 'row', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: 13, padding: 4, gap: 4 },
  segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 8, borderRadius: 10 },
  segmentBtnActive: { backgroundColor: colors.brandSoft },
  segmentText: { fontSize: 11.5, fontWeight: '600', color: colors.sub },
  dateBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dateBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  dateText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  dateSub: { fontSize: 10.5, color: colors.sub },
  statsRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 10, gap: 2 },
  statValue: { fontSize: 19, fontWeight: '700', color: colors.ink },
  statLabel: { fontSize: 10, color: colors.sub },
  timeBox: { width: 56, paddingVertical: 6, borderRadius: 9, backgroundColor: colors.brandSoft, alignItems: 'center' },
  timeText: { fontSize: 10, fontWeight: '700', color: colors.brand },
  itemTitle: { fontSize: 13.5, fontWeight: '600', color: colors.ink },
  itemMuted: { fontWeight: '400', color: colors.sub, fontSize: 12 },
  itemSub: { fontSize: 11, color: colors.sub, marginTop: 2, lineHeight: 15 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 8 },
  price: { fontSize: 14, fontWeight: '700', color: colors.ink },
  occCard: { gap: 10 },
  occIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  occPct: { fontSize: 20, fontWeight: '700', color: colors.brand },
  occBar: { height: 7, backgroundColor: colors.soft, borderRadius: 4, overflow: 'hidden' },
  occFill: { height: 7, backgroundColor: colors.brand, borderRadius: 4 },
  occFoot: { flexDirection: 'row', justifyContent: 'space-between' },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  select: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
  selectLabel: { fontSize: 10, fontWeight: '600', color: colors.sub, textTransform: 'uppercase', letterSpacing: 0.5 },
  selectValue: { fontSize: 13.5, color: colors.ink, marginTop: 2, fontWeight: '500' },
  consent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
  consentText: { fontSize: 12.5, color: colors.ink, flex: 1 },
  methodBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: colors.border, backgroundColor: '#fff' },
  methodBtnActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
  methodText: { fontSize: 11, fontWeight: '600', color: colors.sub },
  pickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  smallNote: { fontSize: 10.5, color: colors.faint, lineHeight: 15 },
});
