import { type StockSource } from '@/domain/stockSource';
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
