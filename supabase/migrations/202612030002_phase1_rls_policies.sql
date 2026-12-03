-- ============================================================================
-- RecoverIQ 3.1 - Phase 1: Row Level Security (RLS) & Aggregated Executive RPC
-- Migration: 202612030002_phase1_rls_policies.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Security-definer helper functions (derive role strictly from DB tables,
--    NEVER from client headers or editable auth.users metadata)
-- ----------------------------------------------------------------------------
create or replace function public.is_active_institution_member(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.institution_memberships m
    join public.user_profiles up on up.id = m.user_id
    join public.institutions inst on inst.id = m.institution_id
    where m.institution_id = p_institution_id
      and m.user_id = auth.uid()
      and m.status = 'active'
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
set search_path = public
as $$
  select exists (
    select 1
    from public.institution_memberships m
    join public.user_profiles up on up.id = m.user_id
    join public.institutions inst on inst.id = m.institution_id
    where m.institution_id = p_institution_id
      and m.user_id = auth.uid()
      and m.status = 'active'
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
set search_path = public
as $$
  select
    -- Any authenticated user can view their own profile
    p_target_user_id = auth.uid()
    -- Institution Admin can view members of their own institution
    or exists (
      select 1
      from public.institution_memberships actor_m
      join public.institution_memberships target_m
        on target_m.institution_id = actor_m.institution_id
      where actor_m.user_id = auth.uid()
        and actor_m.status = 'active'
        and actor_m.role = 'institution_admin'
        and target_m.user_id = p_target_user_id
    )
    -- Manager can view managers, agents, and borrowers in their institution (not executives/admins)
    or exists (
      select 1
      from public.institution_memberships actor_m
      join public.institution_memberships target_m
        on target_m.institution_id = actor_m.institution_id
      where actor_m.user_id = auth.uid()
        and actor_m.status = 'active'
        and actor_m.role = 'manager'
        and target_m.user_id = p_target_user_id
        and target_m.role in ('manager', 'agent', 'borrower')
    )
    -- Agent can view ONLY borrowers actively assigned to them in their active institution
    or exists (
      select 1
      from public.account_assignments aa
      where aa.agent_user_id = auth.uid()
        and aa.borrower_user_id = p_target_user_id
        and aa.is_active = true
        and public.has_institution_role(aa.institution_id, array['agent']::public.app_role[])
    );
$$;

revoke all on function public.is_active_institution_member(uuid) from public;
revoke all on function public.has_institution_role(uuid, public.app_role[]) from public;
revoke all on function public.can_view_user_profile(uuid) from public;

grant execute on function public.is_active_institution_member(uuid) to authenticated;
grant execute on function public.has_institution_role(uuid, public.app_role[]) to authenticated;
grant execute on function public.can_view_user_profile(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Enable & Force Row Level Security on every sensitive table
-- ----------------------------------------------------------------------------
alter table public.institutions enable row level security;
alter table public.user_profiles enable row level security;
alter table public.institution_memberships enable row level security;
alter table public.account_assignments enable row level security;
alter table public.audit_events enable row level security;

-- Revoke broad anonymous/public privileges explicitly
revoke all on public.institutions from anon;
revoke all on public.user_profiles from anon;
revoke all on public.institution_memberships from anon;
revoke all on public.account_assignments from anon;
revoke all on public.audit_events from anon;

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
  using (public.has_institution_role(id, array['institution_admin']::public.app_role[]))
  with check (public.has_institution_role(id, array['institution_admin']::public.app_role[]));

-- ----------------------------------------------------------------------------
-- 4. RLS Policies: user_profiles
--    - Executive has NO access to other users' personal information (own row only)
--    - Borrower has NO access to other users' personal information (own row only)
--    - Agent can only read own profile + assigned borrowers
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
  using (id = auth.uid())
  with check (id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. RLS Policies: institution_memberships
--    - Any user can read their own membership rows
--    - Institution Admin can read/insert/update memberships in their own institution
--    - Manager can read non-admin/non-executive memberships in their institution
--    - No client DELETE (deactivate via status = 'inactive')
--    - Prevents cross-institution writes & self privilege escalation
-- ----------------------------------------------------------------------------
drop policy if exists "memberships_select_scoped" on public.institution_memberships;
create policy "memberships_select_scoped"
  on public.institution_memberships
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.has_institution_role(institution_id, array['institution_admin']::public.app_role[])
    or (
      public.has_institution_role(institution_id, array['manager']::public.app_role[])
      and role in ('manager', 'agent', 'borrower')
    )
  );

drop policy if exists "memberships_insert_admin_only" on public.institution_memberships;
create policy "memberships_insert_admin_only"
  on public.institution_memberships
  for insert
  to authenticated
  with check (
    public.has_institution_role(institution_id, array['institution_admin']::public.app_role[])
  );

drop policy if exists "memberships_update_admin_only" on public.institution_memberships;
create policy "memberships_update_admin_only"
  on public.institution_memberships
  for update
  to authenticated
  using (
    public.has_institution_role(institution_id, array['institution_admin']::public.app_role[])
  )
  with check (
    public.has_institution_role(institution_id, array['institution_admin']::public.app_role[])
  );

-- ----------------------------------------------------------------------------
-- 6. RLS Policies: account_assignments
--    - Admin & Manager: full read/allocate within their active institution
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
      public.has_institution_role(institution_id, array['agent']::public.app_role[])
      and agent_user_id = auth.uid()
      and is_active = true
    )
    or (
      public.has_institution_role(institution_id, array['borrower']::public.app_role[])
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
  );

-- ----------------------------------------------------------------------------
-- 7. RLS Policies: audit_events (append-only, institution-scoped)
-- ----------------------------------------------------------------------------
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

drop policy if exists "audit_events_insert_authenticated_actor" on public.audit_events;
create policy "audit_events_insert_authenticated_actor"
  on public.audit_events
  for insert
  to authenticated
  with check (
    actor_user_id = auth.uid()
    and (
      institution_id is null
      or public.is_active_institution_member(institution_id)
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
set search_path = public
as $$
begin
  if not public.has_institution_role(
    p_institution_id,
    array['institution_admin', 'manager', 'executive']::public.app_role[]
  ) then
    raise exception 'Access denied: insufficient role for institution summary';
  end if;

  return query
  select
    i.id as institution_id,
    i.name as institution_name,
    (
      select count(*)
      from public.institution_memberships m
      where m.institution_id = i.id and m.status = 'active'
    ) as active_members_count,
    (
      select count(*)
      from public.institution_memberships m
      where m.institution_id = i.id and m.status = 'active' and m.role = 'agent'
    ) as active_agents_count,
    (
      select count(*)
      from public.institution_memberships m
      where m.institution_id = i.id and m.status = 'active' and m.role = 'borrower'
    ) as active_borrowers_count,
    (
      select count(*)
      from public.account_assignments aa
      where aa.institution_id = i.id and aa.is_active = true
    ) as active_assignments_count,
    (
      select count(*)
      from public.audit_events ae
      where ae.institution_id = i.id
    ) as audit_events_count
  from public.institutions i
  where i.id = p_institution_id;
end;
$$;

revoke all on function public.get_institution_aggregated_summary(uuid) from public;
grant execute on function public.get_institution_aggregated_summary(uuid) to authenticated;
