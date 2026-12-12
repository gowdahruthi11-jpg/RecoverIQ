import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

describe("Phase 2 SQL migrations, financial invariants, and RLS policy audit", () => {
  const schemaSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612110001_phase2_account_loan_schema.sql"),
    "utf8"
  );
  const rlsSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612110002_phase2_rls_policies.sql"),
    "utf8"
  );

  it("creates all Phase 2 tables using integer BIGINT paise and basis-points rates (no float/numeric)", () => {
    const tables = [
      "borrower_accounts",
      "loan_accounts",
      "loan_repayment_schedule",
      "loan_payments",
      "loan_payment_allocations",
      "delinquency_episodes",
      "account_state_history",
    ];

    for (const table of tables) {
      expect(schemaSql).toContain(`create table if not exists public.${table}`);
    }

    expect(schemaSql).toContain("principal_paise bigint not null");
    expect(schemaSql).toContain("outstanding_principal_paise bigint not null");
    expect(schemaSql).toContain("interest_rate_bps integer not null");
    expect(schemaSql).toContain("emi_amount_paise bigint not null");
    expect(schemaSql).toContain("amount_paise bigint not null");
    const schemaDdlWithoutComments = schemaSql.replace(/--.*$/gm, "");
    expect(schemaDdlWithoutComments).not.toMatch(
      /\b(float|double precision|real|numeric|decimal)\b/i
    );
  });

  it("enforces tenant-safe composite foreign keys and single-source-of-truth account_assignments", () => {
    expect(schemaSql).toContain(
      "constraint uq_borrower_institution_id unique (institution_id, id)"
    );
    expect(schemaSql).toContain(
      "foreign key (institution_id, borrower_id)\n    references public.borrower_accounts(institution_id, id)"
    );
    expect(schemaSql).toContain(
      "foreign key (institution_id, loan_id)\n    references public.loan_accounts(institution_id, id)"
    );
    expect(schemaSql).toContain(
      "foreign key (institution_id, loan_id, borrower_id)\n    references public.loan_accounts(institution_id, id, borrower_id)"
    );
    expect(schemaSql).toContain(
      "foreign key (institution_id, portal_user_id)\n    references public.institution_memberships(institution_id, user_id)"
    );

    // Must reuse account_assignments rather than duplicating assigned_agent_id on borrower_accounts
    expect(schemaSql).not.toContain("assigned_agent_id");
    expect(schemaSql).toContain("alter table public.account_assignments");
    expect(schemaSql).toContain("borrower_account_id");
  });

  it("enforces financial amount, allocation, and immutability invariants", () => {
    expect(schemaSql).toContain("check (principal_paise > 0)");
    expect(schemaSql).toContain(
      "check (outstanding_principal_paise >= 0 and outstanding_principal_paise <= principal_paise)"
    );
    expect(schemaSql).toContain("check (amount_paise > 0)");
    expect(schemaSql).toContain(
      "check (principal_component_paise + interest_component_paise = emi_amount_paise)"
    );
    expect(schemaSql).toContain("check (paid_amount_paise <= emi_amount_paise)");
    expect(schemaSql).toContain(
      "check (paid_amount_paise + outstanding_amount_paise = emi_amount_paise)"
    );
    expect(schemaSql).toContain(
      "allocated_principal_paise + allocated_interest_paise + unapplied_excess_paise = amount_paise"
    );
    expect(schemaSql).toContain(
      "loan_payments history is immutable and cannot be deleted"
    );
    expect(schemaSql).toContain(
      "account_state_history is append-only and cannot be updated or deleted"
    );
  });

  it("implements idempotent transactional confirm and compensating reversal RPCs with empty search_path", () => {
    expect(schemaSql).toContain("create or replace function public.confirm_loan_payment");
    expect(schemaSql).toContain("create or replace function public.reverse_loan_payment");
    expect(schemaSql).toContain("uq_loan_payments_confirm_idempotency");
    expect(schemaSql).toContain("uq_loan_payments_reverse_idempotency");
    expect(schemaSql).toContain("uq_alloc_payment_schedule_entry");
    expect(schemaSql).toContain("recoveriq.financial_tx");
    expect(schemaSql).toContain("for update");

    const schemaDefinerFns = schemaSql
      .split(/create or replace function\s+/i)
      .slice(1)
      .filter((block) => /security definer/i.test(block));
    expect(schemaDefinerFns.length).toBe(7);

    for (const block of schemaDefinerFns) {
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/set search_path\s*=\s*public/i);
    }
  });

  it("enables RLS, locks helper search_path, revokes broad privileges, and restricts roles properly", () => {
    const tables = [
      "borrower_accounts",
      "loan_accounts",
      "loan_repayment_schedule",
      "loan_payments",
      "loan_payment_allocations",
      "delinquency_episodes",
      "account_state_history",
    ];

    for (const table of tables) {
      expect(rlsSql).toContain(
        `alter table public.${table} enable row level security`
      );
      expect(rlsSql).toContain(
        `revoke all on public.${table} from public, anon, authenticated`
      );
    }

    const rlsDefinerFns = rlsSql
      .split(/create or replace function\s+/i)
      .slice(1);
    expect(rlsDefinerFns.length).toBe(3);
    for (const block of rlsDefinerFns) {
      expect(block).toMatch(/security definer/i);
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/set search_path\s*=\s*public/i);
    }

    // Least-privilege column update grants prevent balance tampering
    expect(rlsSql).toContain(
      "grant select, insert, update (product_type, status)\n  on public.loan_accounts to authenticated"
    );
    expect(rlsSql).toContain(
      "grant select on public.delinquency_episodes to authenticated"
    );
    expect(rlsSql).toContain(
      "grant select on public.account_state_history to authenticated"
    );

    // Executive must use aggregate-only summary RPC
    expect(rlsSql).toContain("get_phase2_executive_portfolio_summary");
    expect(rlsSql).not.toContain("using (true)");
  });
});
