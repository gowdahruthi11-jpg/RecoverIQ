export interface AuditEventEntry {
  id: string;
  occurredAt: string;
  actor: string;
  action: string;
  policyVerdict: string;
}
