import { describe, expect, it } from 'vitest';
import { localDictatedOpportunity, resolveDate } from '../../app/src/domain/parse/opportunityLocal';

const ctx = { today: '2026-11-30', executives: ['Rafael Soto', 'Carla Díaz'], products: ['Guanciale', 'Prosciutto', 'Jamón', 'Jamón Serrano', 'Coppa'] };

describe('oportunidad dictada sin IA', () => {
  it('resuelve fechas relativas (hoy es lunes 30-11-2026)', () => {
    expect(resolveDate('mañana', ctx.today)).toBe('2026-12-01');
    expect(resolveDate('pasado mañana', ctx.today)).toBe('2026-12-02');
    expect(resolveDate('el jueves', ctx.today)).toBe('2026-12-03');
    expect(resolveDate('el lunes', ctx.today)).toBe('2026-12-07');
    expect(resolveDate('la próxima semana', ctx.today)).toBe('2026-12-07');
    expect(resolveDate('el 5/1', ctx.today)).toBe('2027-01-05');
    expect(resolveDate('sin fecha', ctx.today)).toBeNull();
  });

  it('ordena el ejemplo de la pantalla', () => {
    const d = localDictatedOpportunity('Que Rafael visite al Bistró Ñuñoa el jueves para ofrecer guanciale y jamón serrano; preguntar por el chef Martín', ctx);
    expect(d).toMatchObject({ ownerName: 'Rafael Soto', clientName: 'Bistró Ñuñoa', actionType: 'visita', date: '2026-12-03' });
    expect(d.products).toEqual(['Jamón Serrano', 'Guanciale']);
  });

  it('llamada, RUT y sin ejecutivo reconocible', () => {
    const d = localDictatedOpportunity('Llamar a Café Central 76.123.456-7 mañana por coppa', ctx);
    expect(d).toMatchObject({ ownerName: null, clientName: 'Café Central', clientRut: '76.123.456-7', actionType: 'llamada', date: '2026-12-01', products: ['Coppa'] });
  });
});
