import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { resolveFormat } from '../shared/formatKind';
import { allocateIngredients, isSupplyUnit, type SupplyUnit, type Ingredient, type LotBalance, type ProducedLine, type ProductionBatch } from './model';

export const validId = (id: unknown): string => {
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,120}$/.test(id)) throw new HttpsError('invalid-argument', 'Identificador inválido.');
  return id;
};
// Con processId el nombre y el rendimiento esperado salen del catálogo
// (processes/*); sin él se acepta el nombre libre de las elaboraciones antiguas.
export async function startBatch(db: Firestore, id: string, process: string, inputs: Ingredient[], user: { uid: string; name: string }, note = '', processId?: string) {
  validId(id);
  if (processId !== undefined) validId(processId);
  if ((!processId && (!process.trim() || process.length > 120)) || !Array.isArray(inputs)) throw new HttpsError('invalid-argument', 'Indique el proceso y sus insumos.');
  const ref = db.doc(`productionBatches/${id}`);
  return db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) {
      const batch = previous.data() as ProductionBatch;
      if (batch.by !== user.uid) throw new HttpsError('permission-denied', 'El identificador ya está en uso.');
      return batch;
    }
    let name = process.trim(); let expectedYieldPct: number | null | undefined;
    if (processId) {
      const def = await tx.get(db.doc(`processes/${processId}`));
      if (!def.exists || def.get('active') !== true) throw new HttpsError('failed-precondition', 'El proceso no existe o está desactivado.');
      name = String(def.get('name')); expectedYieldPct = def.get('expectedYieldPct') ?? null;
    }
    if (!inputs.length || inputs.length > 40) throw new HttpsError('invalid-argument', 'Seleccione entre 1 y 40 insumos.');
    const units = new Map<string, SupplyUnit>();
    const lots: LotBalance[] = [];
    for (const input of inputs) {
      if (!input || typeof input !== 'object') throw new HttpsError('invalid-argument', 'Insumo inválido.');
      validId(input.supplyId);
      const supply = await tx.get(db.doc(`supplies/${input.supplyId}`));
      if (!supply.exists || supply.get('archived') === true || !isSupplyUnit(supply.get('unit'))) throw new HttpsError('invalid-argument', 'Insumo inexistente.');
      units.set(input.supplyId, supply.get('unit'));
      const snap = await tx.get(db.collection('supplyLots').where('supplyId', '==', input.supplyId));
      lots.push(...snap.docs.map(d => ({ ...d.data(), id: d.id } as LotBalance)));
    }
    let consumed;
    try { consumed = allocateIngredients(inputs, lots, units, new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(new Date())); }
    catch (e) { throw new HttpsError('failed-precondition', (e as Error).message); }
    const batch: ProductionBatch = { id, process: name, ...(processId ? { processId, expectedYieldPct: expectedYieldPct ?? null } : {}), status: 'en_proceso', at: Date.now(), by: user.uid, byName: user.name, note: note.slice(0, 500), inputs: consumed, inputKg: consumed.filter(c => c.unit === 'kg').reduce((s, c) => s + c.qty, 0), knownCostCLP: consumed.reduce((s, c) => s + (c.costCLP ?? 0), 0), costComplete: consumed.every(c => c.costCLP !== null) };
    for (const c of consumed) {
      const lot = lots.find(l => l.id === c.lotId)!;
      tx.update(db.doc(`supplyLots/${c.lotId}`), c.unit === 'kg' ? { consumedKg: (lot.consumedKg ?? 0) + c.qty } : { consumedUnits: (lot.consumedUnits ?? 0) + c.qty });
      tx.set(db.doc(`supplyMovements/${id}_${c.lotId}`), { ...c, batchId: id, by: user.uid, at: batch.at, type: 'consumo' });
    }
    tx.create(ref, batch);
    return batch;
  });
}
export async function cancelBatch(db: Firestore, id: string, uid: string) {
  const ref = db.doc(`productionBatches/${validId(id)}`);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Elaboración inexistente.');
    const b = snap.data() as ProductionBatch;
    if (b.status === 'anulada') return;
    if (b.status !== 'en_proceso') throw new HttpsError('failed-precondition', 'La elaboración ya terminó.');
    const lots = await Promise.all(b.inputs.map(c => tx.get(db.doc(`supplyLots/${c.lotId}`))));
    const at = Date.now();
    b.inputs.forEach((c, i) => {
      const field = c.unit === 'kg' ? 'consumedKg' : 'consumedUnits';
      const value = (lots[i].get(field) ?? 0) - c.qty;
      if (value < -0.001) throw new HttpsError('failed-precondition', 'El saldo del lote requiere revisión.');
      tx.update(lots[i].ref, { [field]: Math.max(0, value) });
      tx.create(db.doc(`supplyMovements/${id}_${c.lotId}_devolucion`), { ...c, batchId: id, by: uid, at, type: 'devolucion' });
    });
    tx.update(ref, { status: 'anulada', cancelledAt: at, cancelledBy: uid });
  });
}
type RawLine = { productId: string; formatId: string; qty: number };
// Valida productos y formatos vigentes y arma las líneas con nombre y unidad
// del catálogo (no del navegador). outputKg solo existe en elaboraciones.
async function readLines(tx: FirebaseFirestore.Transaction, db: Firestore, raw: unknown) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 40) throw new HttpsError('invalid-argument', 'Registre entre 1 y 40 productos.');
  const out: Array<{ productId: string; formatId: string; qty: number; productName: string; formatLabel: string; unit: 'g' | 'kg' | 'unidad' }> = [];
  const seen = new Set<string>();
  for (const l of raw as RawLine[]) {
    validId(l?.productId); validId(l?.formatId);
    const key = `${l.productId}__${l.formatId}`;
    if (seen.has(key) || !Number.isFinite(l.qty) || l.qty <= 0 || l.qty > 1e6) throw new HttpsError('invalid-argument', 'Revise las cantidades, sin repetir formatos.');
    seen.add(key);
    const p = await tx.get(db.doc(`products/${l.productId}`));
    const formats: Array<{ formatId: string; label: string; unit: 'g' | 'kg' | 'unidad' }> = p.get('formats') ?? [];
    const f = resolveFormat(formats, l.formatId);
    if (!p.exists || !p.get('active') || p.get('discontinued') || !f) throw new HttpsError('invalid-argument', 'Producto o formato no vigente.');
    if (f.unit === 'unidad' && !Number.isInteger(l.qty)) throw new HttpsError('invalid-argument', 'Las unidades deben ser enteras.');
    out.push({ productId: l.productId, formatId: l.formatId, qty: l.qty, productName: p.get('name'), formatLabel: f.label, unit: f.unit });
  }
  return out;
}

