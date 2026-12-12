import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

describe("Phase 3 SQL migrations, collections invariants & RLS audit", () => {
  const schemaSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612120001_phase3_collections_schema.sql"),
    "utf8"
  );
  const rlsSql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612120002_phase3_collections_rls.sql"),
    "utf8"
  );

  it("creates all five Phase 3 collection tables with integer BIGINT paise and no floating-point columns", () => {
    const tables = [
      "collection_cases",
      "collection_activities",
      "collection_promises",
      "promise_payment_allocations",
      "collection_case_assignments",
    ];

    for (const table of tables) {
      expect(schemaSql).toContain(`create table if not exists public.${table}`);
    }

    expect(schemaSql).toContain("overdue_paise_snapshot bigint not null");
    expect(schemaSql).toContain("promised_amount_paise bigint not null");
    expect(schemaSql).toContain("fulfilled_amount_paise bigint not null");
    expect(schemaSql).toContain("allocated_amount_paise bigint not null");

    const ddlNoComments = schemaSql.replace(/--.*$/gm, "");
    expect(ddlNoComments).not.toMatch(
      /\b(float|double precision|real|numeric|decimal)\b/i
    );
  });

  it("enforces tenant-safe composite FKs, single active case per episode/loan, and assignment precedence", () => {
    expect(schemaSql).toContain("uq_delinquency_inst_loan_borrower_id");
    expect(schemaSql).toContain("uq_payment_inst_loan_borrower_id");
    expect(schemaSql).toContain(
      "foreign key (institution_id, loan_id, borrower_id, delinquency_episode_id)"
    );
    expect(schemaSql).toContain(
      "create unique index if not exists uq_collection_cases_one_open_per_episode"
    );
    expect(schemaSql).toContain(
      "create unique index if not exists uq_collection_cases_one_open_per_loan"
    );
    expect(schemaSql).toContain(
      "foreign key (institution_id, case_id, corrects_activity_id)"
    );
    expect(schemaSql).toContain("LOAN:' || la.loan_account_number");
  });

  it("enforces append-only immutability, case lifecycle resolution guard, and promise-payment reversal sync", () => {
    expect(schemaSql).toContain(
      "collection_activities is append-only; insert a correction activity"
    );
    expect(schemaSql).toContain(
      "collection_case_assignments is append-only and cannot be updated or deleted"
    );
    expect(schemaSql).toContain(
      "promise_payment_allocations is append-only and cannot be updated or deleted"
    );
    expect(schemaSql).toContain(
      "Cannot resolve collection case while active or escalated delinquency remains on the loan"
    );
    expect(schemaSql).toContain(
      "Only confirmed payments may be allocated to promises"
    );
    expect(schemaSql).toContain(
      "create trigger trg_sync_promise_on_payment_reversal"
    );
    expect(schemaSql).toContain("chk_promise_kept_requires_full_allocation");
  });

  it("extends account_state_history safely and locks every SECURITY DEFINER function to empty search_path", () => {
    expect(schemaSql).toContain(
      "alter type public.state_history_entity_type add value if not exists 'collection_case'"
    );
    expect(schemaSql).toContain(
      "alter type public.state_history_entity_type add value if not exists 'collection_promise'"
    );
    expect(schemaSql).toContain("when 'collection_case' then");
    expect(schemaSql).toContain("when 'collection_promise' then");

    const allFnBlocks = [
      ...schemaSql.split(/create or replace function\s+/i).slice(1),
      ...rlsSql.split(/create or replace function\s+/i).slice(1),
    ];

    for (const block of allFnBlocks) {
      if (block.match(/security definer/i)) {
        expect(block).toContain("set search_path = ''");
        expect(block).not.toMatch(/set search_path\s*=\s*public/i);
      }
    }
  });

  it("enables RLS with least-privilege grants, excludes borrowers/executives, and provides zero-PII executive RPC", () => {
    const tables = [
      "collection_cases",
      "collection_activities",
      "collection_promises",
      "promise_payment_allocations",
      "collection_case_assignments",
    ];

    for (const table of tables) {
      expect(rlsSql).toContain(`alter table public.${table} enable row level security`);
      expect(rlsSql).toContain(`revoke all on public.${table} from public, anon, authenticated`);
    }

    expect(rlsSql).toContain("public.is_agent_assigned_to_collection_case");
    expect(rlsSql).toContain("public.get_phase3_executive_collections_summary");
    expect(rlsSql).not.toContain("borrower'::public.app_role");
    expect(rlsSql).toContain("array[\n      'institution_admin',\n      'manager',\n      'executive'\n    ]::public.app_role[]");
    expect(rlsSql).toContain("revoke all on function public.get_phase3_executive_collections_summary(uuid) from public, anon");
  });
});
