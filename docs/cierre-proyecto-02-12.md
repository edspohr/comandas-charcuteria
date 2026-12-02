# Cierre del proyecto — estado actual vs. alcance original

Al 02-12-2026. Actualiza [analisis-contrato-vs-entrega.md](analisis-contrato-vs-entrega.md) (25-10).

**Contrato:** «Propuesta y Aceptación — Control del Proceso Productivo: Primera Versión Operativa», firmado el 29-08-2026.
- Precio: 4 cuotas de CLP 550.000 + IVA.
- Término nominal: 28-11-2026. Si se aplica la suspensión del §10 por el atraso del token de Bsale (~7 días), queda en ~05-12.

**Fuentes:**
- este repositorio: 115 commits del 22-09 al 01-12, ADR 0001–0018 y `docs/`;
- la exportación de actividad de producción del 24-11 (`private/actividad-usuarios-2026-11-24/`);
- Gmail de edmundo@spohr.cl.

**Qué no se pudo verificar:**
- No se pudo leer Firestore de producción en vivo para esta revisión (el permiso fue denegado). Las cifras de uso son las del 24-11.
- El estado de los interruptores de Bsale es el último verificado, del 16-11.

---

## 1. Resumen

1. **Lo construido cubre el alcance escrito en funcionalidad, pero no en operación ni en métricas.**
   - Desde el 25-10 se agregaron compras, recepción de insumos, stock de insumos por lote, elaboraciones con consumo FIFO, y el rendimiento y el costo por elaboración (16-11).
   - Con eso, los 4 ítems productivos que el 25-10 estaban «no cumplidos» ahora tienen software en producción.
   - Ninguno tiene datos reales: al 24-11 la bitácora de producción estaba vacía, y las métricas del contrato (costo real del 80 % del volumen, rendimiento y merma por proceso, tiempo de registro de compras) no se han medido nunca.
2. **Comandas (pedidos y ventas) está en producción, pero la adopción es baja.**
   - Entre el 26-10 y el 24-11 se registraron 38 pedidos reales, 31 de ellos de un solo vendedor (Rafael).
   - El ritmo de WhatsApp antes del proyecto era de ~75 pedidos por semana. En Comandas, la mejor semana tuvo 22.
   - Según el historial exportado, ninguno de esos 38 pedidos llegó a despachado o facturado dentro de la app.
3. **Bsale:** la lectura es real y estable. Las escrituras nunca se encendieron (`writesEnabled=false`, `dryRun=true`). El «stock sincronizado» sigue funcionando en un solo sentido.
4. **Calidad técnica: buena.**
   - Build de app, PWA y funciones correcto el 02-12.
   - **113 pruebas aprobadas:** 58 unitarias, 46 de reglas y servicios en el emulador, y 9 flujos.
   - CI configurado, runbook y ADR al día.
5. **Contractual:**
   - No hay aceptación escrita de la sustitución del alcance (§9). En el Gmail de edmundo@spohr.cl solo hay reportes semanales enviados después del 25-10; conviene revisar también la casilla de growthbuddies.cl.
   - Se entregó sin cotizar trabajo que estaba en la lista de «fuera de alcance»: oportunidades/CRM con dictado por voz, cuentas por cobrar y cartera, impresión de comandas.

**Lectura recomendada:** el contrato se puede cerrar como «plataforma entregada, con la medición pendiente». Lo que falta no es desarrollo, sino operación: cargar elaboraciones reales, encender la escritura de producción en Bsale y medir los KPI. El cierre debe dejar eso por escrito, con una fecha.

---

## 2. Alcance contractual — estado al 02-12

