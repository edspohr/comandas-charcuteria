import { type StockSource } from '@/domain/stockSource';
import { type PriceList, type ShippingCarrier } from '@/domain/types';
import { type DraftLine } from '@/data/orders';
import { defaultRequestedDate } from '@/domain/cutoff';
import { type ExceptionKind } from '@/domain/exceptions';
import { fold } from '@/lib/text';

// Borrador del pedido nuevo (se guarda en localStorage entre pasos).

export const normText = fold;

export interface Draft {
  stockSource?: StockSource;
  clientId: string | null;
  lines: DraftLine[];
  requestedDate: string;
  deliveryMode: 'retiro' | 'despacho';
  deliveryAddress: string;
  receivingHours: string;
  // Horario de entrega (obligatorio) y nombre de fantasía (opcional). Pueden
  // faltar en borradores guardados antes de la 1.0.
  deliveryFrom?: string;
  deliveryTo?: string;
  deliveryNote?: string;
  fantasyName?: string;
  // Condición especial (pide aprobación de super administración).
  exceptionOn?: boolean;
  exceptionKinds?: ExceptionKind[];
  exceptionNote?: string;
  // Oportunidad comercial a la que pertenece (muestras o venta).
  opportunityId?: string;
  // Lista de precios del pedido (sin valor = mayorista).
  priceList?: PriceList;
  // Despacho cobrado: quién despacha y cuánto (CLP con IVA; 0 = sin cobro).
  shippingCarrier?: ShippingCarrier;
  shippingAmount?: number;
  // Comuna del despacho (14-12): sugiere el valor desde /admin/comunas.
  shippingComuna?: string;
  // Último valor sugerido: si el vendedor no lo cambió, se actualiza solo.
  shippingSuggested?: number;
  // Se fija al primer envío; el reintento usa el mismo y no duplica.
  requestId?: string;
  step: number;
}

export function emptyDraft(cutoffHour: number): Draft {
  return {
    clientId: null,
    lines: [],
    requestedDate: defaultRequestedDate(cutoffHour),
    deliveryMode: 'despacho',
    deliveryAddress: '',
    receivingHours: '',
    step: 1,
  };
}
