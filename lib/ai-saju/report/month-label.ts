export function monthLabel(
  startSeoul: string,
  sajuYear: number,
): string | null {
  const matched = /^(\d{4})-(\d{2})-\d{2} \d{2}:\d{2}$/.exec(startSeoul);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  if (month < 1 || month > 12) return null;
  if (year === sajuYear + 1 && month === 1) return "이듬해 1월";
  return `${month}월`;
}
