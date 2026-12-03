export type DpdBucket = "0-30" | "31-60" | "61-90" | "90+";

export interface DelinquentAccountRecord {
  id: string;
  loanReference: string;
  borrowerName: string;
  dpdBucket: DpdBucket;
  overdueAmountInr: number;
  status: string;
}