| # | Requerido | Estado 25-10 | Estado 02-12 | Evidencia / brecha |
|---|---|---|---|---|
| I-1 | Registro de insumos desde facturas y guías de compra | No cumplido | **Cumplido en software; uso real sin verificar** | `/compras`: Administración crea la orden de compra; la fábrica (producción, despacho) recibe contra la orden, con entregas parciales; lectura del timbre PDF417 y de etiquetas GS1; foto o PDF guardado en Storage; lotes con costo neto; inventario inicial ([ADR-0017](adr/0017-compras-e-insumos.md), ea1fa70, fc3bb81). El intérprete GS1 no se ha ajustado con etiquetas reales: el Laboratorio sigue disponible |
| I-2 | Procesos de transformación parametrizados (≥80 % de los kilos) | No cumplido | **Cumplido en software (02-12); faltan las recetas reales** | **Catálogo de procesos** (Producción → Insumos y producción → Procesos): receta por tanda, productos que se obtienen y rendimiento esperado. La elaboración elige el proceso, escala la receta y se compara contra lo esperado. Falta cargar las recetas reales (Yury) y el informe del 80 % de los kilos (A2) |
| I-3a | Bsale: leer ventas | Cumplido | **Cumplido** | Sincronización cada 10 min y webhooks; 25 meses de historia; 5.980 clientes vinculados (12-11) |
| I-3b | Bsale: stock de producto terminado sincronizado | Parcial | **Parcial (sin cambios)** | Lectura real. La recepción de producción en Bsale está programada (`productionSendToBsale`, idempotente con EL-{batchId}), pero con las escrituras apagadas. La oficina carga la producción a mano desde «Pendiente en Bsale». No se ha probado contra el Bsale real |
| I-4 | Base de datos propia y auditable | Cumplido (pedidos) | **Cumplido** | Se suman `purchaseOrders`, `supplyLots`, `supplyMovements` y `productionBatches`, con movimientos que solo se agregan, PIN en el servidor y reintentos idempotentes |
| I-5 | Capacitación del equipo | Parcial | **Parcial** | Guía por perfil en la app, checklist de arranque (05-11) y sesión de preguntas y respuestas del 13-11. No hay registro formal de capacitación por perfil, ni de Producción en elaboraciones e insumos |
| M3-a | Puesta en marcha | En curso | **Hecha en pedidos; no hecha en producción** | Ver la sección 3 |
| M3-b | Toma de inventario | No cumplido | **Excluido del alcance (02-12)** | No se pudo coordinar con el cliente. Queda la carga de existencias iniciales de insumos (`supplyInitialStock`). Una carga masiva de inventario se cotiza aparte |
| M3-c/d | Personal capacitado, uso autónomo | Pendiente | **Parcial, adopción baja** | 16 cuentas creadas. El uso se concentra en Rafael. Producción no registra elaboraciones |
| KPI-1 | Costo real de producción del 80 % del volumen | No cumplido | **Medible desde el 02-12 (Panel → Producción); sin datos reales** | El cierre de cada elaboración calcula el costo neto de los insumos por kg y lo reparte por peso (CSV). No incluye mano de obra ni energía. Sin elaboraciones reales, no hay cifra |
| KPI-2 | Rendimiento y merma por proceso | No cumplido | **Capacidad lista, sin medición** | Rendimiento % y diferencia de kg por elaboración. Falta agruparlos por proceso: el proceso es texto libre |
| KPI-3 | Menos tiempo para registrar una compra | No cumplido | **No medido** | El flujo existe, pero no hay medición de base ni posterior |
| §9 | Supuesto: la API de Bsale permite actualizar stock | Parcial | **Parcial** | Escritura probada solo contra un Bsale simulado; el registro de escrituras en producción sigue vacío |

**Conteo:**
- **Cumplidos:** 3 de 12 (I-3a, I-4 y la puesta en marcha de pedidos).
- **Cumplidos en software, sin operación:** I-1, I-2, KPI-1 y KPI-2.
- **Parciales:** I-3b, I-5 y M3-c/d.
- **Sin medir:** KPI-3. Se mide desde el 02-12 en Panel → Producción, pero todavía no hay recepciones reales.
- **Excluido el 02-12:** M3-b, la toma de inventario.

---

## 3. Uso real (26-10 → 24-11)

