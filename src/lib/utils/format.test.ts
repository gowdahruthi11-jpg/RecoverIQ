import { describe, expect, it } from "vitest";
import { toBigIntPaise } from "@/types/phase2";
import {
  formatBpsPercent,
  formatCount,
  formatINR,
  formatPaiseINR,
  formatTimestampIST,
  rupeesInputToPaiseString,
} from "./format";

describe("format utilities & safe integer-paise math", () => {
  it("formats INR values using Indian numbering format", () => {
    expect(formatINR(125000)).toBe("₹1,25,000");
    expect(formatINR(0)).toBe("₹0");
    expect(formatINR(null)).toBe("—");
    expect(formatINR(undefined)).toBe("—");
    expect(formatINR(Number.NaN)).toBe("—");
  });

  it("formats integer paise without floating-point precision loss", () => {
    expect(formatPaiseINR(12500000)).toBe("₹1,25,000");
    expect(formatPaiseINR(507550)).toBe("₹5,075.50");
    expect(formatPaiseINR(507500, { showPaise: true })).toBe("₹5,075.00");
    expect(formatPaiseINR("900719925474099305")).toBe("₹9,00,71,99,25,47,40,993.05");
    expect(formatPaiseINR(-25075)).toBe("-₹250.75");
    expect(formatPaiseINR(null)).toBe("—");
  });

  it("rejects unsafe float or non-integer paise inputs in toBigIntPaise", () => {
    expect(toBigIntPaise("1050")).toBe(BigInt(1050));
    expect(toBigIntPaise(BigInt(999))).toBe(BigInt(999));
    expect(() => toBigIntPaise(10.5)).toThrow(/Unsafe integer paise/);
    expect(() => toBigIntPaise(Number.MAX_SAFE_INTEGER + 1)).toThrow(
      /Unsafe integer paise/
    );
    expect(() => toBigIntPaise("100.50")).toThrow(/Invalid integer paise/);
  });

  it("formats basis points cleanly using integer division", () => {
    expect(formatBpsPercent(1250)).toBe("12.50%");
    expect(formatBpsPercent(805)).toBe("8.05%");
    expect(formatBpsPercent(0)).toBe("0.00%");
    expect(formatBpsPercent(null)).toBe("—");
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

  it("parses decimal INR strings to integer paise without floating point drift", () => {
    expect(rupeesInputToPaiseString("100000")).toBe("10000000");
    expect(rupeesInputToPaiseString("1,25,000.5")).toBe("12500050");
    expect(rupeesInputToPaiseString("8884.88")).toBe("888488");
    expect(rupeesInputToPaiseString("12.345")).toBeNull();
    expect(rupeesInputToPaiseString("-50")).toBeNull();
  });
});
