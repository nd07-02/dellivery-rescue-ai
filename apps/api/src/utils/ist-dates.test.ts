import { describe, expect, it } from "vitest";
import { formatIstDate, getValidReattemptDates, isSundayIst } from "./ist-dates";

describe("IST date helper", () => {
  it("formats dates in Asia/Kolkata timezone", () => {
    // 2026-12-21T20:00:00Z is 2026-12-22 01:30 IST
    expect(formatIstDate(new Date("2026-12-21T20:00:00Z"))).toBe("2026-12-22");
  });

  it("returns today..+3 IST excluding Sundays", () => {
    // 2026-12-19 is Saturday; +1 (2026-12-20) is Sunday and must be excluded
    const dates = getValidReattemptDates(new Date("2026-12-19T06:00:00Z"));
    expect(dates).toEqual(["2026-12-19", "2026-12-21", "2026-12-22"]);
    expect(dates.some((d) => isSundayIst(d))).toBe(false);
  });
});
