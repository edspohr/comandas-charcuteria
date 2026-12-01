import { type OpportunityStatus } from '@/domain/opportunities';

export const STATUS_TONE: Record<OpportunityStatus, 'ok' | 'warn' | 'bad' | 'muted' | 'info'> = {
  abierta: 'info', en_gestion: 'info', postergada: 'muted', ganada: 'ok', perdida: 'bad',
};
