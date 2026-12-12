import { toBigIntPaise, type PaiseInput } from "@/types/phase2";

/**
 * Formats an INR currency amount (in whole rupees) using the Indian numbering system.
 * Returns a placeholder when no numeric value is present.
 */
export function formatINR(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "—";
  }

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Formats an integer minor-unit (paise) amount using exact BigInt division
 * with zero floating-point arithmetic.
 */
export function formatPaiseINR(
  paise: PaiseInput | null | undefined,
  options: { showPaise?: boolean } = {}
): string {
  if (paise === null || paise === undefined) {
    return "—";
  }
  if (typeof paise === "number" && Number.isNaN(paise)) {
    return "—";
  }

  let amountBigInt: bigint;
  try {
    amountBigInt = toBigIntPaise(paise);
  } catch {
    return "—";
  }

  const isNegative = amountBigInt < BigInt(0);
  const abs = isNegative ? -amountBigInt : amountBigInt;
  const wholeRupees = abs / BigInt(100);
  const remainderPaise = Number(abs % BigInt(100));

  const rupeeFormatted = new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(wholeRupees);

  const showPaise = options.showPaise ?? remainderPaise !== 0;
  const paiseSuffix = showPaise
    ? `.${String(remainderPaise).padStart(2, "0")}`
    : "";

  return `${isNegative ? "-" : ""}₹${rupeeFormatted}${paiseSuffix}`;
}

/**
 * Converts a non-negative INR decimal string (up to 2 decimal places) into exact
 * integer paise string using pure string parsing without floating-point arithmetic.
 */
export function rupeesInputToPaiseString(input: string): string | null {
  const cleaned = input.trim().replaceAll(",", "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) {
    return null;
  }
  const rupeesPart = BigInt(match[1]);
  const paisePart = BigInt((match[2] ?? "").padEnd(2, "0"));
  return (rupeesPart * BigInt(100) + paisePart).toString();
}

/**
 * Formats an interest rate stored in integer basis points (e.g. 1250 bps -> "12.50%").
 */
export function formatBpsPercent(bps: number | null | undefined): string {
  if (
    bps === null ||
    bps === undefined ||
    Number.isNaN(bps) ||
    !Number.isInteger(bps)
  ) {
    return "—";
  }

  const sign = bps < 0 ? "-" : "";
  const abs = Math.abs(bps);
  const whole = Math.trunc(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, "0")}%`;
}

/**
 * Formats an integer or decimal count using en-IN grouping.
 */
export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "—";
  }

  return new Intl.NumberFormat("en-IN").format(value);
}

/**
 * Formats an ISO timestamp string into IST display text.
 */
export function formatTimestampIST(isoString: string | null | undefined): string {
  if (!isoString) {
    return "—";
  }

  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(parsed);
}