| Indicador | Valor |
|---|---|
| Cuentas reales | 16 (4 superAdmin, 7 vendedores, 2 de Administración, 2 de Producción y 1 de prueba) |
| Pedidos creados en la app | 38: 3 en la sem. 02-11, 22 en la sem. 09-11 y 13 en la sem. 16-11 |
| Pedidos por usuario | Rafael 31; Juan, Ciro y Edmundo 2 cada uno; Gabriela 1 |
| Último estado registrado | 27 confirmado, 4 confirmado parcial, 4 en armado, 1 armado, 2 anulados. Ninguno despachado, entregado ni con factura vinculada |
| Bitácora de producción | 0 registros |
| Oportunidades | 3 |
| Usuarios sin acciones registradas | Elizabeth, Felipe y la cuenta de prueba |

Hay que actualizar estas cifras antes de la reunión de cierre (ver la sección 7). Si el patrón se mantiene, la app no reemplazó a WhatsApp y el despacho y la facturación siguen fuera de ella. Eso pesa más en el cierre que cualquier funcionalidad que falte.

---

## 4. Entregado fuera del alcance escrito

Todo esto se agregó al 25-10:

- **Pedidos:** edición hasta la facturación, aviso de cambios y eliminación lógica ([ADR-0018](adr/0018-edicion-y-eliminacion-de-pedidos.md)); origen fábrica o tienda con reservas separadas; validación en el servidor del documento del POS; granel por kg en todos los productos (30-11).
- **Operación:** comandas impresas de 80/58 mm con RawBT (sin probar en una impresora física); «Total en armado»; Producción también arma y despacha.
- **Comercial:**
  - módulo de oportunidades con dictado por voz con Gemini ([ADR-0016](adr/0016-oportunidades-comerciales.md));
  - informe de oportunidades de venta cruzada (`tools/oportunidades`);
  - asignación de carteras;
  - pantalla de adopción.
- **Finanzas:** cuentas por cobrar desde Bsale (`CuentasPorCobrar.tsx`).
  - La cobranza y el CRM figuraban en el backlog **no cotizado** (~CLP 5,2 M) y se entregaron sin cotización.
- **Datos:**
  - limpieza y sincronización de todos los clientes activos de Bsale (5.979);
  - plan de reparación de fichas duplicadas (12-11).
- **Calidad:**
  - se pasó de 15 a 113 pruebas;
  - refactor de los archivos grandes (DT-09) el 01-12.

---

## 5. Deuda y riesgos abiertos

| ID | Tema | Estado |
|---|---|---|
| DT-07 | Calidad del dato en Bsale: precios en $0, stock absurdo, cruces | Sin evidencia de limpieza. Bloquea el stock estricto y el margen confiable |
| DT-11 | `service-account.json` de producción en la raíz del repo local | **Resuelto el 02-12:** llave rotada, la antigua borrada en Google Cloud y la nueva fuera del repo |
| — | Granel derivado sin variante en Bsale | Las líneas a granel no se pueden facturar hasta crear las variantes en Bsale |
| DT-13 | Lectura con IA de la foto de la planilla | Sin prueba con una planilla real |
| — | Impresión térmica | Sin prueba con el equipo físico |
| — | Escrituras a Bsale | Nunca ejecutadas en real |
| DT-01 | PIN de acciones en las reglas | Mitigado: las nuevas acciones de producción e insumos verifican el PIN en el servidor. Hay que confirmar el resto antes de cerrar |
| §7/§18 | Soporte de 60 días | Falta fijar la fecha de puesta en marcha: si es el 26-10, vence ~25-12; si es el cierre, vence a fines de enero |

---

## 6. Recomendación de cierre

1. **Acta de cierre con aceptación de la sustitución (§9).** Dejar por escrito:
   - Comandas como entregable principal;
   - el módulo productivo entregado como «base operativa»;
   - lo que no se cumple: la carga de recetas reales que cubran el 80 % de los kilos, los KPI medidos y la toma de inventario (excluida el 02-12).
2. **Plan de medición dentro del soporte de 60 días** (diciembre):
   - encender la recepción de producción en Bsale;
   - pedir a Yury 2 semanas de elaboraciones reales;
   - registrar 5 compras con tiempo medido;
   - entregar un primer informe de costo y rendimiento.

   Esto cumple los KPI sin desarrollo nuevo.
