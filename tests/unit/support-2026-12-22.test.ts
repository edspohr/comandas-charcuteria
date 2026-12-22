import { describe, expect, it } from 'vitest';
import { editDetails } from '../../app/src/domain/orderEdit';
import { extractClientHints } from '../../app/src/domain/parse/client';
import { describeFirestoreError, NO_CONNECTION } from '../../app/src/lib/errors';
import { rutProblem } from '../../app/src/lib/rut';

const line = { productId: 'p', formatId: 'kg', productName: 'Coppa', formatLabel: 'kg', unit: 'kg' as const, qty: 2, reservedQty: 2, pendingProductionQty: 0, notes: 'fino' };
const order = { lines: [line], requestedDate: '2026-12-22', deliveryWindow: { from: '09:00', to: '13:00' } };

describe('modificar fecha, horario y notas', () => {
  it('sin cambios no avisa', () => expect(editDetails(order, [line], { requestedDate: '2026-12-22', window: { from: '09:00', to: '13:00' } })).toEqual([]));
  it('mover solo la fecha no anuncia un cambio de horario', () => {
    const old = { ...order, deliveryWindow: undefined, receivingHours: 'L-V 10:00-15:00' };
    expect(editDetails(old, [line], { requestedDate: '2026-12-23', window: { from: '10:00', to: '15:00' } })).toHaveLength(1);
  });
  it('describe cada cambio', () => {
    const d = editDetails(order, [{ ...line, notes: 'grueso' }], { requestedDate: '2026-12-23', window: { from: '10:00', to: '13:00' } });
    expect(d).toHaveLength(3);
    expect(d[0]).toContain('→'); expect(d[1]).toContain('10:00–13:00'); expect(d[2]).toBe('Coppa: «grueso»');
  });
});
describe('RUT inválido explicado', () => {
  it('dice qué dígito corresponde', () => { expect(rutProblem('77.918.403-4')).toContain('terminar en K'); expect(rutProblem('77.918.403-K')).toBeNull(); expect(rutProblem('')).toBeNull(); });
  it('el mensaje pegado conserva el RUT malo para avisar', () => expect(extractClientHints('Rut 77.918.403-4')).toMatchObject({ rutInvalid: '77.918.403-4' }));
});
describe('errores del servidor', () => {
  const err = (code: string, m: string) => Object.assign(new Error(m), { code });
  it('«internal» se muestra como problema de conexión', () => expect(describeFirestoreError(err('functions/internal', 'internal'))).toBe(NO_CONNECTION));
  it('los mensajes en español pasan', () => expect(describeFirestoreError(err('functions/failed-precondition', 'PIN incorrecto.'))).toBe('PIN incorrecto.'));
});
