import type { DraftOrderInput } from '@/data/orders';

// Envío de pedidos: tiempo máximo y huella del contenido (28-12).

export const SEND_TIMEOUT_MS = 30_000;
export const SLOW_SEND_MS = 10_000;

export class SendTimeout extends Error {
  code = 'send/timeout';
  constructor() { super('El envío está tardando más de lo normal y no sabemos si el pedido quedó grabado. Toque «Enviar» otra vez: si ya quedó, no se duplica.'); }
}

// Rechaza al cumplirse el plazo. No cancela lo que ya salió: por eso el
// reintento lleva el mismo requestId.
export function withTimeout<T>(p: Promise<T>, ms = SEND_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new SendTimeout()), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// Lo que el vendedor decidió, sin precios de catálogo (pueden refrescarse
// entre un intento y otro sin que el pedido sea distinto).
export function sendFingerprint(i: DraftOrderInput): string {
  const body = JSON.stringify([
    i.client.id, i.stockSource ?? 'fabrica', i.requestedDate, i.deliveryMode, i.deliveryAddress ?? '', i.receivingHours ?? '',
    i.deliveryWindow?.from ?? '', i.deliveryWindow?.to ?? '', i.deliveryWindow?.note ?? '', i.fantasyName ?? '', i.priceList ?? 'mayorista',
    i.exception ? [i.exception.kinds, i.exception.note] : null, i.opportunityId ?? '',
    i.shipping ? [i.shipping.carrier, i.shipping.amountCLP, i.shipping.comuna ?? ''] : null,
    i.lines.map((l) => [l.productId, l.formatId, l.qty, l.notes ?? '', !!l.sample, l.sampleGrams ?? 0, ...(l.trozoGrams ? [l.trozoGrams] : [])]),
  ]);
  let h = 0x811c9dc5;
  for (let n = 0; n < body.length; n++) h = Math.imul(h ^ body.charCodeAt(n), 0x01000193) >>> 0;
  return `${h.toString(16)}-${body.length}`;
}