3. **Etapa 2, cotizada aparte:**
   - catálogo de procesos y recetas parametrizadas (80 % de los kilos);
   - carga masiva o toma de inventario, si se necesita;
   - stock estricto;
   - facturación desde Comandas;
   - backlog comercial.
4. **Entrega técnica:**
   - rotar la llave de la cuenta de servicio;
   - transferir la propiedad de Firebase/GCP y la facturación (Gemini incluido) al cliente o acordar quién la paga;
   - entregar accesos, el runbook (`docs/operacion.md`) y el repositorio.
5. **Antes de cobrar la cuota 4:** resolver la adopción.
   - Revisar con Ciro por qué despacho y facturación no pasan por la app.
   - Definir una fecha de corte para WhatsApp.

---

## 7. Lo que esta revisión no pudo verificar

- **Cifras en vivo de producción** posteriores al 24-11: pedidos, elaboraciones, compras y el estado actual de `settings/bsale`. Se pueden obtener con una lectura usando la llave de servicio o desde la consola de Firebase.
- **Entregables del Mes 1:** el informe de diagnóstico, el diseño y las métricas refinadas no están en el repo.
- **Aceptación del cliente** en otras casillas (growthbuddies.cl) o por WhatsApp.

---

## 8. Capacidad técnica: lo que falta para el 100 %

Esta sección separa la **capacidad técnica** (que la app pueda hacer lo acordado) de la **adopción** (que el equipo la use).

La adopción depende del cliente y se discute aparte. Aquí está solo lo que le corresponde a Growth Buddies, revisado en el código al 02-12.

### A. Desarrollo que falta para el alcance del contrato

| # | Brecha | Por qué falta | Esfuerzo est. |
|---|---|---|---|
| A1 | ~~Catálogo de procesos~~ **Hecho el 02-12** | Colección `processes`, pantalla Procesos, elaboración que elige y escala la receta, resultados por proceso con desvío contra lo esperado; reglas y 6 pruebas nuevas. Desplegado el 02-12. En producción se creó el proceso de ejemplo «Jamón cocido (EJEMPLO)» con 4 insumos sin stock, para que Yury cargue los procesos reales | — |
| A2 | ~~Informe productivo en el Panel~~ **Hecho el 02-12** (Panel de gestión → Producción) | Los datos se capturan (`productionBatches`, `supplyLots`, `durationSec` de cada recepción en `Recibir.tsx:613`), pero solo salen en un CSV por elaboración. Faltan cuatro vistas: costo de insumos por kg por producto; rendimiento y diferencia por proceso contra lo esperado; **cobertura de kilos vendidos con costo calculado**, que es la vara del 80 %; y **tiempo promedio de registro de una compra** (KPI-3) | 2–3 días |
| A3 | ~~Toma de inventario~~ | **Excluida del alcance el 02-12** por falta de coordinación con el cliente. Una carga masiva se ve aparte | — |
| A4 | ~~Una sola vía para cargar producción~~ **Hecho el 02-12** | La carga directa (planilla, foto o a mano) la escribe el servidor (`productionLoadDirect`) en una transacción, con PIN en el servidor y reintento sin duplicar; el envío a Bsale usa el mismo único intento que las elaboraciones (`PR-{id}`) y «Ya la cargué en Bsale» también pasa por el servidor. Las reglas ya no permiten escribir la bitácora desde el navegador (resuelve DT-04). Sigue identificada como carga sin consumo de insumos, fuera de los KPI | — |

### B. Pruebas en real (técnicas, no de adopción)

El código existe, pero nunca se ejecutó contra el sistema real. Cada prueba necesita una ventana corta acordada con Miguel o Ciro, sin que el equipo tenga que usar la app.

