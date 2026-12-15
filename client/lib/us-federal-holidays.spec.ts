import { describe, it, expect } from "vitest";
import { usFederalHolidays, mergeHolidays } from "./us-federal-holidays";

describe("usFederalHolidays", () => {
  it("computes 2027 holidays including observed shifts", () => {
    const byLabel = Object.fromEntries(
      usFederalHolidays(2027).map((h) => [h.label, h.date]),
    );
    expect(byLabel["Martin Luther King Jr. Day"]).toBe("2027-01-18");
    expect(byLabel["Memorial Day"]).toBe("2027-05-31");
    expect(byLabel["Thanksgiving"]).toBe("2027-11-25");
    // Jun 19 2027 is a Saturday → Friday 18th
    expect(byLabel["Juneteenth (observed)"]).toBe("2027-06-18");
    // Jul 4 2027 is a Sunday → Monday 5th
    expect(byLabel["Independence Day (observed)"]).toBe("2027-07-05");
    // Dec 25 2027 is a Saturday → Friday 24th
    expect(byLabel["Christmas Day (observed)"]).toBe("2027-12-24");
  });

  it("returns 11 sorted dates", () => {
    const list = usFederalHolidays(2026);
    expect(list).toHaveLength(11);
    expect([...list].map((h) => h.date)).toEqual(
      list.map((h) => h.date).sort(),
    );
  });

  it("merges without duplicating dates and keeps existing labels", () => {
    const merged = mergeHolidays(
      [{ date: "2027-11-25", label: "Office closed" }],
      usFederalHolidays(2027),
    );
    expect(merged).toHaveLength(11);
    expect(merged.find((h) => h.date === "2027-11-25")?.label).toBe(
      "Office closed",
    );
  });
});
