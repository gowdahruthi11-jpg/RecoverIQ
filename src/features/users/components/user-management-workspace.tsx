"use client";

import * as React from "react";
import { RefreshCw, ShieldCheck, UserPlus } from "lucide-react";
import { APP_ROLES, type AppRole, type AuthUserContext } from "@/types/auth";
import { ROLE_LABELS } from "@/lib/auth/rbac";
import { formatTimestampIST } from "@/lib/utils/format";
import { inviteUserSchema } from "@/lib/validation/auth";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import type { InstitutionMemberRecord } from "../types";

const STATUS_BADGE_MAP: Record<
  InstitutionMemberRecord["status"],
  BadgeVariant
> = {
  active: "success",
  invited: "info",
  inactive: "default",
  suspended: "danger",
};

const INVITE_BADGE_MAP: Record<
  InstitutionMemberRecord["invitationStatus"],
  BadgeVariant
> = {
  accepted: "success",
  pending: "warning",
  revoked: "danger",
  expired: "default",
};

export function UserManagementWorkspace({
  authContext,
}: {
  authContext: AuthUserContext;
}) {
  const [members, setMembers] = React.useState<InstitutionMemberRecord[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [errorMessage, setErrorMessage] = React.useState<string | undefined>();
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [mutatingId, setMutatingId] = React.useState<string | null>(null);

  // Invite form state
  const [email, setEmail] = React.useState("");
  const [fullName, setFullName] = React.useState("");
  const [inviteRole, setInviteRole] = React.useState<AppRole>("agent");
  const [inviteErrors, setInviteErrors] = React.useState<{
    email?: string;
    fullName?: string;
  }>({});
  const [isInviting, setIsInviting] = React.useState(false);

  const fetchMembers = React.useCallback(async () => {
    try {
      const response = await fetch("/api/admin/users", { cache: "no-store" });
      const payload = (await response.json()) as {
        error?: string;
        members?: InstitutionMemberRecord[];
      };

      if (!response.ok) {
        setErrorMessage(payload.error ?? "Failed to load institution users.");
        return;
      }

      setErrorMessage(undefined);
      setMembers(payload.members ?? []);
    } catch {
      setErrorMessage("Network error while loading institution users.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  const refreshMembers = React.useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(undefined);
    await fetchMembers();
  }, [fetchMembers]);

  React.useEffect(() => {
    let active = true;
    fetch("/api/admin/users", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as {
          error?: string;
          members?: InstitutionMemberRecord[];
        };
        if (!active) return;
        if (!response.ok) {
          setErrorMessage(payload.error ?? "Failed to load institution users.");
          return;
        }
        setErrorMessage(undefined);
        setMembers(payload.members ?? []);
      })
      .catch(() => {
        if (active) {
          setErrorMessage("Network error while loading institution users.");
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteErrors({});
    setActionError(null);

    const parsed = inviteUserSchema.safeParse({
      email,
      fullName,
      role: inviteRole,
    });
    if (!parsed.success) {
      const flattened = parsed.error.flatten().fieldErrors;
      setInviteErrors({
        email: flattened.email?.[0],
        fullName: flattened.fullName?.[0],
      });
      return;
    }

    setIsInviting(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const payload = (await response.json()) as {
        error?: string;
        member?: InstitutionMemberRecord;
      };

      if (!response.ok || !payload.member) {
        setActionError(payload.error ?? "Failed to invite user.");
        return;
      }

      setMembers((prev) => [payload.member!, ...prev]);
      setEmail("");
      setFullName("");
      setInviteRole("agent");
    } catch {
      setActionError("Network error while sending invitation.");
    } finally {
      setIsInviting(false);
    }
  }

  async function handleMembershipUpdate(
    membershipId: string,
    updates: {
      role?: AppRole;
      status?: InstitutionMemberRecord["status"];
    }
  ) {
    setActionError(null);
    setMutatingId(membershipId);
    try {
      const response = await fetch(`/api/admin/users/${membershipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const payload = (await response.json()) as {
        error?: string;
        membership?: {
          role: AppRole;
          status: InstitutionMemberRecord["status"];
          invitation_status: InstitutionMemberRecord["invitationStatus"];
        };
      };

      if (!response.ok || !payload.membership) {
        setActionError(payload.error ?? "Failed to update membership.");
        return;
      }

      setMembers((prev) =>
        prev.map((item) =>
          item.membershipId === membershipId
            ? {
                ...item,
                role: payload.membership!.role,
                status: payload.membership!.status,
                invitationStatus: payload.membership!.invitation_status,
              }
            : item
        )
      );
    } catch {
      setActionError("Network error while updating membership.");
    } finally {
      setMutatingId(null);
    }
  }

  const columns: DataTableColumn<InstitutionMemberRecord>[] = [
    {
      key: "member",
      header: "Member",
      render: (row) => (
        <div className="space-y-0.5">
          <p className="font-medium text-white">
            {row.fullName || "Unnamed User"}
          </p>
          <p className="text-xs text-slate-400">{row.email}</p>
        </div>
      ),
    },
    {
      key: "role",
      header: "Assigned Role",
      render: (row) => (
        <select
          aria-label={`Role for ${row.email}`}
          value={row.role}
          disabled={mutatingId === row.membershipId}
          onChange={(e) =>
            void handleMembershipUpdate(row.membershipId, {
              role: e.target.value as AppRole,
            })
          }
          className="h-8 rounded-md border border-slate-700 bg-[#070B14] px-2.5 text-xs text-slate-100 focus:border-blue-500 focus:outline-none disabled:opacity-50"
        >
          {APP_ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: "status",
      header: "Membership",
      render: (row) => (
        <Badge variant={STATUS_BADGE_MAP[row.status]}>{row.status}</Badge>
      ),
    },
    {
      key: "invitationStatus",
      header: "Invitation",
      render: (row) => (
        <Badge variant={INVITE_BADGE_MAP[row.invitationStatus]}>
          {row.invitationStatus}
        </Badge>
      ),
    },
    {
      key: "invitedAt",
      header: "Provisioned (IST)",
      render: (row) => (
        <span className="text-xs text-slate-400">
          {formatTimestampIST(row.invitedAt ?? row.createdAt)}
        </span>
      ),
    },
    {
      key: "actions",
      header: "Access Control",
      align: "right",
      render: (row) => {
        const isActive = row.status === "active";
        return (
          <Button
            size="sm"
            variant={isActive ? "outline" : "primary"}
            disabled={mutatingId === row.membershipId}
            isLoading={mutatingId === row.membershipId}
            onClick={() =>
              void handleMembershipUpdate(row.membershipId, {
                status: isActive ? "inactive" : "active",
              })
            }
          >
            {isActive ? "Deactivate" : "Activate"}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Phase 1 • RBAC & Governance"
        badgeLabel={authContext.institutionName ?? "Institution Scoped"}
        badgeVariant="live"
        title="Institution User & Role Management"
        description="Provision verified operators and borrowers, inspect invitation status, and manage role assignments within your institution boundary."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refreshMembers()}
            isLoading={isLoading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh Roster</span>
          </Button>
        }
      />

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/35 bg-rose-950/25 px-4 py-3 text-xs text-rose-200"
        >
          {actionError}
        </div>
      )}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-blue-400" />
            <CardTitle>Invite Institution Member</CardTitle>
          </div>
          <CardDescription>
            Server-side provisioning only. Public registration cannot grant
            privileged roles. Every assignment is written to{" "}
            <code className="text-blue-300">audit_events</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleInvite}
            className="grid grid-cols-1 gap-4 md:grid-cols-4 md:items-end"
            noValidate
          >
            <Input
              label="Full Name"
              placeholder="Aarav Mehta"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              error={inviteErrors.fullName}
              disabled={isInviting}
            />
            <Input
              label="Corporate / Borrower Email"
              type="email"
              placeholder="member@institution.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={inviteErrors.email}
              disabled={isInviting}
            />
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="invite-role-select"
                className="text-xs font-medium text-slate-300"
              >
                Role Assignment
              </label>
              <select
                id="invite-role-select"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as AppRole)}
                disabled={isInviting}
                className="h-10 rounded-lg border border-slate-800 bg-[#070B14]/90 px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
              >
                {APP_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isInviting}
            >
              <ShieldCheck className="h-4 w-4" />
              <span>Send Invite</span>
            </Button>
          </form>
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={members}
        getRowKey={(row) => row.membershipId}
        isLoading={isLoading}
        errorMessage={errorMessage}
        onRetry={() => void refreshMembers()}
        emptyTitle="No institution memberships found"
        emptyDescription="Use the invitation form above to provision your first manager, agent, borrower, or executive member."
        emptyBadge="Tenant Isolated"
        caption="Institution members and role assignments"
      />
    </div>
  );
}
