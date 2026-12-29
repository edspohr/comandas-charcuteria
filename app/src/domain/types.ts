import type { DeliveryWindow } from './delivery';
import type { Approval } from './exceptions';
// Un perfil por usuario. Ver domain/permissions.ts para lo que puede cada uno.
export type Role =
  | 'vendedor' | 'tienda' | 'despacho' | 'reparto' | 'produccion' | 'admin' | 'superAdmin' | 'consultor';

export type Unit = 'g' | 'kg' | 'unidad';

export type DeliveryMode = 'retiro' | 'despacho';

export type OrderStatus =
  | 'recibido'
  | 'confirmado'
  | 'confirmado_parcial'
  | 'en_armado'
  | 'armado'
  | 'facturado'
  | 'despachado'
  | 'entregado'
  | 'anulado';

export type StockMovementType =
  | 'reserva'
  | 'liberacion'
  | 'consumo'
  | 'produccion'
  | 'ajuste'
  | 'traslado_tienda'
  | 'sync_bsale'      // onHand overwritten with the quantity Bsale reports
  | 'venta_bsale';    // reservation released because a Bsale document was linked

export interface ProductFormat {
  formatId: string;
  label: string;
  unit: Unit;
  grams?: number;
  // Pricing (CLP con IVA). Two possible shapes depending on the format:
  //   - Fixed-weight sachets / units → `priceCLP` per unit (qty × priceCLP).
  //   - Weight-based formats (granel-kg, pieza) → `pricePerKgCLP` × weight.
  // For `pieza` formats we also carry `avgWeightKg` so the UI can preview a
  // valorization at order time before the packer weighs the piece.
  priceCLP?: number;
  pricePerKgCLP?: number;
  // Precio detalle (lista "Precios tienda" de Bsale), misma forma que arriba.
  retailPriceCLP?: number;
  retailPricePerKgCLP?: number;
  avgWeightKg?: number;
  // Granel agregado por la app (domain/bulkFormats.ts): no tiene variante
  // Bsale propia hasta que administración la cree y la cruce; el precio por
  // kg es referencial.
  derived?: boolean;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  active: boolean;
  discontinued: boolean;
  formats: ProductFormat[];
  aliases?: string[];
  // false = existe en Bsale pero no se ofrece al tomar pedidos (materia
  // prima, insumos, ítems de la tienda web). Sigue sincronizando stock.
  sellable?: boolean;
}

export const isSellable = (p: Pick<Product, 'active' | 'discontinued' | 'sellable'>) => p.active && !p.discontinued && p.sellable !== false;

// Stock is a *mirror* of Bsale, not a source of truth. `onHand` is the last
// quantity Bsale reported for the variant (see syncStockFromBsale); the app
// never subtracts a sale from it: the server reads the post-invoice Bsale balance. `reserved` is app-only: Bsale has no
// notion of reservations, so open orders hold their quantity here and
// available = onHand − reserved.
export interface StockDoc {
  productId: string;
  formatId: string;
  onHand: number;
  reserved: number;
  bsaleVariantId?: string;
  // Bsale real: todas las variantes que respaldan este formato y el stock de
  // la sucursal tienda, con reservas independientes por origen.
  bsaleVariantIds?: string[];
  storeOnHand?: number;
  storeReserved?: number;
  // Pieza que Bsale lleva en kilos: peso promedio. Con esto, onHand y reserved
  // van en kg (domain/pieceStock.ts).
  kgPerUnit?: number;
  syncedAt?: number;
}

export function stockDocId(productId: string, formatId: string): string {
  return `${productId}__${formatId}`;
}

export function available(stock: Pick<StockDoc, 'onHand' | 'reserved'>): number {
  return stock.onHand - stock.reserved;
}

export interface Client {
  id: string;
  canonicalClientId?: string;
  name: string;
  fantasyName?: string;
  // Corregido en Comandas con las escrituras a Bsale apagadas (14-12, Nova
  // SPA tenía un precio como nombre de fantasía): la sincronización no lo pisa.
  fantasyNameLocal?: boolean;
  contactName?: string;
  rut?: string;
  giro?: string;
  address?: string;
  contactPhone?: string;
  email?: string;
  deliveryMode: DeliveryMode;
  receivingHours?: string;
  // Horario habitual de recepción (prellena el pedido).
  deliveryWindow?: DeliveryWindow;
  notes?: string;
  isInternalShop?: boolean;
  invoicingComplete: boolean;
  // Alta rápida desde el wizard / parser. Queda pendiente de revisión por
  // administración hasta completar los datos de facturación.
  source?: 'seed' | 'app' | 'bsale';
  createdBy?: string;
  createdAt?: number;
  needsReview?: boolean;
  // Vendedor responsable de la cuenta (cartera). Drives the sales-force
  // supervision block in the dashboard.
  ownerUid?: string;
  ownerAssignmentSource?: 'bsale' | 'manual';
  // Bsale is the master for client data: this doc is a mirror refreshed by
  // syncFromBsale. App-only fields (ownerUid, deliveryMode, receivingHours,
  // notes, isInternalShop) survive the sync.
  bsaleClientId?: string;
  bsaleSyncedAt?: number;
  // Future CRM link (HubSpot Company). The app only caches a copy.
  hubspotCompanyId?: string;
}

