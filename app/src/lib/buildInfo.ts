// Fecha de la versión instalada en este equipo (hora de Chile), para saber
// si un tablet quedó con una versión vieja (soporte 15-12: la comanda nueva
// no salía porque el tablet de armado seguía con la del día anterior).
export const BUILD_LABEL: string = typeof __BUILD_LABEL__ !== 'undefined' ? __BUILD_LABEL__ : 'desarrollo';
