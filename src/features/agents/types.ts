export interface RecoveryAgentProfile {
  id: string;
  agentCode: string;
  name: string;
  channel: "AI Voice" | "WhatsApp" | "Field Officer";
  complianceState: string;
}
