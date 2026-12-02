import type { ActiveTimeSide, ActiveTimeStats } from '@/api/outliner';
import { formatDuration, formatShortDuration } from './format';
import { InfoHint } from './InfoHint';
import { SHORT_MAX_SEGMENTS, ShortLong } from './ShortLong';

type Row = {
  label: string;
  note: string;
  hint?: string;
  value: (side: ActiveTimeSide, role: 'outlining' | 'reviewing') => React.ReactNode;
};

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

const PEOPLE_NOUN = { outlining: ['annotator', 'annotators'], reviewing: ['reviewer', 'reviewers'] } as const;

const DOCUMENT_HINT =
  `The average time for one finished document, split by size so long volumes do not mix with short ones: ` +
  `short = up to ${SHORT_MAX_SEGMENTS} segments, long = more than ${SHORT_MAX_SEGMENTS}. ` +
  'The number next to each time is how many documents it is based on: a figure from 1 or 2 documents is only a rough guide.'

const SEGMENT_HINT =
  'All the time spent on the finished documents, divided by all their segments. A 60-segment volume counts 60 ' +
  'times as much as a 1-segment one, so long and short volumes are compared fairly. ' +
  'Example: 2 documents, 10 segments in 30m and 50 segments in 150m: 180m / 60 segments = 3m per segment.'

const ROWS: Row[] = [
  {
    label: 'Time spent',
    note: 'all active time in this period',
    value: (s) => formatDuration(s.seconds),
  },
  {
    label: 'Documents finished',
    note: 'with recorded time · outlining: submitted · reviewing: approved',
    value: (s) => s.finished.toLocaleString(),
  },
  {
    label: 'One document takes',
    note: `average · short: up to ${SHORT_MAX_SEGMENTS} segments, long: more`,
    hint: DOCUMENT_HINT,
    value: (s) => <ShortLong short={s.short} long={s.long} size="lg" />,
  },
  {
    label: 'Per segment',
    note: 'time on finished documents ÷ their segments',
    hint: SEGMENT_HINT,
    value: (s) => formatShortDuration(s.avg_segment_seconds),
  },
  {
    label: 'People',
    note: 'who worked in this period',
    value: (s, role) => {
      if (!s.people) return '—';
      const [one, many] = PEOPLE_NOUN[role];
      return plural(s.people, one, many);
    },
  },
];

function ColumnHeader({ label, dot }: Readonly<{ label: string; dot: string }>) {
  return (
    <th className="px-5 py-3 text-right">
      <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
        <span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden />
        {label}
      </span>
    </th>
  );
}

/** The headline figures as one small table: measures down the side, outlining and reviewing across. */
export function TimeSummary({ data }: Readonly<{ data: ActiveTimeStats }>) {
  const { annotation, review } = data.summary;
  const based = `Based on ${annotation.averaged} outlined and ${review.averaged} reviewed documents; documents started before time recording began are left out.`;

  return (
    <section className="rounded-2xl border border-border/70 bg-white shadow-sm">
      <table className="w-full border-collapse text-sm">
        <thead className="border-b border-stone-200 bg-stone-50/80 [&_th:first-child]:rounded-tl-2xl [&_th:last-child]:rounded-tr-2xl">
          <tr>
            <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Summary for this period
            </th>
            <ColumnHeader label="Outlining" dot="bg-blue-500" />
            <ColumnHeader label="Reviewing" dot="bg-amber-500" />
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr key={row.label} className="border-b border-stone-100 last:border-0">
              <td className="px-5 py-3.5">
                <p className="flex items-center gap-1.5 font-medium text-foreground">
                  {row.label}
                  {row.hint && <InfoHint text={`${row.hint} ${based}`} align="left" />}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">{row.note}</p>
              </td>
              <td className="px-5 py-3.5 text-right text-lg font-semibold tabular-nums text-foreground">
                {row.value(annotation, 'outlining')}
              </td>
              <td className="px-5 py-3.5 text-right text-lg font-semibold tabular-nums text-foreground">
                {row.value(review, 'reviewing')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
