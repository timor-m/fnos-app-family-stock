import type {Subscription} from '../types/api';

// Subscription calendar date logic.
//
// Occurrence projection intentionally mirrors the server forecast in
// packages/server/services/subscription-billing.service.ts (`schedule`):
// weekly steps 7 days from nextPaymentDate; monthly/quarterly/yearly step
// whole months and clamp to the billing anchor day at month end
// (Jan 31 -> Feb 28 -> Mar 31). The API does not expose billingAnchorDay,
// so the anchor is inferred as the larger day-of-month of nextPaymentDate
// and renewalDate (the server-computed following payment); that recovers
// the anchor in the common clamped cases (Feb 28 -> Mar 31).
//
// Only occurrences on/after nextPaymentDate are projected: the calendar is
// an upcoming-payment view, not a payment history. Cancelled and lifetime
// subscriptions never appear. A trial without auto-renew shows only its
// trial-end date (no projected payments after it), matching the forecast
// exclusion while still surfacing the date the user must act on.

export type CalendarEntry = {
  item: Subscription;
  date: string; // YYYY-MM-DD
  overdue: boolean; // the unpaid nextPaymentDate itself is before today
  trialEnd: boolean;
};

export type CalendarCell = {date: string; day: number; inMonth: boolean};

export type MonthSummary = {
  totals: Array<{currency: string; amountCents: number}>; // all occurrences in the month
  remainingTotals: Array<{currency: string; amountCents: number}>; // occurrences on/after today
  count: number;
  remainingCount: number;
  overdueCount: number; // active subscriptions whose nextPaymentDate is before today
};

const pad = (value: number) => String(value).padStart(2, '0');
export const dateKey = (year: number, month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
export const monthKey = (year: number, month: number) => `${year}-${pad(month)}`;

export function shiftMonth(year: number, month: number, delta: number) {
  const index = year * 12 + (month - 1) + delta;
  return {year: Math.floor(index / 12), month: (index % 12) + 1};
}

const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/**
 * Decide a month change from a horizontal drag/swipe: dragging left goes to
 * the next month (+1), dragging right to the previous (-1). Returns 0 when
 * the gesture is too short or mostly vertical (page scroll), so the caller
 * can rebound instead of switching.
 */
export function swipeMonthDelta(deltaX: number, deltaY: number, threshold = 48): -1 | 0 | 1 {
  if (Math.abs(deltaX) < threshold || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return 0;
  return deltaX < 0 ? 1 : -1;
}

/** Monday-first grid covering the whole month (5 or 6 weeks). */
export function calendarGrid(year: number, month: number): CalendarCell[] {
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // Mon=0
  const total = daysInMonth(year, month);
  const weeks = Math.ceil((firstWeekday + total) / 7);
  const cells: CalendarCell[] = [];
  for (let index = 0; index < weeks * 7; index++) {
    const offset = index - firstWeekday + 1;
    if (offset < 1) {
      const prev = shiftMonth(year, month, -1);
      const day = daysInMonth(prev.year, prev.month) + offset;
      cells.push({date: dateKey(prev.year, prev.month, day), day, inMonth: false});
    } else if (offset > total) {
      const next = shiftMonth(year, month, 1);
      const day = offset - total;
      cells.push({date: dateKey(next.year, next.month, day), day, inMonth: false});
    } else {
      cells.push({date: dateKey(year, month, offset), day: offset, inMonth: true});
    }
  }
  return cells;
}

function anchorDay(item: Subscription) {
  const next = Number(item.nextPaymentDate?.slice(8, 10)) || 1;
  const renewal = Number(item.renewalDate?.slice(8, 10)) || 0;
  return Math.max(next, renewal);
}

/** Projected payment dates of one subscription inside the given month. */
export function paymentDatesInMonth(item: Subscription, year: number, month: number): string[] {
  if (item.status !== 'active' || item.cycle === 'lifetime' || !item.nextPaymentDate) return [];
  const next = item.nextPaymentDate;
  const from = dateKey(year, month, 1);
  const to = dateKey(year, month, daysInMonth(year, month));
  if (item.isTrial && !item.autoRenew) return next >= from && next <= to ? [next] : [];
  if (item.cycle === 'weekly') {
    const start = Date.parse(`${next}T00:00:00Z`);
    const first = start + Math.max(0, Math.ceil((Date.parse(`${from}T00:00:00Z`) - start) / 604800000)) * 604800000;
    const dates: string[] = [];
    for (let time = first; time <= Date.parse(`${to}T00:00:00Z`); time += 604800000) {
      dates.push(new Date(time).toISOString().slice(0, 10));
    }
    return dates;
  }
  const step = {monthly: 1, quarterly: 3, yearly: 12}[item.cycle];
  if (!step) return next >= from && next <= to ? [next] : [];
  const base = Number(next.slice(0, 4)) * 12 + Number(next.slice(5, 7)) - 1;
  const target = year * 12 + month - 1;
  if (target < base || (target - base) % step !== 0) return [];
  if (target === base) return [next];
  const day = Math.min(anchorDay(item), daysInMonth(year, month));
  return [dateKey(year, month, day)];
}

export function entriesForMonth(items: Subscription[], year: number, month: number, today: string): Map<string, CalendarEntry[]> {
  const byDate = new Map<string, CalendarEntry[]>();
  for (const item of items) {
    for (const date of paymentDatesInMonth(item, year, month)) {
      const entry: CalendarEntry = {
        item,
        date,
        overdue: date === item.nextPaymentDate && date < today,
        trialEnd: Boolean(item.isTrial) && date === item.nextPaymentDate
      };
      const rows = byDate.get(date);
      if (rows) rows.push(entry); else byDate.set(date, [entry]);
    }
  }
  for (const rows of byDate.values()) rows.sort((a, b) => b.item.amountCents - a.item.amountCents || a.item.name.localeCompare(b.item.name));
  return byDate;
}

function sumByCurrency(entries: CalendarEntry[]) {
  const sums = new Map<string, number>();
  for (const entry of entries) sums.set(entry.item.currency, (sums.get(entry.item.currency) || 0) + entry.item.amountCents);
  return [...sums.entries()].map(([currency, amountCents]) => ({currency, amountCents})).sort((a, b) => a.currency.localeCompare(b.currency));
}

export function monthSummary(items: Subscription[], year: number, month: number, today: string): MonthSummary {
  const entries = [...entriesForMonth(items, year, month, today).values()].flat();
  const remaining = entries.filter(entry => entry.date >= today);
  const overdueCount = items.filter(item =>
    item.status === 'active' && item.cycle !== 'lifetime' && item.nextPaymentDate && item.nextPaymentDate < today
  ).length;
  return {
    totals: sumByCurrency(entries),
    remainingTotals: sumByCurrency(remaining),
    count: entries.length,
    remainingCount: remaining.length,
    overdueCount
  };
}
