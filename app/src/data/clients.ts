import { useEffect, useState, useSyncExternalStore } from 'react';
import { collection, doc, getDocs, onSnapshot, query, setDoc, updateDoc, where, writeBatch, runTransaction, serverTimestamp } from 'firebase/firestore';
import { bsale, isRealBsale } from '@/integrations/bsale/client';
import type { BsaleCustomer } from '@/integrations/bsale/BsaleClient';
import { db } from './firebase';
import { bsaleWritesOn } from './bsaleOps';
import { describeFirestoreError } from '@/lib/errors';
import type { Client, DeliveryMode, Order } from '@/domain/types';
import { cleanRut, formatRut, isValidRut } from '@/lib/rut';
import { duplicateClient } from '@/domain/clientSearch';

// One shared listener per session for the client mirror (~2.000 docs since
// Bsale went live): every screen that needs clients reuses it instead of
// opening its own subscription and re-reading the whole collection.
interface ClientsState { clients: Client[]; loading: boolean; error: string | null }
let clientsState: ClientsState = { clients: [], loading: true, error: null };
const clientListeners = new Set<() => void>();
let clientsUnsub: (() => void) | null = null;
function startClients() {
  if (clientsUnsub) return;
  clientsUnsub = onSnapshot(
    collection(db, 'clients'),
    (snap) => {
      const list: Client[] = [];
      snap.forEach((d) => { const c = d.data() as Client; if (!c.canonicalClientId) list.push(c); });
      list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
      clientsState = { clients: list, loading: false, error: null };
      clientListeners.forEach((l) => l());
    },
    (err) => { clientsState = { ...clientsState, loading: false, error: describeFirestoreError(err) }; clientListeners.forEach((l) => l()); },
  );
}
export function resetClientsStore() { clientsUnsub?.(); clientsUnsub = null; clientsState = { clients: [], loading: true, error: null }; }

export function useClients(): ClientsState {
  return useSyncExternalStore((l) => { startClients(); clientListeners.add(l); return () => { clientListeners.delete(l); }; }, () => clientsState);
}

export { searchClients } from '@/domain/clientSearch';
// ---------- Espejo de clientes Bsale ----------

// Bsale fields win; app-only fields are preserved. Returns how many docs
// were written (new or changed).
function mirrorFromBsale(remote: BsaleCustomer, local: Client | undefined, now: number): Client {
  const merged: Client = {
    id: local?.id ?? remote.id,
    name: remote.name,
    fantasyName: local?.fantasyNameLocal ? local.fantasyName : remote.fantasyName ?? local?.fantasyName,
    fantasyNameLocal: local?.fantasyNameLocal,
    rut: remote.rut ?? local?.rut,
    giro: remote.giro ?? local?.giro,
    address: remote.address ?? local?.address,
    contactPhone: remote.phone ?? local?.contactPhone,
    email: remote.email ?? local?.email,
    deliveryMode: local?.deliveryMode ?? 'despacho',
    receivingHours: local?.receivingHours,
    notes: local?.notes,
    isInternalShop: local?.isInternalShop,
    invoicingComplete: !!(remote.rut && remote.name && remote.address && remote.giro),
    source: local?.source ?? 'seed',
    createdBy: local?.createdBy,
    createdAt: local?.createdAt,
    needsReview: local?.needsReview && !(remote.rut && remote.address && remote.giro) ? true : false,
    ownerUid: local?.ownerUid,
    hubspotCompanyId: local?.hubspotCompanyId,
    bsaleClientId: remote.id,
    bsaleSyncedAt: now,
  };
  return merged;
}

function sameClient(a: Client, b: Client): boolean {
  const pick = (c: Client) => [c.name, c.fantasyName, c.rut, c.giro, c.address, c.contactPhone, c.email, c.invoicingComplete, c.needsReview].join('|');
  return pick(a) === pick(b);
}

export async function syncClientsFromBsale(): Promise<{ updated: number; total: number }> {
  // Real Bsale: the server mirrors clients (bsaleSyncNow / cron).
  if (isRealBsale) return { updated: 0, total: 0 };
  const remote = await bsale.getClients();
  const snap = await getDocs(collection(db, 'clients'));
  const localByBsaleId = new Map<string, Client>();
  const localById = new Map<string, Client>();
  snap.forEach((d) => { const c = d.data() as Client; localById.set(c.id, c); if (c.bsaleClientId) localByBsaleId.set(c.bsaleClientId, c); });
  const now = Date.now();
  let batch = writeBatch(db); let n = 0; let updated = 0;
  for (const r of remote) {
    const local = localByBsaleId.get(r.id) ?? localById.get(r.id);
    const merged = mirrorFromBsale(r, local, now);
    if (local && sameClient(local, merged)) continue;
    batch.set(doc(db, 'clients', merged.id), merged);
    updated++;
    if (++n === 400) { await batch.commit(); batch = writeBatch(db); n = 0; }
  }
  if (n > 0) await batch.commit();
  return { updated, total: remote.length };
}

// ---------- Alta rápida (vendedor) ----------

