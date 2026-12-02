import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import type { ActiveTimeDocumentRow } from '@/api/outliner';
import { Input } from '@/components/ui/input';
import { formatDuration, STATUS_LABEL } from './format';
import { InfoHint } from './InfoHint';

const PAGE = 50;
const PARTLY_HINT =
  'Work on this document began before time recording started, so its time is incomplete and it is left out of the averages.';

function StatusBadge({ status }: Readonly<{ status: string | null }>) {
  const s = STATUS_LABEL[status ?? ''] ?? { label: status ?? '—', tone: 'bg-stone-100 text-stone-700 ring-stone-200' };
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${s.tone}`}>
      {s.label}
    </span>
  );
}

/** One side of a task: time, who, and whether it is finished or only partly recorded. */
function WorkCell({
  seconds,
  person,
  finished,
  partly,
  finishedLabel,
}: Readonly<{ seconds: number; person: string | null; finished: boolean; partly: boolean; finishedLabel: string }>) {
  if (!seconds && !person) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex flex-col gap-0.5">
      <span className="font-medium tabular-nums text-foreground">{seconds ? formatDuration(seconds) : '—'}</span>
      <span className="text-xs text-muted-foreground">
        {person ?? 'Not assigned'}
        {finished && !partly && <> · {finishedLabel}</>}
      </span>
      {partly && seconds > 0 && (
        <span className="mt-0.5 inline-flex w-fit items-center gap-1 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-600">
          Partly recorded
          <InfoHint text={PARTLY_HINT} align="left" />
        </span>
      )}
    </div>
  );
}

/** Each document's whole time: outlining and reviewing side by side, with its size. */
export function DocumentsTime({
  documents,
  total,
}: Readonly<{ documents: ActiveTimeDocumentRow[]; total: number }>) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<string>('all');
  const [shown, setShown] = useState(PAGE);

  const statuses = useMemo(
    () => Array.from(new Set(documents.map((d) => d.status ?? ''))).filter(Boolean),
    [documents],
  );

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter(
      (d) =>
        (status === 'all' || d.status === status) &&
        (!q ||
          [d.filename, d.annotator, d.reviewer].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [documents, query, status]);

  return (
    <section className="rounded-2xl border border-border/70 bg-card/95 p-6 shadow-elegant">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold tracking-tight text-foreground">Documents</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            The whole time each document took, outlining and reviewing. Most recently worked on first.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setShown(PAGE);
              }}
              placeholder="Search document or person"
              className="w-60 bg-white pl-8"
            />
          </div>
          <div className="inline-flex flex-wrap gap-1">
            {['all', ...statuses].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setStatus(s);
                  setShown(PAGE);
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-colors ${
                  status === s
                    ? 'bg-stone-800 text-white ring-stone-800'
                    : 'bg-white text-muted-foreground ring-stone-200 hover:text-foreground'
                }`}
              >
                {s === 'all' ? 'All' : (STATUS_LABEL[s]?.label ?? s)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-200/80 bg-stone-50/40 py-12 text-center text-sm text-muted-foreground">
          {documents.length === 0 ? 'No documents were worked on in this period.' : 'No documents match.'}
        </p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-stone-200/80 bg-white/60">
            <table className="w-full min-w-[48rem] border-collapse text-sm">
              <thead className="bg-stone-50/95 shadow-[0_1px_0_0_rgb(231_229_228)]">
                <tr className="text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3">Document</th>
                  <th className="px-4 py-3 text-right" title="Number of segments (texts) in the document">
                    Size
                  </th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Outlining</th>
                  <th className="px-4 py-3">Reviewing</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, shown).map((d) => (
                  <tr key={d.document_id} className="border-b border-stone-100 align-top last:border-0 hover:bg-stone-50/80">
                    <td className="max-w-[20rem] break-words px-4 py-3">
                      <Link
                        to={`/outliner-admin/documents/${d.document_id}`}
                        className="font-medium text-blue-700 underline-offset-2 hover:underline"
                      >
                        {d.filename || d.document_id}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {d.segments.toLocaleString()} {d.segments === 1 ? 'segment' : 'segments'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="px-4 py-3">
                      <WorkCell
                        seconds={d.annotation_seconds}
                        person={d.annotator}
                        finished={d.annotation_finished}
                        partly={d.annotation_partly_recorded}
                        finishedLabel="submitted"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <WorkCell
                        seconds={d.review_seconds}
                        person={d.reviewer}
                        finished={d.review_finished}
                        partly={d.review_partly_recorded}
                        finishedLabel="approved"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Showing {Math.min(shown, rows.length).toLocaleString()} of {rows.length.toLocaleString()}
              {total > documents.length && ` (latest ${documents.length.toLocaleString()} of ${total.toLocaleString()} documents)`}
            </span>
            {shown < rows.length && (
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE)}
                className="rounded-md border border-stone-200 bg-white px-3 py-1.5 font-medium text-foreground hover:bg-stone-50"
              >
                Show more
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
