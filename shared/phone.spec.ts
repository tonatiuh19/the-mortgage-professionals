import { describe, expect, it } from "vitest";
import { formatUsPhoneInput, isValidOptionalUsPhone, normalizeOptionalUsPhone } from "./phone";

describe("optional US phone", () => {
  it.each(["", "   ", "(562) 665-4132", "562-665-4132", "5626654132", "+1 562 665 4132", "1 (562) 665-4132"])("accepts %j", (v) =>
    expect(isValidOptionalUsPhone(v)).toBe(true));
  it.each(["555", "562665413", "56266541321", "+44 20 7946 0958", "562-665-413x", "abc"])("rejects %j", (v) =>
    expect(isValidOptionalUsPhone(v)).toBe(false));
  it("formats while typing", () => {
    expect(formatUsPhoneInput("5")).toBe("(5");
    expect(formatUsPhoneInput("5626")).toBe("(562) 6");
    expect(formatUsPhoneInput("5626654132")).toBe("(562) 665-4132");
    expect(formatUsPhoneInput("15626654132")).toBe("(562) 665-4132");
    expect(formatUsPhoneInput("")).toBe("");
  });
  it("normalizes for submit", () => {
    expect(normalizeOptionalUsPhone("")).toBeNull();
    expect(normalizeOptionalUsPhone("+1 562.665.4132")).toBe("(562) 665-4132");
  });
});
