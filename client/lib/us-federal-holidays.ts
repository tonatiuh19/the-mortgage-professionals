/**
 * US federal holidays for a given year, as `PhoneLineHoliday` rows
 * (YYYY-MM-DD). Fixed-date holidays that land on a weekend use the observed
 * weekday (Sat → Fri, Sun → Mon), which is when offices actually close.
 */
import type { PhoneLineHoliday } from "@shared/phone-lines";

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

/** nth (1-based) `weekday` (0 = Sun) of a month; n = -1 → last. */
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month, 1));
    const offset = (weekday - first.getUTCDay() + 7) % 7;
    return new Date(Date.UTC(year, month, 1 + offset + (n - 1) * 7));
  }
  const last = new Date(Date.UTC(year, month + 1, 0));
  const offset = (last.getUTCDay() - weekday + 7) % 7;
  return new Date(Date.UTC(year, month, last.getUTCDate() - offset));
}

function observed(year: number, month: number, day: number, label: string) {
  const d = new Date(Date.UTC(year, month, day));
  const dow = d.getUTCDay();
  if (dow === 6) {
    d.setUTCDate(d.getUTCDate() - 1);
    return { date: iso(d), label: `${label} (observed)` };
  }
  if (dow === 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    return { date: iso(d), label: `${label} (observed)` };
  }
  return { date: iso(d), label };
}

export function usFederalHolidays(year: number): PhoneLineHoliday[] {
  const list: PhoneLineHoliday[] = [
    observed(year, 0, 1, "New Year's Day"),
    {
      date: iso(nthWeekday(year, 0, 1, 3)),
      label: "Martin Luther King Jr. Day",
    },
    { date: iso(nthWeekday(year, 1, 1, 3)), label: "Presidents' Day" },
    { date: iso(nthWeekday(year, 4, 1, -1)), label: "Memorial Day" },
    observed(year, 5, 19, "Juneteenth"),
    observed(year, 6, 4, "Independence Day"),
    { date: iso(nthWeekday(year, 8, 1, 1)), label: "Labor Day" },
    { date: iso(nthWeekday(year, 9, 1, 2)), label: "Columbus Day" },
    observed(year, 10, 11, "Veterans Day"),
    { date: iso(nthWeekday(year, 10, 4, 4)), label: "Thanksgiving" },
    observed(year, 11, 25, "Christmas Day"),
  ];
  // Observed New Year's can fall on Dec 31 of the previous year — keep it anyway.
  return list.sort((a, b) => a.date.localeCompare(b.date));
}

/** Merge holiday lists by date (existing labels win), sorted. */
export function mergeHolidays(
  existing: PhoneLineHoliday[],
  added: PhoneLineHoliday[],
): PhoneLineHoliday[] {
  const map = new Map<string, PhoneLineHoliday>();
  for (const h of added) map.set(h.date, h);
  for (const h of existing) map.set(h.date, h);
  return Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date));
}
