// Calendar days as "YYYY-MM-DD" strings, the way PostgreSQL's `date` reads and writes them.

/** The calendar day it is at `now` in `timeZone`. */
export const todayIn = (timeZone: string, now: Date): string =>
  // en-CA formats a date as YYYY-MM-DD.
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** The calendar day `days` after `day`. Computed in UTC, where every day has 24 hours. */
export const addDays = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
