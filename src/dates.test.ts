import { describe, expect, it } from "vitest";
import { pad, prettyDate, todayIso, toIso } from "./dates";

describe("pad", () => {
  it("adds a leading zero to single digits", () => {
    expect(pad(5)).toBe("05");
    expect(pad(0)).toBe("00");
  });

  it("leaves two-digit numbers alone", () => {
    expect(pad(12)).toBe("12");
  });
});

describe("toIso", () => {
  it("formats a local date as YYYY-MM-DD", () => {
    expect(toIso(new Date(2026, 10, 29))).toBe("2026-11-29");
  });

  it("zero-pads month and day", () => {
    expect(toIso(new Date(2026, 0, 3))).toBe("2026-01-03");
  });

  it("handles the last day of the year", () => {
    expect(toIso(new Date(2026, 11, 31))).toBe("2026-12-31");
  });
});

describe("todayIso", () => {
  it("returns today's date in ISO form", () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(todayIso()).toBe(toIso(new Date()));
  });
});

describe("prettyDate", () => {
  it("mentions the day and the year of the given date", () => {
    const text = prettyDate("2026-11-29");
    expect(text).toContain("29");
    expect(text).toContain("2026");
  });

  it("reads the date in local time, so it never shifts by a day", () => {
    // 2026-03-01 must stay the 1st, whatever the time zone of the machine.
    expect(prettyDate("2026-03-01")).toContain("1");
    expect(prettyDate("2026-03-01")).not.toContain("28");
  });
});
