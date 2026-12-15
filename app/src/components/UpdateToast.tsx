import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

// Versión nueva: se busca cada 15 minutos y además apenas el equipo vuelve a
// la app (pantalla encendida, cambio de pestaña, conexión recuperada), porque
// un tablet que pasa la noche apagado no corre el intervalo (15-12: el
// tablet de armado imprimió la comanda vieja al día siguiente del deploy).
// Se aplica sola cuando el usuario deja la pestaña o después de 2 minutos sin
// tocar la pantalla. Los borradores viven en localStorage, así que recargar
// no pierde trabajo.
const CHECK_EVERY_MS = 15 * 60_000;
const IDLE_APPLY_MS = 2 * 60_000;

export default function UpdateToast() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => { reg.update().catch(() => undefined); };
      setInterval(check, CHECK_EVERY_MS);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      window.addEventListener('focus', check);
      window.addEventListener('online', check);
    },
    onRegisterError(err) { console.warn('[sw] register error', err); },
  });

  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!needRefresh) return;
    const apply = () => { void updateServiceWorker(true); };
    // Pestaña oculta o recién vuelta: nadie está escribiendo en este instante.
    if (document.visibilityState === 'hidden') { apply(); return; }
    let idle = window.setTimeout(apply, IDLE_APPLY_MS);
    const touched = () => { window.clearTimeout(idle); idle = window.setTimeout(apply, IDLE_APPLY_MS); };
    const activity = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    activity.forEach((e) => window.addEventListener(e, touched, { passive: true }));
    document.addEventListener('visibilitychange', apply);
    return () => {
      window.clearTimeout(idle);
      activity.forEach((e) => window.removeEventListener(e, touched));
      document.removeEventListener('visibilitychange', apply);
    };
  }, [needRefresh, updateServiceWorker]);

  if (!needRefresh || dismissed) return null;

  return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-40 card p-4 border-brass-500 bg-cream-50 shadow-lift">
      <p className="eyebrow">Actualización disponible</p>
      <p className="text-sm text-charcoal-700 mt-1 mb-3">
        Hay una versión nueva de Comandas. Recargue para verla; si nadie toca la pantalla, se recarga sola en 2 minutos.
      </p>
      <div className="flex gap-2">
        <button
          onClick={() => setDismissed(true)}
          className="flex-1 text-xs uppercase tracking-display text-charcoal-500 border border-charcoal-200 rounded-md py-2 hover:bg-cream-100"
        >
          Ahora no
        </button>
        <button
          onClick={() => updateServiceWorker(true)}
          className="flex-1 text-xs uppercase tracking-display bg-charcoal-900 text-cream-50 rounded-md py-2 hover:bg-charcoal-700"
        >
          Recargar
        </button>
      </div>
    </div>
  );
}
