export const pct = (value: number | null | undefined, digits = 0): string =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;

export const num = (value: number | null | undefined): string => (value === null || value === undefined ? "—" : value.toLocaleString());

export const date = (value: string | Date | null | undefined): string => {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleDateString("fa-IR", { year: "numeric", month: "short", day: "numeric" });
};

export const dateTime = (value: string | Date | null | undefined): string =>
  value ? new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

export const relativeDays = (value: string | Date | null | undefined): string => {
  if (!value) return "هرگز";
  const days = Math.round((Date.now() - new Date(value).getTime()) / 86_400_000);
  if (days <= 0) return "امروز";
  if (days === 1) return "دیروز";
  if (days < 30) return `${days} روز پیش`;
  const months = Math.round(days / 30);
  return months === 1 ? "یک ماه پیش" : `${months} ماه پیش`;
};

export const monthLabel = (ym: string): string => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });
};

export const titleCase = (id: string): string => id.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
