import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import { formatCurrency, formatPercent, shortAccountName } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";

export function EpargneView({ stats, year }: { stats?: StatsResponse; year: number }) {
  const queryClient = useQueryClient();
  const [selectedLivretId, setSelectedLivretId] = React.useState<string>("");

  const [ratesDraft, setRatesDraft] = React.useState<Record<string, string>>({});
  React.useEffect(() => {
    if (!stats?.savings_rates) return;
    const next: Record<string, string> = {};
    Object.entries(stats.savings_rates).forEach(([k, v]) => {
      next[k] = String(v);
    });
    setRatesDraft(next);
  }, [stats?.savings_rates]);

  const livrets = stats?.savings_details ?? [];
  React.useEffect(() => {
    if (livrets.length > 0 && !livrets.some((l) => l.account_id === selectedLivretId)) {
      setSelectedLivretId(livrets[0].account_id);
    }
  }, [livrets, selectedLivretId]);

  const saveRateMutation = useMutation({
    mutationFn: async () => {
      await Promise.all(
        Object.entries(ratesDraft).map(([accType, val]) =>
          api.saveSavingsRate(accType, Number(val) || 0)
        )
      );
    },
    onSuccess: () => {
      toast.success("Taux de référence enregistrés");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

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

  return (
    <div className="space-y-6">
      {/* Taux de référence */}
      <Card>
        <CardHeader>
          <CardTitle>Taux de référence des livrets</CardTitle>
          <Button
            size="sm"
            variant="outline"
            onClick={() => saveRateMutation.mutate()}
            disabled={saveRateMutation.isPending}
          >
            Enregistrer les taux
          </Button>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {["Livret A", "LDD", "LEP"].map((type) => (
            <div key={type}>
              <label className="mb-1 block text-xs font-medium text-slate-600">{type} (%)</label>
              <Input
                type="number"
                step="0.05"
                value={ratesDraft[type] ?? "3"}
                onChange={(e) => setRatesDraft((prev) => ({ ...prev, [type]: e.target.value }))}
                className="tabular-nums"
              />
            </div>
          ))}
        </CardContent>
      </Card>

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
                    <tr key={m.month} className="hover:bg-slate-50/60">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{m.month_name}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">
                        {formatCurrency(m.balance)}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        <input
                          type="number"
                          step="0.1"
                          defaultValue={m.rate}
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
