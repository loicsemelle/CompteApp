import * as React from "react";
import { CloudDownload, Database, Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Backend } from "@/types/api";
import { api } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { Input, Select } from "@/components/ui/Input";
import { Tabs } from "@/components/ui/Tabs";

const POPULAR_MODULES = [
  { value: "boursorama", label: "BoursoBank (boursorama)" },
  { value: "cragr", label: "Crédit Agricole (cragr)" },
  { value: "bnp", label: "BNP Paribas (bnp)" },
  { value: "hellobank", label: "Hello Bank! (hellobank)" },
  { value: "societegenerale", label: "Société Générale (societegenerale)" },
  { value: "lcl", label: "LCL (lcl)" },
  { value: "banquepopulaire", label: "Banque Populaire (banquepopulaire)" },
  { value: "caissedepargne", label: "Caisse d'Épargne (caissedepargne)" },
  { value: "creditmutuel", label: "Crédit Mutuel (creditmutuel)" },
  { value: "cic", label: "CIC (cic)" },
  { value: "fortuneo", label: "Fortuneo (fortuneo)" },
];

export function ConfigView() {
  const [tab, setTab] = React.useState("backends");

  return (
    <div className="space-y-6">
      <Tabs
        active={tab}
        onChange={setTab}
        items={[
          { id: "backends", label: "Connexions Woob" },
          { id: "accounts", label: "Comptes" },
          { id: "scheduler", label: "Système & Sauvegarde" },
          { id: "logs", label: "Journaux" },
        ]}
      />

      {tab === "backends" && <BackendsTab />}
      {tab === "accounts" && <AccountsTab />}
      {tab === "scheduler" && <SchedulerTab />}
      {tab === "logs" && <LogsTab />}
    </div>
  );
}

