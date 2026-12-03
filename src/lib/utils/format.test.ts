import { describe, expect, it } from "vitest";
import { formatCount, formatINR, formatTimestampIST } from "./format";

describe("format utilities", () => {
  it("formats INR values using Indian numbering format", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
    expect(formatINR(0)).toBe("₹0");
    expect(formatINR(null)).toBe("—");
    expect(formatINR(undefined)).toBe("—");
    expect(formatINR(Number.NaN)).toBe("—");
  });

  it("formats counts safely", () => {
    expect(formatCount(100000)).toBe("1,00,000");
    expect(formatCount(null)).toBe("—");
  });

  it("formats valid ISO timestamps in IST and guards invalid input", () => {
    expect(formatTimestampIST(null)).toBe("—");
    expect(formatTimestampIST("not-a-date")).toBe("—");
    const formatted = formatTimestampIST("2026-12-03T10:00:00.000Z");
    expect(formatted).toContain("2026");
  });
});
