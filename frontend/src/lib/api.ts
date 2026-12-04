import type {
  Account,
  AuthStatus,
  Backend,
  Category,
  DetectTransfersResponse,
  ForecastResponse,
  Loan,
  LoanPaymentCandidate,
  LoanPaymentLink,
  NetWorthPoint,
  RefundCandidate,
  Rule,
  SavingsRateItem,
  StatsResponse,
  SyncLog,
  SyncStatus,
  Tag,
  TagSummary,
  Transaction,
  TransactionsResponse,
  WoobModuleField,
} from "@/types/api";

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, options);
  const contentType = res.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await res.json() : await res.text();

  if (!res.ok) {
    if (res.status === 401 && !url.startsWith("/api/auth/")) {
      window.dispatchEvent(new Event("compteapp:unauthorized"));
    }
    const msg =
      typeof data === "object" && data !== null
        ? (data as { detail?: string; message?: string }).detail ||
          (data as { message?: string }).message ||
          `Erreur HTTP ${res.status}`
        : `Erreur HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

function jsonRequest<T>(url: string, method: string, body?: unknown): Promise<T> {
  return request<T>(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

export const api = {
  getAuthStatus: () => request<AuthStatus>("/api/auth/status"),
  login: (password: string, totp_code = "") =>
    jsonRequest<{ status: string; message: string }>("/api/auth/login", "POST", {
      password,
      totp_code,
    }),
  logout: () => jsonRequest<{ status: string; message: string }>("/api/auth/logout", "POST"),

  getStatus: () => request<SyncStatus>("/api/status"),
  triggerSync: () => jsonRequest<{ status: string; message: string }>("/api/sync", "POST"),
  triggerWoobUpdate: () =>
    jsonRequest<{ status: string; message: string }>("/api/woob/update", "POST"),

  getStats: (year?: number) =>
    request<StatsResponse>(year ? `/api/stats?year=${year}` : "/api/stats"),

  getAccounts: () => request<Account[]>("/api/accounts"),
  updateAccountType: (accountId: string, type: string) =>
    jsonRequest(`/api/accounts/${encodeURIComponent(accountId)}/type`, "PUT", { type }),
  updateAccountBudgetFlag: (accountId: string, include: boolean) =>
    jsonRequest(`/api/accounts/${encodeURIComponent(accountId)}/budget-flag`, "PUT", { include }),
  renameAccount: (accountId: string, label: string) =>
    jsonRequest(`/api/accounts/${encodeURIComponent(accountId)}/rename`, "PUT", { label }),
  createManualAccount: (payload: { id: string; label: string; type: string; balance: number }) =>
    jsonRequest("/api/accounts/manual", "POST", payload),

  getTransactions: (params: Record<string, string | number | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "") qs.set(k, String(v));
    });
    return request<TransactionsResponse>(`/api/transactions?${qs.toString()}`);
  },
  getTransaction: (id: string) =>
    request<Transaction>(`/api/transactions/${encodeURIComponent(id)}`),
  createTransaction: (payload: {
    account_id: string;
    date: string;
    label: string;
    amount: number;
    category?: string;
    note?: string;
    checked?: boolean;
    decalage?: boolean;
  }) => jsonRequest<{ status: string; message: string; id: string }>("/api/transactions", "POST", payload),
  updateTransaction: (
    id: string,
    payload: {
      label?: string;
      date?: string;
      amount?: number;
      account_id?: string;
      category?: string;
      note?: string;
      checked?: boolean;
      decalage?: boolean;
    }
  ) => jsonRequest(`/api/transactions/${encodeURIComponent(id)}`, "PUT", payload),
  deleteTransaction: (id: string) =>
    jsonRequest(`/api/transactions/${encodeURIComponent(id)}`, "DELETE"),
  splitTransaction: (
    transactionId: string,
    parts: { amount: number; category: string | null; note: string | null }[]
  ) =>
    jsonRequest("/api/transactions/split", "POST", {
      transaction_id: transactionId,
      parts,
    }),
  importTransactions: (accountId: string, file: File) => {
    const fd = new FormData();
    fd.append("account_id", accountId);
    fd.append("file", file);
    return request<{ status: string; imported_count: number; message: string }>(
      "/api/transactions/import",
      { method: "POST", body: fd }
    );
  },

  getCategories: () => request<Category[]>("/api/categories"),
  saveCategory: (payload: { name: string; type: string; monthly_budget: number }) =>
    jsonRequest("/api/categories", "POST", payload),
  renameCategory: (old_name: string, new_name: string) =>
    jsonRequest("/api/categories/rename", "POST", { old_name, new_name }),
  deleteCategory: (name: string) =>
    jsonRequest(`/api/categories/${encodeURIComponent(name)}`, "DELETE"),
  saveMonthlyBudget: (payload: { category_name: string; month: string; budget: number }) =>
    jsonRequest("/api/monthly-budgets", "POST", payload),

  getRules: () => request<Rule[]>("/api/rules"),
  saveRule: (payload: { pattern: string; category: string; type: string }) =>
    jsonRequest("/api/rules", "POST", payload),
  deleteRule: (id: number) => jsonRequest(`/api/rules/${id}`, "DELETE"),

  getSavingsRates: () => request<SavingsRateItem[]>("/api/savings-rates"),
  saveSavingsRate: (account_type: string, rate: number) =>
    jsonRequest("/api/savings-rates", "POST", { account_type, rate }),
  saveMonthlySavingsRate: (payload: {
    account_id: string;
    year: number;
    month: number;
    rate: number;
  }) => jsonRequest("/api/monthly-savings-rates", "POST", payload),

  getLoans: () => request<Loan[]>("/api/loans"),
  saveLoan: (payload: Omit<Loan, "id"> & { id?: number | null }) =>
    jsonRequest("/api/loans", "POST", payload),
  deleteLoan: (id: number) => jsonRequest(`/api/loans/${id}`, "DELETE"),
  getLoanPayments: (loanId: number) =>
    request<LoanPaymentLink[]>(`/api/loans/${loanId}/payments`),
  linkLoanPayment: (loanId: number, monthIndex: number, transactionId: string | null) =>
    jsonRequest<{ status: string; loan_id: number; month_index: number; transaction_id?: string }>(
      `/api/loans/${loanId}/payments/${monthIndex}`,
      "PUT",
      { transaction_id: transactionId }
    ),
  getLoanPaymentCandidates: (
    loanId: number,
    monthIndex: number,
    targetDate?: string,
    search?: string
  ) => {
    const qs = new URLSearchParams({ month_index: String(monthIndex) });
    if (targetDate) qs.set("target_date", targetDate);
    if (search) qs.set("search", search);
    return request<LoanPaymentCandidate[]>(
      `/api/loans/${loanId}/payment-candidates?${qs.toString()}`
    );
  },
  autoMatchLoanPayments: (loanId: number) =>
    jsonRequest<{ matched_count: number; links: LoanPaymentLink[] }>(
      `/api/loans/${loanId}/auto-match-payments`,
      "POST",
      {}
    ),

  getBackends: () => request<Backend[]>("/api/backends"),
  saveBackend: (payload: {
    name: string;
    module: string;
    config: Record<string, string>;
    active: boolean;
  }) => jsonRequest("/api/backends", "POST", payload),
  deleteBackend: (name: string) =>
    jsonRequest(`/api/backends/${encodeURIComponent(name)}`, "DELETE"),
  getWoobModuleConfig: (moduleName: string) =>
    request<WoobModuleField[]>(`/api/woob/modules/${encodeURIComponent(moduleName)}/config`),

  getSettings: () => request<{ sync_interval_hours: number }>("/api/settings"),
  saveSettings: (sync_interval_hours: number) =>
    jsonRequest("/api/settings", "POST", { sync_interval_hours }),

  getLogs: (limit = 150) => request<SyncLog[]>(`/api/logs?limit=${limit}`),
  clearLogs: () => jsonRequest("/api/logs/clear", "POST"),

  // PFM features
  getForecast: () => request<ForecastResponse>("/api/stats/forecast"),
  getNetWorthHistory: (months = 12) =>
    request<NetWorthPoint[]>(`/api/stats/net-worth-history?months=${months}`),
  detectTransfers: (apply: boolean, max_days_diff = 3) =>
    jsonRequest<DetectTransfersResponse>("/api/transactions/detect-transfers", "POST", {
      apply,
      max_days_diff,
    }),
  getTags: () => request<Tag[]>("/api/tags"),
  getTagsSummary: (year?: number) =>
    request<TagSummary[]>(year ? `/api/tags/summary?year=${year}` : "/api/tags/summary"),
  createTag: (name: string, color: string) =>
    jsonRequest<Tag>("/api/tags", "POST", { name, color }),
  deleteTag: (tagId: number) => jsonRequest(`/api/tags/${tagId}`, "DELETE"),
  setTransactionTags: (transactionId: string, tagIds: number[]) =>
    jsonRequest(`/api/transactions/${encodeURIComponent(transactionId)}/tags`, "PUT", {
      tag_ids: tagIds,
    }),
  applyRule: (payload: { pattern: string; category: string; type: string }) =>
    jsonRequest<{ status: string; updated_count: number; message: string }>(
      "/api/rules/apply",
      "POST",
      payload
    ),
  restoreBackup: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<{ status: string; message: string }>("/api/backup/restore", {
      method: "POST",
      body: fd,
    });
  },
  getRefundCandidates: (transactionId: string, search?: string) => {
    const qs = search ? `?search=${encodeURIComponent(search)}` : "";
    return request<RefundCandidate[]>(
      `/api/transactions/${encodeURIComponent(transactionId)}/refund-candidates${qs}`
    );
  },
  linkRefund: (transactionId: string, expenseId: string | null) =>
    jsonRequest<{ status: string; message?: string }>(
      `/api/transactions/${encodeURIComponent(transactionId)}/refund-link`,
      "PUT",
      { expense_id: expenseId }
    ),
};
