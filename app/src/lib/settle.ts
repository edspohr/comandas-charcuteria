// Junta llamadas seguidas en una sola, `ms` después de la última.
export function settle<A extends unknown[]>(run: (...args: A) => void, ms: number): (...args: A) => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...args) => { clearTimeout(t); t = setTimeout(() => run(...args), ms); };
}
