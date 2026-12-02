import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { api } from "@/lib/api";
import { sortCategoriesAlpha } from "@/lib/format";
import { AppShell, type ViewId } from "@/components/AppShell";
import { DashboardView } from "@/views/DashboardView";
import { TransactionsView } from "@/views/TransactionsView";
import { BudgetsView } from "@/views/BudgetsView";
import { EpargneView } from "@/views/EpargneView";
import { CreditsView } from "@/views/CreditsView";
import { SynthesisView } from "@/views/SynthesisView";
import { ConfigView } from "@/views/ConfigView";
import { LoginView } from "@/views/LoginView";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function MainApp() {
  const qc = useQueryClient();
  const [activeView, setActiveView] = React.useState<ViewId>("dashboard");
  const [year, setYear] = React.useState<number>(() => new Date().getFullYear());
  const [triagePreset, setTriagePreset] = React.useState(false);

  const { data: authStatus, isLoading: isAuthLoading } = useQuery({
    queryKey: ["auth-status"],
    queryFn: api.getAuthStatus,
    staleTime: 60_000,
  });

  React.useEffect(() => {
    const handleUnauthorized = () => {
      qc.invalidateQueries({ queryKey: ["auth-status"] });
    };
    window.addEventListener("compteapp:unauthorized", handleUnauthorized);
    return () => window.removeEventListener("compteapp:unauthorized", handleUnauthorized);
  }, [qc]);

  const isAuthenticated = authStatus ? !authStatus.auth_enabled || authStatus.authenticated : false;

  const { data: stats, isLoading } = useQuery({
    queryKey: ["stats", year],
    queryFn: () => api.getStats(year),
    enabled: isAuthenticated,
  });

  const accounts = stats?.accounts ?? [];
  const categories = React.useMemo(
    () => sortCategoriesAlpha(stats?.categories ?? []),
    [stats?.categories]
  );
  const availableYears = stats?.available_years ?? [year];

  if (isAuthLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Chargement…
      </div>
    );
  }

  if (authStatus?.auth_enabled && !authStatus.authenticated) {
    return (
      <LoginView
        totpEnabled={authStatus.totp_enabled}
        onSuccess={() => {
          qc.invalidateQueries({ queryKey: ["auth-status"] });
        }}
      />
    );
  }

  const handleOpenTriage = () => {
    setTriagePreset(true);
    setActiveView("transactions");
  };

  const handleLogout = async () => {
    await api.logout();
    qc.clear();
    qc.invalidateQueries({ queryKey: ["auth-status"] });
  };

  return (
    <AppShell
      activeView={activeView}
      onSelectView={(v) => {
        if (v !== "transactions") setTriagePreset(false);
        setActiveView(v);
      }}
      year={year}
      onYearChange={setYear}
      availableYears={availableYears}
      authEnabled={Boolean(authStatus?.auth_enabled)}
      onLogout={handleLogout}
    >
      {activeView === "dashboard" && (
        <DashboardView
          stats={stats}
          isLoading={isLoading}
          year={year}
          onOpenTriage={handleOpenTriage}
        />
      )}
      {activeView === "transactions" && (
        <TransactionsView
          accounts={accounts}
          categories={categories}
          year={year}
          initialTriage={triagePreset}
        />
      )}
      {activeView === "budgets" && <BudgetsView stats={stats} year={year} />}
      {activeView === "epargne" && <EpargneView stats={stats} year={year} />}
      {activeView === "credits" && <CreditsView stats={stats} />}
      {activeView === "synthesis" && <SynthesisView stats={stats} year={year} />}
      {activeView === "config" && <ConfigView />}
    </AppShell>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MainApp />
      <Toaster position="bottom-right" richColors />
    </QueryClientProvider>
  );
}
