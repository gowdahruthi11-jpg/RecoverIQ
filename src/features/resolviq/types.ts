export interface ResolvIqCase {
  id: string;
  caseNumber: string;
  accountRef: string;
  category: "dispute" | "hardship";
  slaStatus: string;
}
