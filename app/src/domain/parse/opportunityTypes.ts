import type { NextActionType } from '@/domain/opportunities';

export interface DictatedOpportunity {
  transcript: string;
  ownerName: string | null;
  clientName: string | null;
  clientRut: string | null;
  title: string | null;
  products: string[];
  actionType: NextActionType | null;
  date: string | null;     // YYYY-MM-DD
  notes: string | null;
}