export interface QuickClientInput {
  fantasyName: string;
  name?: string;          // razón social; defaults to fantasyName
  rut?: string;
  giro?: string;
  address?: string;
  contactPhone?: string;
  email?: string;
  receivingHours?: string;
  deliveryMode: DeliveryMode;
  notes?: string;
}

function slugify(s: string): string {
  return s.toLocaleLowerCase('es').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
}

// Creates the client in Bsale first (it is the master), then the local
// mirror with the app-only fields. Facturación is complete only when razón
// social + RUT válido + dirección + giro are present; otherwise the client
// is flagged needsReview for administración.
export async function createClientQuick(input: QuickClientInput, by: string): Promise<Client> {
  const fantasyName = input.fantasyName.trim();
  if (fantasyName.length < 2) throw new Error('Indique el nombre del cliente');
  const rutClean = input.rut?.trim() ? cleanRut(input.rut) : '';
  if (rutClean && !isValidRut(rutClean)) throw new Error('El RUT no es válido');
  const name = (input.name?.trim() || fantasyName);
  const existing = await getDocs(collection(db, 'clients'));
  const duplicate = duplicateClient(existing.docs.map(d => d.data() as Client), { name, fantasyName, rut: rutClean });
  if (duplicate) throw new Error(`El cliente ya existe: ${duplicate.fantasyName || duplicate.name}${duplicate.rut ? ` · ${duplicate.rut}` : ''}. Búsquelo y selecciónelo para evitar un duplicado.`);
  const invoicingComplete = !!(rutClean && name && input.address?.trim() && input.giro?.trim());
  const remote = await bsale.createClient({
    name,
    fantasyName,
    rut: rutClean ? formatRut(rutClean) : undefined,
    giro: input.giro?.trim() || undefined,
    address: input.address?.trim() || undefined,
    phone: input.contactPhone?.trim() || undefined,
    email: input.email?.trim() || undefined,
  });
  // remote null = Bsale en simulacro: el cliente queda solo en la app,
  // pendiente de revisión, hasta que administración lo cree en Bsale.
  const id = `${slugify(fantasyName)}-${(remote?.id ?? Date.now().toString(36)).slice(-4).toLowerCase()}`;
  const client: Client = {
    id,
    bsaleClientId: remote?.id,
    bsaleSyncedAt: remote ? Date.now() : undefined,
    name,
    fantasyName,
    rut: rutClean ? formatRut(rutClean) : undefined,
    giro: input.giro?.trim() || undefined,
    address: input.address?.trim() || undefined,
    contactPhone: input.contactPhone?.trim() || undefined,
    email: input.email?.trim() || undefined,
    receivingHours: input.receivingHours?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    deliveryMode: input.deliveryMode,
    invoicingComplete,
    needsReview: !invoicingComplete || !remote,
    source: 'app',
    createdBy: by,
    createdAt: Date.now(),
    ownerUid: by,
  };
  try {
    await setDoc(doc(db, 'clients', id), client);
  } catch (e) {
    console.error('[clients] mirror create failed after Bsale create', e);
    throw new Error('El cliente se creó en Bsale pero la copia local falló. Sincronice con Bsale y vuelva a buscarlo.');
  }
  return client;
}

// ---------- Ficha de cliente ----------

export function useClient(id: string | null): { client: Client | null; loading: boolean; error: string | null } {
  const [client, setClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) { setClient(null); setLoading(false); return; }
    setLoading(true);
    const unsub = onSnapshot(doc(db, 'clients', id),
      (snap) => { setClient(snap.exists() ? (snap.data() as Client) : null); setError(null); setLoading(false); },
      (err) => { setError(describeFirestoreError(err)); setLoading(false); });
    return unsub;
  }, [id]);
  return { client, loading, error };
}

// All orders of one client, newest first. Equality-only query → no
// composite index needed; sorting happens client-side.
export function useClientOrders(clientId: string | null): { orders: Order[]; loading: boolean } {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!clientId) { setOrders([]); setLoading(false); return; }
    const q = query(collection(db, 'orders'), where('clientId', '==', clientId));
    const unsub = onSnapshot(q, (snap) => {
      const l: Order[] = []; snap.forEach((d) => { const o = d.data() as Order; if (!o.deleted) l.push(o); });
      l.sort((a, b) => b.createdAt - a.createdAt);
      setOrders(l); setLoading(false);
    }, () => setLoading(false));
    return unsub;
  }, [clientId]);
  return { orders, loading };
}

export interface ClientAdminPatch {
  fantasyName?: string;
  name?: string;
  rut?: string;
  giro?: string;
  address?: string;
  contactPhone?: string;
  email?: string;
  receivingHours?: string;
  deliveryMode?: DeliveryMode;
  notes?: string;
  ownerUid?: string;
}

