import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { describeFirestoreError } from '@/lib/errors';
import type { Product } from '@/domain/types';
import { withBulkFormat } from '@/domain/bulkFormats';

export function useProducts(): { products: Product[]; loading: boolean; error: string | null } {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'products'),
      (snap) => {
        const list: Product[] = [];
        // Granel por peso para todos los productos (domain/bulkFormats.ts).
        snap.forEach((d) => list.push(withBulkFormat(d.data() as Product)));
        list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
        setProducts(list);
        setError(null);
        setLoading(false);
      },
      (err) => { setError(describeFirestoreError(err)); setLoading(false); },
    );
    return unsub;
  }, []);

  return { products, loading, error };
}
