import type { ClientRow } from './analytics';

export type Sort = 'ventas' | 'nombre' | 'reciente' | 'sin_pedir';
export const SORT_LABEL: Record<Sort, string> = { ventas: 'Más compran', nombre: 'Nombre A–Z', reciente: 'Pidieron hace poco', sin_pedir: 'Más días sin pedir' };
export const byName = (a: ClientRow, b: ClientRow) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
// Orden del listado (30-11): antes salía por ventas y el resto (la mayoría,
// sin ventas en 90 días) en el orden de la colección.
export function sortClientRows(rows: ClientRow[], sort: Sort): ClientRow[] {
  const cmp: Record<Sort, (a: ClientRow, b: ClientRow) => number> = {
    ventas: (a, b) => b.revenue - a.revenue || b.orders - a.orders || byName(a, b),
    nombre: byName,
    reciente: (a, b) => (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || byName(a, b),
    // Los que nunca pidieron al final: «sin pedir» es para recuperar clientes.
    sin_pedir: (a, b) => (a.daysSince == null ? 1 : 0) - (b.daysSince == null ? 1 : 0) || (b.daysSince ?? 0) - (a.daysSince ?? 0) || byName(a, b),
  };
  return [...rows].sort(cmp[sort]);
}
