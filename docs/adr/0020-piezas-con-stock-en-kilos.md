# ADR-0020 — Piezas pedidas por unidad con stock en kilos

- **Estado:** Aceptada
- **Fecha:** 29-12-2026

## Contexto

«Pieza entera» se pide por unidad, pero en Bsale casi todas esas variantes llevan el saldo en kilos. Comandas comparaba 67 piezas con 89,54 kg como si fueran la misma unidad: decía que alcanzaba, reservaba 67 y no avisaba a producción. Se vio con un pedido de 150 kg de Salame Angus.

## Decisión

- **El stock sigue en la unidad de Bsale.** La sincronización anota `kgPerUnit` (peso promedio del formato) en `stock/{producto__formato}` solo si el formato es por unidad, tiene precio por kg y peso promedio, y todas sus variantes van por kilo. Ahí `onHand` y `reserved` son kilos. El nombre no decide: Costillar Ahumado es pieza y va por unidad.
- **La línea sigue en piezas** (`reservedQty`, `pendingProductionQty`) y anota en `reservedKg` los kilos tomados. Al editar, eliminar, trasladar o facturar se liberan esos kilos, aunque el peso promedio cambie después.
- **Se reservan piezas enteras.** Lo que sobra de una pieza queda disponible para trozos.
- Regla única en `domain/pieceStock.ts`, con copia idéntica en `functions/src/shared/`.

## Consecuencias

- Una línea sin `reservedKg` libera lo que tomó antes del cambio, así que nada se descuadra al publicar. Para que los pedidos abiertos reserven bien hay que recalcularlos una vez.
- La cuenta usa el peso promedio; el peso real se registra al armar y con ese se cobra.
- No cubre formatos por unidad sin precio por kg o sin peso promedio (untables en tubo, medallón Kassler): falta definir su peso.
