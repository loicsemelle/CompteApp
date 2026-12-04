import * as React from "react";
import { Check, Link2, Pencil, Plus, Trash2, Wand2, X } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Account, Loan, LoanPaymentLink, StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import { formatCurrency, formatDate, formatPercent, shortAccountName } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select } from "@/components/ui/Input";

interface AmortRow {
  monthIndex: number;
  date: string;
  payment: number;
  principal: number;
  interest: number;
  insurance: number;
  remaining: number;
}

interface LoanListItem {
  key: string;
  name: string;
  loan: Loan | null;
  account: Account | null;
  status: "synced" | "manual" | "unconfigured";
}

function computeSchedule(loan: Loan): AmortRow[] {
  const rows: AmortRow[] = [];
  let remaining = loan.amount;
  const monthlyRate = loan.rate / 100 / 12;
  const start = new Date(loan.start_date);

  for (let i = 1; i <= loan.duration_months; i++) {
    const interest = remaining * monthlyRate;
    const principal = Math.min(remaining, Math.max(0, loan.monthly_payment - interest));
    remaining = Math.max(0, remaining - principal);
    const d = new Date(start.getFullYear(), start.getMonth() + i, start.getDate());
    rows.push({
      monthIndex: i,
      date: d.toISOString().slice(0, 10),
      payment: principal + interest + (loan.insurance || 0),
      principal,
      interest,
      insurance: loan.insurance || 0,
      remaining,
    });
  }
  return rows;
}

