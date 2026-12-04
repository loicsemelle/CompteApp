export interface Account {
  id: string;
  backend_name: string;
  label: string;
  balance: number;
  type: "courant" | "livret" | "investissement" | "pret" | "autre" | string;
  last_sync: string | null;
  include_in_budget_and_list: number;
  rate: number;
}

export type CategoryType = "Revenu" | "Dépense fixe" | "Dépense variable" | "Transfert";

export interface Category {
  name: string;
  type: CategoryType;
  monthly_budget: number;
}

export interface Rule {
  id: number;
  pattern: string;
  category: string;
  type: CategoryType;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
}

export interface TagSummary extends Tag {
  count: number;
  expenses: number;
  incomes: number;
}

export interface LinkedRefund {
  id: string;
  date: string;
  label: string;
  amount: number;
}

export interface Transaction {
  id: string;
  account_id: string;
  date: string;
  rdate: string | null;
  label: string;
  amount: number;
  type: CategoryType | string;
  category: string | null;
  note: string | null;
  checked: number;
  decalage: number;
  sync_timestamp: string | null;
  account_label: string;
  tags?: Tag[];
  refund_for_transaction_id?: string | null;
  refund_for_label?: string | null;
  refund_for_date?: string | null;
  refunded_amount?: number;
  linked_refunds?: LinkedRefund[];
}

export interface RefundCandidate {
  id: string;
  date: string;
  label: string;
  amount: number;
  category: string | null;
  account_label: string;
  already_refunded: number;
}

export interface ForecastResponse {
  month: string;
  days_remaining: number;
  current_checking_balance: number;
  expected_income_remaining: number;
  expected_fixed_remaining: number;
  expected_variable_remaining: number;
  projected_end_of_month_balance: number;
  daily_variable_budget: number;
  upcoming_fixed: {
    category: string;
    budget: number;
    realized: number;
    remaining: number;
  }[];
  triage_count: number;
}

export interface NetWorthPoint {
  month: string;
  net_worth: number;
  assets: number;
  liabilities: number;
  courant: number;
  livret: number;
  investissement: number;
  pret: number;
}

export interface TransferPair {
  debit_id: string;
  debit_date: string;
  debit_label: string;
  debit_account: string;
  credit_id: string;
  credit_date: string;
  credit_label: string;
  credit_account: string;
  amount: number;
}

export interface DetectTransfersResponse {
  pairs_count: number;
  updated_count: number;
  pairs: TransferPair[];
}

export interface TransactionsResponse {
  transactions: Transaction[];
  total: number;
}

export interface MonthlyStat {
  income: number;
  fixed: number;
  variable: number;
  savings: number;
  details: Record<string, number>;
  budgets: Record<string, number>;
}

export interface SavingsMonthDetail {
  month: number;
  month_name: string;
  balance: number;
  rate: number;
  interest: number;
}

export interface SavingsAccountDetail {
  account_id: string;
  label: string;
  months: SavingsMonthDetail[];
  current_rate: number;
  total_interest: number;
}

export interface Loan {
  id: number;
  name: string;
  amount: number;
  rate: number;
  duration_months: number;
  start_date: string;
  monthly_payment: number;
  insurance: number;
  account_id: string | null;
}

export interface StatsResponse {
  accounts: Account[];
  categories: Category[];
  monthly_data: Record<string, MonthlyStat>;
  budget_sums: {
    income: number;
    fixed: number;
    variable: number;
    savings: number;
  };
  savings_rates: Record<string, number>;
  loans: Loan[];
  savings_details: SavingsAccountDetail[];
  available_years: number[];
}

export interface AuthStatus {
  auth_enabled: boolean;
  authenticated: boolean;
  totp_enabled: boolean;
}

export interface SyncStatus {
  is_sync_running: boolean;
  is_update_running: boolean;
  last_sync_status: string;
  last_sync_time: string | null;
}

export interface Backend {
  id: number;
  name: string;
  module: string;
  config: Record<string, string>;
  active: boolean;
}

export interface WoobModuleField {
  key: string;
  label: string;
  default: string | null;
  type: "text" | "password" | "select";
  choices: { value: string; label: string }[] | null;
  required: boolean;
}

export interface SyncLog {
  id: number;
  timestamp: string;
  status: string;
  message: string;
  details: string | null;
}

export interface SavingsRateItem {
  account_type: string;
  rate: number;
}

export interface LoanPaymentLink {
  month_index: number;
  transaction_id: string;
  date: string;
  label: string;
  amount: number;
  category: string | null;
  account_label: string;
}

export interface LoanPaymentCandidate {
  id: string;
  date: string;
  label: string;
  amount: number;
  category: string | null;
  account_label: string;
}
