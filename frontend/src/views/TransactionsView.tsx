import * as React from "react";
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Plus,
  Search,
  Scissors,
  Tag as TagIcon,
  Trash2,
  Upload,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Account, Category, Tag, Transaction } from "@/types/api";
import { api } from "@/lib/api";
import {
  MONTH_NAMES_FR,
  formatCurrency,
  formatDate,
  shortAccountName,
  sortCategoriesAlpha,
} from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select } from "@/components/ui/Input";
import { Sheet } from "@/components/ui/Sheet";
import { Skeleton } from "@/components/ui/Skeleton";

const PAGE_SIZE = 25;

function extractRulePattern(label: string): string {
  const cleaned = label
    .replace(/\b(CB|CARTE|PAIEMENT|VIR|VIREMENT|PRLV|PRELEVEMENT|FAC|FACTURE)\b/gi, " ")
    .replace(/\d{2}\/\d{2}(\/\d{2,4})?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter((w) => w.length >= 3);
  return (words.slice(0, 2).join(" ") || cleaned || label).toUpperCase().slice(0, 30);
}

export function TransactionsView({
  accounts,
  categories,
  year,
  initialTriage = false,
}: {
  accounts: Account[];
  categories: Category[];
  year: number;
  initialTriage?: boolean;
}) {
  const queryClient = useQueryClient();
  const sortedCategories = React.useMemo(() => sortCategoriesAlpha(categories), [categories]);

  const [search, setSearch] = React.useState("");
  const [monthFilter, setMonthFilter] = React.useState("");
  const [accountFilter, setAccountFilter] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [tagFilter, setTagFilter] = React.useState("");
  const [toTriage, setToTriage] = React.useState(initialTriage);
  const [offset, setOffset] = React.useState(0);

  React.useEffect(() => {
    if (initialTriage) {
      setToTriage(true);
      setOffset(0);
    }
  }, [initialTriage]);

  const [selectedTx, setSelectedTx] = React.useState<Transaction | null>(null);
  const [showCreateModal, setShowCreateModal] = React.useState(false);
  const [showImportModal, setShowImportModal] = React.useState(false);
  const [showTransfersModal, setShowTransfersModal] = React.useState(false);

  const dateRange = React.useMemo(() => {
    if (!monthFilter) return { date_from: undefined, date_to: undefined };
    const [y, m] = monthFilter.split("-").map(Number);
    const lastDay = new Date(y, m, 0).getDate();
    return {
      date_from: `${monthFilter}-01`,
      date_to: `${monthFilter}-${String(lastDay).padStart(2, "0")}`,
    };
  }, [monthFilter]);

  const { data: tags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: api.getTags,
  });

  const { data: forecast } = useQuery({
    queryKey: ["forecast"],
    queryFn: api.getForecast,
  });

  const { data, isLoading } = useQuery({
    queryKey: [
      "transactions",
      {
        search,
        accountFilter,
        categoryFilter,
        typeFilter,
        tagFilter,
        toTriage,
        ...dateRange,
        offset,
      },
    ],
    queryFn: () =>
      api.getTransactions({
        limit: PAGE_SIZE,
        offset,
        search: search || undefined,
        account_id: accountFilter || undefined,
        category: categoryFilter || undefined,
        tr_type: typeFilter || undefined,
        tag_id: tagFilter ? Number(tagFilter) : undefined,
        to_triage: toTriage ? "true" : undefined,
        date_from: dateRange.date_from,
        date_to: dateRange.date_to,
      }),
  });

  const applyRuleMutation = useMutation({
    mutationFn: (payload: { pattern: string; category: string; type: string }) =>
      api.applyRule(payload),
    onSuccess: (res) => {
      toast.success(res.message);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["rules"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        label?: string;
        date?: string;
        amount?: number;
        account_id?: string;
        category?: string;
        note?: string;
        checked?: boolean;
        decalage?: boolean;
      };
      txLabel?: string;
      showToast?: boolean;
    }) => api.updateTransaction(id, payload),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["net-worth"] });

      if (vars.showToast) {
        toast.success("Transaction mise à jour");
      }

      if (vars.payload.category && vars.txLabel) {
        const chosenCat = sortedCategories.find((c) => c.name === vars.payload.category);
        const suggestedPattern = extractRulePattern(vars.txLabel);
        if (chosenCat && suggestedPattern.length >= 3) {
          toast(`Classé dans « ${chosenCat.name} »`, {
            description: `Créer une règle pour « ${suggestedPattern} » ?`,
            action: {
              label: "Créer la règle",
              onClick: () =>
                applyRuleMutation.mutate({
                  pattern: suggestedPattern,
                  category: chosenCat.name,
                  type: chosenCat.type,
                }),
            },
          });
        }
      }
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteTransaction(id),
    onSuccess: () => {
      toast.success("Transaction supprimée");
      setSelectedTx(null);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const transactions = data?.transactions ?? [];
  const total = data?.total ?? 0;

  const openTransactionById = React.useCallback(
    async (id: string) => {
      const local = transactions.find((item) => item.id === id);
      if (local) {
        setSelectedTx(local);
        return;
      }
      try {
        const fetched = await api.getTransaction(id);
        setSelectedTx(fetched);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Impossible d'ouvrir la transaction");
      }
    },
    [transactions]
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-52">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Rechercher un libellé…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              className="pl-9"
            />
          </div>

          <Button
            variant={toTriage ? "primary" : "outline"}
            size="sm"
            onClick={() => {
              setToTriage((v) => !v);
              setOffset(0);
            }}
          >
            <ListFilter className="h-3.5 w-3.5" />
            À trier
            {forecast && forecast.triage_count > 0 && (
              <span
                className={`ml-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  toTriage ? "bg-white/20 text-white" : "bg-amber-100 text-amber-800"
                }`}
              >
                {forecast.triage_count}
              </span>
            )}
          </Button>

          <Select
            value={monthFilter}
            onChange={(e) => {
              setMonthFilter(e.target.value);
              setOffset(0);
            }}
            className="w-36"
          >
            <option value="">Tous les mois</option>
            {MONTH_NAMES_FR.map((mName, idx) => {
              const val = `${year}-${String(idx + 1).padStart(2, "0")}`;
              return (
                <option key={val} value={val}>
                  {mName} {year}
                </option>
              );
            })}
          </Select>

          <Select
            value={accountFilter}
            onChange={(e) => {
              setAccountFilter(e.target.value);
              setOffset(0);
            }}
            className="w-40"
          >
            <option value="">Tous les comptes</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {shortAccountName(a.label)}
              </option>
            ))}
          </Select>

          <Select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setOffset(0);
            }}
            className="w-40"
          >
            <option value="">Toutes catégories</option>
            {sortedCategories.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name}
              </option>
            ))}
          </Select>

          <Select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setOffset(0);
            }}
            className="w-36"
          >
            <option value="">Tous les types</option>
            <option value="Revenu">Revenu</option>
            <option value="Dépense fixe">Dépense fixe</option>
            <option value="Dépense variable">Dépense variable</option>
            <option value="Transfert">Transfert</option>
          </Select>

          {tags.length > 0 && (
            <Select
              value={tagFilter}
              onChange={(e) => {
                setTagFilter(e.target.value);
                setOffset(0);
              }}
              className="w-36"
            >
              <option value="">Tous les tags</option>
              {tags.map((tg) => (
                <option key={tg.id} value={tg.id}>
                  #{tg.name}
                </option>
              ))}
            </Select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowTransfersModal(true)}>
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Virements internes
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowImportModal(true)}>
            <Upload className="h-3.5 w-3.5" />
            Importer
          </Button>
          <Button size="sm" onClick={() => setShowCreateModal(true)}>
            <Plus className="h-3.5 w-3.5" />
            Nouvelle opération
          </Button>
        </div>
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
              <tr>
                <th className="w-10 px-4 py-3 text-center">OK</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Libellé</th>
                <th className="px-4 py-3">Compte</th>
                <th className="px-4 py-3">Catégorie</th>
                <th className="px-4 py-3 text-right">Montant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="px-4 py-3">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-sm text-slate-400">
                    Aucune transaction trouvée pour ces filtres.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => (
                  <tr
                    key={t.id}
                    className="cursor-pointer transition-colors hover:bg-slate-50/80"
                    onClick={() => setSelectedTx(t)}
                  >
                    <td
                      className="px-4 py-2.5 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          updateMutation.mutate({
                            id: t.id,
                            payload: { checked: !t.checked },
                          })
                        }
                        className={`inline-flex h-5 w-5 items-center justify-center rounded border transition-colors ${
                          t.checked
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-slate-300 bg-white text-transparent hover:border-slate-400"
                        }`}
                        title="Pointer la transaction"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-slate-500 tabular-nums">
                      {formatDate(t.date)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="break-words font-medium leading-snug text-slate-900">
                          {t.label}
                        </span>
                        {t.decalage === 1 && <Badge variant="warning">M+1</Badge>}
                        {t.refund_for_transaction_id && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openTransactionById(t.refund_for_transaction_id!);
                            }}
                            className="cursor-pointer rounded-full transition-opacity hover:opacity-80"
                            title="Ouvrir la dépense associée"
                          >
                            <Badge variant="info">
                              Remb. → {t.refund_for_label || "Dépense"}
                            </Badge>
                          </button>
                        )}
                        {t.amount < 0 && (t.refunded_amount ?? 0) > 0 && (
                          t.linked_refunds && t.linked_refunds.length > 0 ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openTransactionById(t.linked_refunds![0].id);
                              }}
                              className="cursor-pointer rounded-full transition-opacity hover:opacity-80"
                              title="Ouvrir le remboursement associé"
                            >
                              <Badge variant="success">
                                {Math.abs(t.amount + (t.refunded_amount ?? 0)) < 0.01
                                  ? "Remboursé 100 %"
                                  : `Net : ${formatCurrency(t.amount + (t.refunded_amount ?? 0))}`}
                              </Badge>
                            </button>
                          ) : (
                            <Badge variant="success">
                              {Math.abs(t.amount + (t.refunded_amount ?? 0)) < 0.01
                                ? "Remboursé 100 %"
                                : `Net : ${formatCurrency(t.amount + (t.refunded_amount ?? 0))}`}
                            </Badge>
                          )
                        )}
                        {(t.tags ?? []).map((tg) => (
                          <span
                            key={tg.id}
                            className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white"
                            style={{ backgroundColor: tg.color }}
                          >
                            #{tg.name}
                          </span>
                        ))}
                      </div>
                      {t.note && (
                        <p className="mt-0.5 break-words text-xs text-slate-400">{t.note}</p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge variant="neutral">{shortAccountName(t.account_label)}</Badge>
                    </td>
                    <td
                      className="px-4 py-2.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Select
                        value={t.category || ""}
                        disabled={Boolean(t.refund_for_transaction_id)}
                        title={
                          t.refund_for_transaction_id
                            ? "Catégorie héritée de la dépense associée"
                            : undefined
                        }
                        onChange={(e) =>
                          updateMutation.mutate({
                            id: t.id,
                            payload: { category: e.target.value },
                            txLabel: t.label,
                          })
                        }
                        className="h-8 w-44 text-xs"
                      >
                        {sortedCategories.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums ${
                        t.amount >= 0 ? "text-emerald-700" : "text-slate-900"
                      }`}
                    >
                      {t.amount < 0 && (t.refunded_amount ?? 0) > 0 ? (
                        <div>
                          <span>{formatCurrency(Math.min(0, t.amount + (t.refunded_amount ?? 0)))}</span>
                          <span className="ml-1.5 text-[11px] font-normal text-slate-400 line-through">
                            {formatCurrency(t.amount)}
                          </span>
                        </div>
                      ) : (
                        formatCurrency(t.amount, true)
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
          <span>
            {total} transaction(s) — page {Math.floor(offset / PAGE_SIZE) + 1} sur{" "}
            {Math.max(1, Math.ceil(total / PAGE_SIZE))}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Précédent
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset((o) => o + PAGE_SIZE)}
            >
              Suivant <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </Card>

      {/* Drawer Détail, Tags & Split */}
      <TransactionDrawer
        tx={selectedTx}
        accounts={accounts}
        categories={sortedCategories}
        allTags={tags}
        onClose={() => setSelectedTx(null)}
        onUpdate={(id, payload) => {
          updateMutation.mutate({ id, payload, showToast: true });
          const nextAcc = payload.account_id
            ? accounts.find((a) => a.id === payload.account_id)
            : undefined;
          setSelectedTx((prev) =>
            prev && prev.id === id
              ? {
                  ...prev,
                  label: payload.label ?? prev.label,
                  date: payload.date ?? prev.date,
                  amount: payload.amount ?? prev.amount,
                  account_id: payload.account_id ?? prev.account_id,
                  account_label: nextAcc ? nextAcc.label : prev.account_label,
                  note: payload.note ?? prev.note,
                  category: payload.category ?? prev.category,
                  decalage:
                    payload.decalage !== undefined ? (payload.decalage ? 1 : 0) : prev.decalage,
                }
              : prev
          );
        }}
        onDelete={(id) => deleteMutation.mutate(id)}
        onSplitSuccess={() => {
          setSelectedTx(null);
          queryClient.invalidateQueries({ queryKey: ["transactions"] });
          queryClient.invalidateQueries({ queryKey: ["stats"] });
        }}
        onTagsUpdated={(txId, nextTags) => {
          setSelectedTx((prev) => (prev && prev.id === txId ? { ...prev, tags: nextTags } : prev));
          queryClient.invalidateQueries({ queryKey: ["transactions"] });
          queryClient.invalidateQueries({ queryKey: ["tags-summary"] });
        }}
        onRefundLinked={() => {
          setSelectedTx(null);
          queryClient.invalidateQueries({ queryKey: ["transactions"] });
          queryClient.invalidateQueries({ queryKey: ["stats"] });
          queryClient.invalidateQueries({ queryKey: ["forecast"] });
        }}
        onOpenTransaction={openTransactionById}
      />

      {/* Modal Nouvelle Opération */}
      <CreateTransactionDialog
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        accounts={accounts}
        categories={sortedCategories}
      />

      {/* Modal Import */}
      <ImportTransactionsDialog
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        accounts={accounts}
      />

      {/* Modal Détection Virements Internes */}
      <DetectTransfersDialog
        open={showTransfersModal}
        onClose={() => setShowTransfersModal(false)}
      />
    </div>
  );
}

function TransactionDrawer({
  tx,
  accounts,
  categories,
  allTags,
  onClose,
  onUpdate,
  onDelete,
  onSplitSuccess,
  onTagsUpdated,
  onRefundLinked,
  onOpenTransaction,
}: {
  tx: Transaction | null;
  accounts: Account[];
  categories: Category[];
  allTags: Tag[];
  onClose: () => void;
  onUpdate: (
    id: string,
    payload: {
      label?: string;
      date?: string;
      amount?: number;
      account_id?: string;
      category?: string;
      note?: string;
      decalage?: boolean;
    }
  ) => void;
  onDelete: (id: string) => void;
  onSplitSuccess: () => void;
  onTagsUpdated: (txId: string, nextTags: Tag[]) => void;
  onRefundLinked: () => void;
  onOpenTransaction: (id: string) => void;
}) {
  const queryClient = useQueryClient();
  const [label, setLabel] = React.useState("");
  const [date, setDate] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [accountId, setAccountId] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [note, setNote] = React.useState("");
  const [decalage, setDecalage] = React.useState(false);
  const [splitMode, setSplitMode] = React.useState(false);
  const [newTagName, setNewTagName] = React.useState("");
  const [parts, setParts] = React.useState<
    { amount: string; category: string; note: string }[]
  >([]);

  React.useEffect(() => {
    if (!tx) return;
    setLabel(tx.label);
    setDate(tx.date);
    setAmount(String(tx.amount));
    setAccountId(tx.account_id);
    setCategory(tx.category || "");
    setNote(tx.note || "");
    setDecalage(Boolean(tx.decalage));
    setSplitMode(false);
    const half = (tx.amount / 2).toFixed(2);
    const rest = (tx.amount - Number(half)).toFixed(2);
    setParts([
      { amount: half, category: tx.category || categories[0]?.name || "", note: "" },
      { amount: rest, category: tx.category || categories[0]?.name || "", note: "" },
    ]);
  }, [tx, categories]);

  const splitMutation = useMutation({
    mutationFn: () => {
      if (!tx) throw new Error("Aucune transaction");
      return api.splitTransaction(
        tx.id,
        parts.map((p) => ({
          amount: Number(p.amount),
          category: p.category || null,
          note: p.note || null,
        }))
      );
    },
    onSuccess: () => {
      toast.success("Transaction scindée avec succès");
      onSplitSuccess();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleTagMutation = useMutation({
    mutationFn: async (tag: Tag) => {
      if (!tx) return [];
      const current = tx.tags ?? [];
      const exists = current.some((t) => t.id === tag.id);
      const next = exists ? current.filter((t) => t.id !== tag.id) : [...current, tag];
      await api.setTransactionTags(
        tx.id,
        next.map((t) => t.id)
      );
      return next;
    },
    onSuccess: (next) => {
      if (tx && next) onTagsUpdated(tx.id, next);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const createAndAssignTagMutation = useMutation({
    mutationFn: async () => {
      if (!tx) return null;
      const created = await api.createTag(newTagName, "#2563eb");
      const current = tx.tags ?? [];
      const next = [...current.filter((t) => t.id !== created.id), created];
      await api.setTransactionTags(
        tx.id,
        next.map((t) => t.id)
      );
      return next;
    },
    onSuccess: (next) => {
      setNewTagName("");
      queryClient.invalidateQueries({ queryKey: ["tags"] });
      if (tx && next) onTagsUpdated(tx.id, next);
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (!tx) return null;

  const partsSum = parts.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const sumMatches = Math.abs(partsSum - tx.amount) < 0.01;
  const sumWithoutLast = parts
    .slice(0, -1)
    .reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const remainingForLast = Number((tx.amount - sumWithoutLast).toFixed(2));
  const applyRemainingToLast = () => {
    if (parts.length === 0) return;
    const next = [...parts];
    const lastIdx = next.length - 1;
    next[lastIdx] = { ...next[lastIdx], amount: remainingForLast.toFixed(2) };
    setParts(next);
  };
  const activeTagIds = new Set((tx.tags ?? []).map((t) => t.id));

  return (
    <Sheet
      open={Boolean(tx)}
      onClose={onClose}
      title={tx.label}
      subtitle={`${formatDate(tx.date)} • ${shortAccountName(tx.account_label)}`}
    >
      <div className="space-y-6">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-xs text-slate-500">Montant</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              tx.amount >= 0 ? "text-emerald-700" : "text-slate-900"
            }`}
          >
            {formatCurrency(tx.amount, true)}
          </p>
        </div>

        {!splitMode ? (
          <div className="space-y-5">
            {tx.amount > 0 && (
              <RefundLinkerSection
                tx={tx}
                onChanged={onRefundLinked}
                onOpenTransaction={onOpenTransaction}
              />
            )}
            {tx.amount < 0 && (
              <ExpenseRefundsSection
                tx={tx}
                onChanged={onRefundLinked}
                onOpenTransaction={onOpenTransaction}
              />
            )}

            {/* Tags */}
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <TagIcon className="h-3.5 w-3.5 text-slate-400" />
                <span>Tags multi-catégories</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {allTags.map((tg) => {
                  const active = activeTagIds.has(tg.id);
                  return (
                    <button
                      key={tg.id}
                      type="button"
                      onClick={() => toggleTagMutation.mutate(tg)}
                      className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium transition-all ${
                        active
                          ? "border-transparent text-white shadow-xs"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                      }`}
                      style={active ? { backgroundColor: tg.color } : undefined}
                    >
                      #{tg.name}
                    </button>
                  );
                })}
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (newTagName.trim()) createAndAssignTagMutation.mutate();
                }}
              >
                <Input
                  placeholder="Nouveau tag (ex: Vacances2026)…"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  className="h-8 text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={!newTagName.trim() || createAndAssignTagMutation.isPending}
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </form>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Libellé</label>
              <textarea
                rows={2}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Libellé de l'opération…"
                className="w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 shadow-2xs transition-colors placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Date</label>
                <Input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Montant (€)</label>
                <Input
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Compte</label>
                <Select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {shortAccountName(a.label)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Catégorie</label>
                <Select
                  value={category}
                  disabled={Boolean(tx.refund_for_transaction_id)}
                  title={
                    tx.refund_for_transaction_id
                      ? "Catégorie héritée de la dépense associée"
                      : undefined
                  }
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {!category && <option value="">À classer…</option>}
                  {categories.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                {tx.refund_for_transaction_id && (
                  <p className="mt-1 text-[11px] text-slate-400">
                    Héritée de la dépense associée
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">Note</label>
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ajouter un commentaire…"
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200 p-3 text-sm">
              <input
                type="checkbox"
                checked={decalage}
                onChange={(e) => setDecalage(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Décaler au mois budgétaire suivant (M+1)</span>
            </label>

            <div className="flex gap-2">
              <Button
                className="flex-1"
                disabled={
                  !label.trim() ||
                  !date ||
                  amount.trim() === "" ||
                  Number.isNaN(Number(amount))
                }
                onClick={() =>
                  onUpdate(tx.id, {
                    label: label.trim(),
                    date,
                    amount: Number(amount),
                    account_id: accountId,
                    category: tx.refund_for_transaction_id ? undefined : category || undefined,
                    note,
                    decalage,
                  })
                }
              >
                Enregistrer
              </Button>
              <Button variant="outline" onClick={() => setSplitMode(true)}>
                <Scissors className="h-3.5 w-3.5" /> Scinder
              </Button>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <Button
                variant="ghost"
                className="w-full text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                onClick={() => {
                  if (window.confirm("Supprimer cette transaction ?")) {
                    onDelete(tx.id);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" /> Supprimer la transaction
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Scinder en plusieurs parts</h3>
              <button
                type="button"
                onClick={() => setSplitMode(false)}
                className="text-xs text-slate-500 hover:text-slate-800"
              >
                Annuler
              </button>
            </div>

            <div className="space-y-3">
              {parts.map((p, idx) => (
                <div key={idx} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>Part {idx + 1}</span>
                    <div className="flex items-center gap-3">
                      {idx === parts.length - 1 && !sumMatches && (
                        <button
                          type="button"
                          onClick={applyRemainingToLast}
                          className="text-blue-600 hover:text-blue-700 hover:underline"
                        >
                          Appliquer le reste ({formatCurrency(remainingForLast)})
                        </button>
                      )}
                      {parts.length > 2 && (
                        <button
                          type="button"
                          className="text-rose-600"
                          onClick={() => setParts(parts.filter((_, i) => i !== idx))}
                        >
                          Retirer
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      type="number"
                      step="0.01"
                      value={p.amount}
                      onChange={(e) => {
                        const next = [...parts];
                        next[idx].amount = e.target.value;
                        setParts(next);
                      }}
                    />
                    <Select
                      value={p.category}
                      onChange={(e) => {
                        const next = [...parts];
                        next[idx].category = e.target.value;
                        setParts(next);
                      }}
                    >
                      {categories.map((c) => (
                        <option key={c.name} value={c.name}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Input
                    placeholder="Note (optionnelle)"
                    value={p.note}
                    onChange={(e) => {
                      const next = [...parts];
                      next[idx].note = e.target.value;
                      setParts(next);
                    }}
                  />
                </div>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setParts([
                  ...parts,
                  { amount: "0", category: categories[0]?.name || "", note: "" },
                ])
              }
            >
              + Ajouter une part
            </Button>

            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium tabular-nums ${
                sumMatches ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Total des parts : {formatCurrency(partsSum)} / {formatCurrency(tx.amount)}
                  {!sumMatches && ` • Reste : ${formatCurrency(tx.amount - partsSum)}`}
                </span>
                {!sumMatches && (
                  <button
                    type="button"
                    onClick={applyRemainingToLast}
                    className="rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 hover:bg-rose-200"
                  >
                    Appliquer à la dernière part
                  </button>
                )}
              </div>
            </div>

            <Button
              className="w-full"
              disabled={!sumMatches || splitMutation.isPending}
              onClick={() => splitMutation.mutate()}
            >
              Valider le découpage
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

function RefundLinkerSection({
  tx,
  onChanged,
  onOpenTransaction,
}: {
  tx: Transaction;
  onChanged: () => void;
  onOpenTransaction: (id: string) => void;
}) {
  const [search, setSearch] = React.useState("");

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ["refund-candidates", tx.id, search],
    queryFn: () => api.getRefundCandidates(tx.id, search || undefined),
    enabled: !tx.refund_for_transaction_id,
  });

  const linkMutation = useMutation({
    mutationFn: (expenseId: string | null) => api.linkRefund(tx.id, expenseId),
    onSuccess: (_res, expenseId) => {
      toast.success(
        expenseId
          ? "Remboursement associé (imputé sur le mois de la dépense)"
          : "Remboursement dissocié"
      );
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-2.5 rounded-xl border border-blue-200/80 bg-blue-50/40 p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-800">
          Remboursement d&apos;une dépense
        </span>
      </div>

      {tx.refund_for_transaction_id ? (
        <div className="space-y-2">
          <p className="text-xs text-slate-700">
            Associé à :{" "}
            <button
              type="button"
              onClick={() => onOpenTransaction(tx.refund_for_transaction_id!)}
              className="text-left font-semibold text-blue-700 hover:underline"
              title="Ouvrir la dépense associée"
            >
              {tx.refund_for_label || tx.refund_for_transaction_id}
            </button>
            {tx.refund_for_date ? ` (${formatDate(tx.refund_for_date)})` : ""}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={linkMutation.isPending}
            onClick={() => linkMutation.mutate(null)}
          >
            Dissocier
          </Button>
        </div>
      ) : (
        <div className="space-y-2">
          <Input
            placeholder="Rechercher la dépense d'origine…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 text-xs"
          />
          {isLoading ? (
            <p className="text-xs text-slate-400">Recherche des dépenses…</p>
          ) : candidates.length === 0 ? (
            <p className="text-xs text-slate-400">Aucune dépense correspondante trouvée.</p>
          ) : (
            <div className="max-h-60 divide-y divide-slate-200/70 overflow-y-auto rounded-lg border border-slate-200 bg-white">
              {candidates.map((c) => (
                <div key={c.id} className="px-2.5 py-2 text-xs">
                  <p className="break-words font-medium leading-snug text-slate-900">{c.label}</p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="min-w-0 text-[11px] text-slate-500">
                      {formatDate(c.date)} • {c.category || "Sans cat."}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="whitespace-nowrap font-semibold text-slate-700 tabular-nums">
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
      )}
    </div>
  );
}

function ExpenseRefundsSection({
  tx,
  onChanged,
  onOpenTransaction,
}: {
  tx: Transaction;
  onChanged: () => void;
  onOpenTransaction: (id: string) => void;
}) {
  const [search, setSearch] = React.useState("");

  const { data: candidates = [], isLoading } = useQuery({
    queryKey: ["expense-refund-candidates", tx.id, search],
    queryFn: () => api.getRefundCandidates(tx.id, search || undefined),
  });

  const linkMutation = useMutation({
    mutationFn: ({ refundId, expenseId }: { refundId: string; expenseId: string | null }) =>
      api.linkRefund(refundId, expenseId),
    onSuccess: (_res, vars) => {
      toast.success(
        vars.expenseId
          ? "Remboursement associé à cette dépense"
          : "Remboursement dissocié"
      );
      onChanged();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const linked = tx.linked_refunds ?? [];
  const refundedTotal = tx.refunded_amount ?? 0;

  return (
    <div className="space-y-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-800">
          Remboursements associés
        </span>
        {refundedTotal > 0 && (
          <Badge variant="success">
            Net : {formatCurrency(tx.amount + refundedTotal)}
          </Badge>
        )}
      </div>

      {linked.length > 0 && (
        <div className="divide-y divide-emerald-200/60 rounded-lg border border-emerald-200 bg-white">
          {linked.map((ref) => (
            <div key={ref.id} className="px-2.5 py-2 text-xs">
              <button
                type="button"
                onClick={() => onOpenTransaction(ref.id)}
                className="break-words text-left font-medium leading-snug text-slate-900 hover:text-blue-700 hover:underline"
                title="Ouvrir le remboursement associé"
              >
                {ref.label}
              </button>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500">{formatDate(ref.date)}</span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="whitespace-nowrap font-semibold text-emerald-700 tabular-nums">
                    {formatCurrency(ref.amount, true)}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={linkMutation.isPending}
                    onClick={() => linkMutation.mutate({ refundId: ref.id, expenseId: null })}
                  >
                    Dissocier
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <Input
          placeholder="Rechercher un remboursement reçu…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-8 text-xs"
        />
        {isLoading ? (
          <p className="text-xs text-slate-400">Recherche des remboursements…</p>
        ) : candidates.length === 0 ? (
          <p className="text-xs text-slate-400">Aucun remboursement non associé trouvé.</p>
        ) : (
          <div className="max-h-60 divide-y divide-slate-200/70 overflow-y-auto rounded-lg border border-slate-200 bg-white">
            {candidates.map((c) => (
              <div key={c.id} className="px-2.5 py-2 text-xs">
                <p className="break-words font-medium leading-snug text-slate-900">{c.label}</p>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="min-w-0 text-[11px] text-slate-500">
                    {formatDate(c.date)} • {c.category || "Sans cat."}
                  </span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="whitespace-nowrap font-semibold text-emerald-700 tabular-nums">
                      {formatCurrency(c.amount, true)}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={linkMutation.isPending}
                      onClick={() => linkMutation.mutate({ refundId: c.id, expenseId: tx.id })}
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
  );
}

function DetectTransfersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["detect-transfers-preview", open],
    queryFn: () => api.detectTransfers(false, 3),
    enabled: open,
  });

  const applyMutation = useMutation({
    mutationFn: () => api.detectTransfers(true, 3),
    onSuccess: (res) => {
      toast.success(`${res.pairs_count} paire(s) classée(s) en Transfert`);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Détection des virements internes"
      description="Paires débit/crédit de même montant entre deux comptes distincts (±3 jours)."
      maxWidth="max-w-2xl"
    >
      {isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : !data || data.pairs.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Aucun virement interne non classé détecté.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {data.pairs.map((p) => (
              <div
                key={`${p.debit_id}_${p.credit_id}`}
                className="flex items-center justify-between gap-4 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-slate-900">
                    {shortAccountName(p.debit_account)} → {shortAccountName(p.credit_account)}
                  </p>
                  <p className="truncate text-slate-500">
                    {formatDate(p.debit_date)} : {p.debit_label}
                  </p>
                </div>
                <span className="shrink-0 font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(p.amount)}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-500">
              {data.pairs_count} paire(s) détectée(s)
            </span>
            <div className="flex gap-2">
              <Button variant="outline" onClick={onClose}>
                Fermer
              </Button>
              <Button onClick={() => applyMutation.mutate()} disabled={applyMutation.isPending}>
                Tout classer en Transfert
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

function CreateTransactionDialog({
  open,
  onClose,
  accounts,
  categories,
}: {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  categories: Category[];
}) {
  const queryClient = useQueryClient();
  const [accountId, setAccountId] = React.useState("");
  const [date, setDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [label, setLabel] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [note, setNote] = React.useState("");

  React.useEffect(() => {
    if (open && !accountId && accounts.length > 0) {
      setAccountId(accounts[0].id);
    }
  }, [open, accountId, accounts]);

  const mutation = useMutation({
    mutationFn: () =>
      api.createTransaction({
        account_id: accountId,
        date,
        label,
        amount: Number(amount),
        category: category || undefined,
        note,
      }),
    onSuccess: () => {
      toast.success("Opération ajoutée");
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
      setLabel("");
      setAmount("");
      setNote("");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open={open} onClose={onClose} title="Nouvelle opération manuelle">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Compte</label>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {shortAccountName(a.label)}
              </option>
            ))}
          </Select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Date</label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Montant (€, négatif = dépense)
            </label>
            <Input
              type="number"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="-45.90"
              required
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Libellé</label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} required />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Catégorie (laisser auto si vide)
          </label>
          <Select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Catégorisation automatique</option>
            {categories.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.type})
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Note</label>
          <Input value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            Ajouter
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ImportTransactionsDialog({
  open,
  onClose,
  accounts,
}: {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
}) {
  const queryClient = useQueryClient();
  const [accountId, setAccountId] = React.useState("auto_ofx");
  const [file, setFile] = React.useState<File | null>(null);

  const mutation = useMutation({
    mutationFn: () => {
      if (!file) throw new Error("Sélectionnez un fichier CSV ou OFX");
      return api.importTransactions(accountId, file);
    },
    onSuccess: (res) => {
      toast.success(res.message);
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["forecast"] });
      setFile(null);
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Importer un relevé CSV ou OFX"
      description="Détection automatique des colonnes CSV (y compris Débit / Crédit séparés) et déduplication."
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Compte cible</label>
          <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="auto_ofx">Détection automatique (OFX uniquement)</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {shortAccountName(a.label)}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Fichier (.csv, .ofx)</label>
          <input
            type="file"
            accept=".csv,.ofx"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
            required
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={mutation.isPending || !file}>
            Importer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