// Administración completa/corrige la ficha. Los datos de facturación van a
// Bsale (maestro) y luego al espejo; los campos propios solo al espejo.
export async function updateClientAdmin(client: Client, patch: ClientAdminPatch, by: string): Promise<void> {
  const rutRaw = patch.rut !== undefined ? patch.rut : client.rut;
  const rutClean = rutRaw?.trim() ? cleanRut(rutRaw) : '';
  // Only validate a RUT the admin actually changed: the master may hold
  // legacy/foreign identifiers we don't want to block on.
  const rutChanged = rutClean !== (client.rut ? cleanRut(client.rut) : '');
  if (rutChanged && rutClean && !isValidRut(rutClean)) throw new Error('El RUT no es válido');
  const next = {
    name: (patch.name ?? client.name)?.trim() || client.name,
    fantasyName: (patch.fantasyName ?? client.fantasyName)?.trim() || undefined,
    rut: rutClean ? (rutChanged ? formatRut(rutClean) : client.rut) : undefined,
    giro: (patch.giro ?? client.giro)?.trim() || undefined,
    address: (patch.address ?? client.address)?.trim() || undefined,
    phone: (patch.contactPhone ?? client.contactPhone)?.trim() || undefined,
    email: (patch.email ?? client.email)?.trim() || undefined,
  };
  // Con las escrituras a Bsale apagadas no se puede cambiar el maestro: se
  // guardan los datos propios de Comandas y se avisa que la facturación se
  // corrige en Bsale (la próxima sincronización la trae).
  if (client.bsaleClientId && isRealBsale && !(await bsaleWritesOn())) {
    const own: Record<string, unknown> = {};
    if (patch.receivingHours !== undefined) own.receivingHours = patch.receivingHours.trim() || null;
    if (patch.deliveryMode !== undefined) own.deliveryMode = patch.deliveryMode;
    if (patch.fantasyName !== undefined && (patch.fantasyName.trim() || null) !== (client.fantasyName ?? null)) { own.fantasyName = patch.fantasyName.trim() || null; own.fantasyNameLocal = true; }
    if (patch.notes !== undefined) own.notes = patch.notes.trim() || null;
    if (patch.ownerUid !== undefined && patch.ownerUid !== (client.ownerUid ?? '')) Object.assign(own, { ownerUid: patch.ownerUid || null, ownerAssignmentSource: 'manual', ownerAssignedBy: by, ownerAssignedAt: serverTimestamp(), ownerAssignmentEvidence: null });
    if (Object.keys(own).length) await updateDoc(doc(db, 'clients', client.id), own);
    const billingChanged = (['name', 'rut', 'giro', 'address', 'phone', 'email'] as const)
      .some((k) => (next[k] ?? '') !== ((k === 'phone' ? client.contactPhone : client[k]) ?? ''));
    if (billingChanged) throw new Error('Se guardaron nombre comercial, horario, despacho, notas y cartera. Las escrituras a Bsale están apagadas: corrija nombre, RUT, giro, dirección, teléfono o correo directamente en Bsale y se actualizarán con la próxima sincronización.');
    return;
  }
  if (client.bsaleClientId) {
    await bsale.updateClient(client.bsaleClientId, next);
  }
  // From here on Bsale already has the new data: if the mirror write fails
  // we say so explicitly (a sync will heal it) instead of failing silently.
  const invoicingComplete = !!(next.rut && next.name && next.address && next.giro);
  const mirror: Record<string, unknown> = {
    name: next.name,
    fantasyName: next.fantasyName ?? null,
    rut: next.rut ?? null,
    giro: next.giro ?? null,
    address: next.address ?? null,
    contactPhone: next.phone ?? null,
    email: next.email ?? null,
    invoicingComplete,
    needsReview: !invoicingComplete,
    bsaleSyncedAt: Date.now(),
    reviewedBy: by,
  };
  if (patch.receivingHours !== undefined) mirror.receivingHours = patch.receivingHours.trim() || null;
  if (patch.deliveryMode !== undefined) mirror.deliveryMode = patch.deliveryMode;
  if (patch.notes !== undefined) mirror.notes = patch.notes.trim() || null;
  if (patch.ownerUid !== undefined && patch.ownerUid !== (client.ownerUid ?? '')) Object.assign(mirror, { ownerUid: patch.ownerUid || null, ownerAssignmentSource: 'manual', ownerAssignedBy: by, ownerAssignedAt: serverTimestamp(), ownerAssignmentEvidence: null });
  try {
    await updateDoc(doc(db, 'clients', client.id), mirror);
  } catch (e) {
    console.error('[clients] mirror update failed after Bsale update', e);
    throw new Error('Bsale quedó actualizado pero la copia local falló. Toque "Sincronizar Bsale" en el tablero para alinearla.');
  }
}

// Reclamar solo clientes sin dueño; las reglas impiden sobrescribir otra cartera.
export async function claimUnassignedClient(id: string, uid: string) {
  await runTransaction(db, async tx => {
    const ref = doc(db, 'clients', id); const snap = await tx.get(ref);
    if (!snap.exists() || snap.get('canonicalClientId')) throw new Error('La ficha no está disponible.');
    if (snap.get('ownerUid')) throw new Error('Este cliente ya tiene vendedor. Pida a administración que revise su asignación.');
    tx.update(ref, { ownerUid: uid, ownerAssignedBy: uid, ownerAssignedAt: serverTimestamp() });
  });
}
