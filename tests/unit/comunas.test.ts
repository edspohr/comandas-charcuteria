import { describe, expect, it } from 'vitest';
import { assignRate, comunaFromAddress, groupsByValue, rateFor } from '../../app/src/domain/comunas';

describe('comunas y valores de despacho', () => {
  it('lee la comuna de la dirección', () => {
    expect(comunaFromAddress('Antonio bellet 193 of 1210, Providencia, Santiago')).toBe('Providencia');
    expect(comunaFromAddress('HOLANDA 55, PROVIDENCIA, Santiago de Chile')).toBe('Providencia');
    expect(comunaFromAddress('Av. Grecia 1200, Nunoa')).toBe('Ñuñoa');
    expect(comunaFromAddress('Moneda 920, Santiago')).toBe('Santiago');
    expect(comunaFromAddress('Camino al Volcán 100, San José de Maipo')).toBe('San José de Maipo');
    expect(comunaFromAddress(undefined)).toBeUndefined();
  });
  it('asigna varias de una vez, agrupa y quita', () => {
    let r = { rates: assignRate(undefined, 'interno', ['Providencia', 'Ñuñoa', 'Las Condes'], 3500) };
    r = { rates: assignRate(r, 'logiflex', ['Providencia'], 5000) };
    expect(rateFor(r, 'providencia', 'interno')).toBe(3500);
    expect(rateFor(r, 'Providencia', 'logiflex')).toBe(5000);
    expect(groupsByValue(r, 'interno', ['Providencia', 'Ñuñoa', 'Maipú'])).toEqual([{ value: 3500, comunas: ['Providencia', 'Ñuñoa'] }, { value: null, comunas: ['Maipú'] }]);
    r = { rates: assignRate(r, 'interno', ['Providencia'], null) };
    expect(rateFor(r, 'Providencia', 'interno')).toBeUndefined();
    expect(rateFor(r, 'Providencia', 'logiflex')).toBe(5000);
  });
});
