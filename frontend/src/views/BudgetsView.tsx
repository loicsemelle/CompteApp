import * as React from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Category, CategoryType, StatsResponse } from "@/types/api";
import { api } from "@/lib/api";
import { MONTH_NAMES_FR, formatCurrency, sortCategoriesAlpha } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";

const TYPES_ORDER: CategoryType[] = ["Dépense variable", "Dépense fixe", "Revenu", "Transfert"];

export function BudgetsView({ stats, year }: { stats?: StatsResponse; year: number }) {
  const queryClient = useQueryClient();
  const [tab, setTab] = React.useState("budgets");

  const defaultMonth = React.useMemo(() => {
    const now = new Date();
    const m = now.getFullYear() === year ? now.getMonth() + 1 : 1;
    return `${year}-${String(m).padStart(2, "0")}`;
  }, [year]);
  const [selectedMonth, setSelectedMonth] = React.useState(defaultMonth);
  React.useEffect(() => {
    setSelectedMonth(defaultMonth);
  }, [defaultMonth]);

  const [editingCat, setEditingCat] = React.useState<Category | null>(null);
  const [showNewCatModal, setShowNewCatModal] = React.useState(false);

  const { data: rules = [] } = useQuery({
    queryKey: ["rules"],
    queryFn: api.getRules,
  });

  const deleteCatMutation = useMutation({
    mutationFn: (name: string) => api.deleteCategory(name),
    onSuccess: () => {
      toast.success("Catégorie supprimée");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: number) => api.deleteRule(id),
    onSuccess: () => {
      toast.success("Règle supprimée");
      queryClient.invalidateQueries({ queryKey: ["rules"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const categories = React.useMemo(
    () => sortCategoriesAlpha(stats?.categories ?? []),
    [stats?.categories]
  );
  const monthStat = stats?.monthly_data[selectedMonth];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          active={tab}
          onChange={setTab}
          items={[
            { id: "budgets", label: "Budgets & Catégories" },
            { id: "rules", label: `Règles automatiques (${rules.length})` },
            { id: "tags", label: "Tags" },
          ]}
        />

        {tab === "budgets" && (
          <div className="flex items-center gap-2.5">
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
            <Button size="sm" onClick={() => setShowNewCatModal(true)}>
              <Plus className="h-3.5 w-3.5" /> Catégorie
            </Button>
          </div>
        )}
      </div>

      {tab === "budgets" ? (
        <div className="space-y-6">
          {TYPES_ORDER.map((type) => {
            const cats = categories.filter((c) => c.type === type);
            if (cats.length === 0) return null;
            const isExpense = type === "Dépense fixe" || type === "Dépense variable";

            return (
              <Card key={type}>
                <CardHeader>
                  <CardTitle>{type}</CardTitle>
                  <span className="text-xs text-slate-500">{cats.length} catégorie(s)</span>
                </CardHeader>
                <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {cats.map((cat) => {
                    const budget = monthStat?.budgets?.[cat.name] ?? cat.monthly_budget;
                    const spent = monthStat?.details?.[cat.name] ?? 0;
                    const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;
                    const remaining = budget - spent;
                    const over = isExpense && budget > 0 && spent > budget;

                    return (
                      <div
                        key={cat.name}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 transition-colors hover:bg-white"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900">
                              {cat.name}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                              Réalisé :{" "}
                              <span className="font-medium text-slate-800">
                                {formatCurrency(spent)}
                              </span>{" "}
                              / {formatCurrency(budget)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingCat(cat)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              title="Modifier"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`Supprimer la catégorie "${cat.name}" ?`)) {
                                  deleteCatMutation.mutate(cat.name);
                                }
                              }}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title="Supprimer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                          <div
                            className={`h-full rounded-full transition-all ${
                              over
                                ? "bg-rose-500"
                                : isExpense
                                ? "bg-blue-600"
                                : "bg-emerald-500"
                            }`}
                            style={{ width: `${budget > 0 ? pct : 0}%` }}
                          />
                        </div>

                        {budget > 0 && (
                          <div className="mt-2 flex items-center justify-between text-[11px]">
                            <span className="text-slate-400 tabular-nums">{pct} %</span>
                            {isExpense ? (
                              <span
                                className={`font-medium tabular-nums ${
                                  over ? "text-rose-600" : "text-emerald-700"
                                }`}
                              >
                                {over
                                  ? `Dépassement de ${formatCurrency(Math.abs(remaining))}`
                                  : `Reste ${formatCurrency(remaining)}`}
                              </span>
                            ) : (
                              <span className="text-slate-500 tabular-nums">
                                Écart : {formatCurrency(spent - budget, true)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : tab === "rules" ? (
        <RulesPanel
          categories={categories}
          rules={rules}
          onDelete={(id) => deleteRuleMutation.mutate(id)}
        />
      ) : (
        <TagsPanel year={year} />
      )}

      <CategoryModal
        open={showNewCatModal || Boolean(editingCat)}
        category={editingCat}
        selectedMonth={selectedMonth}
        currentMonthBudget={
          editingCat ? monthStat?.budgets?.[editingCat.name] ?? editingCat.monthly_budget : 0
        }
        onClose={() => {
          setShowNewCatModal(false);
          setEditingCat(null);
        }}
      />
    </div>
  );
}

function CategoryModal({
  open,
  category,
  selectedMonth,
  currentMonthBudget,
  onClose,
}: {
  open: boolean;
  category: Category | null;
  selectedMonth: string;
  currentMonthBudget: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [type, setType] = React.useState<CategoryType>("Dépense variable");
  const [budget, setBudget] = React.useState("0");
  const [onlyThisMonth, setOnlyThisMonth] = React.useState(false);

  React.useEffect(() => {
    if (category) {
      setName(category.name);
      setType(category.type);
      setBudget(String(currentMonthBudget));
      setOnlyThisMonth(false);
    } else {
      setName("");
      setType("Dépense variable");
      setBudget("0");
      setOnlyThisMonth(false);
    }
  }, [category, currentMonthBudget, open]);

  const mutation = useMutation({
    mutationFn: async () => {
      const trimmed = name.trim();
      const budgetVal = Number(budget) || 0;
      if (category && trimmed !== category.name) {
        await api.renameCategory(category.name, trimmed);
      }
      if (category && onlyThisMonth) {
        await api.saveMonthlyBudget({
          category_name: trimmed,
          month: selectedMonth,
          budget: budgetVal,
        });
      } else {
        await api.saveCategory({ name: trimmed, type, monthly_budget: budgetVal });
      }
    },
    onSuccess: () => {
      toast.success(category ? "Catégorie mise à jour" : "Catégorie créée");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={category ? `Modifier « ${category.name} »` : "Nouvelle catégorie"}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Nom</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Type</label>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as CategoryType)}
            disabled={onlyThisMonth}
          >
            {TYPES_ORDER.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Budget mensuel (€)
          </label>
          <Input
            type="number"
            step="0.01"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            required
          />
        </div>
        {category && (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={onlyThisMonth}
              onChange={(e) => setOnlyThisMonth(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            Appliquer ce budget uniquement pour {selectedMonth}
          </label>
        )}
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

function RulesPanel({
  categories,
  rules,
  onDelete,
}: {
  categories: Category[];
  rules: { id: number; pattern: string; category: string; type: CategoryType }[];
  onDelete: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const [pattern, setPattern] = React.useState("");
  const [category, setCategory] = React.useState("");

  React.useEffect(() => {
    if (!category && categories.length > 0) {
      setCategory(categories[0].name);
    }
  }, [category, categories]);

  const addMutation = useMutation({
    mutationFn: () => {
      const catObj = categories.find((c) => c.name === category);
      return api.saveRule({
        pattern: pattern.trim().toUpperCase(),
        category,
        type: catObj?.type || "Dépense variable",
      });
    },
    onSuccess: () => {
      toast.success("Règle ajoutée");
      setPattern("");
      queryClient.invalidateQueries({ queryKey: ["rules"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Ajouter une règle d&apos;auto-catégorisation</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              addMutation.mutate();
            }}
          >
            <div className="min-w-[200px] flex-1">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Mot-clé dans le libellé
              </label>
              <Input
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="ex: CARREFOUR, EDF…"
                required
              />
            </div>
            <div className="w-60">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Catégorie associée
              </label>
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" disabled={addMutation.isPending}>
              <Plus className="h-3.5 w-3.5" /> Ajouter
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-5 py-3">Mot-clé</th>
              <th className="px-5 py-3">Catégorie</th>
              <th className="px-5 py-3">Type</th>
              <th className="w-16 px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rules.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/60">
                <td className="px-5 py-2.5 font-mono text-xs font-medium text-slate-900">
                  {r.pattern}
                </td>
                <td className="px-5 py-2.5">{r.category}</td>
                <td className="px-5 py-2.5">
                  <Badge variant="neutral">{r.type}</Badge>
                </td>
                <td className="px-5 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => onDelete(r.id)}
                    className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

const TAG_COLORS = ["#2563eb", "#059669", "#d97706", "#e11d48", "#7c3aed", "#0891b2", "#475569"];

function TagsPanel({ year }: { year: number }) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState(TAG_COLORS[0]);

  const { data: tags = [] } = useQuery({
    queryKey: ["tags-summary", year],
    queryFn: () => api.getTagsSummary(year),
  });

  const createMutation = useMutation({
    mutationFn: () => api.createTag(name, color),
    onSuccess: () => {
      toast.success("Tag créé");
      setName("");
      queryClient.invalidateQueries({ queryKey: ["tags"] });
      queryClient.invalidateQueries({ queryKey: ["tags-summary"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.deleteTag(id),
    onSuccess: () => {
      toast.success("Tag supprimé");
      queryClient.invalidateQueries({ queryKey: ["tags"] });
      queryClient.invalidateQueries({ queryKey: ["tags-summary"] });
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Créer un tag multi-catégories</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
          >
            <div className="min-w-[200px] flex-1">
              <label className="mb-1 block text-xs font-medium text-slate-700">Nom du tag</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ex: Vacances2026, Travaux…"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Couleur</label>
              <div className="flex items-center gap-1.5 py-1">
                {TAG_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-6 w-6 rounded-full border-2 transition-transform ${
                      color === c ? "scale-110 border-slate-900" : "border-transparent"
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-3.5 w-3.5" /> Créer
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-5 py-3">Tag</th>
              <th className="px-5 py-3 text-right">Opérations ({year})</th>
              <th className="px-5 py-3 text-right">Dépenses</th>
              <th className="px-5 py-3 text-right">Revenus</th>
              <th className="w-16 px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tags.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-400">
                  Aucun tag créé.
                </td>
              </tr>
            ) : (
              tags.map((tg) => (
                <tr key={tg.id} className="hover:bg-slate-50/60">
                  <td className="px-5 py-2.5">
                    <span
                      className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium text-white"
                      style={{ backgroundColor: tg.color }}
                    >
                      #{tg.name}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-right tabular-nums text-slate-600">{tg.count}</td>
                  <td className="px-5 py-2.5 text-right font-medium text-slate-900 tabular-nums">
                    {formatCurrency(tg.expenses)}
                  </td>
                  <td className="px-5 py-2.5 text-right font-medium text-emerald-700 tabular-nums">
                    {formatCurrency(tg.incomes)}
                  </td>
                  <td className="px-5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(tg.id)}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
