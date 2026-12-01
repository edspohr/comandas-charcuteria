// Texto comparable (01-12-2026): sin tildes ni mayúsculas, para buscar
// «jamon» y encontrar «Jamón». Antes cada pantalla tenía su propia copia.
// (domain/formatKind.ts tiene la suya a propósito: se copia a functions.)

export const fold = (s: string) => s.toLocaleLowerCase('es').normalize('NFD').replace(/[̀-ͯ]/g, '');

// Además deja solo letras y números separados por un espacio.
export const foldWords = (s: string) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();
