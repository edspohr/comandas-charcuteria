import { HttpsError } from 'firebase-functions/v2/https';
import type { Firestore } from 'firebase-admin/firestore';
import { qtyIn, type SupplyUnit } from '../production/model';

// Anular una recepción (17-12, pedido de producción): solo si ninguno de sus
// lotes se ha usado. Los lotes se borran; la recepción queda guardada con otro
// id (…__anulada_<hora>) para que el mismo documento se pueda volver a recibir,
// y la compra por recibir descuenta lo que esa recepción había sumado.
interface Row { supplyId: string; unit: SupplyUnit; kg: number; units: number }
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const TOLERANCE = 0.98; // igual que RECEIVED_TOLERANCE de la app

export function orderAfterCancel(order: { items: Array<{ supplyId: string; qty: number }>; received?: Record<string, number>; receptions?: string[]; status: string }, purchaseId: string, summary: Row[], againstGuide: boolean) {
  const received: Record<string, number> = { ...(order.received ?? {}) };
  if (!againstGuide) for (const r of summary) {
    const left = r3((received[r.supplyId] ?? 0) - qtyIn(r, r.unit));
    if (left > 0) received[r.supplyId] = left; else delete received[r.supplyId];
  }
  const receptions = (order.receptions ?? []).filter((id) => id !== purchaseId);
  let status = order.status;
  if (status === 'por_recibir' || status === 'parcial' || status === 'recibida') {
    const all = order.items.every((i) => (received[i.supplyId] ?? 0) >= i.qty * TOLERANCE);
    status = receptions.length === 0 ? 'por_recibir' : all ? 'recibida' : 'parcial';
  }
  return { received, receptions, status };
}

export async function cancelPurchase(db: Firestore, purchaseId: string, reason: string, user: { uid: string; name: string }) {
  const ref = db.doc(`purchases/${purchaseId}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', 'La recepción no existe o ya fue anulada.');
    const p = snap.data()!;
    const lots = await tx.get(db.collection('supplyLots').where('purchaseId', '==', purchaseId));
    const used = lots.docs.filter((d) => (d.get('consumedKg') ?? 0) > 0 || (d.get('consumedUnits') ?? 0) > 0);
    if (used.length) throw new HttpsError('failed-precondition', `No se puede anular: ya se usó ${[...new Set(used.map((d) => d.get('supplyName')))].join(', ')} en elaboraciones.`);
    const orderRef = p.orderId ? db.doc(`purchaseOrders/${p.orderId}`) : null;
    const order = orderRef ? await tx.get(orderRef) : null;
    const at = Date.now();
    if (orderRef && order?.exists) {
      const next = orderAfterCancel(order.data() as Parameters<typeof orderAfterCancel>[0], purchaseId, p.summary ?? [], p.againstGuide === true);
      tx.update(orderRef, { ...next, updatedAt: at });
    }
    const copy = db.doc(`purchases/${purchaseId}__anulada_${at}`);
    tx.create(copy, { ...p, id: copy.id, cancelled: { at, by: user.uid, byName: user.name, reason: reason.slice(0, 300), originalId: purchaseId, lots: lots.docs.map((d) => d.data()) } });
    tx.delete(ref);
    for (const d of lots.docs) tx.delete(d.ref);
    return { ok: true as const, id: copy.id };
  });
}
