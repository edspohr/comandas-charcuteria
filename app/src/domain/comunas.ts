import { fold } from '../lib/text';
import type { ShippingCarrier } from './types';

// Valores de despacho por comuna (14-12): administración los asigna en
// /admin/comunas y el pedido los sugiere al elegir quién despacha. El
// vendedor siempre puede cambiar el valor (el monto sigue siendo libre).

export const COMUNAS_RM: string[] = [
  'Santiago', 'Cerrillos', 'Cerro Navia', 'Conchalí', 'El Bosque', 'Estación Central', 'Huechuraba', 'Independencia',
  'La Cisterna', 'La Florida', 'La Granja', 'La Pintana', 'La Reina', 'Las Condes', 'Lo Barnechea', 'Lo Espejo',
  'Lo Prado', 'Macul', 'Maipú', 'Ñuñoa', 'Pedro Aguirre Cerda', 'Peñalolén', 'Providencia', 'Pudahuel', 'Quilicura',
  'Quinta Normal', 'Recoleta', 'Renca', 'San Joaquín', 'San Miguel', 'San Ramón', 'Vitacura',
  'Puente Alto', 'Pirque', 'San José de Maipo', 'Colina', 'Lampa', 'Tiltil', 'San Bernardo', 'Buin', 'Calera de Tango',
  'Paine', 'Melipilla', 'Alhué', 'Curacaví', 'María Pinto', 'San Pedro', 'Talagante', 'El Monte', 'Isla de Maipo',
  'Padre Hurtado', 'Peñaflor',
];

export type CarrierRates = Partial<Record<ShippingCarrier, number>>;
export interface ShippingRates { rates: Record<string, CarrierRates>; extra?: string[]; updatedAt?: number; updatedBy?: string }

export const allComunas = (r?: Pick<ShippingRates, 'extra'>) =>
  [...new Set([...COMUNAS_RM, ...(r?.extra ?? [])])].sort((a, b) => a.localeCompare(b, 'es'));

const words = (s: string) => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;

// Comuna mencionada en la dirección («Antonio Bellet 193, Providencia,
// Santiago» → Providencia). «Santiago» suele ser la ciudad: solo gana si no
// aparece otra comuna. Entre varias, la más larga («San José de Maipo»).
export function comunaFromAddress(address: string | undefined, comunas: string[] = COMUNAS_RM): string | undefined {
  if (!address) return undefined;
  const hay = words(address);
  const hits = comunas.filter((c) => hay.includes(words(c)));
  const specific = hits.filter((c) => c !== 'Santiago').sort((a, b) => b.length - a.length);
  return specific[0] ?? hits[0];
}

export function rateFor(r: ShippingRates | undefined, comuna: string | undefined, carrier: ShippingCarrier | undefined): number | undefined {
  if (!r || !comuna || !carrier) return undefined;
  const key = Object.keys(r.rates).find((k) => fold(k) === fold(comuna));
  return key ? r.rates[key]?.[carrier] : undefined;
}

// Comunas agrupadas por valor (para asignar el mismo precio de una vez).
export function groupsByValue(r: ShippingRates | undefined, carrier: ShippingCarrier, comunas: string[]): Array<{ value: number | null; comunas: string[] }> {
  const m = new Map<number | null, string[]>();
  for (const c of comunas) { const v = r?.rates[c]?.[carrier] ?? null; m.set(v, [...(m.get(v) ?? []), c]); }
  return [...m.entries()].map(([value, list]) => ({ value, comunas: list })).sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity));
}

// Asigna (o quita, con null) el valor de un despacho a varias comunas.
export function assignRate(r: ShippingRates | undefined, carrier: ShippingCarrier, comunas: string[], value: number | null): Record<string, CarrierRates> {
  const rates: Record<string, CarrierRates> = Object.fromEntries(Object.entries(r?.rates ?? {}).map(([k, v]) => [k, { ...v }]));
  for (const c of comunas) {
    const next = { ...(rates[c] ?? {}) };
    if (value == null) delete next[carrier]; else next[carrier] = Math.max(0, Math.round(value));
    if (Object.keys(next).length) rates[c] = next; else delete rates[c];
  }
  return rates;
}
