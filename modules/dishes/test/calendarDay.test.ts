import { describe, expect, it } from "vitest";
import { addDays, todayIn } from "../src/calendarDay.ts";

const SAO_PAULO = "America/Sao_Paulo";

describe("todayIn", () => {
  it("is still the 1st in São Paulo at 02:59 UTC on the 2nd", () => {
    expect(todayIn(SAO_PAULO, new Date("2026-12-02T02:59:59Z"))).toBe("2026-12-01");
  });

  it("becomes the 2nd in São Paulo at 03:00 UTC on the 2nd", () => {
    expect(todayIn(SAO_PAULO, new Date("2026-12-02T03:00:00Z"))).toBe("2026-12-02");
  });
});

describe("addDays", () => {
  it("adds 21 days across a month and year end", () => {
    expect(addDays("2026-12-20", 21)).toBe("2027-01-10");
  });

  it("adds days across a leap day", () => {
    expect(addDays("2028-02-20", 21)).toBe("2028-03-12");
  });
});
