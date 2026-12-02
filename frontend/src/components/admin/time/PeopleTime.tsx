import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ActiveTimePersonRow, ActiveTimeRole } from '@/api/outliner';
import { formatDuration, formatShortDuration } from './format';

type SortField = 'name' | 'documents' | 'finished' | 'seconds' | 'avg_seconds' | 'avg_segment_seconds';
type SortDir = 'asc' | 'desc';

const TABS: { role: ActiveTimeRole; label: string }[] = [
  { role: 'annotator', label: 'Outlining' },
  { role: 'reviewer', label: 'Reviewing' },
];

const NO_AVERAGE = 'No finished, fully recorded documents yet';

function SortHeader({
  field,
  label,
  hint,
  sort,
  onSort,
  alignRight = true,
}: Readonly<{
  field: SortField;
  label: string;
  hint?: string;
  sort: { field: SortField; dir: SortDir };
  onSort: (f: SortField) => void;
  alignRight?: boolean;
}>) {
  let icon = <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />;
  if (sort.field === field) {
    icon = sort.dir === 'desc' ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />;
  }
  return (
    <th className={`px-4 py-3 ${alignRight ? 'text-right' : ''}`} title={hint}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
      >
        {label}
        {icon}
      </button>
    </th>
  );
}

/** People, one tab per kind of work. Clicking a name shows only that person's work. */
export function PeopleTime({
  people,
  onSelectPerson,
}: Readonly<{ people: ActiveTimePersonRow[]; onSelectPerson: (userId: string) => void }>) {
  const [role, setRole] = useState<ActiveTimeRole>('annotator');
  const [sort, setSort] = useState<{ field: SortField; dir: SortDir }>({ field: 'seconds', dir: 'desc' });

  const counts = useMemo(
    () => ({
      annotator: people.filter((p) => p.role === 'annotator').length,
      reviewer: people.filter((p) => p.role === 'reviewer').length,
    }),
    [people],
  );

  const rows = useMemo(() => {
    const dir = sort.dir === 'desc' ? -1 : 1;
    return people
      .filter((p) => p.role === role)
      .sort((a, b) => {
        if (sort.field === 'name') return dir * a.name.localeCompare(b.name);
        // People without an average always sort last.
        const av = a[sort.field] ?? null;
        const bv = b[sort.field] ?? null;
        if (av === null) return bv === null ? 0 : 1;
        if (bv === null) return -1;
        return dir * (av - bv);
      });
  }, [people, role, sort]);

  const maxAvg = Math.max(0, ...rows.map((r) => r.avg_seconds ?? 0));

  const onSort = (field: SortField) =>
    setSort((s) => (s.field === field ? { field, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { field, dir: field === 'name' ? 'asc' : 'desc' }));

  return (
    <section className="rounded-2xl border border-border/70 bg-card/95 p-6 shadow-elegant">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold tracking-tight text-foreground">People</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            How much each person worked, and how long one document takes them. Click a name to see only their documents.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-1" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.role}
              type="button"
              role="tab"
              aria-selected={role === tab.role}
              onClick={() => setRole(tab.role)}
              className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${
                role === tab.role ? 'bg-white text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{counts[tab.role]}</span>
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-200/80 bg-stone-50/40 py-12 text-center text-sm text-muted-foreground">
          No {role === 'annotator' ? 'outlining' : 'reviewing'} time in this period.
        </p>
      ) : (
        <div className="max-h-[min(640px,60vh)] overflow-auto rounded-lg border border-stone-200/80 bg-white/60">
          <table className="w-full min-w-[44rem] border-collapse text-sm">
            <thead className="sticky top-0 z-[1] bg-stone-50/95 shadow-[0_1px_0_0_rgb(231_229_228)] backdrop-blur-sm">
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <SortHeader field="name" label="Name" sort={sort} onSort={onSort} alignRight={false} />
                <SortHeader
                  field="documents"
                  label="Worked on"
                  hint="Documents they spent time on in this period"
                  sort={sort}
                  onSort={onSort}
                />
                <SortHeader
                  field="finished"
                  label="Finished"
                  hint={role === 'annotator' ? 'Documents they submitted in this period' : 'Documents they approved in this period'}
                  sort={sort}
                  onSort={onSort}
                />
                <SortHeader
                  field="seconds"
                  label="Time worked"
                  hint="All their active time in this period"
                  sort={sort}
                  onSort={onSort}
                />
                <SortHeader
                  field="avg_seconds"
                  label="Per document"
                  hint="Average time for one finished document"
                  sort={sort}
                  onSort={onSort}
                />
                <SortHeader
                  field="avg_segment_seconds"
                  label="Per segment"
                  hint="Average time per segment: fair between long and short volumes"
                  sort={sort}
                  onSort={onSort}
                />
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.user_id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50/80">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => onSelectPerson(p.user_id)}
                      className="text-left font-medium text-foreground underline-offset-2 hover:text-blue-700 hover:underline"
                      title={`Show only ${p.name}'s documents`}
                    >
                      {p.name}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.documents.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{p.finished.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatDuration(p.seconds)}</td>
                  <td className="px-4 py-3" title={p.avg_seconds == null ? NO_AVERAGE : undefined}>
                    <div className="flex items-center justify-end gap-3">
                      {p.avg_seconds != null && maxAvg > 0 && (
                        <div className="hidden h-2 w-24 rounded-full bg-stone-100 md:block" aria-hidden>
                          <div
                            className="h-2 rounded-full bg-blue-500"
                            style={{ width: `${Math.max(4, (p.avg_seconds / maxAvg) * 100)}%` }}
                          />
                        </div>
                      )}
                      <span className="w-16 text-right font-medium tabular-nums text-foreground">
                        {formatDuration(p.avg_seconds)}
                      </span>
                    </div>
                  </td>
                  <td
                    className="px-4 py-3 text-right tabular-nums"
                    title={p.avg_segment_seconds == null ? NO_AVERAGE : undefined}
                  >
                    {formatShortDuration(p.avg_segment_seconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
