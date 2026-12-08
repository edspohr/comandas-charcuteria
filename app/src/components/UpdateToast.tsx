import { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

// Busca versión nueva cada 15 minutos y la aplica sola cuando el usuario
// deja la pestaña (cambia de pestaña o de app): un equipo quedó con una
// versión de noviembre durante el go-live (07-12) y creó pedidos sin precio.
// Los borradores viven en localStorage, así que recargar no pierde trabajo.
const CHECK_EVERY_MS = 15 * 60_000;

export default function UpdateToast() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (reg) setInterval(() => { reg.update().catch(() => undefined); }, CHECK_EVERY_MS);
    },
    onRegisterError(err) { console.warn('[sw] register error', err); },
  });

  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!needRefresh) return;
    const apply = () => { void updateServiceWorker(true); };
    // Pestaña oculta o recién vuelta: nadie está escribiendo en este instante.
    if (document.visibilityState === 'hidden') { apply(); return; }
    const onVis = () => apply();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [needRefresh, updateServiceWorker]);

  if (!needRefresh || dismissed) return null;

  return (
    <div className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-40 card p-4 border-brass-500 bg-cream-50 shadow-lift">
      <p className="eyebrow">Actualización disponible</p>
      <p className="text-sm text-charcoal-700 mt-1 mb-3">
        Hay una versión nueva de Comandas. Recargue para verla.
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
