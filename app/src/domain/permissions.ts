import type { Role } from './types';

// Perfiles por funcionalidad. Cada usuario tiene exactamente un perfil y el
// perfil es un conjunto de capacidades: la UI (nav, rutas, botones del
// tablero) pregunta `can(role, cap)` en vez de comparar nombres de rol.
// firestore.rules replica esta misma matriz (ver helpers can*()) y el
// custom claim `role` del token es la fuente que usan ambas.

export type Capability =
  // Pedidos
  | 'order.create'          // pedido de venta a cliente (wizard + Pedido IA)
  | 'order.createTransfer'  // reposición de tienda (traslado fábrica → tienda)
  | 'order.cancelOwn'       // anular un pedido propio antes de facturar
  | 'order.cancelAny'
  | 'order.editAny'         // modificar pedidos de otros antes de facturar (ADR-0018)
  | 'order.delete'          // eliminar (borrado lógico) cualquier pedido; el creador elimina los suyos
  | 'order.pack'            // tomar, ingresar pesos reales, marcar armado
  | 'order.link'            // vincular / emitir documento Bsale
  | 'order.invoiceLate'     // despachar sin factura y facturar después de entregar
  | 'order.approve'         // aprobar o rechazar pedidos con excepción
  | 'order.dispatch'        // marcar salida (despachado)
  | 'order.deliver'         // marcar entregado con nota
  | 'transfer.receive'      // tienda confirma recepción del traslado
  // Oportunidades comerciales
  | 'opportunity.manageOwn' // crear y gestionar las propias
  | 'opportunity.manageAll' // asignar, reasignar y gestionar cualquiera; cargar el informe
  | 'opportunity.viewAll'   // ver todas y el resumen del equipo
  // Clientes
  | 'client.quickCreate'
  | 'client.edit'           // datos de facturación (van a Bsale) + cartera
  // Stock / Bsale
  | 'stock.sync'            // pedir una sincronización con Bsale
  | 'production.receive'    // registrar producción terminada → recepción Bsale
  | 'process.manage'        // catálogo de procesos: receta por tanda, productos y rendimiento esperado
  | 'purchase.receive'      // recibir compras e insumos en la fábrica (ADR-0017)
  | 'purchase.order'        // crear las compras que se esperan recibir (Fase 4, 06-11)
  | 'catalog.map'           // cruzar variantes Bsale ↔ catálogo de la app
  | 'bsale.explore'         // ventana de solo lectura a los datos de Bsale
  | 'bsale.configure'       // sucursales, lista de precios, escrituras on/off
  // Gestión
  | 'panel.view'
  | 'users.manage'
  | 'settings.edit'
  | 'shipping.rates';       // valores de despacho por comuna (14-12)

export const ROLES: Role[] = [
  'vendedor', 'tienda', 'despacho', 'reparto', 'produccion', 'admin', 'superAdmin', 'consultor',
];

const ROLE_CAPS: Record<Role, Capability[]> = {
  vendedor: ['order.create', 'order.cancelOwn', 'client.quickCreate', 'opportunity.manageOwn'],
  // La tienda también toma pedidos de clientes (Lucy), además de su reposición.
  tienda: ['order.create', 'order.createTransfer', 'order.cancelOwn', 'transfer.receive', 'client.quickCreate', 'opportunity.manageOwn'],
  despacho: ['order.pack', 'order.dispatch', 'stock.sync', 'purchase.receive'],
  reparto: ['order.dispatch', 'order.deliver'],
  // Desde el 06-11 producción también arma y despacha (Yurij y Eduanis tienen
  // el mismo acceso: cargan producción y arman pedidos).
  produccion: ['production.receive', 'process.manage', 'stock.sync', 'order.pack', 'order.dispatch', 'purchase.receive'],
  admin: [
    'order.create', 'order.createTransfer', 'order.cancelOwn', 'order.cancelAny', 'order.pack', 'order.link',
    'order.dispatch', 'order.deliver', 'transfer.receive', 'client.quickCreate', 'client.edit', 'stock.sync',
    'production.receive', 'catalog.map', 'bsale.explore', 'panel.view', 'opportunity.viewAll', 'purchase.order',
    'process.manage', 'shipping.rates',
  ],
  superAdmin: [
    'order.create', 'order.createTransfer', 'order.cancelOwn', 'order.cancelAny', 'order.pack', 'order.link',
    'order.dispatch', 'order.deliver', 'transfer.receive', 'client.quickCreate', 'client.edit', 'stock.sync',
    'production.receive', 'catalog.map', 'bsale.explore', 'bsale.configure', 'panel.view', 'users.manage',
    'settings.edit', 'order.invoiceLate', 'order.approve', 'opportunity.manageOwn', 'opportunity.manageAll', 'opportunity.viewAll',
    'purchase.receive', 'purchase.order', 'order.editAny', 'order.delete', 'process.manage', 'shipping.rates',
  ],
  // Auditor: ve todo, no escribe nada.
  consultor: ['bsale.explore', 'panel.view', 'opportunity.viewAll'],
};

