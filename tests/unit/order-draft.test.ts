import { describe, expect, it } from 'vitest';
import { withDraftFormats } from '../../app/src/domain/orderDraft';
import { computeLineSubtotal } from '../../app/src/lib/pricing';
import type { Product, ProductFormat } from '../../app/src/domain/types';
const product:Product={id:'p',name:'Producto QA',category:'qa',active:true,discontinued:false,formats:[{formatId:'kg',label:'Kg',unit:'kg',pricePerKgCLP:1000}]};
describe('valorización de pedidos pegados o repetidos',()=>{
 it('recupera el precio desde producto y formato',()=>{const source:Array<{productId:string;formatId:string;qty:number;format?:ProductFormat}>=[{productId:'p',formatId:'kg',qty:3}];const lines=withDraftFormats(source,[product]);expect(lines[0].format).toEqual(product.formats[0]);expect(computeLineSubtotal(lines[0].format!,lines[0].qty)).toBe(3000);});
 it('conserva un precio ya mostrado y no altera muestras',()=>{const lines=[{productId:'p',formatId:'kg',format:{...product.formats[0],pricePerKgCLP:900}},{productId:'p',formatId:'kg',sample:true}];expect(withDraftFormats(lines,[product])).toBe(lines);});
 it('espera al catálogo y sólo modifica el borrador una vez',()=>{const lines=[{productId:'p',formatId:'kg'}];expect(withDraftFormats(lines,[])).toBe(lines);const filled=withDraftFormats(lines,[product]);expect(withDraftFormats(filled,[product])).toBe(filled);});
});

import { applyFormatPicks } from '../../app/src/domain/orderDraft';
describe('varios formatos del mismo producto', () => {
  const prod = { id: 'pastrami-vacuno', name: 'Pastrami de Vacuno' };
  const lam = { formatId: 'granel-kg', label: 'Granel laminado (kg)', unit: 'kg' as const, pricePerKgCLP: 21000 };
  const sac = { formatId: 'sachet-200g', label: 'Sachet 200 g', unit: 'unidad' as const, priceCLP: 4200 };
  it('agrega todos los formatos elegidos, no solo el último', () => {
    const out = applyFormatPicks([], prod, [{ format: lam, qty: 2 }, { format: sac, qty: 10 }]);
    expect(out.map((l) => [l.formatId, l.qty])).toEqual([['granel-kg', 2], ['sachet-200g', 10]]);
  });
  it('actualiza y quita sin tocar otros productos', () => {
    const other = { productId: 'coppa', productName: 'Coppa', formatId: 'pieza', formatLabel: 'Pieza', unit: 'unidad' as const, qty: 1 };
    const start = applyFormatPicks([other], prod, [{ format: lam, qty: 2 }, { format: sac, qty: 10 }]);
    const out = applyFormatPicks(start, prod, [{ format: lam, qty: 0 }, { format: sac, qty: 5 }]);
    expect(out.map((l) => [l.productId, l.formatId, l.qty])).toEqual([['coppa', 'pieza', 1], ['pastrami-vacuno', 'sachet-200g', 5]]);
  });
});
