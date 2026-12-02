import * as React from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ListFilter,
  PiggyBank,
  Vault,
  Wallet,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import {
  MONTH_NAMES_FR,
  MONTH_SHORT_FR,
  formatCurrency,
  formatPercent,
  shortAccountName,
} from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Select } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";

const PIE_COLORS = ["#2563eb", "#0ea5e9", "#10b981", "#f59e0b", "#6366f1", "#ec4899", "#64748b"];

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  courant: "Compte courant",
  livret: "Livret / Épargne",
  investissement: "Investissement",
  pret: "Crédit / Prêt",
  autre: "Autre",
};

export function DashboardView({
  stats,
  isLoading,
  year,
  onOpenTriage,
}: {
  stats?: StatsResponse;
  isLoading: boolean;
  year: number;
  onOpenTriage?: () => void;
}) {
  const defaultMonth = React.useMemo(() => {
    const now = new Date();
    const m = now.getFullYear() === year ? now.getMonth() + 1 : 1;
    return `${year}-${String(m).padStart(2, "0")}`;
  }, [year]);

  const [selectedMonth, setSelectedMonth] = React.useState(defaultMonth);
  const [showUpcoming, setShowUpcoming] = React.useState(false);

  React.useEffect(() => {
    setSelectedMonth(defaultMonth);
  }, [defaultMonth]);

  const { data: forecast } = useQuery({
    queryKey: ["forecast"],
    queryFn: api.getForecast,
  });

  const { data: netWorthHistory = [] } = useQuery({
    queryKey: ["net-worth-history"],
    queryFn: () => api.getNetWorthHistory(12),
  });

  if (isLoading || !stats) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <Skeleton className="h-80 lg:col-span-2" />
          <Skeleton className="h-80" />
        </div>
      </div>
    );
  }

  const activeAccounts = stats.accounts.filter((a) => a.include_in_budget_and_list !== 0);
  const netWorth = stats.accounts.reduce((acc, a) => acc + a.balance, 0);
  const positiveWorth = stats.accounts
    .filter((a) => a.balance > 0)
    .reduce((acc, a) => acc + a.balance, 0);

  const monthStat = stats.monthly_data[selectedMonth] || {
    income: 0,
    fixed: 0,
    variable: 0,
    savings: 0,
    details: {},
    budgets: {},
  };

  const monthExpenses = monthStat.fixed + monthStat.variable;
  const remainingCashflow = monthStat.income - monthExpenses;
  const savingsRate = monthStat.income > 0 ? (remainingCashflow / monthStat.income) * 100 : 0;

  const monthlyChartData = Array.from({ length: 12 }, (_, idx) => {
    const key = `${year}-${String(idx + 1).padStart(2, "0")}`;
    const d = stats.monthly_data[key];
    return {
      month: MONTH_SHORT_FR[idx],
      Revenus: d ? Number(d.income.toFixed(2)) : 0,
      Dépenses: d ? Number((d.fixed + d.variable).toFixed(2)) : 0,
    };
  });

  const expenseCategories = new Set(
    stats.categories
      .filter((c) => c.type === "Dépense fixe" || c.type === "Dépense variable")
      .map((c) => c.name)
  );

  const pieData = Object.entries(monthStat.details)
    .filter(([cat, val]) => expenseCategories.has(cat) && val > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7)
    .map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }));

  const historyChartData = netWorthHistory.map((p) => {
    const [, m] = p.month.split("-").map(Number);
    return {
      label: MONTH_SHORT_FR[(m || 1) - 1],
      "Patrimoine net": p.net_worth,
      "Actifs bruts": p.assets,
    };
  });

  return (
    <div className="space-y-6">
      {/* Period bar + Triage alert */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-500">
            Vue synthétique de votre situation financière et de vos flux mensuels.
          </p>
          {forecast && forecast.triage_count > 0 && onOpenTriage && (
            <Button variant="outline" size="sm" onClick={onOpenTriage}>
              <ListFilter className="h-3.5 w-3.5 text-amber-600" />
              <span>{forecast.triage_count} opération(s) à trier</span>
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Mois analysé :</span>
          <Select
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="w-40 text-xs font-medium"
          >
            {MONTH_NAMES_FR.map((mName, idx) => {
              const val = `${year}-${String(idx + 1).padStart(2, "0")}`;
              return (
                <option key={val} value={val}>
                  {mName} {year}
                </option>
              );
            })}
          </Select>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Patrimoine net</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatCurrency(netWorth)}
              </p>
              <p className="mt-1 text-xs text-slate-400">Tous comptes confondus</p>
            </div>
            <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <Vault className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Actifs bruts</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {formatCurrency(positiveWorth)}
              </p>
              <p className="mt-1 text-xs text-slate-400">Hors encours de crédits</p>
            </div>
            <div className="rounded-lg bg-slate-100 p-2 text-slate-700">
              <Wallet className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Revenus du mois</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                {formatCurrency(monthStat.income)}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Dépenses : <span className="tabular-nums">{formatCurrency(monthExpenses)}</span>
              </p>
            </div>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">Reste à vivre</p>
              <p
                className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
                  remainingCashflow >= 0 ? "text-slate-900" : "text-rose-600"
                }`}
              >
                {formatCurrency(remainingCashflow, true)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Taux d&apos;épargne :{" "}
                <span className="font-medium text-slate-700 tabular-nums">
                  {formatPercent(savingsRate)}
                </span>
              </p>
            </div>
            <div
              className={`rounded-lg p-2 ${
                remainingCashflow >= 0
                  ? "bg-emerald-50 text-emerald-600"
                  : "bg-rose-50 text-rose-600"
              }`}
            >
              {remainingCashflow >= 0 ? (
                <PiggyBank className="h-4 w-4" />
              ) : (
                <ArrowDownRight className="h-4 w-4" />
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Prévisionnel fin de mois + Courbe Patrimoine 12 mois */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-blue-600" />
              <span>Prévisionnel fin de mois</span>
            </CardTitle>
            {forecast && (
              <Badge variant="neutral">{forecast.days_remaining} j. restants</Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {forecast ? (
              <>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-xs text-slate-500">Solde courant projeté</p>
                  <p
                    className={`mt-1 text-2xl font-semibold tabular-nums ${
                      forecast.projected_end_of_month_balance >= 0
                        ? "text-slate-900"
                        : "text-rose-600"
                    }`}
                  >
                    {formatCurrency(forecast.projected_end_of_month_balance)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    Solde actuel : {formatCurrency(forecast.current_checking_balance)}
                  </p>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Revenus attendus</span>
                    <span className="font-medium text-emerald-700 tabular-nums">
                      +{formatCurrency(forecast.expected_income_remaining)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Charges fixes restantes</span>
                    <span className="font-medium text-rose-600 tabular-nums">
                      -{formatCurrency(forecast.expected_fixed_remaining)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="text-slate-600">Budget variable / jour</span>
                    <span className="font-semibold text-blue-600 tabular-nums">
                      {formatCurrency(forecast.daily_variable_budget)} / j
                    </span>
                  </div>
                </div>

                {forecast.upcoming_fixed.length > 0 && (
                  <div className="border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowUpcoming((v) => !v)}
                      className="flex w-full items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <span>
                        Détail des charges fixes ({forecast.upcoming_fixed.length})
                      </span>
                      {showUpcoming ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {showUpcoming && (
                      <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto text-xs">
                        {forecast.upcoming_fixed.map((item) => (
                          <div
                            key={item.category}
                            className="flex items-center justify-between text-slate-600"
                          >
                            <span className="truncate pr-2">{item.category}</span>
                            <span className="shrink-0 font-medium text-slate-800 tabular-nums">
                              {formatCurrency(item.remaining)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <Skeleton className="h-44 w-full" />
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Évolution du patrimoine (12 derniers mois)</CardTitle>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Patrimoine net
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Actifs bruts
              </span>
            </div>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historyChartData}>
                <defs>
                  <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#64748b" }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${Math.round(v / 1000)}k €`}
                />
                <Tooltip
                  formatter={(value: number) => formatCurrency(value)}
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="Actifs bruts"
                  stroke="#10b981"
                  strokeWidth={1.75}
                  fill="none"
                />
                <Area
                  type="monotone"
                  dataKey="Patrimoine net"
                  stroke="#2563eb"
                  strokeWidth={2.25}
                  fill="url(#nwGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Charts: Flux mensuels + Top dépenses */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Flux mensuels ({year})</CardTitle>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Revenus
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Dépenses
              </span>
            </div>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#64748b" }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => `${v} €`}
                />
                <Tooltip
                  formatter={(value: number) => formatCurrency(value)}
                  contentStyle={{
                    borderRadius: "10px",
                    border: "1px solid #e2e8f0",
                    fontSize: "12px",
                  }}
                />
                <Bar dataKey="Revenus" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Dépenses" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top dépenses du mois</CardTitle>
          </CardHeader>
          <CardContent>
            {pieData.length === 0 ? (
              <div className="flex h-60 items-center justify-center text-sm text-slate-400">
                Aucune dépense enregistrée ce mois-ci.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="h-44">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={45}
                        outerRadius={72}
                        paddingAngle={2}
                      >
                        {pieData.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5">
                  {pieData.map((item, idx) => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 truncate text-slate-600">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                        />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {formatCurrency(item.value)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Accounts summary */}
      <Card>
        <CardHeader>
          <CardTitle>Soldes des comptes actifs</CardTitle>
          <span className="text-xs text-slate-500">{activeAccounts.length} compte(s)</span>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-3">Compte</th>
                <th className="px-5 py-3">Établissement</th>
                <th className="px-5 py-3">Type</th>
                <th className="px-5 py-3 text-right">Solde</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeAccounts.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-5 py-8 text-center text-sm text-slate-400">
                    Aucun compte actif. Ajoutez un connecteur ou un compte manuel dans Configuration.
                  </td>
                </tr>
              ) : (
                activeAccounts.map((acc) => (
                  <tr key={acc.id} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3 font-medium text-slate-900">
                      {shortAccountName(acc.label)}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant="neutral">{acc.backend_name}</Badge>
                    </td>
                    <td className="px-5 py-3 text-slate-600">
                      {ACCOUNT_TYPE_LABELS[acc.type] || acc.type}
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-semibold tabular-nums ${
                        acc.balance >= 0 ? "text-slate-900" : "text-rose-600"
                      }`}
                    >
                      {formatCurrency(acc.balance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