// Perfiles que venden y entran en los análisis de fuerza de ventas (cartera,
// ventas por vendedor). La tienda (Lucy) vende como una vendedora más.
export const SELLER_ROLES: Role[] = ['vendedor', 'tienda'];
export const isSeller = (role: Role | undefined | null) => !!role && SELLER_ROLES.includes(role);

export function can(role: Role | undefined | null, cap: Capability): boolean {
  return !!role && ROLE_CAPS[role]?.includes(cap) === true;
}

export function canAny(role: Role | undefined | null, caps: Capability[]): boolean {
  return caps.some((c) => can(role, c));
}

// Solo lectura total: el consultor entra a todas las pantallas pero sin
// acciones. Las pantallas lo usan para esconder botones.
export function isReadOnly(role: Role | undefined | null): boolean {
  return role === 'consultor';
}

export const ROLE_LABEL: Record<Role, string> = {
  vendedor: 'Vendedor',
  tienda: 'Tienda',
  despacho: 'Despacho',
  reparto: 'Reparto',
  produccion: 'Producción',
  admin: 'Administración',
  superAdmin: 'Super Administrador',
  consultor: 'Consultor',
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  vendedor: 'Toma pedidos de sus clientes, ve stock y el estado de sus pedidos.',
  tienda: 'Toma pedidos de clientes de la tienda, pide reposición y confirma lo que llega.',
  despacho: 'Arma los pedidos con pesos reales y los deja listos para salir.',
  reparto: 'Marca la salida y la entrega de los pedidos en ruta.',
  produccion: 'Registra la producción terminada y, como despacho, arma los pedidos y los deja listos para salir.',
  admin: 'Opera todo el flujo: facturación, despacho, clientes, catálogo y panel.',
  superAdmin: 'Todo lo de administración más usuarios y configuración.',
  consultor: 'Auditoría: ve todos los datos (app y Bsale) sin poder modificar nada.',
};

// Quién entra a cada pantalla. Lo usan App.tsx (RouteGuard) y AppShell (nav),
// así ruta y menú nunca se contradicen. El consultor entra a todo lo que sea
// lectura; las pantallas esconden sus acciones con `can()`.
export type RouteKey =
  | 'tablero' | 'nuevoPedido' | 'pedidoIA' | 'detallePedido' | 'armado' | 'clientes' | 'fichaCliente' | 'produccion'
  | 'panel' | 'catalogo' | 'usuarios' | 'bsaleConsola' | 'bsaleExplorer' | 'pendienteBsale' | 'oportunidades' | 'compras' | 'ayuda' | 'cuentasPorCobrar' | 'comunas';

const everyone = () => true;
export const ROUTE_ACCESS: Record<RouteKey, (role: Role) => boolean> = {
  cuentasPorCobrar: r => ['vendedor', 'tienda', 'admin', 'superAdmin'].includes(r),
  tablero: everyone,
  ayuda: everyone,
  nuevoPedido: (r) => canAny(r, ['order.create', 'order.createTransfer']),
  pedidoIA: (r) => can(r, 'order.create'),
  detallePedido: everyone,
  armado: (r) => can(r, 'order.pack'),
  clientes: (r) => r !== 'reparto',
  fichaCliente: everyone,
  produccion: (r) => canAny(r, ['production.receive', 'panel.view']),
  panel: (r) => can(r, 'panel.view'),
  catalogo: (r) => canAny(r, ['catalog.map', 'bsale.explore']),
  usuarios: (r) => can(r, 'users.manage') || isReadOnly(r),
  bsaleConsola: (r) => can(r, 'bsale.configure'),
  bsaleExplorer: (r) => can(r, 'bsale.explore'),
  pendienteBsale: (r) => can(r, 'order.link') || isReadOnly(r),
  oportunidades: (r) => canAny(r, ['opportunity.manageOwn', 'opportunity.viewAll']),
  compras: (r) => canAny(r, ['purchase.receive', 'purchase.order']) || isReadOnly(r),
  comunas: (r) => can(r, 'shipping.rates'),
};

export const ROLE_HOME: Record<Role, string> = {
  vendedor: '/tablero',
  tienda: '/tablero',
  despacho: '/tablero',
  reparto: '/tablero',
  produccion: '/produccion',
  admin: '/tablero',
  superAdmin: '/tablero',
  consultor: '/bsale',
};
