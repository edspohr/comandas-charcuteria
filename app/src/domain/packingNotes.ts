import type { Order } from './types';

// Todo lo que el vendedor (o Ciro al aprobar) escribió sobre el pedido y que
// armado tiene que leer (22-12): va impreso en la comanda y destacado en la
// pantalla de armado y en la ficha. Las notas de cada producto y la nota de
// entrega se muestran en su propio lugar.
export function packingNotes(o: Pick<Order, 'approval' | 'changes'>): string[] {
  const edits = (o.changes ?? []).filter((c) => c.side === 'venta').map((c) => c.note);
  const all = [o.approval?.note, o.approval?.decisionNote, ...edits].map((t) => t?.trim()).filter((t): t is string => !!t);
  return [...new Set(all)];
}
