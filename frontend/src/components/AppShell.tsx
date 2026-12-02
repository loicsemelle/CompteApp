import * as React from "react";
import {
  ArrowLeftRight,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  TableProperties,
  Wallet,
  X,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Input";

export type ViewId =
  | "dashboard"
  | "transactions"
  | "budgets"
  | "epargne"
  | "credits"
  | "synthesis"
  | "config";

interface NavGroup {
  label: string;
  items: { id: ViewId; label: string; icon: React.ReactNode }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Pilotage",
    items: [
      { id: "dashboard", label: "Tableau de bord", icon: <LayoutDashboard className="h-4 w-4" /> },
      { id: "transactions", label: "Transactions", icon: <ArrowLeftRight className="h-4 w-4" /> },
      { id: "budgets", label: "Budgets & Règles", icon: <SlidersHorizontal className="h-4 w-4" /> },
    ],
  },
  {
    label: "Patrimoine",
    items: [
      { id: "epargne", label: "Épargne", icon: <PiggyBank className="h-4 w-4" /> },
      { id: "credits", label: "Crédits", icon: <CreditCard className="h-4 w-4" /> },
      { id: "synthesis", label: "Synthèse annuelle", icon: <TableProperties className="h-4 w-4" /> },
    ],
  },
  {
    label: "Système",
    items: [{ id: "config", label: "Configuration", icon: <Settings className="h-4 w-4" /> }],
  },
];

const VIEW_TITLES: Record<ViewId, string> = {
  dashboard: "Tableau de bord",
  transactions: "Transactions",
  budgets: "Budgets & Catégories",
  epargne: "Épargne",
  credits: "Crédits",
  synthesis: "Synthèse annuelle",
  config: "Configuration & Journaux",
};

interface AppShellProps {
  activeView: ViewId;
  onSelectView: (v: ViewId) => void;
  year: number;
  onYearChange: (y: number) => void;
  availableYears: number[];
  authEnabled?: boolean;
  onLogout?: () => void;
  children: React.ReactNode;
}

export function AppShell({
  activeView,
  onSelectView,
  year,
  onYearChange,
  availableYears,
  authEnabled = false,
  onLogout,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const queryClient = useQueryClient();

  const { data: status } = useQuery({
    queryKey: ["status"],
    queryFn: api.getStatus,
    refetchInterval: (q) =>
      q.state.data?.is_sync_running || q.state.data?.is_update_running ? 2000 : 15000,
  });

  const prevSyncRef = React.useRef<boolean>(false);
  React.useEffect(() => {
    const running = Boolean(status?.is_sync_running);
    if (prevSyncRef.current && !running) {
      queryClient.invalidateQueries();
    }
    prevSyncRef.current = running;
  }, [status?.is_sync_running, queryClient]);

  const syncMutation = useMutation({
    mutationFn: api.triggerSync,
    onSuccess: (res) => {
      toast.success(res.message || "Synchronisation démarrée");
      queryClient.invalidateQueries({ queryKey: ["status"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const lastSyncFormatted = React.useMemo(() => {
    if (!status?.last_sync_time) return "Jamais";
    const d = new Date(status.last_sync_time);
    if (Number.isNaN(d.getTime())) return status.last_sync_time;
    return d.toLocaleString("fr-FR", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [status?.last_sync_time]);

  const statusDotClass = status?.is_sync_running
    ? "bg-amber-500 animate-pulse"
    : status?.last_sync_status === "PARTIAL_FAILED" || status?.last_sync_status === "FAILED"
    ? "bg-rose-500"
    : "bg-emerald-500";

  const statusLabel = status?.is_sync_running
    ? "Synchronisation…"
    : status?.last_sync_status === "PARTIAL_FAILED"
    ? "Sync partielle"
    : status?.last_sync_status === "FAILED"
    ? "Erreur sync"
    : "Synchronisé";

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm">
            <Wallet className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-slate-900">CompteApp</p>
            <p className="text-[11px] text-slate-500">Finances personnelles</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectView(item.id);
                      setMobileOpen(false);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-blue-50 text-blue-700"
                        : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                    )}
                  >
                    <span className={isActive ? "text-blue-600" : "text-slate-400"}>
                      {item.icon}
                    </span>
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-100 px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <span className={cn("h-2 w-2 rounded-full", statusDotClass)} />
            <span>{statusLabel}</span>
          </div>
          {authEnabled && onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              title="Déconnexion"
            >
              <LogOut className="h-3 w-3" />
              <span>Quitter</span>
            </button>
          )}
        </div>
        <p className="mt-1 text-[11px] text-slate-400">Dernière sync : {lastSyncFormatted}</p>
      </div>
    </div>
  );

  const showYearSelector =
    activeView === "dashboard" ||
    activeView === "budgets" ||
    activeView === "epargne" ||
    activeView === "synthesis";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200/80 bg-white lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/35" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-slate-200 bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base font-semibold text-slate-900 sm:text-lg">
              {VIEW_TITLES[activeView]}
            </h1>
          </div>

          <div className="flex items-center gap-2.5">
            {showYearSelector && (
              <Select
                value={year}
                onChange={(e) => onYearChange(Number(e.target.value))}
                className="w-24 text-xs font-medium"
                aria-label="Année"
              >
                {(availableYears.length > 0 ? availableYears : [year]).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            )}
            <Button
              size="sm"
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending || Boolean(status?.is_sync_running)}
            >
              <RefreshCw
                className={cn(
                  "h-3.5 w-3.5",
                  (syncMutation.isPending || status?.is_sync_running) && "animate-spin"
                )}
              />
              <span className="hidden sm:inline">Synchroniser</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto max-w-7xl p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
