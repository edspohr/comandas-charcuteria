import { PRICE_LIST_TEXT, type PriceList } from '@/domain/types';

// Selector de lista de precios del pedido: mayorista (por defecto) o detalle.
export default function PriceListToggle({ value, onChange }: { value: PriceList; onChange: (v: PriceList) => void }) {
  return (
    <div className="mb-4">
      <span className="eyebrow block mb-1">Precio</span>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Lista de precios">
        {(['mayorista', 'detalle'] as const).map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={value === l}
            onClick={() => onChange(l)}
            className={'h-10 rounded-md border text-sm font-medium uppercase tracking-display transition ' +
              (value === l ? 'bg-charcoal-900 text-cream-50 border-charcoal-900' : 'bg-white border-charcoal-200 text-charcoal-500 hover:border-charcoal-300')}
          >
            {PRICE_LIST_TEXT[l]}
          </button>
        ))}
      </div>
      {value === 'detalle' && <span className="text-xs text-charcoal-500">Precios de la lista tienda de Bsale.</span>}
    </div>
  );
}
