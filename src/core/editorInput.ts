const AUTO_PAIR_CLOSERS = new Set([')', ']', '}', '"', "'", '*', '_'])

export function shouldSkipExistingCloser(
  data: string,
  value: string,
  start: number,
  hasSelection: boolean,
): boolean {
  return data.length === 1
    && !hasSelection
    && AUTO_PAIR_CLOSERS.has(data)
    && value[start] === data
}
