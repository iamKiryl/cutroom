const clocks = new Map<string, Intl.NumberFormat>();
export function formatSeconds(
  seconds: number,
  language: string,
  precision = 2,
) {
  const key = language + precision;
  let formatter = clocks.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language, {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
      useGrouping: false,
    });
    clocks.set(key, formatter);
  }
  return formatter.format(seconds);
}
