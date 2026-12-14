import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import type { CarrierRates, ShippingRates } from '@/domain/comunas';

// settings/shippingRates: valores de despacho por comuna (domain/comunas.ts).
const REF = () => doc(db, 'settings', 'shippingRates');

export function useShippingRates(): { rates: ShippingRates | undefined; loading: boolean } {
  const [state, setState] = useState<{ rates: ShippingRates | undefined; loading: boolean }>({ rates: undefined, loading: true });
  useEffect(() => onSnapshot(REF(), (s) => setState({ rates: s.exists() ? (s.data() as ShippingRates) : { rates: {} }, loading: false }), () => setState({ rates: undefined, loading: false })), []);
  return state;
}

export async function saveShippingRates(rates: Record<string, CarrierRates>, extra: string[], by: string) {
  await setDoc(REF(), { rates, extra, updatedAt: Date.now(), updatedBy: by });
}
