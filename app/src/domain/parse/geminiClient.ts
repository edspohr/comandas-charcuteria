import { getAI, getGenerativeModel, VertexAIBackend, type ObjectSchema, type Part } from '@firebase/ai';
import { app } from '@/data/firebase';

// Acceso único a Gemini (01-12-2026). El pedido IA, la producción, el
// dictado de oportunidades y las compras iniciaban cada uno su modelo, con su
// propio timeout y su propio manejo de errores: unos mostraban el error del
// SDK en inglés, otros un mensaje propio. Acá queda una sola configuración
// (ADR-0011: Vertex AI con App Check, sin «thinking», respuesta JSON con
// esquema), un reintento ante fallas pasajeras y errores en español.
// Cada pantalla decide su respaldo sin IA (parser local, datos a mano).

const REGION = 'us-central1';
const MODEL_NAME = 'gemini-2.5-flash';

export type GeminiErrorKind = 'timeout' | 'offline' | 'unavailable' | 'bad-response';

export class GeminiError extends Error {
  constructor(readonly kind: GeminiErrorKind, message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'GeminiError';
  }
}

const MESSAGES: Record<GeminiErrorKind, string> = {
  timeout: 'La lectura con IA tardó demasiado.',
  offline: 'Sin conexión: la lectura con IA necesita internet.',
  unavailable: 'El servicio de IA no respondió.',
  'bad-response': 'La IA devolvió una respuesta que no se pudo leer.',
};

export interface JsonModelSpec { schema: ObjectSchema; system: string; temperature?: number }

// Un modelo por especificación, creado al primer uso.
export function jsonModel(spec: JsonModelSpec) {
  let m: ReturnType<typeof getGenerativeModel> | null = null;
  return () => {
    if (m) return m;
    const ai = getAI(app, { backend: new VertexAIBackend(REGION) });
    m = getGenerativeModel(ai, {
      model: MODEL_NAME,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: spec.schema,
        temperature: spec.temperature ?? 0.1,
        // Extracción estructurada: el «thinking» de 2.5-flash solo sumaba
        // latencia (16 s medidos el 23-09-2026).
        thinkingConfig: { thinkingBudget: 0 },
      },
      systemInstruction: spec.system,
    });
    return m;
  };
}

// Fallas en las que vale la pena un segundo intento (cuota, servicio caído
// un momento, red que parpadea). Permisos, App Check o un pedido inválido no.
const TRANSIENT = /\b(429|500|502|503|504)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|INTERNAL|network|fetch|ECONNRESET/i;

function classify(e: unknown): GeminiError {
  if (e instanceof GeminiError) return e;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return new GeminiError('offline', MESSAGES.offline, e);
  return new GeminiError('unavailable', MESSAGES.unavailable, e);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Llama al modelo y devuelve el JSON ya parseado. `timeoutMs` es el tope
// total, reintento incluido.
export async function generateJson<T>(model: () => ReturnType<typeof getGenerativeModel>, parts: string | Array<string | Part>, timeoutMs: number): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline - Date.now();
    if (left < 2000) break;
    try {
      const call = model().generateContent(parts);
      const res = await new Promise<Awaited<typeof call>>((resolve, reject) => {
        const t = setTimeout(() => reject(new GeminiError('timeout', MESSAGES.timeout)), left);
        call.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
      });
      const text = res.response.text();
      try { return JSON.parse(text) as T; } catch (e) { throw new GeminiError('bad-response', MESSAGES['bad-response'], e); }
    } catch (e) {
      lastError = e;
      const msg = e instanceof Error ? e.message : String(e);
      const retry = !(e instanceof GeminiError) && TRANSIENT.test(msg) && navigator.onLine !== false;
      console.warn(`[gemini] intento ${attempt + 1} falló:`, e);
      if (!retry) break;
      await sleep(800);
    }
  }
  throw classify(lastError ?? new GeminiError('timeout', MESSAGES.timeout));
}

export function inlinePart(data: { base64: string; mimeType: string }): Part {
  return { inlineData: { mimeType: data.mimeType, data: data.base64 } };
}
