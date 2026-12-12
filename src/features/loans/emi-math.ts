const FIXED_POINT_SCALE = BigInt("1000000000000000000"); // 10^18
const BPS_PER_YEAR_MONTHLY = BigInt(120000); // 12 months * 10,000 bps

function mulScaledHalfUp(a: bigint, b: bigint): bigint {
  return (a * b + FIXED_POINT_SCALE / BigInt(2)) / FIXED_POINT_SCALE;
}

function powScaled(baseScaled: bigint, exponent: number): bigint {
  let result = FIXED_POINT_SCALE;
  let base = baseScaled;
  let exp = exponent;

  while (exp > 0) {
    if (exp % 2 === 1) {
      result = mulScaledHalfUp(result, base);
    }
    exp = Math.floor(exp / 2);
    if (exp > 0) {
      base = mulScaledHalfUp(base, base);
    }
  }

  return result;
}

/**
 * Computes standard reducing-balance monthly EMI in integer paise using
 * fixed-point BigInt arithmetic (10^18 scale) with half-up rounding.
 * Never uses floating-point arithmetic.
 */
export function computeIntegerEmiPaise(params: {
  principalPaise: bigint;
  interestRateBps: number;
  tenureMonths: number;
}): bigint {
  const { principalPaise, interestRateBps, tenureMonths } = params;

  if (principalPaise <= BigInt(0)) {
    throw new Error("principalPaise must be greater than zero");
  }
  if (!Number.isInteger(tenureMonths) || tenureMonths <= 0) {
    throw new Error("tenureMonths must be a positive integer");
  }
  if (
    !Number.isInteger(interestRateBps) ||
    interestRateBps < 0 ||
    interestRateBps > 100000
  ) {
    throw new Error("interestRateBps must be an integer between 0 and 100000");
  }

  const tenure = BigInt(tenureMonths);
  if (interestRateBps === 0) {
    return (principalPaise + tenure / BigInt(2)) / tenure;
  }

  const monthlyRateScaled =
    (BigInt(interestRateBps) * FIXED_POINT_SCALE) / BPS_PER_YEAR_MONTHLY;
  const onePlusR = FIXED_POINT_SCALE + monthlyRateScaled;
  const powN = powScaled(onePlusR, tenureMonths);

  const numerator = principalPaise * monthlyRateScaled * powN;
  const denominator = FIXED_POINT_SCALE * (powN - FIXED_POINT_SCALE);

  if (denominator <= BigInt(0)) {
    return (principalPaise + tenure / BigInt(2)) / tenure;
  }

  return (numerator + denominator / BigInt(2)) / denominator;
}

/**
 * Adds calendar months to an ISO YYYY-MM-DD date string with end-of-month clamping.
 */
export function addMonthsISO(isoDate: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date: "${isoDate}"`);
  }

  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);

  const totalMonths = year * 12 + monthIndex + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIndex = totalMonths % 12;

  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthIndex + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);

  return `${String(targetYear).padStart(4, "0")}-${String(
    targetMonthIndex + 1
  ).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`;
}

export interface GeneratedScheduleInstallment {
  installmentNumber: number;
  dueDate: string;
  emiAmountPaise: bigint;
  principalComponentPaise: bigint;
  interestComponentPaise: bigint;
  status: "upcoming" | "due";
}

/**
 * Computes monthly reducing-balance interest in integer paise using half-up rounding.
 * 12 months * 10,000 bps = 120,000 divisor.
 */
export function computeMonthlyInterestPaise(
  remainingPrincipalPaise: bigint,
  interestRateBps: number
): bigint {
  if (remainingPrincipalPaise <= BigInt(0) || interestRateBps <= 0) {
    return BigInt(0);
  }
  return (
    (remainingPrincipalPaise * BigInt(interestRateBps) + BigInt(60000)) /
    BPS_PER_YEAR_MONTHLY
  );
}

/**
 * Generates an integer-paise reducing-balance amortization schedule whose
 * principal components sum strictly to `principalPaise`.
 */
export function generateAmortizationSchedule(params: {
  principalPaise: bigint;
  interestRateBps: number;
  tenureMonths: number;
  emiAmountPaise?: bigint;
  firstDueDate: string;
  asOfDate: string;
}): GeneratedScheduleInstallment[] {
  const {
    principalPaise,
    interestRateBps,
    tenureMonths,
    emiAmountPaise,
    firstDueDate,
    asOfDate,
  } = params;

  if (principalPaise <= BigInt(0)) {
    throw new Error("principalPaise must be greater than zero");
  }
  if (!Number.isInteger(tenureMonths) || tenureMonths < 1 || tenureMonths > 600) {
    throw new Error("tenureMonths must be an integer between 1 and 600");
  }
  if (
    !Number.isInteger(interestRateBps) ||
    interestRateBps < 0 ||
    interestRateBps > 100000
  ) {
    throw new Error("interestRateBps must be an integer between 0 and 100000");
  }

  const effectiveEmi =
    emiAmountPaise !== undefined && emiAmountPaise > BigInt(0)
      ? emiAmountPaise
      : computeIntegerEmiPaise({
          principalPaise,
          interestRateBps,
          tenureMonths,
        });

  const rows: GeneratedScheduleInstallment[] = [];
  let remaining = principalPaise;

  for (let i = 1; i <= tenureMonths && remaining > BigInt(0); i++) {
    const dueDate = addMonthsISO(firstDueDate, i - 1);
    const interest = computeMonthlyInterestPaise(remaining, interestRateBps);

    let principal: bigint;
    let installmentEmi: bigint;

    if (i === tenureMonths || remaining + interest <= effectiveEmi) {
      principal = remaining;
      installmentEmi = principal + interest;
    } else {
      if (effectiveEmi < interest) {
        throw new Error(
          "EMI amount is below monthly interest; negative amortization schedules are not permitted"
        );
      }
      principal = effectiveEmi - interest;
      installmentEmi = effectiveEmi;
    }

    remaining -= principal;

    rows.push({
      installmentNumber: i,
      dueDate,
      emiAmountPaise: installmentEmi,
      principalComponentPaise: principal,
      interestComponentPaise: interest,
      status: dueDate <= asOfDate ? "due" : "upcoming",
    });
  }

  return rows;
}
