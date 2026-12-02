/** 47s · 12m · 3h 20m — short and readable; no seconds once past a minute. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h}h ${rest}m` : `${h}h`;
}

/** Per-segment figures are small: keep seconds under ten minutes (3m 45s). */
export function formatShortDuration(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  if (s < 600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return formatDuration(s);
}

export function formatDay(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Document statuses in plain words, with a badge tone. */
export const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  active: { label: 'Outlining', tone: 'bg-blue-50 text-blue-800 ring-blue-200' },
  completed: { label: 'In review', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  approved: { label: 'Approved', tone: 'bg-emerald-50 text-emerald-800 ring-emerald-200' },
  skipped: { label: 'Skipped', tone: 'bg-stone-100 text-stone-700 ring-stone-200' },
  deleted: { label: 'Deleted', tone: 'bg-stone-100 text-stone-500 ring-stone-200' },
};