function BackendsTab() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = React.useState<Backend | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);

  const { data: backends = [] } = useQuery({
    queryKey: ["backends"],
    queryFn: api.getBackends,
  });

  const deleteMutation = useMutation({
    mutationFn: (name: string) => api.deleteBackend(name),
    onSuccess: () => {
      toast.success("Connecteur supprimé");
      queryClient.invalidateQueries({ queryKey: ["backends"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          Les mots de passe et secrets sont chiffrés en base et ne sont jamais renvoyés en clair.
        </p>
        <Button size="sm" onClick={() => setShowCreate(true)}>
          <Plus className="h-3.5 w-3.5" /> Ajouter une banque
        </Button>
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-5 py-3">Nom</th>
              <th className="px-5 py-3">Module Woob</th>
              <th className="px-5 py-3">Identifiant</th>
              <th className="px-5 py-3">Statut</th>
              <th className="px-5 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {backends.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-8 text-center text-sm text-slate-400">
                  Aucun connecteur bancaire configuré.
                </td>
              </tr>
            ) : (
              backends.map((b) => (
                <tr key={b.name} className="hover:bg-slate-50/60">
                  <td className="px-5 py-3 font-medium text-slate-900">{b.name}</td>
                  <td className="px-5 py-3 font-mono text-xs text-slate-600">{b.module}</td>
                  <td className="px-5 py-3 text-slate-600">{b.config.login || "—"}</td>
                  <td className="px-5 py-3">
                    <Badge variant={b.active ? "success" : "neutral"}>
                      {b.active ? "Actif" : "Inactif"}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setEditing(b)}
                        className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Supprimer le connecteur "${b.name}" ?`)) {
                            deleteMutation.mutate(b.name);
                          }
                        }}
                        className="rounded p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      <BackendDialog
        open={showCreate || Boolean(editing)}
        backend={editing}
        onClose={() => {
          setShowCreate(false);
          setEditing(null);
        }}
      />
    </div>
  );
}

function BackendDialog({
  open,
  backend,
  onClose,
}: {
  open: boolean;
  backend: Backend | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [moduleName, setModuleName] = React.useState("boursorama");
  const [login, setLogin] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [active, setActive] = React.useState(true);

  React.useEffect(() => {
    if (backend) {
      setName(backend.name);
      setModuleName(backend.module);
      setLogin(backend.config.login || "");
      setPassword("");
      setActive(backend.active);
    } else {
      setName("");
      setModuleName("boursorama");
      setLogin("");
      setPassword("");
      setActive(true);
    }
  }, [backend, open]);

  const mutation = useMutation({
    mutationFn: () => {
      const config: Record<string, string> = {
        ...(backend?.config || {}),
        login,
        password: password === "" && backend ? "********" : password,
      };
      return api.saveBackend({ name, module: moduleName, config, active });
    },
    onSuccess: () => {
      toast.success("Connecteur enregistré");
      queryClient.invalidateQueries({ queryKey: ["backends"] });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={backend ? `Modifier « ${backend.name} »` : "Ajouter un connecteur Woob"}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Nom du connecteur</label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={Boolean(backend)}
            required
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Module Woob</label>
          <Select value={moduleName} onChange={(e) => setModuleName(e.target.value)}>
            {POPULAR_MODULES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Identifiant client</label>
          <Input value={login} onChange={(e) => setLogin(e.target.value)} required />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Mot de passe</label>
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={backend ? "Laisser vide pour conserver l'actuel" : ""}
            required={!backend}
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={active}
            onChange={(e) => setActive(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600"
          />
          Connecteur actif
        </label>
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

function AccountsTab() {
  const queryClient = useQueryClient();
  const [showManualModal, setShowManualModal] = React.useState(false);

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: api.getAccounts,
  });

  const typeMutation = useMutation({
    mutationFn: ({ id, type }: { id: string; type: string }) => api.updateAccountType(id, type),
    onSuccess: () => {
      toast.success("Type de compte mis à jour");
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  const flagMutation = useMutation({
    mutationFn: ({ id, include }: { id: string; include: boolean }) =>
      api.updateAccountBudgetFlag(id, include),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      queryClient.invalidateQueries({ queryKey: ["transactions"] });
    },
  });

  const renameMutation = useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) => api.renameAccount(id, label),
    onSuccess: () => {
      toast.success("Compte renommé");
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          Gérez le type de chaque compte, son libellé et son inclusion dans les budgets.
        </p>
        <Button size="sm" onClick={() => setShowManualModal(true)}>
          <Plus className="h-3.5 w-3.5" /> Compte manuel
        </Button>
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-xs font-medium text-slate-500">
            <tr>
              <th className="px-5 py-3">Libellé</th>
              <th className="px-5 py-3">Source</th>
              <th className="px-5 py-3">Type</th>
              <th className="px-5 py-3 text-right">Solde</th>
              <th className="px-5 py-3 text-center">Inclure budget</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {accounts.map((acc) => (
              <tr key={acc.id} className="hover:bg-slate-50/60">
                <td className="px-5 py-2.5 font-medium text-slate-900">
                  <div className="flex items-center gap-2">
                    <span>{acc.label}</span>
                    <button
                      type="button"
                      onClick={() => {
                        const next = window.prompt("Nouveau libellé :", acc.label);
                        if (next && next.trim() && next.trim() !== acc.label) {
                          renameMutation.mutate({ id: acc.id, label: next.trim() });
                        }
                      }}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                </td>
                <td className="px-5 py-2.5">
                  <Badge variant="neutral">{acc.backend_name}</Badge>
                </td>
                <td className="px-5 py-2.5">
                  <Select
                    value={acc.type}
                    onChange={(e) => typeMutation.mutate({ id: acc.id, type: e.target.value })}
                    className="h-8 w-36 text-xs"
                  >
                    <option value="courant">Courant</option>
                    <option value="livret">Livret</option>
                    <option value="investissement">Investissement</option>
                    <option value="pret">Prêt</option>
                    <option value="autre">Autre</option>
                  </Select>
                </td>
                <td className="px-5 py-2.5 text-right font-semibold tabular-nums">
                  {formatCurrency(acc.balance)}
                </td>
                <td className="px-5 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={acc.include_in_budget_and_list !== 0}
                    onChange={(e) =>
                      flagMutation.mutate({ id: acc.id, include: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <ManualAccountDialog open={showManualModal} onClose={() => setShowManualModal(false)} />
    </div>
  );
}

function ManualAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [label, setLabel] = React.useState("");
  const [type, setType] = React.useState("courant");
  const [balance, setBalance] = React.useState("0");

  const mutation = useMutation({
    mutationFn: () =>
      api.createManualAccount({
        id: `manual_${Date.now()}`,
        label: label.trim(),
        type,
        balance: Number(balance) || 0,
      }),
    onSuccess: () => {
      toast.success("Compte manuel créé");
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      setLabel("");
      setBalance("0");
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <Dialog open={open} onClose={onClose} title="Nouveau compte manuel">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">Nom du compte</label>
          <Input value={label} onChange={(e) => setLabel(e.target.value)} required />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Type</label>
            <Select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="courant">Courant</option>
              <option value="livret">Livret</option>
              <option value="investissement">Investissement</option>
              <option value="pret">Prêt</option>
              <option value="autre">Autre</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Solde initial (€)</label>
            <Input
              type="number"
              step="0.01"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={mutation.isPending}>
            Créer
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function SchedulerTab() {
  const queryClient = useQueryClient();
  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: api.getSettings,
  });

  const [hours, setHours] = React.useState("24");
  const [backupFile, setBackupFile] = React.useState<File | null>(null);
  React.useEffect(() => {
    if (settings) setHours(String(settings.sync_interval_hours));
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: () => api.saveSettings(Number(hours) || 0),
    onSuccess: () => toast.success("Planification mise à jour"),
    onError: (err: Error) => toast.error(err.message),
  });

  const woobMutation = useMutation({
    mutationFn: api.triggerWoobUpdate,
    onSuccess: (res) => toast.success(res.message || "Mise à jour Woob lancée"),
    onError: (err: Error) => toast.error(err.message),
  });

  const restoreMutation = useMutation({
    mutationFn: () => {
      if (!backupFile) throw new Error("Sélectionnez un fichier .db");
      return api.restoreBackup(backupFile);
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setBackupFile(null);
      queryClient.invalidateQueries();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Synchronisation automatique</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Intervalle entre deux synchronisations (en heures, 0 = désactivé)
              </label>
              <Input
                type="number"
                min={0}
                max={720}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={saveMutation.isPending}>
              Enregistrer
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Modules bancaires Woob</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-slate-500">
            Mettez à jour les connecteurs bancaires Woob si une banque modifie son portail.
          </p>
          <Button
            variant="outline"
            onClick={() => woobMutation.mutate()}
            disabled={woobMutation.isPending}
          >
            <CloudDownload className="h-4 w-4" />
            Mettre à jour les modules Woob
          </Button>
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-600" />
            <span>Sauvegarde &amp; Restauration de la base</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-2">
          <div className="space-y-3">
            <p className="text-sm font-medium text-slate-800">Exporter une sauvegarde à chaud</p>
            <p className="text-xs text-slate-500">
              Télécharge une copie SQLite cohérente (compatible mode WAL) sans interrompre le serveur.
            </p>
            <a
              href="/api/backup/export"
              download
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              <Download className="h-4 w-4" />
              Télécharger la base (.db)
            </a>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium text-slate-800">Restaurer depuis un fichier .db</p>
            <p className="text-xs text-slate-500">
              Pour transférer vers un autre serveur, conservez la même variable{" "}
              <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px]">
                APP_SECRET_KEY
              </code>{" "}
              afin de déchiffrer vos connecteurs Woob.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="file"
                accept=".db,.sqlite,.sqlite3"
                onChange={(e) => setBackupFile(e.target.files?.[0] || null)}
                className="block flex-1 text-xs text-slate-600 file:mr-3 file:rounded-lg file:border file:border-slate-200 file:bg-slate-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-100"
              />
              <Button
                size="sm"
                variant="danger"
                disabled={!backupFile || restoreMutation.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      "Remplacer la base actuelle par cette sauvegarde ? Une copie de secours (.pre-restore.bak) sera conservée."
                    )
                  ) {
                    restoreMutation.mutate();
                  }
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                Restaurer
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function LogsTab() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = React.useState("");

  const { data: logs = [] } = useQuery({
    queryKey: ["logs"],
    queryFn: () => api.getLogs(150),
    refetchInterval: 5000,
  });

  const clearMutation = useMutation({
    mutationFn: api.clearLogs,
    onSuccess: () => {
      toast.success("Journaux vidés");
      queryClient.invalidateQueries({ queryKey: ["logs"] });
    },
  });

  const filtered = statusFilter ? logs.filter((l) => l.status === statusFilter) : logs;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="w-44"
        >
          <option value="">Tous les statuts</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="INFO">INFO</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="FAILED">FAILED</option>
        </Select>
        <Button variant="outline" size="sm" onClick={() => clearMutation.mutate()}>
          <Trash2 className="h-3.5 w-3.5" /> Vider les journaux
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="max-h-[520px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 border-b border-slate-100 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Horodatage</th>
                <th className="px-4 py-2.5">Statut</th>
                <th className="px-4 py-2.5">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/60">
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-slate-500">
                    {log.timestamp.replace("T", " ").slice(0, 19)}
                  </td>
                  <td className="px-4 py-2">
                    <Badge
                      variant={
                        log.status === "SUCCESS"
                          ? "success"
                          : log.status === "FAILED"
                          ? "danger"
                          : log.status === "IN_PROGRESS"
                          ? "warning"
                          : "neutral"
                      }
                    >
                      {log.status}
                    </Badge>
                  </td>
                  <td className="px-4 py-2 text-slate-800">{log.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
