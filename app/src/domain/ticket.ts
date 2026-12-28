import type { Order } from './types';
import { sampleLabel } from './samples';
import { windowTimes } from './delivery';
import { packingNotes } from './packingNotes';
import { kgLabel, lineQty } from './trozos';

// Comanda impresa para pegar en el paquete (visita del 05-11, Fase 3): una
// por pedido, en texto de ancho fijo para una térmica de 80 mm (48
// caracteres) o 58 mm (32). La misma estructura sirve para ESC/POS (RawBT) y
// para imprimir desde el navegador.

export type TicketRow =
  | { kind: 'title'; text: string }          // grande y centrado
  | { kind: 'big'; text: string }            // doble alto, negrita
  | { kind: 'text'; text: string; bold?: boolean; center?: boolean }
  | { kind: 'rule' }
  // Productos y notas al mismo tamaño que el cliente (Eduannis, 09-12 y
  // 14-12): doble ancho y alto, envueltos a la mitad de caracteres.
  | { kind: 'item'; qty: string; text: string; note?: string }
  | { kind: 'note'; text: string };

const WEEKDAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  return `${WEEKDAY[dt.getUTCDay()]} ${String(d).padStart(2, '0')}-${String(m).padStart(2, '0')}`;
}

export function ticketFor(o: Order, names: { seller: string; packer?: string }, now = new Date()): TicketRow[] {
  const client = o.clientSnapshot.fantasyName ?? o.clientSnapshot.name;
  const hours = windowTimes(o.deliveryWindow);
  const mode = o.deliveryMode === 'retiro' ? 'RETIRO EN TIENDA' : o.shipping ? `DESPACHO ${o.shipping.carrier === 'logiflex' ? 'LOGIFLEX' : 'INTERNO'}` : 'DESPACHO';
  const rows: TicketRow[] = [
    { kind: 'text', text: 'LA CHARCUTERIA ARTESANAL', center: true },
    // Lo primero que busca armado (Eduannis, 07-12): número y cliente, grandes.
    { kind: 'title', text: `PEDIDO ${o.id.replace(/^PED-\d{4}-/, '#')}` },
    { kind: 'big', text: client },
  ];
  if (o.clientSnapshot.fantasyName && o.clientSnapshot.fantasyName !== o.clientSnapshot.name) rows.push({ kind: 'text', text: o.clientSnapshot.name });
  rows.push({ kind: 'rule' });
  // Entrega destacada (Eduannis, 11-12): día y horario al tamaño del cliente.
  rows.push({ kind: 'big', text: [dayLabel(o.requestedDate), hours].filter(Boolean).join(' ') });
  // Retiro en grande (22-12): se confundía con un despacho.
  const origin = `Origen: ${o.stockSource === 'tienda' ? 'TIENDA' : 'FABRICA'}`;
  if (o.deliveryMode === 'retiro') rows.push({ kind: 'big', text: mode }, { kind: 'text', text: origin, bold: true });
  else rows.push({ kind: 'text', text: `${mode} · ${origin}`, bold: true });
  if (o.deliveryMode !== 'retiro' && o.deliveryAddress) rows.push({ kind: 'text', text: o.deliveryAddress, bold: true });
  const deliveryNote = o.deliveryWindow?.note || (!hours ? o.receivingHours : '') || '';
  if (deliveryNote) rows.push({ kind: 'note', text: deliveryNote });
  rows.push({ kind: 'text', text: `Vendedor: ${names.seller}${names.packer ? ` · Arma: ${names.packer}` : ''}` });
  if (o.changeNotice) rows.push({ kind: 'text', text: '*** PEDIDO MODIFICADO ***', bold: true, center: true });
  // Indicaciones del pedido (condición especial, aprobación, motivo del cambio).
  const notes = packingNotes(o);
  if (notes.length) {
    rows.push({ kind: 'rule' }, { kind: 'text', text: 'INDICACIONES DEL PEDIDO', bold: true, center: true });
    for (const n of notes) rows.push({ kind: 'note', text: n });
  }
  rows.push({ kind: 'rule' });
  for (const l of o.lines) {
    if (l.shortReason) continue;
    const q = l.sample ? sampleLabel(l) : lineQty(l, l.qty);
    rows.push({ kind: 'item', qty: q, text: `${l.sample ? 'MUESTRA ' : ''}${l.productName} · ${l.formatLabel}${l.trozoGrams ? ` (total ${kgLabel(l.qty)})` : ''}`, ...(l.notes ? { note: l.notes } : {}) });
  }
  rows.push({ kind: 'rule' });
  rows.push({ kind: 'text', text: `${o.lines.filter((l) => !l.shortReason).length} producto(s) · impreso ${now.toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23', timeZone: 'America/Santiago' })}`, center: true });
  return rows;
}

// Texto plano con ancho fijo (lo usan ESC/POS y la vista previa).
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (!line) line = word;
      else if (line.length + 1 + word.length <= width) line += ' ' + word;
      else { out.push(line); line = word; }
      while (line.length > width) { out.push(line.slice(0, width)); line = line.slice(width); }
    }
    out.push(line);
  }
  return out;
}

// Versión a doble tamaño (la mitad de caracteres por línea): "[ ] 2 u" y el
// producto debajo con sangría corta, para que el nombre no quede en una
// columna angosta.
export function bigItemLines(qty: string, text: string, width: number): string[] {
  return [`[ ] ${qty}`, ...wrap(text, Math.max(8, width - 2)).map((l) => `  ${l}`)];
}
export function bigNoteLines(note: string, width: number, indent = 0): string[] {
  return wrap(`> ${note}`, Math.max(8, width - indent)).map((l) => ' '.repeat(indent) + l);
}

// Vista en texto plano (vista previa y navegador). Título y cliente en
// mayúsculas para que se distingan sin formato.
export function ticketText(rows: TicketRow[], width: number): string[] {
  const out: string[] = [];
  const center = (t: string) => ' '.repeat(Math.max(0, Math.floor((width - t.length) / 2))) + t;
  for (const r of rows) {
    if (r.kind === 'rule') out.push('-'.repeat(width));
    else if (r.kind === 'title') wrap(r.text, width).forEach((t) => out.push(center(t)));
    else if (r.kind === 'big') wrap(r.text.toUpperCase(), Math.floor(width / 2)).forEach((t) => out.push(t));
    else if (r.kind === 'text') wrap(r.text, width).forEach((t) => out.push(r.center ? center(t) : t));
    else if (r.kind === 'note') out.push(...bigNoteLines(r.text, Math.floor(width / 2)));
    else { out.push(...bigItemLines(r.qty, r.text, Math.floor(width / 2))); if (r.note) out.push(...bigNoteLines(r.note, Math.floor(width / 2), 2)); }
  }
  return out;
}
