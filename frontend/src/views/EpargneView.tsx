import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import { formatCurrency, formatPercent, shortAccountName } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";

export function EpargneView({ stats, year }: { stats?: StatsResponse; year: number }) {
  const queryClient = useQueryClient();
  const [selectedLivretId, setSelectedLivretId] = React.useState<string>("");
  const [monthRates, setMonthRates] = React.useState<Record<number, string>>({});

  const livrets = stats?.savings_details ?? [];
  React.useEffect(() => {
    if (livrets.length > 0 && !livrets.some((l) => l.account_id === selectedLivretId)) {
      setSelectedLivretId(livrets[0].account_id);
    }
  }, [livrets, selectedLivretId]);

  const saveMonthlyRateMutation = useMutation({
    mutationFn: (payload: { account_id: string; month: number; rate: number }) =>
      api.saveMonthlySavingsRate({ ...payload, year }),
    onSuccess: () => {
      toast.success("Taux mensuel mis à jour");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const selectedLivret = livrets.find((l) => l.account_id === selectedLivretId);
  const totalInterestAll = livrets.reduce((acc, l) => acc + l.total_interest, 0);

  React.useEffect(() => {
    if (!selectedLivret) {
      setMonthRates({});
      return;
    }
    const next: Record<number, string> = {};
    selectedLivret.months.forEach((m) => {
      next[m.month] = String(m.rate);
    });
    setMonthRates(next);
  }, [selectedLivret?.account_id, year, selectedLivret?.months]);

  return (
    <div className="space-y-6">
      {/* Liste des livrets */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Livrets suivis ({year})</CardTitle>
            <span className="text-xs font-semibold text-emerald-700 tabular-nums">
              +{formatCurrency(totalInterestAll)}
            </span>
          </CardHeader>
          <CardContent className="space-y-2">
            {livrets.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-400">
                Aucun compte de type « livret » trouvé.
              </p>
            ) : (
              livrets.map((liv) => {
                const active = liv.account_id === selectedLivretId;
                return (
                  <button
                    key={liv.account_id}
                    type="button"
                    onClick={() => setSelectedLivretId(liv.account_id)}
                    className={`flex w-full items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? "border-blue-600 bg-blue-50/50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {shortAccountName(liv.label)}
                      </p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        Taux actuel : {formatPercent(liv.current_rate)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-emerald-700 tabular-nums">
                      +{formatCurrency(liv.total_interest)}
                    </span>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden lg:col-span-2">
          <CardHeader>
            <CardTitle>
              {selectedLivret
                ? `Détail mensuel — ${shortAccountName(selectedLivret.label)}`
                : "Détail mensuel"}
            </CardTitle>
          </CardHeader>
          {selectedLivret ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Mois</th>
                    <th className="px-5 py-3 text-right">Solde fin de mois</th>
                    <th className="px-5 py-3 text-right">Taux (%)</th>
                    <th className="px-5 py-3 text-right">Intérêts estimés</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedLivret.months.map((m) => (
                    <tr
                      key={`${selectedLivret.account_id}-${year}-${m.month}`}
                      className="hover:bg-slate-50/60"
                    >
                      <td className="px-5 py-2.5 font-medium text-slate-900">{m.month_name}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">
                        {formatCurrency(m.balance)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <input
                          type="number"
                          step="0.05"
                          value={monthRates[m.month] ?? String(m.rate)}
                          onChange={(e) =>
                            setMonthRates((prev) => ({ ...prev, [m.month]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.currentTarget.blur();
                            }
                          }}
                          onBlur={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isNaN(val) && val !== m.rate) {
                              saveMonthlyRateMutation.mutate({
                                account_id: selectedLivret.account_id,
                                month: m.month,
                                rate: val,
                              });
                            }
                          }}
                          className="w-20 rounded-md border border-slate-200 px-2 py-1 text-right text-xs tabular-nums focus:border-blue-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-5 py-2.5 text-right font-medium text-emerald-700 tabular-nums">
                        +{formatCurrency(m.interest)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <CardContent className="py-12 text-center text-sm text-slate-400">
              Sélectionnez un livret pour afficher la projection mensuelle.
            </CardContent>
          )}
        </Card>
      </div>
    </div>
  );
}
