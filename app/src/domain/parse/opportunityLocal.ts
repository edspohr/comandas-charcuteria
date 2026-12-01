import type { NextActionType } from '@/domain/opportunities';
import type { DictatedOpportunity } from './opportunityTypes';

// Respaldo sin IA para «Dictar oportunidad» (30-11): si Gemini no responde
// (sin señal, App Check, cuota), el texto escrito o dictado con el teclado
// del teléfono igual se ordena con reglas simples. Lo que no calce queda en
// blanco y se completa en la pantalla de confirmación.

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

export function resolveDate(text: string, today: string): string | null {
  const t = norm(text);
  const [y, m, d] = today.split('-').map(Number);
  const base = new Date(Date.UTC(y, m - 1, d, 12));
  const plus = (n: number) => iso(new Date(base.getTime() + n * 86400000));
  if (/\bpasado manana\b/.test(t)) return plus(2);
  if (/\bmanana\b/.test(t)) return plus(1);
  if (/\bhoy\b/.test(t)) return plus(0);
  if (/\b(la )?(proxima|otra) semana\b/.test(t)) return plus(((8 - base.getUTCDay()) % 7) || 7); // lunes siguiente
  const wd = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (wd >= 0) {
    const diff = (wd - base.getUTCDay() + 7) % 7 || 7;
    return plus(diff);
  }
  const dm = t.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (dm) {
    const day = Number(dm[1]); const month = Number(dm[2]);
    let year = dm[3] ? Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : y;
    if (!dm[3] && (month < m || (month === m && day < d))) year++;
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) return `${year}-${pad(month)}-${pad(day)}`;
  }
  return null;
}

export function actionTypeOf(text: string): NextActionType | null {
  const t = norm(text);
  if (/\bmuestra/.test(t)) return 'muestra';
  if (/\b(llam|telefone|whatsapp|escrib)/.test(t)) return 'llamada';
  if (/\b(visit|pasar|ir a|vaya)/.test(t)) return 'visita';
  return null;
}

export function ownerOf(text: string, executives: string[]): string | null {
  const t = ` ${norm(text)} `;
  const hits = executives.filter((e) => {
    const first = norm(e).split(/\s+/)[0];
    return first.length > 2 && new RegExp(`[^a-z]${first}[^a-z]`).test(t);
  });
  return hits.length === 1 ? hits[0] : null;
}

export function productsOf(text: string, catalog: string[]): string[] {
  const t = ` ${norm(text).replace(/[^a-z0-9ñ]+/g, ' ')} `;
  // Más largos primero, para que «jamón serrano» gane a «jamón».
  const out: string[] = [];
  for (const name of [...catalog].sort((a, b) => b.length - a.length)) {
    const n = norm(name).replace(/[^a-z0-9ñ]+/g, ' ').trim();
    if (n.length < 4 || !t.includes(` ${n} `)) continue;
    if (out.some((o) => norm(o).includes(n))) continue;
    out.push(name);
  }
  return out;
}

// El cliente: lo que viene después de «visite/llame al …», «cliente …» o
// «en …», hasta una coma o una palabra que corta la frase.
const RUT_RE = /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/;
export function clientOf(text: string): string | null {
  const m = text.replace(RUT_RE, ',').match(/(?:visit\w*|llam\w*|pas\w*\s+por|cliente|prospecto|donde|en)\s+(?:a\s+la\s+|a\s+los\s+|al\s+|a\s+|el\s+|la\s+|los\s+)?([^,;:.]+)/i);
  if (!m) return null;
  const stop = /\s+(?:el|este|esta|la próxima|la proxima|mañana|manana|hoy|pasado|para|por|a las|que|y|con|el día|el dia|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\b.*$/i;
  const name = m[1].replace(stop, '').trim();
  return name.length >= 3 && name.split(/\s+/).length <= 6 ? name : null;
}

export function localDictatedOpportunity(text: string, ctx: { today: string; executives: string[]; products: string[] }): DictatedOpportunity {
  const products = productsOf(text, ctx.products);
  const action = actionTypeOf(text);
  return {
    transcript: text,
    ownerName: ownerOf(text, ctx.executives),
    clientName: clientOf(text),
    clientRut: text.match(RUT_RE)?.[0] ?? null,
    title: products.length ? `Ofrecer ${products.join(', ').toLocaleLowerCase('es')}` : null,
    products,
    actionType: action,
    date: resolveDate(text, ctx.today),
    notes: null,
  };
}
