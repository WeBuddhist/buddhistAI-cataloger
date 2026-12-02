import { Info } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { formatDay } from './format';
import { SHORT_MAX_SEGMENTS } from './ShortLong';

function Section({ title, children }: Readonly<{ title: string; children: React.ReactNode }>) {
  return (
    <section className="flex flex-col gap-3">
      <h4 className="border-b border-stone-200 pb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </h4>
      {children}
    </section>
  );
}

/** One figure: its name, the formula in a box, and a plain explanation. */
function Figure({ name, formula, children }: Readonly<{ name: string; formula?: string; children: React.ReactNode }>) {
  return (
    <div>
      <p className="font-medium text-foreground">{name}</p>
      {formula && (
        <p className="mt-1 rounded-md bg-stone-100 px-2.5 py-1.5 font-mono text-[12px] leading-relaxed text-stone-800">
          {formula}
        </p>
      )}
      <p className="mt-1 text-muted-foreground">{children}</p>
    </div>
  );
}

/** "How is time counted?": a button that opens how every figure on the page is worked out. */
export function TimeCountingInfo({ recordingSince }: Readonly<{ recordingSince?: string | null }>) {
  const since = recordingSince ? formatDay(recordingSince) : 'the release of this page';
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 shadow-sm transition-colors hover:border-blue-300 hover:bg-blue-100 hover:text-blue-800"
        >
          <Info className="h-4 w-4" aria-hidden />
          How is time counted?
          <span className="text-xs font-normal text-blue-600/80">(click to read)</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>How is time counted?</DialogTitle>
          <DialogDescription>
            How the time is recorded, and how every figure on this page is worked out from it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-6 text-sm">
          <Section title="1. How time is recorded">
            <Figure name="Only active time">
              A second counts when the document is open on screen, the browser tab is in front, and the person moved the
              mouse, typed, clicked or scrolled in the last 5 minutes. Breaks, other tabs and a window left open are not
              counted. The time is saved about once a minute and when the person leaves the document.
            </Figure>
            <Figure name="Whose time counts">
              <strong className="font-medium text-foreground">Outlining:</strong> the document&apos;s annotator, while
              outlining it, and again only if the reviewer sends segments back to fix.{' '}
              <strong className="font-medium text-foreground">Reviewing:</strong> the document&apos;s reviewer, while
              segments wait for a decision. Opening approved or skipped work, or a document that is not yours, adds
              nothing.
            </Figure>
            <Figure name="Recording began">
              On {since}. Work done before then was never recorded.
            </Figure>
          </Section>

          <Section title="2. Summary for this period">
            <Figure name="Time spent" formula="sum of all active time on the days from the start date to the end date">
              Added up separately for outlining (all annotators) and reviewing (all reviewers).
            </Figure>
            <Figure
              name="Documents finished"
              formula="documents whose part is done, and whose last day of recorded work falls in the period"
            >
              Outlining is done when the document is submitted (In review or Approved); reviewing is done when it is
              approved. Only documents with recorded time are counted, so this can be lower than on the Statistics page.
            </Figure>
            <Figure
              name="One document takes"
              formula="sum of the whole time of each finished document ÷ number of those documents"
            >
              Worked out separately for short documents (up to {SHORT_MAX_SEGMENTS} segments) and long ones (more than{' '}
              {SHORT_MAX_SEGMENTS}), so long volumes do not mix with short ones. &ldquo;Whole time&rdquo; means every day
              spent on it, also days before the period. The number of documents each figure is based on is shown next to
              it; a figure from 1 or 2 documents is only a rough guide.
            </Figure>
            <Figure
              name="Per segment"
              formula="whole time of the finished documents ÷ total segments in those documents"
            >
              One fair number for long and short volumes together: a 60-segment volume weighs 60 times as much as a
              1-segment one. Example: 30m on 10 segments and 150m on 50 segments → 180m ÷ 60 = 3m per segment.
            </Figure>
            <Figure name="People" formula="number of different people with any time in the period" >
              Annotators for outlining, reviewers for reviewing.
            </Figure>
          </Section>

          <Section title="3. People table">
            <Figure name="Worked on">Documents the person spent any time on in the period.</Figure>
            <Figure name="Finished, Time worked, Per document, Per segment">
              The same formulas as in the summary, using only that person&apos;s documents and time.
            </Figure>
          </Section>

          <Section title="4. Documents table">
            <Figure name="Outlining / Reviewing">
              The whole time the document&apos;s annotator and its reviewer spent on it, all days added up.
              &ldquo;submitted&rdquo; or &ldquo;approved&rdquo; under the name means that part is finished.
            </Figure>
            <Figure name="Size">The number of segments the document has now.</Figure>
            <Figure name="Partly recorded">
              Work on the document began before time recording started ({since}), so its time is incomplete. It still
              shows here, but it is left out of &ldquo;One document takes&rdquo; and &ldquo;Per segment&rdquo;.
            </Figure>
          </Section>

          <Section title="5. Good to know">
            <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
              <li>
                A short pause still counts (up to 5 minutes after the last activity); reading for more than 5 minutes
                without touching the mouse or keyboard stops the count until the next movement.
              </li>
              <li>
                When a reviewer sends segments back, the annotator&apos;s fixing time is added to the same document, which
                stays counted as submitted.
              </li>
              <li>Averages need finished documents, so they appear only once work is completed.</li>
            </ul>
          </Section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