// Carga directa de producto terminado, sin consumo de insumos (planilla, foto
// o a mano). Antes la escribía el navegador; desde el 02-12 la escribe el
// servidor en una transacción: el reintento con el mismo id no duplica, y el
// envío a Bsale va aparte con un único intento (sendProductionEntry).
export async function loadDirect(db: Firestore, id: string, raw: unknown, source: unknown, note: unknown, user: { uid: string; name: string }) {
  const entryId = `direct_${validId(id)}`;
  const src = source === 'foto' || source === 'texto' ? source : 'manual';
  const ref = db.doc(`productionLog/${entryId}`);
  return db.runTransaction(async tx => {
    const prev = await tx.get(ref);
    if (prev.exists) {
      if (prev.get('by') !== user.uid) throw new HttpsError('permission-denied', 'El identificador ya está en uso.');
      return prev.data() as Record<string, unknown>;
    }
    const lines = await readLines(tx, db, raw);
    const entry = { id: entryId, at: Date.now(), by: user.uid, byName: user.name, lines, source: src, direct: true, bsaleStatus: 'por_cargar', ...(typeof note === 'string' && note.trim() ? { note: note.trim().slice(0, 200) } : {}) };
    tx.create(ref, entry);
    return entry as Record<string, unknown>;
  });
}

