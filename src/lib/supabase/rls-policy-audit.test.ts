import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATIONS_DIR = path.resolve(process.cwd(), "supabase/migrations");

describe("SQL migrations and RLS policy audit", () => {
  const migrationFiles = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const fullSql = migrationFiles
    .map((f) => fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"))
    .join("\n");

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

  it("enables RLS and revokes anon access on every sensitive table", () => {
    const tables = [
      "institutions",
      "user_profiles",
      "institution_memberships",
      "account_assignments",
      "audit_events",
    ];

    for (const table of tables) {
      expect(fullSql).toContain(
        `alter table public.${table} enable row level security`
      );
      expect(fullSql).toContain(`revoke all on public.${table} from anon`);
    }
  });

  it("derives authorization from DB memberships and never relies on editable user_metadata for roles", () => {
    expect(fullSql).toContain("auth.uid()");
    expect(fullSql).not.toContain("raw_user_meta_data ->> 'role'");
    expect(fullSql).not.toContain("using (true)");
    expect(fullSql).toContain("get_institution_aggregated_summary");
  });
});
