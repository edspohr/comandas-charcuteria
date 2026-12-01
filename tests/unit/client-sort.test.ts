import { expect, it } from 'vitest';
import { sortClientRows } from '../../app/src/domain/clientSort';
import type { ClientRow } from '../../app/src/domain/analytics';

const row = (name: string, revenue = 0, lastDate: string | null = null, daysSince: number | null = null) => ({ id: name, name, revenue, orders: revenue ? 1 : 0, lastDate, daysSince } as ClientRow);
const rows = [row('Zapallo Bar'), row('ándar Café'), row('Bistró', 500, '2026-11-20', 10), row('Alameda', 900, '2026-11-01', 29)];
const names = (s: Parameters<typeof sortClientRows>[1]) => sortClientRows(rows, s).map((r) => r.name);

it('ordena clientes por ventas, nombre, recientes y días sin pedir (desempate alfabético)', () => {
  expect(names('ventas')).toEqual(['Alameda', 'Bistró', 'ándar Café', 'Zapallo Bar']);
  expect(names('nombre')).toEqual(['Alameda', 'ándar Café', 'Bistró', 'Zapallo Bar']);
  expect(names('reciente')).toEqual(['Bistró', 'Alameda', 'ándar Café', 'Zapallo Bar']);
  expect(names('sin_pedir')).toEqual(['Alameda', 'Bistró', 'ándar Café', 'Zapallo Bar']);
});
