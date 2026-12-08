import { formatCLP, orderGrandTotal } from '@/lib/pricing';
import { SHIPPING_CARRIER_TEXT, type Order } from '@/domain/types';

// Pie de las líneas de un pedido: despacho cobrado (si hay) y total a facturar.
export default function OrderTotal({ order, label = 'Total' }: { order: Pick<Order, 'totalCLP' | 'shipping' | 'priceList'>; label?: string }) {
  const total = orderGrandTotal(order);
  if (total <= 0 && !order.shipping) return null;
  return (
    <div className="p-4 border-t border-charcoal-100 space-y-1.5">
      {order.priceList === 'detalle' && <p className="text-xs text-brass-700 font-semibold uppercase tracking-display">Precio detalle</p>}
      {order.shipping && (
        <div className="flex items-center justify-between text-sm text-charcoal-700">
          <span>Despacho · {SHIPPING_CARRIER_TEXT[order.shipping.carrier]}</span>
          <span>{formatCLP(order.shipping.amountCLP)}</span>
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <span className="text-lg font-semibold text-charcoal-900 tracking-display">{formatCLP(total)}</span>
      </div>
    </div>
  );
}
