import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { ModalShell } from '@/components/orders/OrderDialogs';
import { blobToBase64, readDictatedOpportunity, type DictatedOpportunity } from '@/domain/parse/opportunity';
import { localDictatedOpportunity } from '@/domain/parse/opportunityLocal';
import { todayInSantiago } from '@/lib/format';

// «Dictar oportunidad» (Fase 5): grabar un audio o escribir, leerlo con
// Gemini y pasar el resultado a la pantalla de confirmación.
// Robustez (30-11): cerrar mientras graba descarta el audio (antes igual se
// leía y abría la confirmación), el audio se guarda para reintentar si la
// lectura falla, la lectura se puede cancelar, y el texto escrito se ordena
// sin IA cuando Gemini no responde.

const MAX_SEC = 120;
const MIN_BYTES = 2500; // ~0,3 s de audio: menos es un toque accidental
const MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];
const pickMime = () => (typeof MediaRecorder !== 'undefined' ? MIME.find((m) => MediaRecorder.isTypeSupported?.(m)) : undefined);

type State = 'idle' | 'starting' | 'recording' | 'reading';

function micError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'El navegador no tiene permiso para el micrófono. Actívelo en los ajustes del sitio (en iPhone: Ajustes › Safari › Micrófono) o escriba la oportunidad abajo.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No se encontró un micrófono. Escriba la oportunidad abajo.';
  if (name === 'NotReadableError') return 'Otra app está usando el micrófono (una llamada, WhatsApp). Ciérrela e intente de nuevo.';
  return 'No se pudo usar el micrófono. Escriba la oportunidad abajo.';
}

