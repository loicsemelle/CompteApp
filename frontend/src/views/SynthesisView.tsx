import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { CategoryType, StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import { MONTH_SHORT_FR, formatCurrency, sortCategoriesAlpha } from "@/lib/format";
import { Card } from "@/components/ui/Card";
import { Tabs } from "@/components/ui/Tabs";

const MAIN_SECTIONS: { type: CategoryType; label: string }[] = [
  { type: "Revenu", label: "Revenus" },
  { type: "Dépense fixe", label: "Dépenses Fixes" },
  { type: "Dépense variable", label: "Dépenses Variables" },
];

const wholeEurFormatter = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 0,
});

function formatWholeEur(value: number, showPlus = false): string {
  const rounded = Math.round(value);
  const formatted = `${wholeEurFormatter.format(rounded)} €`;
  return showPlus && rounded > 0 ? `+${formatted}` : formatted;
}

function getBudgetStatusClass(val: number, budget: number, type: CategoryType): string {
  if (val === 0 || budget <= 0) return "";
  const v = Number(val.toFixed(2));
  const b = Number(budget.toFixed(2));
  const ok = type === "Revenu" ? v >= b : v <= b;
  return ok
    ? "bg-emerald-50/50 text-emerald-700"
    : "bg-rose-50/60 text-rose-700";
}