export interface OrderLine {
  productId: string;
  productName: string;
  formatId: string;
  formatLabel: string;
  unit: Unit;
  qty: number;
  notes?: string;
  reservedQty: number;
  // Kilos tomados del stock cuando la pieza va por kg en Bsale (pieceStock.ts).
  reservedKg?: number;
  pendingProductionQty: number;
  packedQty?: number;
  packedWeightKg?: number;
  // Explicit "faltó" marker: el armador declara que no pudo empacar esta línea.
  // Distinto de packedQty=0 sin más (que hoy la app trata como merma total y
  // el Panel no diferencia). shortReason lo hace explícito para ficha y Panel.
  shortReason?: string;
  // Valorization snapshot (CLP con IVA). Stored so historic orders keep
  // their price even if the catalog moves later. For pieza formats the
  // estimated subtotal at order time uses `avgWeightKg`; on markArmado we
  // overwrite with the actual `packedWeightKg`-based figure.
  unitPriceSnapshotCLP?: number;
  subtotalCLP?: number;
  // Muestra a $0 (domain/samples.ts): sale del granel, no va en la factura y
  // se descuenta en Bsale como consumo interno.
  sample?: boolean;
  sampleGrams?: number;
  // Trozo de peso exacto (domain/trozos.ts): qty va en kg; cada trozo pesa esto.
  trozoGrams?: number;
}

export interface StatusEvent {
  status: OrderStatus;
  by: string;
  at: number;
  note?: string;
}

export interface DeliveryProof {
  note?: string;
}

// venta = a cliente (se factura). reposicion = a la tienda propia: no se
// factura, se registra como traslado fábrica → tienda en Bsale.
export type OrderKind = 'venta' | 'reposicion' | 'muestras';

// Cambios de un pedido después de creado (ADR-0018). venta = lo modificó el
// vendedor; armado = quien arma rebajó (faltó o menos unidades).
export interface OrderChangeItem { productName: string; formatLabel: string; unit: OrderLine['unit']; sample?: boolean; trozoGrams?: number; before: number; after: number }
export interface OrderChange { at: number; by: string; side: 'venta' | 'armado'; items: OrderChangeItem[]; details?: string[]; note?: string; seenBy?: string; seenAt?: number }
// details (22-12): cambios que no son cantidades (fecha, horario, notas).
// Aviso abierto: el otro lado todavía no lo ha visto.
export interface ChangeNotice { for: 'venta' | 'armado'; at: number; by: string }

// Lista con que se valoriza el pedido (08-12): mayorista (por defecto) o detalle.
export type PriceList = 'mayorista' | 'detalle';
export const PRICE_LIST_TEXT: Record<PriceList, string> = { mayorista: 'Mayorista', detalle: 'Detalle' };

// Despacho cobrado (08-12): lo hace el equipo interno o el operador LOGIFLEX;
// el monto lo ingresa quien toma el pedido. No es una línea: no reserva stock
// ni pasa por armado, pero se suma al total a facturar.
export type ShippingCarrier = 'interno' | 'logiflex';
export const SHIPPING_CARRIER_TEXT: Record<ShippingCarrier, string> = { interno: 'Equipo interno', logiflex: 'LOGIFLEX' };
// comuna (14-12): de dónde salió el valor sugerido de la tabla de comunas.
export interface Shipping { carrier: ShippingCarrier; amountCLP: number; comuna?: string }

