import { batchCall } from './productionBatches';
import { useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { auth, db } from './firebase';
import { PinCancelled } from './pin';
import { callableMessage } from './userAdmin';
import { isRealBsale } from '@/integrations/bsale/client';
import { registerProduction } from './bsaleOps';

// Bitácora de producción (productionLog/{id}). Desde el 02-12 la escribe
// siempre el servidor: las elaboraciones al cerrarse y la carga directa
// (planilla, foto o a mano) con productionLoadDirect, en una transacción.
// El envío a Bsale va aparte (productionSendToBsale), con un único intento.

export interface ProductionLine { productId: string; formatId: string; productName: string; formatLabel: string; unit: 'g' | 'kg' | 'unidad'; qty: number }

// ok = recepción hecha en Bsale · simulado = Bsale en simulacro (bitácora) ·
// por_cargar = escrituras apagadas, la oficina la carga en Bsale ·
// cargado_manual = la oficina marcó que ya la cargó.
export type ProductionBsaleStatus = 'ok' | 'simulado' | 'por_cargar' | 'cargado_manual' | 'enviando' | 'revisar';

export interface ProductionEntry {
  batchId?: string; direct?: boolean;
  id: string; at: number; by: string; byName: string;
  lines: ProductionLine[]; note?: string; source: 'foto' | 'texto' | 'manual';
  bsaleStatus: ProductionBsaleStatus; bsaleMarkedBy?: string; bsaleMarkedAt?: number;
  // Bsale rechazó la recepción (p. ej. producto sin cruce): queda por revisar.
  bsaleError?: string;
}

export interface LoadResult { text: string; warn: boolean }

// Carga directa: PIN → bitácora en el servidor → envío a Bsale. opId lo genera
// el formulario y se conserva mientras esté abierto: si la conexión se corta y
// se vuelve a confirmar, no se registra dos veces.
export async function loadProduction(opId: string, lines: ProductionLine[], source: ProductionEntry['source'], note?: string): Promise<LoadResult> {
  const valid = lines.filter((l) => l.productId && l.formatId && l.qty > 0);
  if (valid.length === 0) throw new Error('No hay cantidades para cargar.');
  const n = valid.length;
  const { entryId } = await batchCall<{ entryId: string }>('productionLoadDirect', `Cargar producción: ${n} línea${n === 1 ? '' : 's'}`,
    { id: opId, source, note, lines: valid.map((l) => ({ productId: l.productId, formatId: l.formatId, qty: l.qty })) });
  const what = `Producción cargada: ${n} línea${n === 1 ? '' : 's'}`;
  // Demo/staging con Bsale simulado: el stock simulado se mueve en la app.
  if (!isRealBsale) {
    await registerProduction(valid.map((l) => ({ productId: l.productId, formatId: l.formatId, qty: l.qty })), auth.currentUser?.uid ?? '', note);
    return { text: `${what} (Bsale simulado).`, warn: false };
  }
  try {
    const r = await batchCall<{ status: string; message: string }>('productionSendToBsale', 'Cargar producción en Bsale', { entryId });
    return { text: `${what}. ${r.message}`, warn: r.status === 'revisar' || r.status === 'consultar' };
  } catch (e) {
    if (e instanceof PinCancelled) return { text: `${what} en Comandas. No se envió a Bsale: queda en Pendiente en Bsale.`, warn: true };
    return { text: `${what} en Comandas. El envío a Bsale no se confirmó (${callableMessage(e)}); revise Pendiente en Bsale.`, warn: true };
  }
}

export async function markLoadedInBsale(id: string) {
  await batchCall('productionMarkManual', 'Confirmar carga manual en Bsale', { entryId: id });
}

export function useProductionLog(sinceMs: number): { entries: ProductionEntry[]; loading: boolean } {
  const [state, setState] = useState<{ entries: ProductionEntry[]; loading: boolean }>({ entries: [], loading: true });
  useEffect(() => onSnapshot(
    query(collection(db, 'productionLog'), where('at', '>=', sinceMs), orderBy('at', 'desc')),
    (s) => setState({ entries: s.docs.map((d) => d.data() as ProductionEntry), loading: false }),
    () => setState({ entries: [], loading: false }),
  ), [sinceMs]);
  return state;
}
