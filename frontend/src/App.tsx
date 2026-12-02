import * as React from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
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

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function MainApp() {
  const [activeView, setActiveView] = React.useState<ViewId>("dashboard");
  const [year, setYear] = React.useState<number>(() => new Date().getFullYear());
  const [triagePreset, setTriagePreset] = React.useState(false);

  const { data: stats, isLoading } = useQuery({
    queryKey: ["stats", year],
    queryFn: () => api.getStats(year),
  });

  const accounts = stats?.accounts ?? [];
  const categories = React.useMemo(
    () => sortCategoriesAlpha(stats?.categories ?? []),
    [stats?.categories]
  );
  const availableYears = stats?.available_years ?? [year];

  const handleOpenTriage = () => {
    setTriagePreset(true);
    setActiveView("transactions");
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
