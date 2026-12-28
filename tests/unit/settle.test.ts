import { afterEach, expect, it, vi } from 'vitest';
import { settle } from '../../app/src/lib/settle';

afterEach(() => { vi.useRealTimers(); });

it('una tanda de vinculaciones pide una sola sincronización, al terminar', () => {
  vi.useFakeTimers();
  const run = vi.fn();
  const sync = settle(run, 45_000);
  for (let i = 0; i < 100; i++) { sync('u'); vi.advanceTimersByTime(5_000); }
  expect(run).not.toHaveBeenCalled();
  vi.advanceTimersByTime(45_000);
  expect(run).toHaveBeenCalledTimes(1);
  sync('u'); vi.advanceTimersByTime(45_000);
  expect(run).toHaveBeenCalledTimes(2);
});