export function SynthesisView({ stats, year }: { stats?: StatsResponse; year: number }) {
  const queryClient = useQueryClient();
  const [mode, setMode] = React.useState<"realized" | "budget">("realized");

  const budgetMutation = useMutation({
    mutationFn: (payload: { category_name: string; month: string; budget: number }) =>
      api.saveMonthlyBudget(payload),
    onSuccess: () => {
      toast.success("Budget mensuel enregistré");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!stats) return null;

  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

  // Compute monthly totals per section (both displayed value and budget for comparison)
  const sectionMonthly: Record<string, { vals: number[]; budgets: number[] }> = {};
  MAIN_SECTIONS.forEach(({ type }) => {
    const cats = stats.categories.filter((c) => c.type === type);
    const vals = Array(12).fill(0);
    const budgets = Array(12).fill(0);
    cats.forEach((cat) => {
      months.forEach((m, i) => {
        const mData = stats.monthly_data[m];
        const realVal = mData?.details?.[cat.name] ?? 0;
        const budgetVal = mData?.budgets?.[cat.name] ?? cat.monthly_budget;
        vals[i] += mode === "realized" ? realVal : budgetVal;
        budgets[i] += budgetVal;
      });
    });
    sectionMonthly[type] = { vals, budgets };
  });

  const incomeMonthly = sectionMonthly["Revenu"].vals;
  const incomeBudgets = sectionMonthly["Revenu"].budgets;
  const expenseMonthly = months.map(
    (_, i) => sectionMonthly["Dépense fixe"].vals[i] + sectionMonthly["Dépense variable"].vals[i]
  );
  const expenseBudgets = months.map(
    (_, i) =>
      sectionMonthly["Dépense fixe"].budgets[i] + sectionMonthly["Dépense variable"].budgets[i]
  );

  const incomeYearTotal = incomeMonthly.reduce((a, b) => a + b, 0);
  const expenseYearTotal = expenseMonthly.reduce((a, b) => a + b, 0);
  const netYearTotal = incomeYearTotal - expenseYearTotal;
  const overallRate =
    incomeYearTotal > 0 ? Math.round(((incomeYearTotal - expenseYearTotal) / incomeYearTotal) * 100) : 0;

  const transferCats = stats.categories.filter((c) => c.type === "Transfert");
  const transferMonthly = months.map((m) => {
    const mData = stats.monthly_data[m];
    return transferCats.reduce((acc, cat) => {
      const val =
        mode === "realized"
          ? mData?.details?.[cat.name] ?? 0
          : mData?.budgets?.[cat.name] ?? cat.monthly_budget;
      return acc + val;
    }, 0);
  });
  const transferYearTotal = transferMonthly.reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          active={mode}
          onChange={(id) => setMode(id as "realized" | "budget")}
          items={[
            { id: "realized", label: "Réalisé" },
            { id: "budget", label: "Budget (cliquer pour éditer)" },
          ]}
        />
        <span className="text-xs text-slate-500">Exercice {year}</span>
      </div>

      <Card className="overflow-hidden">
        <div>
          <table className="w-full table-fixed border-collapse text-left text-[11px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <tr>
                <th className="w-[15%] border-r border-slate-200 bg-slate-50 px-2.5 py-2.5 font-semibold">
                  Catégorie
                </th>
                {MONTH_SHORT_FR.map((m) => (
                  <th key={m} className="w-[6.3%] px-1 py-2.5 text-right font-medium">
                    {m}
                  </th>
                ))}
                <th className="w-[9.4%] border-l border-slate-200 bg-slate-50 px-2 py-2.5 text-right font-semibold">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {MAIN_SECTIONS.map(({ type, label }) => {
                const cats = sortCategoriesAlpha(stats.categories.filter((c) => c.type === type));
                const { vals: secVals, budgets: secBudgets } = sectionMonthly[type];
                const secTotal = secVals.reduce((a, b) => a + b, 0);

                return (
                  <React.Fragment key={type}>
                    <tr className="bg-slate-100/80">
                      <td
                        colSpan={14}
                        className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600"
                      >
                        {label}
                      </td>
                    </tr>
                    {cats.map((cat) => {
                      let rowSum = 0;
                      return (
                        <tr key={cat.name} className="hover:bg-slate-50/70">
                          <td
                            title={cat.name}
                            className="truncate border-r border-slate-100 bg-white px-2.5 py-1.5 font-medium text-slate-900"
                          >
                            {cat.name}
                          </td>
                          {months.map((m) => {
                            const mData = stats.monthly_data[m];
                            const budgetVal = mData?.budgets?.[cat.name] ?? cat.monthly_budget;
                            const val =
                              mode === "realized"
                                ? mData?.details?.[cat.name] ?? 0
                                : budgetVal;
                            rowSum += val;
                            const statusCls =
                              mode === "realized"
                                ? getBudgetStatusClass(val, budgetVal, type)
                                : "";
                            return (
                              <td
                                key={m}
                                title={val === 0 ? undefined : formatCurrency(val)}
                                onClick={() => {
                                  if (mode !== "budget") return;
                                  const nextStr = window.prompt(
                                    `Budget pour ${cat.name} (${m}) :`,
                                    String(val)
                                  );
                                  if (nextStr === null) return;
                                  const nextVal = Number(nextStr);
                                  if (!Number.isNaN(nextVal)) {
                                    budgetMutation.mutate({
                                      category_name: cat.name,
                                      month: m,
                                      budget: nextVal,
                                    });
                                  }
                                }}
                                className={`whitespace-nowrap px-1 py-1.5 text-right tabular-nums ${statusCls} ${
                                  mode === "budget"
                                    ? "cursor-pointer hover:bg-blue-50 hover:text-blue-700"
                                    : ""
                                } ${val === 0 ? "text-slate-300" : statusCls ? "" : "text-slate-700"}`}
                              >
                                {val === 0 ? "—" : formatWholeEur(val)}
                              </td>
                            );
                          })}
                          <td
                            title={formatCurrency(rowSum)}
                            className="whitespace-nowrap border-l border-slate-100 bg-white px-2 py-1.5 text-right font-semibold text-slate-900 tabular-nums"
                          >
                            {formatWholeEur(rowSum)}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Group subtotal */}
                    <tr className="bg-slate-50/90 font-semibold">
                      <td className="truncate border-r border-slate-200 bg-slate-50 px-2.5 py-1.5 text-slate-800">
                        Total {label}
                      </td>
                      {secVals.map((v, i) => {
                        const statusCls =
                          mode === "realized" && v > 0
                            ? getBudgetStatusClass(v, secBudgets[i], type)
                            : "";
                        return (
                          <td
                            key={i}
                            title={v === 0 ? undefined : formatCurrency(v)}
                            className={`whitespace-nowrap px-1 py-1.5 text-right tabular-nums ${statusCls} ${
                              v === 0 ? "text-slate-300" : statusCls ? "" : "text-slate-800"
                            }`}
                          >
                            {v === 0 ? "—" : formatWholeEur(v)}
                          </td>
                        );
                      })}
                      <td
                        title={formatCurrency(secTotal)}
                        className="whitespace-nowrap border-l border-slate-200 bg-slate-50 px-2 py-1.5 text-right text-slate-900 tabular-nums"
                      >
                        {formatWholeEur(secTotal)}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}

              {/* Synthèse Mensuelle */}
              <tr className="bg-slate-200/70">
                <td
                  colSpan={14}
                  className="px-2.5 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-700"
                >
                  Synthèse Mensuelle
                </td>
              </tr>

              {/* Revenus */}
              <tr className="bg-white font-medium">
                <td className="truncate border-r border-slate-200 bg-white px-2.5 py-2 text-slate-800">
                  Revenus
                </td>
                {incomeMonthly.map((v, i) => {
                  const statusCls =
                    mode === "realized" && v > 0
                      ? getBudgetStatusClass(v, incomeBudgets[i], "Revenu")
                      : "";
                  return (
                    <td
                      key={i}
                      title={formatCurrency(v)}
                      className={`whitespace-nowrap px-1 py-2 text-right tabular-nums ${statusCls}`}
                    >
                      {formatWholeEur(v)}
                    </td>
                  );
                })}
                <td
                  title={formatCurrency(incomeYearTotal)}
                  className="whitespace-nowrap border-l border-slate-200 bg-white px-2 py-2 text-right font-semibold text-slate-900 tabular-nums"
                >
                  {formatWholeEur(incomeYearTotal)}
                </td>
              </tr>

              {/* Dépenses */}
              <tr className="bg-white font-medium">
                <td className="truncate border-r border-slate-200 bg-white px-2.5 py-2 text-slate-800">
                  Dépenses (Fixes + Var.)
                </td>
                {expenseMonthly.map((v, i) => {
                  const statusCls =
                    mode === "realized" && v > 0
                      ? getBudgetStatusClass(v, expenseBudgets[i], "Dépense variable")
                      : "";
                  return (
                    <td
                      key={i}
                      title={formatCurrency(v)}
                      className={`whitespace-nowrap px-1 py-2 text-right tabular-nums ${statusCls}`}
                    >
                      {formatWholeEur(v)}
                    </td>
                  );
                })}
                <td
                  title={formatCurrency(expenseYearTotal)}
                  className="whitespace-nowrap border-l border-slate-200 bg-white px-2 py-2 text-right font-semibold text-slate-900 tabular-nums"
                >
                  {formatWholeEur(expenseYearTotal)}
                </td>
              </tr>

              {/* Reste à vivre (Solde) */}
              <tr className="font-semibold">
                <td className="truncate border-r border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-900">
                  Reste à vivre (Solde)
                </td>
                {months.map((_, i) => {
                  const net = incomeMonthly[i] - expenseMonthly[i];
                  return (
                    <td
                      key={i}
                      title={formatCurrency(net, true)}
                      className={`whitespace-nowrap px-1 py-2 text-right tabular-nums ${
                        net >= 0
                          ? "bg-emerald-50/70 text-emerald-700"
                          : "bg-rose-50/70 text-rose-700"
                      }`}
                    >
                      {formatWholeEur(net, true)}
                    </td>
                  );
                })}
                <td
                  title={formatCurrency(netYearTotal, true)}
                  className={`whitespace-nowrap border-l border-slate-200 px-2 py-2 text-right tabular-nums ${
                    netYearTotal >= 0
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-rose-50 text-rose-700"
                  }`}
                >
                  {formatWholeEur(netYearTotal, true)}
                </td>
              </tr>

              {/* Taux d'Épargne */}
              <tr className="bg-slate-50/70 font-semibold">
                <td className="truncate border-r border-slate-200 bg-slate-50 px-2.5 py-2 text-slate-900">
                  Taux d&apos;Épargne
                </td>
                {months.map((_, i) => {
                  const inc = incomeMonthly[i];
                  const exp = expenseMonthly[i];
                  const rate = inc > 0 ? Math.round(((inc - exp) / inc) * 100) : null;
                  return (
                    <td
                      key={i}
                      className={`whitespace-nowrap px-1 py-2 text-right tabular-nums ${
                        rate === null
                          ? "text-slate-300"
                          : rate > 0
                          ? "text-emerald-700"
                          : rate < 0
                          ? "text-rose-700"
                          : "text-slate-500"
                      }`}
                    >
                      {rate === null ? "—" : `${rate} %`}
                    </td>
                  );
                })}
                <td className="whitespace-nowrap border-l border-slate-200 bg-slate-50 px-2 py-2 text-right text-slate-900 tabular-nums">
                  {overallRate} %
                </td>
              </tr>

              {/* dont Virements internes */}
              <tr className="bg-white text-slate-500">
                <td className="truncate border-r border-slate-100 bg-white px-2.5 py-1.5 text-slate-500">
                  dont Virements internes
                </td>
                {transferMonthly.map((v, i) => (
                  <td
                    key={i}
                    title={v === 0 ? undefined : formatCurrency(v)}
                    className="whitespace-nowrap px-1 py-1.5 text-right tabular-nums"
                  >
                    {v === 0 ? "—" : formatWholeEur(v)}
                  </td>
                ))}
                <td
                  title={formatCurrency(transferYearTotal)}
                  className="whitespace-nowrap border-l border-slate-100 bg-white px-2 py-1.5 text-right font-medium text-slate-600 tabular-nums"
                >
                  {formatWholeEur(transferYearTotal)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