| # | Prueba | Estado |
|---|---|---|
| B1 | Una escritura real de cada tipo en Bsale, con un producto de prueba y revirtiéndola: recepción de producción, consumo de muestra, traslado y alta de cliente. Cumple el supuesto §9 | Solo probada contra un Bsale simulado; el registro de escrituras en producción está vacío |
| B2 | Una factura real emitida desde Comandas (alcance adicional) | Solo hay vista previa |
| B3 | Lectura con IA de una planilla real y de etiquetas GS1 reales | Sin muestras reales (DT-13) |
| B4 | Impresora térmica de 80 mm con RawBT | Sin equipo físico |
| B5 | iPhone/Safari real: PWA, cámara y micrófono | Solo probado con un viewport emulado |

### C. Robustez y seguridad, para entregar sin deuda alta

| # | Ítem | Esfuerzo est. |
|---|---|---|
| C1 | ~~DT-01: PIN solo en el navegador~~ **Hecho el 02-12.** `verifyPin` emite en el servidor un sello `pinProofs/{uid}` (acción, pedido, vence en 3 min) y las reglas de Firestore lo exigen al crear, modificar, eliminar y anular pedidos, aprobar o rechazar excepciones, despachar sin factura, registrar traslados y salidas de muestras. La carga directa de producción ya pasó al servidor (A4). 9 pruebas de reglas nuevas | — |
| C2 | ~~DT-11: rotar `service-account.json` y sacarlo del repo~~ **Hecho el 02-12** | — |
| C3 | DT-06: una sola definición de salud de cliente | 1 día |
| C4 | DT-02/DT-03: test que compare la matriz de permisos de app, reglas y funciones; una sola reasignación FIFO | 1 día |

### D. Cabos sueltos del alcance adicional (decidir si entran)

- **Notificaciones** de aprobaciones y oportunidades: hoy solo se ven en el Tablero o con el globo de la app; no hay push ni correo. Se ofrecieron como mejora y no se comprometieron. Esfuerzo: 2 días.
- **Granel:** se puede pedir, pero no facturar sin una variante en Bsale. La herramienta para cruzar la variante existe (Catálogo → Cruce con Bsale), y crear las variantes es un dato del cliente. Opcional: crearla desde Comandas cuando las escrituras estén encendidas (1 día).

### E. Entrega técnica

- Traspaso del proyecto Firebase/GCP y de su facturación (incluido Gemini), o acuerdo de quién la paga.
- Accesos, runbook actualizado (`docs/operacion.md`), guía por perfil en la app al día con A1 y A2, y repositorio.

### Total estimado

| Bloque | Esfuerzo |
|---|---|
| A (contrato) | Completo |
| C (robustez) | ~4,5 días |
| B (pruebas en real) | ~2 días repartidos, más la ventana del cliente |
| D (opcional) | ~3 días |

**Mínimo para declarar la capacidad al 100 %:** A + B1 + C1 + C2. Quedan B1 y C2: C2 son 30 minutos (rotación de la llave en la consola de Google Cloud, a cargo de Edmundo); B1 necesita una ventana con el cliente.

### Lo que no es técnico y queda del lado del cliente

Va en el acta como condición, no como pendiente de desarrollo:
- limpiar el dato en Bsale (DT-07);
- crear las variantes de granel;
- la autorización para encender las escrituras;
- las fotos de etiquetas y planillas;
- comprar la impresora;
- las recetas y procesos reales de Yury para cargar el catálogo de A1;
- usar la app en lugar de WhatsApp.

---

## 9. Alcance original vs. alcance entregado — horas de desarrollo referenciales

**Para qué sirve:** poner en perspectiva el aumento de alcance. **No es para cobrar.**

**Cómo leer las horas:**
- Son horas hombre (HH) de desarrollo de un equipo con experiencia: diseño técnico, código, pruebas y despliegue.
- No incluyen gestión comercial, reuniones ni traslados.
- Se estimaron por módulo a partir de lo que existe en el repositorio, con un margen de ±25 %.

### 9.1 Alcance original (contrato del 28-08)