export function CreditsView({ stats }: { stats?: StatsResponse }) {
  const queryClient = useQueryClient();
  const loans = stats?.loans ?? [];
  const loanAccounts = React.useMemo(
    () =>
      (stats?.accounts ?? []).filter(
        (a) => a.type === "pret" && a.include_in_budget_and_list !== 0
      ),
    [stats?.accounts]
  );

  const items: LoanListItem[] = React.useMemo(() => {
    const list: LoanListItem[] = [];

    loans.forEach((loan) => {
      const matched = loan.account_id
        ? loanAccounts.find((a) => a.id === loan.account_id) ?? null
        : null;
      list.push({
        key: `loan_${loan.id}`,
        name: loan.name,
        loan,
        account: matched,
        status: matched ? "synced" : "manual",
      });
    });

    loanAccounts.forEach((acc) => {
      const alreadyLinked = loans.some((l) => l.account_id === acc.id);
      if (!alreadyLinked) {
        list.push({
          key: `acc_${acc.id}`,
          name: acc.label,
          loan: null,
          account: acc,
          status: "unconfigured",
        });
      }
    });

    return list;
  }, [loans, loanAccounts]);

  const [selectedKey, setSelectedKey] = React.useState<string>("");
  const [dialogState, setDialogState] = React.useState<{
    open: boolean;
    loan: Loan | null;
    prefillAccount: Account | null;
  }>({ open: false, loan: null, prefillAccount: null });
  const [linkingRow, setLinkingRow] = React.useState<AmortRow | null>(null);

  React.useEffect(() => {
    if (items.length > 0 && !items.some((i) => i.key === selectedKey)) {
      setSelectedKey(items[0].key);
    }
  }, [items, selectedKey]);

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteLoan(id),
    onSuccess: () => {
      toast.success("Crédit supprimé");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const selectedItem = items.find((i) => i.key === selectedKey) ?? null;
  const selectedLoan = selectedItem?.loan ?? null;
  const syncedAccount = selectedItem?.account ?? null;

  const { data: paymentLinks = [] } = useQuery({
    queryKey: ["loan-payments", selectedLoan?.id],
    queryFn: () => api.getLoanPayments(selectedLoan!.id),
    enabled: Boolean(selectedLoan),
  });

  const paymentLinksMap = React.useMemo(() => {
    const map = new Map<number, LoanPaymentLink>();
    paymentLinks.forEach((p) => map.set(p.month_index, p));
    return map;
  }, [paymentLinks]);

  const autoMatchMutation = useMutation({
    mutationFn: (loanId: number) => api.autoMatchLoanPayments(loanId),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["loan-payments", selectedLoan?.id] });
      toast.success(
        res.matched_count > 0
          ? `${res.matched_count} échéance(s) associée(s)`
          : "Aucune nouvelle échéance à associer"
      );
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const unlinkPaymentMutation = useMutation({
    mutationFn: ({ loanId, monthIndex }: { loanId: number; monthIndex: number }) =>
      api.linkLoanPayment(loanId, monthIndex, null),
    onSuccess: () => {
      toast.success("Transaction dissociée");
      queryClient.invalidateQueries({ queryKey: ["loan-payments", selectedLoan?.id] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const schedule = React.useMemo(
    () => (selectedLoan ? computeSchedule(selectedLoan) : []),
    [selectedLoan]
  );

  const today = new Date().toISOString().slice(0, 10);
  const paidRows = schedule.filter((r) => r.date <= today);
  const lastPaid = paidRows[paidRows.length - 1];
  const theoreticalRemaining = lastPaid ? lastPaid.remaining : selectedLoan?.amount ?? 0;

  // Use the real synced bank balance whenever a synced account is linked
  const remainingCapital = syncedAccount
    ? Math.abs(syncedAccount.balance)
    : theoreticalRemaining;

  const progressPct =
    selectedLoan && selectedLoan.amount > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(((selectedLoan.amount - remainingCapital) / selectedLoan.amount) * 100)
          )
        )
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Suivi des emprunts synchronisés et manuels, capital restant dû et tableau d&apos;amortissement.
        </p>
        <Button
          size="sm"
          onClick={() => setDialogState({ open: true, loan: null, prefillAccount: null })}
        >
          <Plus className="h-3.5 w-3.5" /> Nouveau crédit
        </Button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Crédits ({items.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {items.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-400">
                Aucun crédit détecté ou configuré.
              </p>
            ) : (
              items.map((item) => {
                const active = item.key === selectedKey;
                const displayBalance = item.account
                  ? Math.abs(item.account.balance)
                  : item.loan?.amount ?? 0;

                return (
                  <div
                    key={item.key}
                    onClick={() => setSelectedKey(item.key)}
                    className={`cursor-pointer rounded-xl border p-3.5 transition-colors ${
                      active
                        ? "border-blue-600 bg-blue-50/50"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {shortAccountName(item.name)}
                      </p>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.status === "synced" && <Badge variant="success">Synchro</Badge>}
                        {item.status === "manual" && <Badge variant="info">Manuel</Badge>}
                        {item.status === "unconfigured" && (
                          <Badge variant="warning">À configurer</Badge>
                        )}
                        {item.loan && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (window.confirm(`Supprimer le crédit "${item.name}" ?`)) {
                                deleteMutation.mutate(item.loan!.id);
                              }
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                      <span>
                        {item.loan
                          ? `${formatPercent(item.loan.rate)} • ${item.loan.duration_months} mois`
                          : "Compte prêt synchronisé"}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {formatCurrency(displayBalance)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          {selectedLoan ? (
            <>
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <span>{selectedLoan.name}</span>
                      {syncedAccount ? (
                        <Badge variant="success">
                          <Link2 className="mr-1 h-3 w-3" /> Synchronisé
                        </Badge>
                      ) : (
                        <Badge variant="info">Manuel</Badge>
                      )}
                    </CardTitle>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Début : {formatDate(selectedLoan.start_date)} • Montant initial :{" "}
                      <span className="tabular-nums">{formatCurrency(selectedLoan.amount)}</span>
                      {syncedAccount?.last_sync && (
                        <> • Dernière sync : {formatDate(syncedAccount.last_sync.slice(0, 10))}</>
                      )}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setDialogState({
                        open: true,
                        loan: selectedLoan,
                        prefillAccount: syncedAccount,
                      })
                    }
                  >
                    <Pencil className="h-3.5 w-3.5" /> Modifier
                  </Button>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <p className="text-xs text-slate-500">
                        {syncedAccount
                          ? "Capital restant dû (solde banque)"
                          : "Capital restant dû (théorique)"}
                      </p>
                      <p className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(remainingCapital)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Mensualité totale</p>
                      <p className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">
                        {formatCurrency(
                          selectedLoan.monthly_payment + (selectedLoan.insurance || 0)
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Remboursé</p>
                      <p className="mt-1 text-xl font-semibold text-blue-600 tabular-nums">
                        {progressPct} %
                      </p>
                    </div>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </CardContent>
              </Card>

              <Card className="overflow-hidden">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <CardTitle>Tableau d&apos;amortissement</CardTitle>
                    {paymentLinks.length > 0 && (
                      <Badge variant="success">{paymentLinks.length} liée(s)</Badge>
                    )}
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={autoMatchMutation.isPending}
                    onClick={() => autoMatchMutation.mutate(selectedLoan.id)}
                  >
                    <Wand2 className="h-3.5 w-3.5" /> Associer auto
                  </Button>
                </CardHeader>
                <div className="max-h-96 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 border-b border-slate-100 bg-slate-50 text-slate-500">
                      <tr>
                        <th className="px-4 py-2.5">#</th>
                        <th className="px-4 py-2.5">Échéance</th>
                        <th className="px-4 py-2.5 text-right">Capital</th>
                        <th className="px-4 py-2.5 text-right">Intérêts</th>
                        <th className="px-4 py-2.5 text-right">Mensualité</th>
                        <th className="px-4 py-2.5 text-right">Restant dû</th>
                        <th className="px-4 py-2.5">Transaction</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {schedule.map((row) => {
                        const link = paymentLinksMap.get(row.monthIndex);
                        return (
                          <tr key={row.monthIndex} className="hover:bg-slate-50/60">
                            <td className="px-4 py-2 text-slate-500 tabular-nums">
                              {row.monthIndex}
                            </td>
                            <td className="px-4 py-2 tabular-nums">{formatDate(row.date)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">
                              {formatCurrency(row.principal)}
                            </td>
                            <td className="px-4 py-2 text-right text-slate-500 tabular-nums">
                              {formatCurrency(row.interest)}
                            </td>
                            <td className="px-4 py-2 text-right font-medium tabular-nums">
                              {formatCurrency(row.payment)}
                            </td>
                            <td className="px-4 py-2 text-right font-semibold tabular-nums">
                              {formatCurrency(row.remaining)}
                            </td>
                            <td className="px-4 py-2">
                              {link ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setLinkingRow(row)}
                                    title={`${link.label} (${formatDate(link.date)} • ${formatCurrency(link.amount)})`}
                                    className="inline-flex max-w-[180px] items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                                  >
                                    <Check className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{link.label}</span>
                                  </button>
                                  <button
                                    type="button"
                                    title="Dissocier"
                                    disabled={unlinkPaymentMutation.isPending}
                                    onClick={() =>
                                      unlinkPaymentMutation.mutate({
                                        loanId: selectedLoan.id,
                                        monthIndex: row.monthIndex,
                                      })
                                    }
                                    className="rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setLinkingRow(row)}
                                  className="text-xs font-medium text-blue-600 hover:underline"
                                >
                                  Lier
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          ) : selectedItem?.account ? (
            <Card>
              <CardHeader>
                <CardTitle>{selectedItem.account.label}</CardTitle>
                <Badge variant="warning">Non configuré</Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-slate-600">
                  Ce compte de crédit est bien synchronisé avec votre banque (solde restant dû :{" "}
                  <strong className="tabular-nums">
                    {formatCurrency(Math.abs(selectedItem.account.balance))}
                  </strong>
                  ), mais ses paramètres d&apos;échéancier (taux, durée, mensualité) n&apos;ont pas encore été renseignés.
                </p>
                <Button
                  size="sm"
                  onClick={() =>
                    setDialogState({
                      open: true,
                      loan: null,
                      prefillAccount: selectedItem.account,
                    })
                  }
                >
                  Configurer ce crédit
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-slate-400">
                Sélectionnez ou ajoutez un crédit pour consulter son échéancier.
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <LoanDialog
        open={dialogState.open}
        loan={dialogState.loan}
        prefillAccount={dialogState.prefillAccount}
        loanAccounts={loanAccounts}
        onClose={() => setDialogState({ open: false, loan: null, prefillAccount: null })}
      />

      {selectedLoan && linkingRow && (
        <LinkLoanPaymentDialog
          open={Boolean(linkingRow)}
          loan={selectedLoan}
          row={linkingRow}
          currentLink={paymentLinksMap.get(linkingRow.monthIndex) ?? null}
          onClose={() => setLinkingRow(null)}
        />
      )}
    </div>
  );
}

function LoanDialog({
  open,
  loan,
  prefillAccount,
  loanAccounts,
  onClose,
}: {
  open: boolean;
  loan: Loan | null;
  prefillAccount: Account | null;
  loanAccounts: Account[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [rate, setRate] = React.useState("");
  const [duration, setDuration] = React.useState("");
  const [startDate, setStartDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [monthly, setMonthly] = React.useState("");
  const [insurance, setInsurance] = React.useState("0");
  const [accountId, setAccountId] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    if (loan) {
      setName(loan.name);
      setAmount(String(loan.amount));
      setRate(String(loan.rate));
      setDuration(String(loan.duration_months));
      setStartDate(loan.start_date);
      setMonthly(String(loan.monthly_payment));
      setInsurance(String(loan.insurance || 0));
      setAccountId(loan.account_id || "");
    } else if (prefillAccount) {
      setName(prefillAccount.label);
      setAmount(String(Math.abs(prefillAccount.balance)));
      setRate("");
      setDuration("");
      setStartDate(new Date().toISOString().slice(0, 10));
      setMonthly("");
      setInsurance("0");
      setAccountId(prefillAccount.id);
    } else {
      setName("");
      setAmount("");
      setRate("");
      setDuration("");
      setStartDate(new Date().toISOString().slice(0, 10));
      setMonthly("");
      setInsurance("0");
      setAccountId("");
    }
  }, [open, loan, prefillAccount]);

  const mutation = useMutation({
    mutationFn: () =>
      api.saveLoan({
        id: loan?.id ?? null,
        name,
        amount: Number(amount),
        rate: Number(rate),
        duration_months: Number(duration),
        start_date: startDate,
        monthly_payment: Number(monthly),
        insurance: Number(insurance) || 0,
        account_id: accountId || null,
      }),
    onSuccess: () => {
      toast.success("Crédit enregistré");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={loan ? `Modifier « ${loan.name} »` : "Configurer un crédit"}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Nom du prêt</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Montant initial (€)
            </label>
            <Input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Taux (%)</label>
            <Input
              type="number"
              step="0.01"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Durée (mois)</label>
            <Input
              type="number"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Date de début</label>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Mensualité (€)</label>
            <Input
              type="number"
              step="0.01"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Assurance (€/mois)
            </label>
            <Input
              type="number"
              step="0.01"
              value={insurance}
              onChange={(e) => setInsurance(e.target.value)}
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Compte bancaire synchronisé lié
          </label>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Aucun (Prêt manuel)</option>
            {loanAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({formatCurrency(Math.abs(a.balance))})
              </option>
            ))}
          </Select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function LinkLoanPaymentDialog({
  open,
  loan,
  row,
  currentLink,
  onClose,
}: {
  open: boolean;
  loan: Loan;
  row: AmortRow;
  currentLink: LoanPaymentLink | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    setSearch("");
  }, [row.monthIndex, loan.id]);

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ["loan-payment-candidates", loan.id, row.monthIndex, row.date, search],
    queryFn: () =>
      api.getLoanPaymentCandidates(loan.id, row.monthIndex, row.date, search || undefined),
    enabled: open,
  });

  const linkMutation = useMutation({
    mutationFn: (transactionId: string | null) =>
      api.linkLoanPayment(loan.id, row.monthIndex, transactionId),
    onSuccess: (_res, transactionId) => {
      toast.success(transactionId ? "Échéance associée" : "Échéance dissociée");
      queryClient.invalidateQueries({ queryKey: ["loan-payments", loan.id] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Échéance #${row.monthIndex} • ${formatDate(row.date)}`}
    >
      <div className="space-y-4">
        <p className="text-xs text-slate-500">
          Mensualité prévue :{" "}
          <strong className="text-slate-800 tabular-nums">{formatCurrency(row.payment)}</strong>
        </p>

        {currentLink && (
          <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs">
            <p className="font-semibold text-emerald-800">Transaction actuellement associée :</p>
            <p className="break-words font-medium leading-snug text-slate-900">
              {currentLink.label}
            </p>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-600">
                {formatDate(currentLink.date)} • {shortAccountName(currentLink.account_label)}
              </span>
              <div className="flex items-center gap-2">
                <span className="whitespace-nowrap font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(currentLink.amount)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={linkMutation.isPending}
                  onClick={() => linkMutation.mutate(null)}
                >
                  Dissocier
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <Input
            placeholder="Rechercher une transaction…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 text-xs"
          />
          {isLoading ? (
            <p className="text-xs text-slate-400">Recherche des transactions…</p>
          ) : candidates.length === 0 ? (
            <p className="text-xs text-slate-400">Aucune transaction correspondante trouvée.</p>
          ) : (
            <div className="max-h-64 divide-y divide-slate-200/70 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {candidates.map((c) => (
                <div key={c.id} className="px-3 py-2 text-xs">
                  <p className="break-words font-medium leading-snug text-slate-900">{c.label}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="min-w-0 text-[11px] text-slate-500">
                      {formatDate(c.date)} • {shortAccountName(c.account_label)}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="whitespace-nowrap font-semibold text-slate-800 tabular-nums">
                        {formatCurrency(c.amount)}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={linkMutation.isPending}
                        onClick={() => linkMutation.mutate(c.id)}
                      >
                        Associer
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
