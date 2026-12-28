import { describe, expect, it } from 'vitest';
import { SendTimeout, sendFingerprint, withTimeout } from '../../app/src/domain/orderSend';

const base = { client: { id: 'c' }, lines: [{ productId: 'p', formatId: 'kg', qty: 2 }], requestedDate: '2026-12-29', deliveryMode: 'despacho', source: 'app' } as never as Parameters<typeof sendFingerprint>[0];

describe('envío de pedidos', () => {
  it('corta la espera y deja pasar resultados y errores propios', async () => {
    await expect(withTimeout(new Promise(() => undefined), 10)).rejects.toBeInstanceOf(SendTimeout);
    await expect(withTimeout(Promise.resolve(1), 10)).resolves.toBe(1);
    await expect(withTimeout(Promise.reject(new Error('x')), 10)).rejects.toThrow('x');
  });
  it('la huella ignora precios refrescados y detecta cambios del vendedor', () => {
    const line = base.lines[0];
    expect(sendFingerprint({ ...base, lines: [{ ...line, format: { priceCLP: 9 } as never }] })).toBe(sendFingerprint(base));
    expect(sendFingerprint({ ...base, lines: [{ ...line, qty: 3 }] })).not.toBe(sendFingerprint(base));
    expect(sendFingerprint({ ...base, deliveryWindow: { note: 'tarde' } })).not.toBe(sendFingerprint(base));
  });
});