export interface Order {
  id: string;
  priceList?: PriceList;
  shipping?: Shipping;
  kind?: OrderKind;
  stockSource?: 'fabrica' | 'tienda';
  createdBy: string;
  clientId: string;
  clientSnapshot: Pick<Client, 'name' | 'fantasyName' | 'rut' | 'address'>;
  lines: OrderLine[];
  requestedDate: string;
  deliveryMode: DeliveryMode;
  deliveryAddress?: string;
  receivingHours?: string;
  // Rango preferido por el cliente (obligatorio desde la 1.0).
  deliveryWindow?: DeliveryWindow;
  status: OrderStatus;
  assignedPackerId?: string;
  statusHistory: StatusEvent[];
  invoiceRef?: string;
  // Envío desde la app (28-12): evita duplicar el pedido al reintentar.
  requestId?: string;
  requestFingerprint?: string;
  // Id of the Bsale document (factura/boleta emitted at the POS) that was
  // linked to this order. The number lives in invoiceRef for display.
  bsaleDocumentId?: string;
  deliveredBy?: string;
  deliveryProof?: DeliveryProof;
  // whatsapp = importado del grupo de WhatsApp (historial 15-09 → 18-10-2026).
  source: 'app' | 'pasted' | 'whatsapp';
  // Importado: valores estimados con la lista de precios, estados inferidos.
  historical?: boolean;
  rawText?: string;
  // Historial importado archivado en la puesta en marcha (fuera del Tablero).
  archived?: boolean;
  // Pedido con excepción: espera la aprobación de super administración.
  approval?: Approval;
  // Oportunidad comercial (domain/opportunities.ts). Al facturarse, la gana.
  opportunityId?: string;
  // Historial de modificaciones y aviso pendiente (ADR-0018).
  changes?: OrderChange[];
  changeNotice?: ChangeNotice | null;
  // Eliminado (borrado lógico, ADR-0018): anulado e invisible en la app.
  deleted?: { at: number; by: string; reason: string };
  // Muestras pedidas a nombre del vendedor, sin cliente (06-11): las lleva
  // como en consignación y se cruzan después con su prospección.
  samplesHolderUid?: string;
  // Consumo interno de las muestras en Bsale (una vez por pedido).
  samplesConsumption?: { at: number; by: string; ref: string; dryRun?: boolean; skipped?: boolean; reason?: 'sin_muestras' | 'escrituras_apagadas'; manual?: boolean; logId?: string };
  // Traslado a tienda que quedó solo en la app (escrituras a Bsale apagadas):
  // la oficina lo hace a mano en Bsale y lo marca en Pendiente en Bsale.
  transferBsale?: { at: number; by: string; ref: string; skipped?: boolean; manual?: boolean };
  invoicingComplete: boolean;
  createdAt: number;
  updatedAt: number;
  // Sum of lines[].subtotalCLP. Kept as a denormalized snapshot so the Panel
  // aggregations don't need to look up the catalog.
  totalCLP?: number;
}

export interface StockMovement {
  id: string;
  productId: string;
  formatId: string;
  qty: number;
  type: StockMovementType;
  orderId?: string;
  by: string;
  at: number;
  reason?: string;
}

export interface AppUser {
  uid: string;
  displayName: string;
  role: Role;
  email: string;
  // Desactivado = no puede entrar (la cuenta de Auth queda deshabilitada).
  active?: boolean;
  createdAt?: number;
  createdBy?: string;
  // Persona que aparece en el historial (p. ej. pedidos importados de
  // WhatsApp) pero aún no tiene cuenta. Al invitarla, adminInviteUser y
  // claimInvite reasignan sus pedidos y cartera al uid real (mergedInto).
  placeholder?: boolean;
  // Tiene PIN personal asignado (functions/src/pin.ts).
  hasPin?: boolean;
  pinDisabled?: boolean;
  pinAcceptedAt?: number;
  mergedInto?: string;
}

// Invitación pendiente: el superAdmin da de alta a alguien por correo y la
// cuenta se vincula la primera vez que entra (Google o contraseña).
export interface Invite {
  email: string;          // en minúsculas; también es el id del doc
  displayName: string;
  role: Role;
  createdAt: number;
  createdBy: string;
  legacyUid?: string;     // placeholder a fusionar al entrar
}

// Thresholds that drive the kanban card colours. Editable in settings/app
// without a deploy.
export interface KanbanThresholds {
  armadoSinDocHoras: number;        // armado hace > N h sin documento → ámbar
  despachadoSinEntregaHoras: number; // despachado hace > N h sin entregar → ámbar
  sinAsignarHoras: number;          // pendiente sin armador hace > N h → ámbar
  cerradoDias: number;              // cuántos días de entregados mostrar en Cerrado
}

export const DEFAULT_KANBAN_THRESHOLDS: KanbanThresholds = {
  armadoSinDocHoras: 4,
  despachadoSinEntregaHoras: 24,
  sinAsignarHoras: 2,
  cerradoDias: 7,
};

export interface Settings {
  cutoffHour: number;
  timezone: 'America/Santiago';
  kanban?: KanbanThresholds;
  // Días sin pedir que definen activo / en riesgo / inactivo.
  clientHealth?: { activoDias: number; riesgoDias: number };
  // Bsale office whose stock backs the pedidos (fábrica Franklin).
  bsaleOfficeId?: number;
  // informativo (por defecto, marcha blanca): el faltante se avisa pero no
  // bloquea tomar ni armar. estricto: sin stock en Bsale el pedido espera
  // producción. Pasar a estricto cuando el cruce de catálogo esté completo.
  stockMode?: 'informativo' | 'estricto';
}

export const isStrictStock = (s?: Pick<Settings, 'stockMode'> | null) => s?.stockMode === 'estricto';

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  recibido: 'Recibido',
  confirmado: 'Confirmado',
  confirmado_parcial: 'Confirmado parcial',
  en_armado: 'En armado',
  armado: 'Armado',
  facturado: 'Facturado',
  despachado: 'Despachado',
  entregado: 'Entregado',
  anulado: 'Anulado',
};

