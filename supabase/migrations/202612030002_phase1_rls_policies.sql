-- ============================================================================
-- RecoverIQ 3.1 - Phase 1: Hardened Row Level Security (RLS) & Executive RPC
-- Migration: 202612030002_phase1_rls_policies.sql
--
-- Security Hardening Applied:
--   1. All SECURITY DEFINER functions use `SET search_path = ''` and fully
--      qualified schema references (public.*, auth.*, pg_catalog.*).
--   2. Profile visibility & membership checks require active actor membership,
--      active user_profiles.is_active, and active institution status.
--   3. account_assignments writes validate that borrower_user_id and
--      agent_user_id belong to the SAME institution with matching active roles,
--      preventing cross-tenant profile enumeration via fabricated assignments.
--   4. Direct client INSERT/UPDATE/DELETE on audit_events is revoked; audit rows
--      may only be written by trusted server-side service_role operations.
--   5. Least-privilege table and column grants for anon & authenticated roles.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security-definer helper functions
--    Derive role strictly from DB tables, NEVER from editable user_metadata.
--    All functions lock `search_path = ''` and qualify every object reference.
-- ----------------------------------------------------------------------------
create or replace function public.is_active_institution_member(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_institution_id is not null
    and auth.uid() is not null
    and exists (
      select 1
      from public.institution_memberships m
      join public.user_profiles up on up.id = m.user_id
      join public.institutions inst on inst.id = m.institution_id
      where m.institution_id = p_institution_id
        and m.user_id = auth.uid()
        and m.status = 'active'::public.membership_status
        and up.is_active = true
        and inst.status = 'active'
    );
$$;

create or replace function public.has_institution_role(
  p_institution_id uuid,
  p_roles public.app_role[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    p_institution_id is not null
    and p_roles is not null
    and auth.uid() is not null
    and exists (
      select 1
      from public.institution_memberships m
      join public.user_profiles up on up.id = m.user_id
      join public.institutions inst on inst.id = m.institution_id
      where m.institution_id = p_institution_id
        and m.user_id = auth.uid()
        and m.status = 'active'::public.membership_status
        and m.role = any(p_roles)
        and up.is_active = true
        and inst.status = 'active'
    );
$$;

create or replace function public.can_view_user_profile(p_target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and p_target_user_id is not null
    and (
      -- 1. Own profile (allowed for active authenticated user)
      (
        p_target_user_id = auth.uid()
        and exists (
          select 1
          from public.user_profiles self_up
          where self_up.id = auth.uid()
            and self_up.is_active = true
        )
      )
      -- 2. Institution Admin: can view members within their own active institution
      or exists (
        select 1
        from public.institution_memberships target_m
        where target_m.user_id = p_target_user_id
          and public.has_institution_role(
            target_m.institution_id,
            array['institution_admin']::public.app_role[]
          )
      )
      -- 3. Manager: can view manager/agent/borrower members within their active institution
      or exists (
        select 1
        from public.institution_memberships target_m
        where target_m.user_id = p_target_user_id
          and target_m.role in (
            'manager'::public.app_role,
            'agent'::public.app_role,
            'borrower'::public.app_role
          )
          and public.has_institution_role(
            target_m.institution_id,
            array['manager']::public.app_role[]
          )
      )
      -- 4. Agent: can view ONLY active borrowers assigned to them in the same active institution
      or exists (
        select 1
        from public.account_assignments aa
        join public.institution_memberships borrower_m
          on borrower_m.institution_id = aa.institution_id
          and borrower_m.user_id = aa.borrower_user_id
        join public.user_profiles borrower_up
          on borrower_up.id = aa.borrower_user_id
        where aa.agent_user_id = auth.uid()
          and aa.borrower_user_id = p_target_user_id
          and aa.is_active = true
          and borrower_m.role = 'borrower'::public.app_role
          and borrower_m.status = 'active'::public.membership_status
          and borrower_up.is_active = true
          and public.has_institution_role(
            aa.institution_id,
            array['agent']::public.app_role[]
          )
      )
    );
$$;

revoke all on function public.is_active_institution_member(uuid) from public, anon;
revoke all on function public.has_institution_role(uuid, public.app_role[]) from public, anon;
revoke all on function public.can_view_user_profile(uuid) from public, anon;

grant execute on function public.is_active_institution_member(uuid) to authenticated;
grant execute on function public.has_institution_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.can_view_user_profile(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable Row Level Security & Apply Least-Privilege Table/Column Grants
-- ----------------------------------------------------------------------------
alter table public.institutions enable row level security;
alter table public.user_profiles enable row level security;
alter table public.institution_memberships enable row level security;
alter table public.account_assignments enable row level security;
alter table public.audit_events enable row level security;

revoke all on public.institutions from public, anon, authenticated;
revoke all on public.user_profiles from public, anon, authenticated;
revoke all on public.institution_memberships from public, anon, authenticated;
revoke all on public.account_assignments from public, anon, authenticated;
revoke all on public.audit_events from public, anon, authenticated;

-- Least-privilege grants for authenticated role (strictly gated by RLS below)
grant select, update (name, rbi_registration_no) on public.institutions to authenticated;
grant select, update (full_name, phone, default_institution_id) on public.user_profiles to authenticated;
grant select, insert, update on public.institution_memberships to authenticated;
grant select, insert, update on public.account_assignments to authenticated;
-- audit_events is read-only for authorized authenticated roles; writes require trusted server-side service_role
grant select on public.audit_events to authenticated;

-- ----------------------------------------------------------------------------
-- 3. RLS Policies: institutions
-- ----------------------------------------------------------------------------
drop policy if exists "institutions_select_active_members" on public.institutions;
create policy "institutions_select_active_members"
  on public.institutions
  for select
  to authenticated
  using (public.is_active_institution_member(id));

drop policy if exists "institutions_update_admin_only" on public.institutions;
create policy "institutions_update_admin_only"
  on public.institutions
  for update
  to authenticated
  using (
    public.has_institution_role(
      id,
      array['institution_admin']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      id,
      array['institution_admin']::public.app_role[]
    )
  );

-- ----------------------------------------------------------------------------
-- 4. RLS Policies: user_profiles
--    - Executive & Borrower have NO access to other users' PII (own row only)
--    - Agent can read own profile + actively assigned borrowers only
--    - Self-update cannot target inactive profiles or cross-tenant default_institution_id
-- ----------------------------------------------------------------------------
drop policy if exists "user_profiles_select_scoped" on public.user_profiles;
create policy "user_profiles_select_scoped"
  on public.user_profiles
  for select
  to authenticated
  using (public.can_view_user_profile(id));

drop policy if exists "user_profiles_update_own" on public.user_profiles;
create policy "user_profiles_update_own"
  on public.user_profiles
  for update
  to authenticated
  using (
    id = auth.uid()
    and is_active = true
  )
  with check (
    id = auth.uid()
    and is_active = true
    and (
      default_institution_id is null
      or public.is_active_institution_member(default_institution_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 5. RLS Policies: institution_memberships
--    - Active user can read their own membership rows
--    - Institution Admin can read/insert/update memberships in their active institution
--    - Manager can read non-admin/non-executive memberships in their active institution
--    - No client DELETE (deactivate via status = 'inactive')
--    - Prevents cross-institution writes & privilege escalation
-- ----------------------------------------------------------------------------
drop policy if exists "memberships_select_scoped" on public.institution_memberships;
create policy "memberships_select_scoped"
  on public.institution_memberships
  for select
  to authenticated
  using (
    (
      user_id = auth.uid()
      and exists (
        select 1
        from public.user_profiles up
        where up.id = auth.uid()
          and up.is_active = true
      )
    )
    or public.has_institution_role(
      institution_id,
      array['institution_admin']::public.app_role[]
    )
    or (
      public.has_institution_role(
        institution_id,
        array['manager']::public.app_role[]
      )
      and role in (
        'manager'::public.app_role,
        'agent'::public.app_role,
        'borrower'::public.app_role
      )
    )
  );

drop policy if exists "memberships_insert_admin_only" on public.institution_memberships;
create policy "memberships_insert_admin_only"
  on public.institution_memberships
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin']::public.app_role[]
    )
  );

drop policy if exists "memberships_update_admin_only" on public.institution_memberships;
create policy "memberships_update_admin_only"
  on public.institution_memberships
  for update
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin']::public.app_role[]
    )
  );

-- ----------------------------------------------------------------------------
-- 6. RLS Policies: account_assignments
--    - Admin & Manager: read/allocate within their active institution ONLY for
--      borrowers and agents belonging to that SAME institution
--    - Agent: read ONLY active assignments assigned to auth.uid()
--    - Borrower: read ONLY assignments where borrower_user_id = auth.uid()
--    - Executive: NO direct row access (must use aggregated summary RPC)
-- ----------------------------------------------------------------------------
drop policy if exists "assignments_select_scoped" on public.account_assignments;
create policy "assignments_select_scoped"
  on public.account_assignments
  for select
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    or (
      public.has_institution_role(
        institution_id,
        array['agent']::public.app_role[]
      )
      and agent_user_id = auth.uid()
      and is_active = true
    )
    or (
      public.has_institution_role(
        institution_id,
        array['borrower']::public.app_role[]
      )
      and borrower_user_id = auth.uid()
    )
  );

drop policy if exists "assignments_insert_admin_manager" on public.account_assignments;
create policy "assignments_insert_admin_manager"
  on public.account_assignments
  for insert
  to authenticated
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and exists (
      select 1
      from public.institution_memberships bm
      join public.user_profiles bup on bup.id = bm.user_id
      where bm.institution_id = account_assignments.institution_id
        and bm.user_id = account_assignments.borrower_user_id
        and bm.role = 'borrower'::public.app_role
        and bm.status = 'active'::public.membership_status
        and bup.is_active = true
    )
    and (
      account_assignments.agent_user_id is null
      or exists (
        select 1
        from public.institution_memberships am
        join public.user_profiles aup on aup.id = am.user_id
        where am.institution_id = account_assignments.institution_id
          and am.user_id = account_assignments.agent_user_id
          and am.role = 'agent'::public.app_role
          and am.status = 'active'::public.membership_status
          and aup.is_active = true
      )
    )
  );

drop policy if exists "assignments_update_admin_manager" on public.account_assignments;
create policy "assignments_update_admin_manager"
  on public.account_assignments
  for update
  to authenticated
  using (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  )
  with check (
    public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
    and exists (
      select 1
      from public.institution_memberships bm
      join public.user_profiles bup on bup.id = bm.user_id
      where bm.institution_id = account_assignments.institution_id
        and bm.user_id = account_assignments.borrower_user_id
        and bm.role = 'borrower'::public.app_role
        and bm.status = 'active'::public.membership_status
        and bup.is_active = true
    )
    and (
      account_assignments.agent_user_id is null
      or exists (
        select 1
        from public.institution_memberships am
        join public.user_profiles aup on aup.id = am.user_id
        where am.institution_id = account_assignments.institution_id
          and am.user_id = account_assignments.agent_user_id
          and am.role = 'agent'::public.app_role
          and am.status = 'active'::public.membership_status
          and aup.is_active = true
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 7. RLS Policies: audit_events (append-only, server-written, tenant-scoped read)
--    Direct INSERT by anon/authenticated is intentionally removed and revoked.
--    Audit events are written exclusively by trusted server-side service_role.
-- ----------------------------------------------------------------------------
drop policy if exists "audit_events_insert_authenticated_actor" on public.audit_events;
drop policy if exists "audit_events_select_admin_manager" on public.audit_events;

create policy "audit_events_select_admin_manager"
  on public.audit_events
  for select
  to authenticated
  using (
    institution_id is not null
    and public.has_institution_role(
      institution_id,
      array['institution_admin', 'manager']::public.app_role[]
    )
  );

-- ----------------------------------------------------------------------------
-- 8. Aggregated Executive Analytics RPC (zero borrower PII exposed)
-- ----------------------------------------------------------------------------
create or replace function public.get_institution_aggregated_summary(p_institution_id uuid)
returns table (
  institution_id uuid,
  institution_name text,
  active_members_count bigint,
  active_agents_count bigint,
  active_borrowers_count bigint,
  active_assignments_count bigint,
  audit_events_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_institution_id is null then
    raise exception 'Institution identifier is required';
  end if;

  if not public.has_institution_role(
    p_institution_id,
    array[
      'institution_admin',
      'manager',
      'executive'
    ]::public.app_role[]
  ) then
    raise exception 'Access denied: insufficient role for institution summary';
  end if;

  return query
  select
    i.id as institution_id,
    i.name as institution_name,
    (
      select pg_catalog.count(*)
      from public.institution_memberships m
      where m.institution_id = i.id
        and m.status = 'active'::public.membership_status
    ) as active_members_count,
    (
      select pg_catalog.count(*)
      from public.institution_memberships m
      where m.institution_id = i.id
        and m.status = 'active'::public.membership_status
        and m.role = 'agent'::public.app_role
    ) as active_agents_count,
    (
      select pg_catalog.count(*)
      from public.institution_memberships m
      where m.institution_id = i.id
        and m.status = 'active'::public.membership_status
        and m.role = 'borrower'::public.app_role
    ) as active_borrowers_count,
    (
      select pg_catalog.count(*)
      from public.account_assignments aa
      where aa.institution_id = i.id
        and aa.is_active = true
    ) as active_assignments_count,
    (
      select pg_catalog.count(*)
      from public.audit_events ae
      where ae.institution_id = i.id
    ) as audit_events_count
  from public.institutions i
  where i.id = p_institution_id
    and i.status = 'active';
end;
$$;

revoke all on function public.get_institution_aggregated_summary(uuid) from public, anon;
grant execute on function public.get_institution_aggregated_summary(uuid) to authenticated;