export default function VoiceOpportunity({ executives, products, onRead, onClose }: {
  executives: string[]; products: string[];
  onRead: (d: DictatedOpportunity) => void; onClose: () => void;
}) {
  const [state, setState] = useState<State>('idle');
  const [secs, setSecs] = useState(0);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastAudio, setLastAudio] = useState<Blob | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | null>(null);
  const discard = useRef(false);   // cerrar/cancelar: no leer lo grabado
  const readId = useRef(0);        // lectura vigente (cancelar = ignorar la respuesta)
  const alive = useRef(true);
  const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && !!pickMime() && (typeof window === 'undefined' || window.isSecureContext !== false);
  const ctx = () => ({ today: todayInSantiago(), executives, products });

  function releaseMic() {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      discard.current = true;
      readId.current++;
      if (rec.current?.state === 'recording') rec.current.stop();
      releaseMic();
    };
  }, []);

  // Tope de duración: se corta solo y se lee lo grabado.
  useEffect(() => { if (state === 'recording' && secs >= MAX_SEC) stop(); }, [secs, state]); // eslint-disable-line react-hooks/exhaustive-deps

  async function start() {
    setError(null);
    setState('starting');
    discard.current = false;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!alive.current) { s.getTracks().forEach((t) => t.stop()); return; }
      stream.current = s;
      const mimeType = pickMime()!;
      const r = new MediaRecorder(s, { mimeType });
      chunks.current = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
      r.onstop = () => {
        releaseMic();
        if (discard.current || !alive.current) { setState('idle'); return; }
        const audio = new Blob(chunks.current, { type: mimeType.split(';')[0] });
        if (audio.size < MIN_BYTES) { setState('idle'); setError('La grabación quedó vacía. Mantenga el teléfono cerca y hable unos segundos antes de tocar «Listo».'); return; }
        setLastAudio(audio);
        void read({ audio });
      };
      rec.current = r;
      // Con timeslice el navegador entrega trozos durante la grabación: en
      // Safari, sin él, a veces el único trozo llega vacío.
      r.start(1000);
      const t0 = Date.now();
      setSecs(0); setState('recording');
      timer.current = window.setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 250);
    } catch (e) {
      releaseMic();
      setState('idle');
      setError(micError(e));
    }
  }

  function stop() {
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    if (rec.current?.state === 'recording') rec.current.stop();
  }

  function cancelRecording() {
    discard.current = true;
    stop();
  }

  async function read(input: { audio?: Blob; text?: string }) {
    const id = ++readId.current;
    setState('reading'); setError(null);
    try {
      const audio = input.audio ? { base64: await blobToBase64(input.audio), mimeType: input.audio.type || 'audio/webm' } : undefined;
      const d = await readDictatedOpportunity({ audio, text: input.text }, ctx());
      if (id !== readId.current) return;
      onRead(d);
    } catch (e) {
      if (id !== readId.current) return;
      // Texto: se ordena igual, sin IA. Audio: se guarda para reintentar.
      if (input.text) { onRead({ ...localDictatedOpportunity(input.text, ctx()), notes: 'Ordenado sin IA: revise los datos.' }); return; }
      const msg = e instanceof Error && /tardó/.test(e.message) ? e.message : 'No se pudo leer el audio (sin conexión o el servicio no respondió).';
      setError(`${msg} Puede reintentar con el mismo audio o escribir la oportunidad.`);
      setState('idle');
    }
  }

  function cancelReading() {
    readId.current++;
    setState('idle');
  }

  const busy = state === 'recording' || state === 'reading' || state === 'starting';

  return (
    <ModalShell title="Dictar oportunidad" eyebrow="Oportunidades" onClose={() => { if (state === 'recording') cancelRecording(); onClose(); }} lockBackdrop={busy || !!text.trim()}>
      <div className="space-y-4">
        {state !== 'reading' && <p className="text-sm text-charcoal-600">Diga a quién se asigna, el cliente, qué se busca y cuándo. Por ejemplo: «Que Rafael visite al Bistró Ñuñoa el jueves para ofrecer guanciale y prosciutto; preguntar por el chef Martín».</p>}

        {canRecord && (state === 'idle' || state === 'starting') && (
          <div className="flex flex-col items-center gap-2 py-1">
            <button type="button" onClick={start} disabled={state === 'starting'} className="w-24 h-24 rounded-full bg-red-600 text-white text-4xl shadow-lift active:scale-95 transition disabled:opacity-60" aria-label="Empezar a grabar">🎤</button>
            <p className="text-xs text-charcoal-500">{state === 'starting' ? 'Abriendo el micrófono…' : 'Toque para grabar'}</p>
          </div>
        )}

        {state === 'recording' && (
          <div className="flex flex-col items-center gap-3 py-1" aria-live="polite">
            <button type="button" onClick={stop} className="w-24 h-24 rounded-full bg-charcoal-900 text-white text-base font-semibold shadow-lift animate-pulse" aria-label="Terminar la grabación">Listo</button>
            <p className="text-sm text-charcoal-700 tabular-nums"><span className="inline-block w-2 h-2 rounded-full bg-red-600 mr-1.5 align-middle" />Grabando {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')} <span className="text-charcoal-300">/ 2:00</span></p>
            <button type="button" onClick={cancelRecording} className="text-xs underline text-charcoal-500">Descartar y volver</button>
          </div>
        )}

        {state === 'reading' && (
          <div className="flex flex-col items-center gap-3 py-6" aria-live="polite">
            <span className="w-8 h-8 rounded-full border-2 border-charcoal-200 border-t-brass-500 animate-spin" aria-hidden />
            <p className="text-sm text-charcoal-700">Leyendo la oportunidad…</p>
            <button type="button" onClick={cancelReading} className="text-xs underline text-charcoal-500">Cancelar</button>
          </div>
        )}

        {error && (
          <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-2.5 text-sm space-y-2" role="alert">
            <p>{error}</p>
            {lastAudio && state === 'idle' && <Button size="sm" variant="secondary" onClick={() => read({ audio: lastAudio })}>Reintentar con el mismo audio</Button>}
          </div>
        )}

        {state === 'idle' && (
          <div>
            <label htmlFor="dictado-texto" className="eyebrow block mb-1">{canRecord ? 'O escríbala (también sirve el micrófono del teclado)' : 'Escriba la oportunidad (puede usar el micrófono del teclado)'}</label>
            <textarea id="dictado-texto" value={text} onChange={(e) => setText(e.target.value)} rows={3} className="field h-auto py-2 text-base resize-none" placeholder="Rafael visita Bistró Ñuñoa el jueves: guanciale y prosciutto…" enterKeyHint="done" />
            <Button variant="secondary" className="w-full mt-2" disabled={!text.trim()} onClick={() => read({ text: text.trim() })}>Ordenar el texto</Button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
