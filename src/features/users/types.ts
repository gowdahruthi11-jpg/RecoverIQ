import type {
  AppRole,
  InvitationStatus,
  MembershipStatus,
} from "@/types/auth";

export interface InstitutionMemberRecord {
  membershipId: string;
  userId: string;
  email: string;
  fullName: string;
  role: AppRole;
  status: MembershipStatus;
  invitationStatus: InvitationStatus;
  invitedAt: string | null;
  acceptedAt: string | null;
  createdAt: string;
}
