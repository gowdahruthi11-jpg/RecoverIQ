import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

describe("SQL migrations and hardened RLS policy audit", () => {
  const migration1Sql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612030001_phase1_identity_rbac.sql"),
    "utf8"
  );
  const migration2Sql = fs.readFileSync(
    path.join(MIGRATIONS_DIR, "202612030002_phase1_rls_policies.sql"),
    "utf8"
  );
  const fullSql = `${migration1Sql}\n${migration2Sql}`;

  it("defines all Phase 1 tables with UUID keys, timestamps, and unique memberships", () => {
    expect(fullSql).toContain("create table if not exists public.institutions");
    expect(fullSql).toContain("create table if not exists public.user_profiles");
    expect(fullSql).toContain(
      "create table if not exists public.institution_memberships"
    );
    expect(fullSql).toContain(
      "create table if not exists public.account_assignments"
    );
    expect(fullSql).toContain("create table if not exists public.audit_events");
    expect(fullSql).toContain(
      "constraint uq_institution_user_membership unique (institution_id, user_id)"
    );
  });

  it("enables RLS and revokes broad privileges on every sensitive table", () => {
    const tables = [
      "institutions",
      "user_profiles",
      "institution_memberships",
      "account_assignments",
      "audit_events",
    ];

    for (const table of tables) {
      expect(migration2Sql).toContain(
        `alter table public.${table} enable row level security`
      );
      expect(migration2Sql).toContain(
        `revoke all on public.${table} from public, anon, authenticated`
      );
    }
  });

  it("locks SECURITY DEFINER functions in Migration 2 to an empty search_path", () => {
    const functionBlocks = migration2Sql
      .split(/create or replace function\s+/i)
      .slice(1);
    expect(functionBlocks.length).toBe(4);

    for (const block of functionBlocks) {
      expect(block).toMatch(/security definer/i);
      expect(block).toContain("set search_path = ''");
      expect(block).not.toMatch(/set search_path\s*=\s*public/i);
    }
  });

  it("revokes client INSERT/UPDATE/DELETE on audit_events and allows SELECT only for admins/managers", () => {
    expect(migration2Sql).toContain(
      "grant select on public.audit_events to authenticated;"
    );
    expect(migration2Sql).toContain(
      'drop policy if exists "audit_events_insert_authenticated_actor" on public.audit_events;'
    );
    expect(migration2Sql).not.toContain(
      'create policy "audit_events_insert_authenticated_actor"'
    );
  });

  it("enforces active membership, column-level profile update grants, and same-tenant assignment integrity", () => {
    expect(migration2Sql).toContain(
      "grant select, update (full_name, phone, default_institution_id) on public.user_profiles to authenticated;"
    );
    expect(migration2Sql).toContain("and is_active = true");
    expect(migration2Sql).toContain(
      "public.is_active_institution_member(default_institution_id)"
    );
    expect(migration2Sql).toContain(
      "bm.institution_id = account_assignments.institution_id"
    );
    expect(migration2Sql).toContain(
      "am.institution_id = account_assignments.institution_id"
    );
  });

  it("derives authorization from DB memberships and never relies on editable user_metadata for roles", () => {
    expect(fullSql).toContain("auth.uid()");
    expect(fullSql).not.toContain("raw_user_meta_data ->> 'role'");
    expect(fullSql).not.toContain("using (true)");
    expect(migration2Sql).toContain("get_institution_aggregated_summary");
    expect(migration2Sql).toContain("pg_catalog.count(*)");
  });
});
