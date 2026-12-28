# ADR-0019 — Trozos de peso exacto en todos los productos

- **Estado:** Aceptada
- **Fecha:** 28-12-2026

## Contexto

Ciro pidió poder ordenar cualquier producto en trozos: siempre «trozo», escribir el peso y después ajustar la cantidad. El peso es exacto (231 g, 359 g), sin opciones fijas ni redondeo.

## Decisión

- **Una opción «Trozo» en cada producto**, al tomar el pedido y al modificarlo. Se pueden pedir varios gramajes del mismo producto; cada uno es una línea.
- **La línea se guarda en kilos** (`unit: 'kg'`, `qty` = gramos × trozos) con `trozoGrams`. La cantidad de trozos se calcula. Reserva, armado, factura e informes siguen sumando kilos, igual que las muestras.
- **De dónde sale y a qué precio** (`domain/trozos.ts`, único lugar que lo decide):
  1. la pieza, si tiene precio por kg;
  2. si no, el granel, sin contar recortes, untables, cóctel ni mezclas;
  3. si el granel no tiene precio, el referencial calculado desde el sachet.
- **Armado** registra el peso real total de los trozos y con ese peso se cobra. El vendedor recibe aviso si falta al menos medio trozo.
- **Producción** muestra los trozos que salen de una pieza en una fila aparte, en kilos y sin «Registrar»: se cortan, no se elaboran.

## Consecuencias

- La factura usa la variante de Bsale del formato de origen. Los productos sin variante por kg cruzada no se pueden facturar por kilo desde Comandas hasta que se cree y se cruce.
- No hay recargo por corte. Si se define, va en `trozoSource`.
- Al pegar un mensaje de WhatsApp, los trozos no se reconocen solos: se agregan a mano en el pedido.
