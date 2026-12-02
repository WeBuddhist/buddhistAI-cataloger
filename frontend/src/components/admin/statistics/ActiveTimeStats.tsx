import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { getActiveTimeStats, type ActiveTimePersonRow } from '@/api/outliner';

const cardPanel =
  'rounded-2xl border border-border/70 bg-card/95 p-6 shadow-elegant backdrop-blur-[2px]';
const th = 'px-4 py-3';
const thNum = 'px-4 py-3 text-right tabular-nums';
const td = 'px-4 py-3';
const tdNum = 'px-4 py-3 text-right tabular-nums';

const HOW_COUNTED =
  'Active time only: the document open in front, with mouse, keyboard or scroll activity in the last 5 minutes. ' +
  'Annotators count while outlining, and after submitting only while fixing segments sent back; reviewers count while segments wait for a decision. ' +
  'Recording started with this release, so documents begun earlier show only the time since then.';

/** 47s, 12m 05s, 3h 20m */
function formatActiveTime(seconds: number | null | undefined): string {
  if (!seconds) return '—';
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

function SectionHeading({ eyebrow, heading }: Readonly<{ eyebrow: string; heading: string }>) {
  return (
    <div className="mb-4 min-w-0 border-l-[3px] border-primary pl-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary">{eyebrow}</p>
      <h3 className="mt-1.5 text-xl font-semibold tracking-tight text-foreground">{heading}</h3>
    </div>
  );
}

function Empty() {
  return (
    <p className="rounded-lg border border-dashed border-stone-200/80 bg-stone-50/40 py-12 text-center text-sm text-muted-foreground">
      No time recorded for this period.
    </p>
  );
}

const ROLE_LABEL: Record<ActiveTimePersonRow['role'], string> = {
  annotator: 'Annotating',
  reviewer: 'Reviewing',
};

/** Time per task on the Statistics page: per person, then per document. */
export function ActiveTimeStats({
  userId,
  startDate,
  endDate,
}: Readonly<{ userId?: string; startDate?: string; endDate?: string }>) {
  const { data, isLoading } = useQuery({
    queryKey: ['outliner-active-time-stats', { userId, startDate, endDate }],
    queryFn: () => getActiveTimeStats(userId, startDate, endDate),
    staleTime: 2 * 60 * 1000,
  });

  // Annotating first, then reviewing; most time first within each.
  const people = useMemo(
    () =>
      [...(data?.people ?? [])].sort((a, b) =>
        a.role === b.role ? b.seconds - a.seconds : a.role === 'annotator' ? -1 : 1,
      ),
    [data],
  );
  const documents = data?.documents ?? [];

  if (isLoading) return null;

  return (
    <>
      <section className={cardPanel}>
        <SectionHeading eyebrow="Time Per Task" heading="Active Time Per Person" />
        <p className="mb-4 text-xs text-muted-foreground">{HOW_COUNTED}</p>
        {people.length === 0 ? (
          <Empty />
        ) : (
          <div className="max-h-[min(640px,60vh)] overflow-auto rounded-lg border border-stone-200/80 bg-white/60">
            <table className="w-full min-w-[24rem] border-collapse text-sm">
              <thead className="sticky top-0 z-[1] shadow-[0_1px_0_0_rgb(231_229_228)]">
                <tr className="border-b border-stone-200 bg-stone-50/95 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                  <th className={th}>Name</th>
                  <th className={th}>Work</th>
                  <th className={thNum}>Documents</th>
                  <th className={thNum}>Total Time</th>
                  <th className={thNum}>Avg Per Document</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr
                    key={`${p.user_id}-${p.role}`}
                    className="border-b border-stone-100 last:border-0 hover:bg-stone-50/80"
                  >
                    <td className={`${td} font-medium text-foreground`}>{p.name}</td>
                    <td className={`${td} text-muted-foreground`}>{ROLE_LABEL[p.role]}</td>
                    <td className={tdNum}>{p.documents.toLocaleString()}</td>
                    <td className={`${tdNum} text-blue-700`}>{formatActiveTime(p.seconds)}</td>
                    <td className={`${tdNum} text-emerald-700`}>
                      {formatActiveTime(p.documents ? p.seconds / p.documents : 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={cardPanel}>
        <SectionHeading eyebrow="Time Per Task" heading="Active Time Per Document" />
        {documents.length === 0 ? (
          <Empty />
        ) : (
          <div className="max-h-[min(640px,60vh)] overflow-auto rounded-lg border border-stone-200/80 bg-white/60">
            <table className="w-full min-w-[40rem] border-collapse text-sm">
              <thead className="sticky top-0 z-[1] shadow-[0_1px_0_0_rgb(231_229_228)]">
                <tr className="border-b border-stone-200 bg-stone-50/95 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur-sm">
                  <th className={th}>Document</th>
                  <th className={th}>Status</th>
                  <th className={th}>Annotator</th>
                  <th className={thNum}>Annotating</th>
                  <th className={th}>Reviewer</th>
                  <th className={thNum}>Reviewing</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((d) => (
                  <tr key={d.document_id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50/80">
                    <td className={`${td} max-w-[18rem] break-words`}>
                      <Link
                        to={`/outliner-admin/documents/${d.document_id}`}
                        className="text-blue-600 underline decoration-blue-600/40 underline-offset-2 hover:text-blue-800"
                      >
                        {d.filename || d.document_id}
                      </Link>
                    </td>
                    <td className={`${td} text-muted-foreground`}>{d.status ?? '—'}</td>
                    <td className={td}>{d.annotator ?? '—'}</td>
                    <td className={`${tdNum} text-blue-700`}>{formatActiveTime(d.annotation_seconds)}</td>
                    <td className={td}>{d.reviewer ?? '—'}</td>
                    <td className={`${tdNum} text-blue-700`}>{formatActiveTime(d.review_seconds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
