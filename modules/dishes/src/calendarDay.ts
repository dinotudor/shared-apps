/** A calendar day, "YYYY-MM-DD": the way PostgreSQL's `date` reads and writes it. */
export type CalendarDay = string;

/** The calendar day it is at `now` in `timeZone`. */
export const todayIn = (timeZone: string, now: Date): CalendarDay =>
  // en-CA formats a date as YYYY-MM-DD.
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

/** The calendar day `days` after `day`. Computed in UTC, where every day has 24 hours. */
export const addDays = (day: CalendarDay, days: number): CalendarDay => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
