import { useSyncExternalStore } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { describeFirestoreError } from '@/lib/errors';
import type { Order } from '@/domain/types';

// Una sola suscripción por sesión a toda la colección de pedidos (01-12-2026).
// Tablero, Clientes y Usuarios abrían cada uno la suya y la volvían a
// descargar entera cada vez que se entraba a la pantalla; con el historial
// creciendo eso es tiempo de carga en el teléfono y lecturas de Firestore.
// Mismo patrón que useClients (data/clients.ts): queda abierta hasta cerrar
// sesión, así volver al Tablero es instantáneo y solo llegan los cambios.
// Las pantallas que necesitan un subconjunto (despacho, producción, ficha
// de cliente) siguen con su consulta filtrada.

export interface AllOrdersState { orders: Order[]; loading: boolean; error: string | null }
const INITIAL: AllOrdersState = { orders: [], loading: true, error: null };
let state: AllOrdersState = INITIAL;
const listeners = new Set<() => void>();
let unsub: (() => void) | null = null;
const emit = () => listeners.forEach((l) => l());

function start() {
  if (unsub) return;
  unsub = onSnapshot(
    collection(db, 'orders'),
    (snap) => {
      const list: Order[] = [];
      snap.forEach((d) => { const o = d.data() as Order; if (!o.deleted) list.push(o); });
      state = { orders: list, loading: false, error: null };
      emit();
    },
    (err) => {
      state = { ...state, loading: false, error: describeFirestoreError(err) };
      // Permite reintentar al volver a montar (p. ej. tras recuperar la señal).
      unsub = null;
      emit();
    },
  );
}

export function resetAllOrdersStore() { unsub?.(); unsub = null; state = INITIAL; emit(); }

// Pedidos no eliminados (incluye anulados: cada pantalla filtra lo suyo).
export function useAllOrders(): AllOrdersState {
  return useSyncExternalStore((l) => { start(); listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
}
