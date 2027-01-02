// Calendar dates only. UTC keeps local daylight-saving changes out of the arithmetic.
export function calculateExpirationDate(production: string, shelf: { value: number; unit: string }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(production) || !Number.isSafeInteger(shelf.value) || shelf.value < 1) return "";
  const date = new Date(production + "T00:00:00Z");
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== production) return "";

  if (shelf.unit === "day") {
    date.setUTCDate(date.getUTCDate() + shelf.value - 1);
  } else if (shelf.unit === "month" || shelf.unit === "year") {
    const months = shelf.value * (shelf.unit === "year" ? 12 : 1);
    const day = date.getUTCDate();
    // Day zero is the previous month's end. Clamp missing anniversaries to month end.
    date.setUTCMonth(date.getUTCMonth() + months + 1, 0);
    if (day <= date.getUTCDate()) date.setUTCDate(day - 1);
  } else return "";

  return Number.isFinite(date.getTime()) && date.getUTCFullYear() <= 9999
    ? date.toISOString().slice(0, 10) : "";
}
