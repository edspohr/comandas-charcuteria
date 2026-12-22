// RUT chileno: normalización, validación (módulo 11) y formato 12.345.678-K.
export function cleanRut(raw: string): string {
  return raw.replace(/[^0-9kK]/g, '').toUpperCase();
}

export function isValidRut(raw: string): boolean {
  const c = cleanRut(raw);
  if (c.length < 8 || c.length > 9) return false;
  return c.slice(-1) === checkDigit(c.slice(0, -1));
}

function checkDigit(body: string): string {
  let sum = 0; let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) { sum += Number(body[i]) * mul; mul = mul === 7 ? 2 : mul + 1; }
  const rest = 11 - (sum % 11);
  return rest === 11 ? '0' : rest === 10 ? 'K' : String(rest);
}

// Por qué no sirve un RUT, en palabras (22-12: el campo en rojo no bastaba).
export function rutProblem(raw: string): string | null {
  if (!raw.trim() || isValidRut(raw)) return null;
  const c = cleanRut(raw);
  if (c.length < 8 || c.length > 9 || !/^\d+$/.test(c.slice(0, -1))) return 'El RUT está incompleto. Escríbalo con dígito verificador, ej: 76.888.111-2.';
  return `El RUT ${formatRut(c)} no existe: a ${formatRut(c).split('-')[0]} le corresponde terminar en ${checkDigit(c.slice(0, -1))}. Pídale al cliente que se lo confirme.`;
}

export function formatRut(raw: string): string {
  const c = cleanRut(raw);
  if (c.length < 2) return c;
  const body = c.slice(0, -1); const dv = c.slice(-1);
  return `${Number(body).toLocaleString('es-CL')}-${dv}`;
}