export async function closeBatch(db: Firestore, id: string, raw: Array<{ productId: string; formatId: string; qty: number; outputKg: number }>, user: { uid: string; name: string }) {
  const ref = db.doc(`productionBatches/${validId(id)}`);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'Elaboración inexistente.');
    const b = snap.data() as ProductionBatch;
    if (b.status === 'terminada') return b.productionEntryId!;
    if (b.status !== 'en_proceso') throw new HttpsError('failed-precondition', 'La elaboración está anulada.');
    if (!Array.isArray(raw) || !raw.length || raw.length > 40) throw new HttpsError('invalid-argument', 'Registre entre 1 y 40 productos obtenidos.');
    const outputs: ProducedLine[] = [];
    const seen = new Set<string>();
    for (const l of raw) {
      validId(l.productId); validId(l.formatId);
      const key = `${l.productId}__${l.formatId}`;
      if (seen.has(key) || !Number.isFinite(l.qty) || !Number.isFinite(l.outputKg) || l.qty <= 0 || l.outputKg <= 0 || l.qty > 1e6 || l.outputKg > 1e6) throw new HttpsError('invalid-argument', 'Revise cantidades y kilos obtenidos, sin repetir formatos.');
      seen.add(key);
      const p = await tx.get(db.doc(`products/${l.productId}`));
      const formats: Array<{ formatId: string; label: string; unit: 'g' | 'kg' | 'unidad' }> = p.get('formats') ?? [];
      // Incluye el granel derivado, que no se guarda en el producto (shared/formatKind.ts).
      const f = resolveFormat(formats, l.formatId);
      if (!p.exists || !p.get('active') || p.get('discontinued') || !f) throw new HttpsError('invalid-argument', 'Producto o formato no vigente.');
      if ((f.unit === 'unidad' && !Number.isInteger(l.qty)) || (f.unit === 'kg' && Math.abs(l.qty - l.outputKg) > 0.001) || (f.unit === 'g' && Math.abs(l.qty / 1000 - l.outputKg) > 0.001)) throw new HttpsError('invalid-argument', 'La cantidad y los kilos producidos no coinciden.');
      outputs.push({ productId: l.productId, formatId: l.formatId, qty: l.qty, outputKg: l.outputKg, productName: p.get('name'), formatLabel: f.label, unit: f.unit });
    }
    const at = Date.now();
    const entryId = `batch_${id}`;
    const outputKg = outputs.reduce((s, l) => s + l.outputKg, 0);
    tx.create(db.doc(`productionLog/${entryId}`), { id: entryId, at, by: user.uid, byName: user.name, lines: outputs, source: 'manual', note: b.process, batchId: id, bsaleStatus: 'por_cargar' });
    tx.update(ref, { status: 'terminada', outputs, outputKg, closedAt: at, closedBy: user.uid, productionEntryId: entryId });
    return entryId;
  });
}

// Envía a Bsale una carga de la bitácora (de una elaboración terminada o una
// carga directa hecha en el servidor). Un solo intento: un resultado incierto
// queda «revisar» y se concilia a mano, nunca se reenvía solo.
export async function sendProductionEntry(db: Firestore, entryId: string, uid: string, send: (entry: Record<string, any>) => Promise<{ logId: string }>, sync: () => Promise<unknown>) {
  const ref = db.doc(`productionLog/${validId(entryId)}`);
  const entry = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || (!snap.get('batchId') && snap.get('direct') !== true)) throw new HttpsError('not-found', 'Carga de producción no encontrada.');
    if (snap.get('batchId')) {
      const batch = await tx.get(db.doc(`productionBatches/${validId(snap.get('batchId'))}`));
      if (!batch.exists || batch.get('status') !== 'terminada' || batch.get('productionEntryId') !== entryId) throw new HttpsError('failed-precondition', 'La carga no corresponde a una elaboración terminada.');
    }
    if (snap.get('bsaleStatus') !== 'por_cargar' || snap.get('bsaleAttemptAt')) return null;
    tx.update(ref, { bsaleStatus: 'enviando', bsaleAttemptAt: Date.now(), bsaleAttemptBy: uid });
    return snap.data()!;
  });
  if (!entry) return { status: 'consultar', message: 'Esta carga ya fue enviada o tiene un envío en revisión. No se volvió a cargar.' };
  try {
    const result = await send(entry);
    await ref.update({ bsaleStatus: 'ok', bsaleLogId: result.logId });
  } catch (e) {
    await ref.update({ bsaleStatus: 'revisar', bsaleError: (e as Error).message });
    return { status: 'revisar', message: 'La producción quedó guardada. Revise Bsale antes de cargarla manualmente: el envío no se repetirá automáticamente.' };
  }
  try { await sync(); }
  catch { return { status: 'ok', message: 'Producción recibida en Bsale. Falta actualizar el stock con Sincronizar.' }; }
  return { status: 'ok', message: 'Producción recibida en Bsale y stock actualizado.' };
}

// Nombre anterior, usado por las pruebas existentes.
export const sendBatchProduction = sendProductionEntry;
