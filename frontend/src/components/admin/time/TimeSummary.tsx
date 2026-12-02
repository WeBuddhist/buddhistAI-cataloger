import { Info } from 'lucide-react';
import type { ActiveTimeStats } from '@/api/outliner';
import { formatDay, formatDuration, formatShortDuration } from './format';

function Tile({
  label,
  value,
  detail,
}: Readonly<{ label: string; value: string; detail?: string }>) {
  return (
    <div className="rounded-xl border border-stone-200/80 bg-white p-5 shadow-sm">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
      {detail && <p className="mt-1.5 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

function averageDetail(averaged: number, perSegment: number | null) {
  if (!averaged) return 'No finished, fully recorded documents yet';
  const docs = `Average of ${averaged} ${averaged === 1 ? 'document' : 'documents'}`;
  return perSegment ? `${docs} · ${formatShortDuration(perSegment)} per segment` : docs;
}

/** The four headline numbers and how they are counted. */
export function TimeSummary({ data }: Readonly<{ data: ActiveTimeStats }>) {
  const { summary } = data;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Time worked"
          value={formatDuration(summary.seconds)}
          detail="Outlining and reviewing, in this period"
        />
        <Tile
          label="Outlining one document"
          value={formatDuration(summary.annotation.avg_seconds)}
          detail={averageDetail(summary.annotation.averaged, summary.annotation.avg_segment_seconds)}
        />
        <Tile
          label="Reviewing one document"
          value={formatDuration(summary.review.avg_seconds)}
          detail={averageDetail(summary.review.averaged, summary.review.avg_segment_seconds)}
        />
        <Tile
          label="Documents worked on"
          value={summary.documents.toLocaleString()}
          detail={`${summary.annotation.finished} submitted · ${summary.review.finished} approved`}
        />
      </div>

      <details className="group rounded-xl border border-stone-200/80 bg-white px-5 py-3 text-sm shadow-sm">
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-foreground">
          <Info className="h-4 w-4 text-muted-foreground" aria-hidden />
          How is time counted?
          <span className="ml-auto text-xs text-muted-foreground group-open:hidden">Show</span>
          <span className="ml-auto hidden text-xs text-muted-foreground group-open:inline">Hide</span>
        </summary>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-muted-foreground">
          <li>
            Only <strong className="text-foreground">active time</strong> counts: the document is open on screen and
            the person moved the mouse, typed or scrolled in the last 5 minutes. Breaks and other tabs are not counted.
          </li>
          <li>
            <strong className="text-foreground">Outlining</strong> counts while the annotator works on the document,
            and again only if the reviewer sends segments back to fix.
          </li>
          <li>
            <strong className="text-foreground">Reviewing</strong> counts while segments are waiting for the
            reviewer&apos;s decision. Opening finished work just to look adds nothing.
          </li>
          <li>
            The <strong className="text-foreground">averages</strong> use finished documents only (outlining:
            submitted; reviewing: approved), each with its whole time. &ldquo;Per segment&rdquo; makes long and short
            volumes comparable.
          </li>
          <li>
            Time recording began{data.recording_since ? ` on ${formatDay(data.recording_since)}` : ' with this release'}.
            Documents started before then are marked <em>Partly recorded</em> and left out of the averages.
          </li>
        </ul>
      </details>
    </div>
  );
}
