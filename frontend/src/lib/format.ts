export const MONTH_NAMES_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

export const MONTH_SHORT_FR = [
  "Jan",
  "Fév",
  "Mar",
  "Avr",
  "Mai",
  "Juin",
  "Juil",
  "Août",
  "Sep",
  "Oct",
  "Nov",
  "Déc",
];

export function formatCurrency(value: number | null | undefined, showSign = false): string {
  const num = Number(value ?? 0);
  const formatted = new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
  if (showSign && num > 0) {
    return `+${formatted}`;
  }
  return formatted;
}

export function formatPercent(value: number | null | undefined): string {
  const num = Number(value ?? 0);
  return `${num.toFixed(1).replace(".", ",")} %`;
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }
  return dateStr;
}

export function shortAccountName(label: string | null | undefined): string {
  if (!label) return "";
  const idx = label.indexOf(" - ");
  return idx !== -1 ? label.slice(idx + 3) : label;
}

export function sortCategoriesAlpha<T extends { name: string }>(categories: T[]): T[] {
  return [...categories].sort((a, b) =>
    a.name.localeCompare(b.name, "fr", { sensitivity: "base" })
  );
}
