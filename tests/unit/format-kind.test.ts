import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bulkFormatOf, isBulkFormat, isPieceFormat, kindFromText, resolveFormat } from '../../app/src/domain/formatKind';

const root = resolve(__dirname, '../..');

describe('formatKind: regla única de granel/pieza', () => {
  it('la copia de functions es idéntica al original de la app', () => {
    const app = readFileSync(resolve(root, 'app/src/domain/formatKind.ts'), 'utf8');
    const fn = readFileSync(resolve(root, 'functions/src/shared/formatKind.ts'), 'utf8');
    // Si falla: cp app/src/domain/formatKind.ts functions/src/shared/
    expect(fn).toBe(app);
  });

  it('clasifica descripciones de variantes Bsale', () => {
    expect(kindFromText('Granel x kg')).toBe('granel');
    expect(kindFromText('Laminado al vacío')).toBe('granel');
    expect(kindFromText('KILO')).toBe('granel');
    expect(kindFromText('Pieza entera x kg')).toBe('pieza');
    expect(kindFromText('Lomo entero')).toBe('pieza');
    expect(kindFromText('Sachet 100 gr')).toBeNull();
    expect(kindFromText('Paté 180 g')).toBeNull();
  });

  it('granel = por kg y no pieza', () => {
    expect(isBulkFormat({ formatId: 'granel-kg', label: 'Granel (kg)', unit: 'kg' })).toBe(true);
    expect(isBulkFormat({ formatId: 'kg-pza', label: 'Kilo Pieza', unit: 'kg' })).toBe(false);
    expect(isBulkFormat({ formatId: 'sachet-100g', label: 'Sachet 100 g', unit: 'unidad' })).toBe(false);
    expect(isPieceFormat({ formatId: 'pieza', label: 'Pieza entera (1,5–2 kg)', unit: 'unidad' })).toBe(true);
  });

  it('resuelve el granel derivado solo si el producto no tiene uno propio', () => {
    const sachets = [{ formatId: 'sachet-100g', label: 'Sachet 100 g', unit: 'unidad' }];
    expect(resolveFormat(sachets, 'granel-kg')).toMatchObject({ formatId: 'granel-kg', unit: 'kg' });
    const own = [...sachets, { formatId: 'granel-laminado', label: 'Laminado x kg', unit: 'kg' }];
    expect(resolveFormat(own, 'granel-kg')).toBeUndefined();
    expect(bulkFormatOf(own)?.formatId).toBe('granel-laminado');
    expect(resolveFormat([], 'granel-kg')).toBeUndefined();
  });

});
