import { Component, type ErrorInfo, type ReactNode } from 'react';
import Button from '@/components/ui/Button';

// Red de contención (01-12-2026): un error al dibujar una pantalla dejaba
// la app en blanco y había que cerrarla. Ahora la pantalla que falla muestra
// un aviso con «Reintentar» / «Recargar» y el resto (menú, barra inferior,
// sesión) sigue funcionando. AppShell pone una por ruta (resetKey = ruta:
// al navegar se limpia sola) y main.tsx una general.
//
// Caso frecuente tras un despliegue: el teléfono tiene abierta la versión
// anterior y pide un trozo de código que ya no existe. Eso no es un error de
// la pantalla: basta recargar, y se dice así.

const isStaleChunk = (e: Error) =>
  /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(e.message) || e.name === 'ChunkLoadError';

export default class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string; fullPage?: boolean }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[pantalla]', error, info.componentStack);
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const stale = isStaleChunk(error);
    return (
      <div className={this.props.fullPage ? 'min-h-screen flex items-center justify-center p-4 bg-cream-50' : 'py-10'} role="alert">
        <div className="card max-w-md mx-auto p-5 text-center space-y-3">
          <p className="eyebrow text-brass-700">{stale ? 'Versión nueva' : 'Algo falló'}</p>
          <p className="text-sm text-charcoal-700">
            {stale
              ? 'Se publicó una versión nueva de Comandas. Recargue para seguir; no se pierde nada de lo guardado.'
              : 'Esta pantalla tuvo un problema. Lo guardado está a salvo: puede reintentar, recargar o ir a otra sección.'}
          </p>
          <div className="flex justify-center gap-2 pt-1">
            {!stale && <Button variant="secondary" onClick={() => this.setState({ error: null })}>Reintentar</Button>}
            <Button onClick={() => window.location.reload()}>Recargar</Button>
          </div>
          {!stale && <p className="text-[11px] text-charcoal-300 break-words">{error.message}</p>}
        </div>
      </div>
    );
  }
}
