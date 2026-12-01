// Botón de filtro (Tablero, Clientes, Oportunidades, categorías del pedido).
export default function Chip({ active, onClick, children, tone }: { active: boolean; onClick: () => void; children: React.ReactNode; tone?: 'red' }) {
  const on = tone === 'red' ? 'bg-red-700 border-red-700 text-white' : 'bg-charcoal-900 border-charcoal-900 text-cream-50';
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={'shrink-0 whitespace-nowrap rounded-md px-2.5 py-1.5 text-[11px] uppercase tracking-display font-medium border transition ' + (active ? on : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')}>
      {children}
    </button>
  );
}