| Ítem | Entregado | HH ref. |
|---|---|---|
| Diagnóstico, visita a la planta y diseño | Visita del 09-09, diseño y ADR | 16 |
| Maqueta funcional | Desplegada el 22–23-09 | 16 |
| Conexión con Bsale: ventas y stock | Sincronización cada 10 min, webhooks, 25 meses de historia, sucursales | 40 |
| Base de datos propia y auditable | Firestore, reglas por perfil, movimientos que solo se agregan | 16 |
| Registro de insumos desde documentos de compra | Órdenes de compra, recepción con timbre y GS1, foto o PDF, entregas parciales, lotes, inventario inicial | 48 |
| Transformación con consumo de insumos | Elaboraciones, consumo FIFO por lote, rendimiento y costo por elaboración | 24 |
| Procesos parametrizados | Catálogo de procesos con receta por tanda y rendimiento esperado (02-12) | 8 |
| Producción terminada hacia Bsale | Recepción idempotente, lista para encender; hoy apagada. Carga directa en el servidor, atómica (02-12) | 18 |
| Métricas del contrato | Panel → Producción: costo real/kg por producto, % de kilos vendidos con costo (meta 80 %), rendimiento por proceso, tiempo de registro de compras (02-12) | 12 |
| Capacitación | Guía por perfil en la app y sesión de preguntas y respuestas | 8 |
| **Subtotal entregado** | | **206** |
| Excluido: toma de inventario | Fuera de alcance desde el 02-12 | — |

### 9.2 Alcance adicional entregado (no estaba en el contrato)

| Módulo | Qué incluye | HH ref. |
|---|---|---|
| Pedidos (Comandas) | Asistente de pedido, reservas transaccionales y reasignación FIFO, tablero de 5 etapas, horario de entrega, excepciones con aprobación, edición hasta facturar, eliminación lógica, origen fábrica/tienda, granel por kg | 100 |
| Pedido con IA | Mensaje de WhatsApp pegado, intérprete local de respaldo, reconocimiento de clientes y productos | 28 |
| Producción operativa | «Qué producir» según los pedidos, foto de la planilla con IA, bitácora | 12 |
| Armado, despacho e impresión | «Total en armado», comandas térmicas de 80/58 mm | 20 |
| Facturación y vínculo con el POS | Factura desde Comandas (vista previa), vínculo validado en el servidor, Pendiente en Bsale | 28 |
| Clientes | Alta y edición hacia Bsale, directorio de ~6.000 fichas, búsqueda por RUT, duplicados, reparación de datos, carteras | 28 |
| Muestras | Consumo interno, seguimiento a 7 días, conversión a 60 días | 14 |
| Panel de gestión | 8 pestañas: ABC y margen, ritmo de compra, clientes en riesgo, vendedores, explorador con CSV; salud de cliente | 36 |
| Oportunidades (CRM) | Agenda, asignación, ganada al facturar, dictado por voz, informe de venta cruzada | 36 |
| Cuentas por cobrar | Saldos y vencidos desde Bsale por cartera, exportación | 14 |
| Perfiles y seguridad | 8 perfiles, invitaciones, PIN personal con bloqueo y auditoría; PIN exigido por el servidor en todas las acciones clave (02-12) | 30 |
| Historial de WhatsApp | Importación de 382 pedidos y fusión con usuarios reales | 10 |
| Infraestructura | App instalable (PWA), staging con Bsale simulado, CI, alertas, runbook, 119 pruebas automatizadas | 32 |
| Adopción y comunicación | Pantalla de adopción, landing y ayuda | 8 |
| Puesta en marcha | QA iterativo y correcciones en operación (04-11 → 01-12) | 30 |
| **Subtotal adicional** | | **426** |

### 9.3 Perspectiva

| | HH ref. | % del total |
|---|---|---|
| Alcance original entregado | 206 | 33 % |
| Alcance adicional entregado | 426 | 67 % |
| **Total entregado** | **~632** | 100 % |

- El trabajo entregado equivale a unas **3 veces** el alcance original.
- El alcance adicional por sí solo es **2 veces** el original.
- Parte del adicional (cobranza, CRM) estaba en el backlog «fuera de alcance» de ~CLP 5,2 M, que nunca se cotizó.

**Regla para las próximas revisiones de avance técnico:** mantener siempre estas dos tablas, actualizando el estado y las HH de cada ítem.
