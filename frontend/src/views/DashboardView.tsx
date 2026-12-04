import * as React from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ListFilter,
  PiggyBank,
  Sparkles,
  TrendingUp,
  Vault,
  Wallet,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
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
import { Tabs } from "@/components/ui/Tabs";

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

  const [viewMode, setViewMode] = React.useState<"monthly" | "annual">("monthly");
  const [selectedMonth, setSelectedMonth] = React.useState(defaultMonth);
  const [showUpcoming, setShowUpcoming] = React.useState(false);
  const [topCatFilter, setTopCatFilter] = React.useState<"all" | "fixed" | "variable">("all");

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

  // Monthly pie data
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

  // Annual aggregates & 12-month series
  let runningCumulative = 0;
  let annualIncome = 0;
  let annualFixed = 0;
  let annualVariable = 0;
  let activeMonthsCount = 0;

  const annualMonths = Array.from({ length: 12 }, (_, idx) => {
    const key = `${year}-${String(idx + 1).padStart(2, "0")}`;
    const d = stats.monthly_data[key];
    const inc = d ? d.income : 0;
    const fix = d ? d.fixed : 0;
    const variable = d ? d.variable : 0;
    const exp = fix + variable;
    const net = inc - exp;
    const hasActivity = inc > 0 || exp > 0;
    if (hasActivity) {
      activeMonthsCount += 1;
      runningCumulative += net;
    }
    annualIncome += inc;
    annualFixed += fix;
    annualVariable += variable;

    return {
      key,
      month: MONTH_SHORT_FR[idx],
      monthFull: MONTH_NAMES_FR[idx],
      Revenus: Number(inc.toFixed(2)),
      Dépenses: Number(exp.toFixed(2)),
      "Épargne cumulée": Number(runningCumulative.toFixed(2)),
      net,
      exp,
      inc,
      hasActivity,
      rate: inc > 0 ? Math.round((net / inc) * 100) : null,
    };
  });

  const divisorMonths = Math.max(1, activeMonthsCount);
  const annualExpenses = annualFixed + annualVariable;
  const annualNet = annualIncome - annualExpenses;
  const annualSavingsRate = annualIncome > 0 ? (annualNet / annualIncome) * 100 : 0;
  const totalSavingsInterest = (stats.savings_details ?? []).reduce(
    (acc, s) => acc + s.total_interest,
    0
  );

  const activeMonthItems = annualMonths.filter((m) => m.hasActivity);
  const bestMonth = activeMonthItems.length
    ? activeMonthItems.reduce((best, cur) => (cur.net > best.net ? cur : best))
    : null;
  const heaviestMonth = activeMonthItems.length
    ? activeMonthItems.reduce((heavy, cur) => (cur.exp > heavy.exp ? cur : heavy))
    : null;

  // 50 / 30 / 20 shares (of annualIncome)
  const fixedShare = annualIncome > 0 ? Math.max(0, (annualFixed / annualIncome) * 100) : 0;
  const variableShare = annualIncome > 0 ? Math.max(0, (annualVariable / annualIncome) * 100) : 0;
  const savingsShare = annualIncome > 0 ? (annualNet / annualIncome) * 100 : 0;

  // Top 10 annual categories (Realized vs Annual Budget)
  const topAnnualCategories = stats.categories
    .filter((c) => {
      if (topCatFilter === "fixed") return c.type === "Dépense fixe";
      if (topCatFilter === "variable") return c.type === "Dépense variable";
      return c.type === "Dépense fixe" || c.type === "Dépense variable";
    })
    .map((cat) => {
      let realized = 0;
      let budget = 0;
      annualMonths.forEach(({ key }) => {
        const md = stats.monthly_data[key];
        realized += md?.details?.[cat.name] ?? 0;
        budget += md?.budgets?.[cat.name] ?? cat.monthly_budget;
      });
      return {
        name: cat.name,
        type: cat.type,
        realized,
        budget,
      };
    })
    .filter((item) => item.realized > 0)
    .sort((a, b) => b.realized - a.realized)
    .slice(0, 10);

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
      {/* Period bar + Mode Tabs + Triage alert */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs
            active={viewMode}
            onChange={(id) => setViewMode(id as "monthly" | "annual")}
            items={[
              { id: "monthly", label: "Mensuel" },
              { id: "annual", label: `Annuel (${year})` },
            ]}
          />
          {forecast && forecast.triage_count > 0 && onOpenTriage && (
            <Button variant="outline" size="sm" onClick={onOpenTriage}>
              <ListFilter className="h-3.5 w-3.5 text-amber-600" />
              <span>{forecast.triage_count} opération(s) à trier</span>
            </Button>
          )}
        </div>

        {viewMode === "monthly" ? (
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
        ) : (
          <Badge variant="neutral">
            Exercice {year} • {activeMonthsCount} mois actifs
          </Badge>
        )}
      </div>

      {viewMode === "monthly" ? (
        <>
          {/* Monthly KPI Cards */}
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

          {/* Prévisionnel fin de mois + Top dépenses du mois */}
          <div className="grid gap-6 lg:grid-cols-2">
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
        </>
      ) : (
        <>
          {/* Annual KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardContent className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">Revenus cumulés ({year})</p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                    {formatCurrency(annualIncome)}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">
                    Moy. {formatCurrency(annualIncome / divisorMonths)} / mois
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
                  <p className="text-xs font-medium text-slate-500">Dépenses cumulées ({year})</p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">
                    {formatCurrency(annualExpenses)}
                  </p>
                  <p className="mt-1 text-xs text-slate-400 tabular-nums">
                    Moy. {formatCurrency(annualExpenses / divisorMonths)} / mois
                  </p>
                </div>
                <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
                  <Wallet className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex items-start justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500">Épargne nette cumulée</p>
                  <p
                    className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
                      annualNet >= 0 ? "text-slate-900" : "text-rose-600"
                    }`}
                  >
                    {formatCurrency(annualNet, true)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Taux d&apos;épargne :{" "}
                    <span className="font-medium text-slate-700 tabular-nums">
                      {formatPercent(annualSavingsRate)}
                    </span>
                  </p>
                </div>
                <div
                  className={`rounded-lg p-2 ${
                    annualNet >= 0
                      ? "bg-emerald-50 text-emerald-600"
                      : "bg-rose-50 text-rose-600"
                  }`}
                >
                  <PiggyBank className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex items-start justify-between">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">Intérêts livrets & Records</p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-700 tabular-nums">
                    +{formatCurrency(totalSavingsInterest)}
                  </p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {bestMonth
                      ? `Top : ${bestMonth.month} (${formatCurrency(bestMonth.net, true)})`
                      : "Aucune donnée"}
                    {heaviestMonth ? ` • Pic : ${heaviestMonth.month}` : ""}
                  </p>
                </div>
                <div className="shrink-0 rounded-lg bg-amber-50 p-2 text-amber-600">
                  <Sparkles className="h-4 w-4" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Main 12-month charts: Flux + Épargne cumulée & Patrimoine */}
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Flux &amp; Épargne cumulée ({year})</CardTitle>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Revenus
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" /> Dépenses
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="h-0.5 w-3 bg-amber-500" /> Cumul épargné
                  </span>
                </div>
              </CardHeader>
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={annualMonths} barGap={4}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 12, fill: "#64748b" }}
                      axisLine={false}
                      tickLine={false}
                    />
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
                    <Bar dataKey="Revenus" fill="#10b981" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Dépenses" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Line
                      type="monotone"
                      dataKey="Épargne cumulée"
                      stroke="#f59e0b"
                      strokeWidth={2.5}
                      dot={{ r: 3, fill: "#f59e0b" }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>

            <Card>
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
              <CardContent className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={historyChartData}>
                    <defs>
                      <linearGradient id="nwGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#2563eb" stopOpacity={0.2} />
                        <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 12, fill: "#64748b" }}
                      axisLine={false}
                      tickLine={false}
                    />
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

          {/* 50/30/20 Breakdown + 12-Month Seasonality */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-blue-600" />
                  <span>Répartition 50 / 30 / 20</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="bg-blue-600"
                    style={{ width: `${Math.min(100, fixedShare)}%` }}
                    title={`Fixes : ${formatPercent(fixedShare)}`}
                  />
                  <div
                    className="bg-amber-500"
                    style={{
                      width: `${Math.min(Math.max(0, 100 - fixedShare), variableShare)}%`,
                    }}
                    title={`Variables : ${formatPercent(variableShare)}`}
                  />
                  {savingsShare > 0 && (
                    <div
                      className="bg-emerald-500"
                      style={{
                        width: `${Math.min(
                          Math.max(0, 100 - fixedShare - variableShare),
                          savingsShare
                        )}%`,
                      }}
                      title={`Épargne : ${formatPercent(savingsShare)}`}
                    />
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" />
                      Dépenses fixes <span className="text-slate-400">(cible 50 %)</span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatPercent(fixedShare)} • {formatCurrency(annualFixed)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
                      Variables <span className="text-slate-400">(cible 30 %)</span>
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatPercent(variableShare)} • {formatCurrency(annualVariable)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="flex items-center gap-2 text-slate-600">
                      <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
                      Épargne nette <span className="text-slate-400">(cible 20 %)</span>
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        annualNet >= 0 ? "text-emerald-700" : "text-rose-600"
                      }`}
                    >
                      {formatPercent(savingsShare)} • {formatCurrency(annualNet, true)}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Saisonnalité ({year})</CardTitle>
                <span className="text-xs text-slate-400">Cliquer sur un mois pour l&apos;ouvrir</span>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                  {annualMonths.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => {
                        setSelectedMonth(m.key);
                        setViewMode("monthly");
                      }}
                      className={`rounded-xl border p-2.5 text-left transition-all hover:shadow-xs ${
                        !m.hasActivity
                          ? "border-slate-200 bg-slate-50/60 text-slate-400"
                          : m.net >= 0
                          ? "border-emerald-200 bg-emerald-50/50 text-emerald-900 hover:bg-emerald-50"
                          : "border-rose-200 bg-rose-50/50 text-rose-900 hover:bg-rose-50"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span>{m.month}</span>
                        {m.rate !== null && (
                          <span className="tabular-nums opacity-75">{m.rate} %</span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs font-semibold tabular-nums">
                        {m.hasActivity ? formatCurrency(m.net, true) : "—"}
                      </p>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Top 10 Annual Categories vs Budget */}
          <Card>
            <CardHeader>
              <CardTitle>Top 10 postes de dépenses ({year})</CardTitle>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "Toutes" },
                    { id: "fixed", label: "Fixes" },
                    { id: "variable", label: "Variables" },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTopCatFilter(f.id)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                      topCatFilter === f.id
                        ? "bg-slate-900 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent>
              {topAnnualCategories.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  Aucune dépense enregistrée pour cette sélection.
                </p>
              ) : (
                <div className="space-y-3.5">
                  {topAnnualCategories.map((cat) => {
                    const shareOfExpenses =
                      annualExpenses > 0 ? Math.round((cat.realized / annualExpenses) * 100) : 0;
                    const hasBudget = cat.budget > 0;
                    const pct = hasBudget
                      ? Math.min(100, Math.round((cat.realized / cat.budget) * 100))
                      : Math.min(100, shareOfExpenses * 2);
                    const overBudget = hasBudget && cat.realized > cat.budget;

                    return (
                      <div key={cat.name} className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-900">{cat.name}</span>
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {shareOfExpenses} % des dépenses
                            </span>
                          </div>
                          <div className="tabular-nums">
                            <span
                              className={`font-semibold ${
                                overBudget ? "text-rose-600" : "text-slate-900"
                              }`}
                            >
                              {formatCurrency(cat.realized)}
                            </span>
                            {hasBudget && (
                              <span className="text-slate-400">
                                {" "}
                                / {formatCurrency(cat.budget)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full transition-all ${
                              !hasBudget
                                ? "bg-blue-600"
                                : overBudget
                                ? "bg-rose-500"
                                : "bg-emerald-500"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
