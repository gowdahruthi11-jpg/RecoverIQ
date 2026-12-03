-- ============================================================================
-- RecoverIQ 3.1 - Phase 1: Identity, Multi-Tenant Institutions, RBAC & Audit
-- Migration: 202612030001_phase1_identity_rbac.sql
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Enums
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_type where typname = 'app_role') then
    create type public.app_role as enum (
      'institution_admin',
      'manager',
      'agent',
      'borrower',
      'executive'
    );
  end if;

  if not exists (select 1 from pg_type where typname = 'membership_status') then
    create type public.membership_status as enum (
      'active',
      'inactive',
      'invited',
      'suspended'
    );
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 2. Timestamp maintenance trigger
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Core Tables
-- ----------------------------------------------------------------------------
create table if not exists public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) >= 2),
  code text not null unique check (code ~ '^[A-Z0-9_-]{3,32}$'),
  rbi_registration_no text,
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_institutions_updated_at
  before update on public.institutions
  for each row execute function public.set_updated_at();

create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  phone text,
  default_institution_id uuid references public.institutions(id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_user_profiles_default_institution
  on public.user_profiles(default_institution_id);

create trigger trg_user_profiles_updated_at
  before update on public.user_profiles
  for each row execute function public.set_updated_at();

create table if not exists public.institution_memberships (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  user_id uuid not null references public.user_profiles(id) on delete cascade,
  role public.app_role not null,
  status public.membership_status not null default 'invited',
  invitation_status text not null default 'pending'
    check (invitation_status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.user_profiles(id) on delete set null,
  invited_at timestamptz default timezone('utc', now()),
  accepted_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_institution_user_membership unique (institution_id, user_id)
);

create index if not exists idx_memberships_user_status
  on public.institution_memberships(user_id, status);

create index if not exists idx_memberships_institution_role_status
  on public.institution_memberships(institution_id, role, status);

create trigger trg_memberships_updated_at
  before update on public.institution_memberships
  for each row execute function public.set_updated_at();

-- Scoped assignment bridge for Phase 1 RBAC (agent assignment & borrower isolation)
create table if not exists public.account_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  account_reference text not null,
  borrower_user_id uuid not null references public.user_profiles(id) on delete cascade,
  agent_user_id uuid references public.user_profiles(id) on delete set null,
  is_active boolean not null default true,
  assigned_by uuid references public.user_profiles(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_institution_account_ref unique (institution_id, account_reference)
);

create index if not exists idx_account_assignments_agent
  on public.account_assignments(institution_id, agent_user_id, is_active);

create index if not exists idx_account_assignments_borrower
  on public.account_assignments(institution_id, borrower_user_id, is_active);

create trigger trg_account_assignments_updated_at
  before update on public.account_assignments
  for each row execute function public.set_updated_at();

-- Immutable security & compliance audit ledger
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid references public.institutions(id) on delete restrict,
  actor_user_id uuid references public.user_profiles(id) on delete set null,
  actor_role public.app_role,
  event_type text not null,
  target_table text,
  target_id uuid,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_audit_events_institution_created
  on public.audit_events(institution_id, created_at desc);

create index if not exists idx_audit_events_actor
  on public.audit_events(actor_user_id, created_at desc);

create index if not exists idx_audit_events_type
  on public.audit_events(event_type, created_at desc);

-- Enforce append-only immutability on audit_events
create or replace function public.prevent_audit_event_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_events is append-only and cannot be updated or deleted';
end;
$$;

create trigger trg_audit_events_immutable_update
  before update on public.audit_events
  for each row execute function public.prevent_audit_event_mutation();

create trigger trg_audit_events_immutable_delete
  before delete on public.audit_events
  for each row execute function public.prevent_audit_event_mutation();

-- ----------------------------------------------------------------------------
-- 4. Auth user provisioning trigger (NEVER assigns privileged roles)
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.user_profiles (id, email, full_name)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update
    set email = excluded.email;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Prevent self-escalation on user_profiles (users cannot toggle is_active)
create or replace function public.protect_user_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then
    if new.is_active is distinct from old.is_active then
      raise exception 'Only privileged server operations may modify user_profiles.is_active';
    end if;
    if new.email is distinct from old.email then
      raise exception 'Email changes must flow through Supabase Auth verification';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_protect_user_profile_fields
  before update on public.user_profiles
  for each row execute function public.protect_user_profile_privileged_fields();
