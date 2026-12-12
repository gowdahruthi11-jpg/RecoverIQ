import type {
  AppRole,
  InvitationStatus,
  MembershipStatus,
} from "./auth";
import type {
  BorrowerStatus,
  DelinquencyStatus,
  LoanStatus,
  PaymentMethodType,
  PaymentStatus,
  RepaymentStatus,
  StateHistoryEntityType,
} from "./phase2";
import type {
  CollectionActivityOutcome,
  CollectionActivityType,
  CollectionCaseStatus,
  CollectionPriorityCategory,
  CollectionPromiseStatus,
  PriorityFactor,
} from "./phase3";

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

/**
 * PostgreSQL BIGINT values may be serialized as number (safe integers) or decimal strings.
 */
export type PgBigInt = number | string;

export interface Database {
  public: {
    Enums: {
      app_role: AppRole;
      membership_status: MembershipStatus;
      borrower_status: BorrowerStatus;
      loan_status: LoanStatus;
      repayment_status: RepaymentStatus;
      payment_status: PaymentStatus;
      payment_method_type: PaymentMethodType;
      delinquency_status: DelinquencyStatus;
      state_history_entity_type: StateHistoryEntityType;
      collection_case_status: CollectionCaseStatus;
      collection_priority_category: CollectionPriorityCategory;
      collection_activity_type: CollectionActivityType;
      collection_activity_outcome: CollectionActivityOutcome;
      collection_promise_status: CollectionPromiseStatus;
    };
    Tables: {
      institutions: {
        Row: {
          id: string;
          name: string;
          code: string;
          rbi_registration_no: string | null;
          status: "active" | "suspended" | "archived";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          code: string;
          rbi_registration_no?: string | null;
          status?: "active" | "suspended" | "archived";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          rbi_registration_no?: string | null;
          status?: "active" | "suspended" | "archived";
          updated_at?: string;
        };
      };
      user_profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          default_institution_id: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string;
          phone?: string | null;
          default_institution_id?: string | null;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          phone?: string | null;
          default_institution_id?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
      };
      institution_memberships: {
        Row: {
          id: string;
          institution_id: string;
          user_id: string;
          role: AppRole;
          status: MembershipStatus;
          invitation_status: InvitationStatus;
          invited_by: string | null;
          invited_at: string | null;
          accepted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          user_id: string;
          role: AppRole;
          status?: MembershipStatus;
          invitation_status?: InvitationStatus;
          invited_by?: string | null;
          invited_at?: string | null;
          accepted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          role?: AppRole;
          status?: MembershipStatus;
          invitation_status?: InvitationStatus;
          accepted_at?: string | null;
          updated_at?: string;
        };
      };
      account_assignments: {
        Row: {
          id: string;
          institution_id: string;
          account_reference: string;
          borrower_user_id: string | null;
          borrower_account_id: string | null;
          loan_account_id: string | null;
          agent_user_id: string | null;
          is_active: boolean;
          assigned_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          account_reference: string;
          borrower_user_id?: string | null;
          borrower_account_id?: string | null;
          loan_account_id?: string | null;
          agent_user_id?: string | null;
          is_active?: boolean;
          assigned_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          borrower_user_id?: string | null;
          borrower_account_id?: string | null;
          loan_account_id?: string | null;
          agent_user_id?: string | null;
          is_active?: boolean;
          updated_at?: string;
        };
      };
      audit_events: {
        Row: {
          id: string;
          institution_id: string | null;
          actor_user_id: string | null;
          actor_role: AppRole | null;
          event_type: string;
          target_table: string | null;
          target_id: string | null;
          summary: string;
          metadata: Json;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          institution_id?: string | null;
          actor_user_id?: string | null;
          actor_role?: AppRole | null;
          event_type: string;
          target_table?: string | null;
          target_id?: string | null;
          summary: string;
          metadata?: Json;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: never;
      };
      borrower_accounts: {
        Row: {
          id: string;
          institution_id: string;
          portal_user_id: string | null;
          customer_ref_no: string;
          full_name: string;
          phone: string;
          email: string | null;
          address: string | null;
          status: BorrowerStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          portal_user_id?: string | null;
          customer_ref_no: string;
          full_name: string;
          phone: string;
          email?: string | null;
          address?: string | null;
          status?: BorrowerStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          portal_user_id?: string | null;
          full_name?: string;
          phone?: string;
          email?: string | null;
          address?: string | null;
          status?: BorrowerStatus;
          updated_at?: string;
        };
      };
      loan_accounts: {
        Row: {
          id: string;
          institution_id: string;
          borrower_id: string;
          loan_account_number: string;
          product_type: string;
          principal_paise: PgBigInt;
          outstanding_principal_paise: PgBigInt;
          interest_rate_bps: number;
          tenure_months: number;
          emi_amount_paise: PgBigInt;
          start_date: string;
          maturity_date: string;
          status: LoanStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          borrower_id: string;
          loan_account_number: string;
          product_type: string;
          principal_paise: PgBigInt;
          outstanding_principal_paise: PgBigInt;
          interest_rate_bps: number;
          tenure_months: number;
          emi_amount_paise: PgBigInt;
          start_date: string;
          maturity_date: string;
          status?: LoanStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          product_type?: string;
          status?: LoanStatus;
          updated_at?: string;
        };
      };
      loan_repayment_schedule: {
        Row: {
          id: string;
          institution_id: string;
          loan_id: string;
          installment_number: number;
          due_date: string;
          emi_amount_paise: PgBigInt;
          principal_component_paise: PgBigInt;
          interest_component_paise: PgBigInt;
          paid_amount_paise: PgBigInt;
          outstanding_amount_paise: PgBigInt;
          status: RepaymentStatus;
          paid_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          loan_id: string;
          installment_number: number;
          due_date: string;
          emi_amount_paise: PgBigInt;
          principal_component_paise: PgBigInt;
          interest_component_paise: PgBigInt;
          paid_amount_paise?: PgBigInt;
          outstanding_amount_paise: PgBigInt;
          status?: RepaymentStatus;
          paid_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: RepaymentStatus;
          updated_at?: string;
        };
      };
      loan_payments: {
        Row: {
          id: string;
          institution_id: string;
          loan_id: string;
          borrower_id: string;
          amount_paise: PgBigInt;
          payment_date: string;
          payment_method: PaymentMethodType;
          external_tx_ref: string | null;
          status: PaymentStatus;
          allocated_principal_paise: PgBigInt;
          allocated_interest_paise: PgBigInt;
          unapplied_excess_paise: PgBigInt;
          confirmation_idempotency_key: string | null;
          reversal_idempotency_key: string | null;
          reversal_reason: string | null;
          verified_at: string | null;
          verified_by: string | null;
          recorded_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          loan_id: string;
          borrower_id: string;
          amount_paise: PgBigInt;
          payment_date: string;
          payment_method: PaymentMethodType;
          external_tx_ref?: string | null;
          status?: Extract<PaymentStatus, "pending" | "under_review">;
          recorded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: Extract<PaymentStatus, "pending" | "under_review" | "failed">;
          external_tx_ref?: string | null;
          updated_at?: string;
        };
      };
      loan_payment_allocations: {
        Row: {
          id: string;
          institution_id: string;
          payment_id: string;
          schedule_id: string;
          entry_type: "allocation" | "reversal";
          total_paise: PgBigInt;
          principal_paise: PgBigInt;
          interest_paise: PgBigInt;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
      delinquency_episodes: {
        Row: {
          id: string;
          institution_id: string;
          loan_id: string;
          borrower_id: string;
          start_date: string;
          dpd: number;
          total_overdue_paise: PgBigInt;
          missed_installments: number;
          last_payment_date: string | null;
          status: DelinquencyStatus;
          resolution_date: string | null;
          reopened_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
      };
      account_state_history: {
        Row: {
          id: string;
          institution_id: string;
          entity_type: StateHistoryEntityType;
          entity_id: string;
          previous_state: string | null;
          new_state: string;
          reason: string | null;
          metadata: Json;
          changed_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
      collection_cases: {
        Row: {
          id: string;
          institution_id: string;
          case_number: string;
          loan_id: string;
          borrower_id: string;
          delinquency_episode_id: string;
          assigned_agent_id: string | null;
          status: CollectionCaseStatus;
          priority_score: number;
          priority_category: CollectionPriorityCategory;
          priority_factors: PriorityFactor[] | Json;
          scoring_version: string;
          recommended_action: string;
          dpd_snapshot: number;
          overdue_paise_snapshot: PgBigInt;
          next_follow_up_at: string | null;
          escalated_at: string | null;
          escalated_by: string | null;
          resolution_notes: string | null;
          closed_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          case_number: string;
          loan_id: string;
          borrower_id: string;
          delinquency_episode_id: string;
          assigned_agent_id?: string | null;
          status?: Extract<CollectionCaseStatus, "open" | "in_progress">;
          priority_score?: number;
          priority_category?: CollectionPriorityCategory;
          priority_factors?: PriorityFactor[] | Json;
          scoring_version?: string;
          recommended_action?: string;
          dpd_snapshot?: number;
          overdue_paise_snapshot?: PgBigInt;
          next_follow_up_at?: string | null;
          resolution_notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: CollectionCaseStatus;
          priority_score?: number;
          priority_category?: CollectionPriorityCategory;
          priority_factors?: PriorityFactor[] | Json;
          scoring_version?: string;
          recommended_action?: string;
          dpd_snapshot?: number;
          overdue_paise_snapshot?: PgBigInt;
          next_follow_up_at?: string | null;
          resolution_notes?: string | null;
          updated_at?: string;
        };
      };
      collection_activities: {
        Row: {
          id: string;
          institution_id: string;
          case_id: string;
          loan_id: string;
          borrower_id: string;
          actor_user_id: string;
          activity_type: CollectionActivityType;
          outcome: CollectionActivityOutcome;
          borrower_response: string | null;
          notes: string | null;
          contacted_at: string;
          next_follow_up_at: string | null;
          corrects_activity_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          case_id: string;
          loan_id: string;
          borrower_id: string;
          actor_user_id: string;
          activity_type: CollectionActivityType;
          outcome: CollectionActivityOutcome;
          borrower_response?: string | null;
          notes?: string | null;
          contacted_at?: string;
          next_follow_up_at?: string | null;
          corrects_activity_id?: string | null;
          created_at?: string;
        };
        Update: never;
      };
      collection_promises: {
        Row: {
          id: string;
          institution_id: string;
          case_id: string;
          loan_id: string;
          borrower_id: string;
          promised_amount_paise: PgBigInt;
          fulfilled_amount_paise: PgBigInt;
          promised_date: string;
          status: CollectionPromiseStatus;
          follow_up_action: string | null;
          recorded_by: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          institution_id: string;
          case_id: string;
          loan_id: string;
          borrower_id: string;
          promised_amount_paise: PgBigInt;
          fulfilled_amount_paise?: PgBigInt;
          promised_date: string;
          status?: Extract<CollectionPromiseStatus, "pending">;
          follow_up_action?: string | null;
          recorded_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: Extract<CollectionPromiseStatus, "pending" | "broken" | "cancelled">;
          follow_up_action?: string | null;
          promised_date?: string;
          updated_at?: string;
        };
      };
      promise_payment_allocations: {
        Row: {
          id: string;
          institution_id: string;
          promise_id: string;
          payment_id: string;
          loan_id: string;
          borrower_id: string;
          entry_type: "allocation" | "reversal";
          allocated_amount_paise: PgBigInt;
          idempotency_key: string;
          created_by: string | null;
          created_at: string;
        };
        Insert: never;
        Update: never;
      };
      collection_case_assignments: {
        Row: {
          id: string;
          institution_id: string;
          case_id: string;
          from_agent_id: string | null;
          to_agent_id: string | null;
          assigned_by: string | null;
          reason: string;
          assigned_at: string;
        };
        Insert: never;
        Update: never;
      };
    };
    Functions: {
      is_active_institution_member: {
        Args: { p_institution_id: string };
        Returns: boolean;
      };
      has_institution_role: {
        Args: { p_institution_id: string; p_roles: AppRole[] };
        Returns: boolean;
      };
      can_view_user_profile: {
        Args: { p_target_user_id: string };
        Returns: boolean;
      };
      is_agent_assigned_to_borrower_account: {
        Args: { p_institution_id: string; p_borrower_account_id: string };
        Returns: boolean;
      };
      is_portal_borrower_owner: {
        Args: { p_institution_id: string; p_borrower_account_id: string };
        Returns: boolean;
      };
      get_institution_aggregated_summary: {
        Args: { p_institution_id: string };
        Returns: Array<{
          institution_id: string;
          institution_name: string;
          active_members_count: PgBigInt;
          active_agents_count: PgBigInt;
          active_borrowers_count: PgBigInt;
          active_assignments_count: PgBigInt;
          audit_events_count: PgBigInt;
        }>;
      };
      get_phase2_executive_portfolio_summary: {
        Args: { p_institution_id: string };
        Returns: Array<{
          institution_id: string;
          total_borrowers: PgBigInt;
          active_borrowers: PgBigInt;
          total_loans: PgBigInt;
          active_loans: PgBigInt;
          closed_loans: PgBigInt;
          total_principal_paise: PgBigInt;
          total_outstanding_principal_paise: PgBigInt;
          confirmed_payments_count: PgBigInt;
          confirmed_payments_paise: PgBigInt;
          active_delinquency_episodes: PgBigInt;
          total_overdue_paise: PgBigInt;
        }>;
      };
      confirm_loan_payment: {
        Args: {
          p_institution_id: string;
          p_payment_id: string;
          p_actor_user_id: string | null;
          p_idempotency_key: string;
        };
        Returns: Array<{
          payment_id: string;
          payment_status: PaymentStatus;
          allocated_principal_paise: PgBigInt;
          allocated_interest_paise: PgBigInt;
          unapplied_excess_paise: PgBigInt;
          new_outstanding_principal_paise: PgBigInt;
          idempotent_replay: boolean;
        }>;
      };
      reverse_loan_payment: {
        Args: {
          p_institution_id: string;
          p_payment_id: string;
          p_actor_user_id: string | null;
          p_reason: string;
          p_idempotency_key: string;
        };
        Returns: Array<{
          payment_id: string;
          payment_status: PaymentStatus;
          reversed_principal_paise: PgBigInt;
          reversed_interest_paise: PgBigInt;
          new_outstanding_principal_paise: PgBigInt;
          idempotent_replay: boolean;
        }>;
      };
      is_agent_assigned_to_collection_case: {
        Args: {
          p_institution_id: string;
          p_case_id: string;
        };
        Returns: boolean;
      };
      allocate_payment_to_promise: {
        Args: {
          p_institution_id: string;
          p_promise_id: string;
          p_payment_id: string;
          p_amount_paise: PgBigInt;
          p_actor_user_id: string | null;
          p_idempotency_key: string;
        };
        Returns: Array<{
          allocation_id: string;
          promise_id: string;
          promise_status: CollectionPromiseStatus;
          fulfilled_amount_paise: PgBigInt;
          remaining_promise_paise: PgBigInt;
          idempotent_replay: boolean;
        }>;
      };
      assign_collection_case: {
        Args: {
          p_institution_id: string;
          p_case_id: string;
          p_to_agent_id: string | null;
          p_actor_user_id: string | null;
          p_reason: string;
        };
        Returns: Array<{
          case_id: string;
          from_agent_id: string | null;
          to_agent_id: string | null;
          assignment_history_id: string;
        }>;
      };
      reopen_collection_case: {
        Args: {
          p_institution_id: string;
          p_case_id: string;
          p_actor_user_id: string | null;
          p_reason: string;
        };
        Returns: Array<{
          case_id: string;
          previous_status: CollectionCaseStatus;
          new_status: CollectionCaseStatus;
        }>;
      };
      get_phase3_executive_collections_summary: {
        Args: {
          p_institution_id: string;
        };
        Returns: Array<{
          institution_id: string;
          open_cases: PgBigInt;
          in_progress_cases: PgBigInt;
          ptp_active_cases: PgBigInt;
          escalated_cases: PgBigInt;
          resolved_cases: PgBigInt;
          closed_cases: PgBigInt;
          low_priority_open_cases: PgBigInt;
          medium_priority_open_cases: PgBigInt;
          high_priority_open_cases: PgBigInt;
          critical_priority_open_cases: PgBigInt;
          total_open_overdue_paise: PgBigInt;
          pending_ptp_count: PgBigInt;
          kept_ptp_count: PgBigInt;
          partially_kept_ptp_count: PgBigInt;
          broken_ptp_count: PgBigInt;
          total_promised_paise: PgBigInt;
          total_fulfilled_paise: PgBigInt;
          ptp_fulfilment_rate_bps: number;
          agents_with_open_cases: PgBigInt;
          followups_due_count: PgBigInt;
        }>;
      };
    };
  };
}
