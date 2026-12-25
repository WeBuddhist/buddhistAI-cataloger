import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cleanName, hasTibetan } from '../utils';
import { useT } from '../i18n';

// Longer than any name: a selection past this is someone reading, not picking a name.
const MAX_SELECTION = 80;
// Past this many matches the word is too common to step through; marking more only slows the page.
const MAX_MATCHES = 1000;

/** Where `query` occurs in `content`, without overlaps, at most MAX_MATCHES of them. */
function findAll(content: string, query: string): number[] {
  const found: number[] = [];
  if (!query) return found;
  for (let i = content.indexOf(query); i >= 0 && found.length < MAX_MATCHES; i = content.indexOf(query, i + query.length)) {
    found.push(i);
  }
  return found;
}

type Piece = { start: number; end: number; evidence: boolean; match: number };

/** The text cut where the evidence or a match starts or ends; `match` is the match's number, or -1. */
function cut(length: number, evidence: [number, number] | null, matches: number[], matchLength: number): Piece[] {
  const edges = new Set([0, length]);
  if (evidence) evidence.forEach((e) => edges.add(e));
  matches.forEach((m) => {
    edges.add(m);
    edges.add(m + matchLength);
  });
  const sorted = [...edges].sort((a, b) => a - b);
  const pieces: Piece[] = [];
  let m = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    const [start, end] = [sorted[i], sorted[i + 1]];
    while (m < matches.length && matches[m] + matchLength <= start) m++;
    const inMatch = m < matches.length && matches[m] <= start;
    pieces.push({
      start,
      end,
      evidence: evidence !== null && start >= evidence[0] && end <= evidence[1],
      match: inMatch ? m : -1,
    });
  }
  return pieces;
}

/**
 * The text, with the model's evidence marked. Selecting a name in it offers to search BDRC for it;
 * the find box marks a word wherever it occurs in the text.
 */
export default function TextView({
  content,
  evidence,
  focusEvidence,
  onSearchName,
}: Readonly<{
  content: string;
  evidence: string | null;
  /** Goes up by one each time the evidence should be scrolled to. */
  focusEvidence: number;
  onSearchName: (name: string) => void;
}>) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const markRef = useRef<HTMLElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState('');

  useEffect(() => {
    if (focusEvidence > 0) markRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focusEvidence]);

  useEffect(() => {
    const onSelect = () => {
      const selection = window.getSelection();
      if (!selection || selection.isCollapsed) {
        setPicked('');
        return;
      }
      const inText =
        textRef.current?.contains(selection.anchorNode) && textRef.current.contains(selection.focusNode);
      const name = inText ? cleanName(selection.toString()) : '';
      setPicked(name.length <= MAX_SELECTION && hasTibetan(name) ? name : '');
    };
    document.addEventListener('selectionchange', onSelect);
    return () => document.removeEventListener('selectionchange', onSelect);
  }, []);

  // Which half of the text the reader is in: the jump button goes the other way.
  // 'none' when the text fits without scrolling, so there is nowhere to jump.
  const [half, setHalf] = useState<'none' | 'top' | 'bottom'>('none');
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollHeight - el.clientHeight;
      if (max <= 1) setHalf('none');
      else setHalf(el.scrollTop > max / 2 ? 'bottom' : 'top');
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    // A new text or a resized window changes how far there is to scroll.
    const resize = new ResizeObserver(update);
    resize.observe(el);
    if (textRef.current) resize.observe(textRef.current);
    return () => {
      el.removeEventListener('scroll', update);
      resize.disconnect();
    };
  }, []);

  // Find in text. Deferred, so typing stays quick in a long text.
  const [query, setQuery] = useState('');
  const word = useDeferredValue(query.trim());
  const matches = useMemo(() => findAll(content, word), [content, word]);
  const [current, setCurrent] = useState(0);
  // A new word starts again from its first match.
  const [currentFor, setCurrentFor] = useState(word);
  if (currentFor !== word) {
    setCurrentFor(word);
    setCurrent(0);
  }

  useEffect(() => {
    if (matches.length === 0) return;
    textRef.current
      ?.querySelector(`[data-match="${current}"]`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [matches, current]);

  const step = (by: number) => {
    if (matches.length > 0) setCurrent((c) => (c + by + matches.length) % matches.length);
  };
  const clearFind = () => {
    setQuery('');
    findRef.current?.focus();
  };

  const at = evidence ? content.indexOf(evidence) : -1;
  const evidenceSpan: [number, number] | null = evidence && at >= 0 ? [at, at + evidence.length] : null;
  const pieces = useMemo(
    () => cut(content.length, evidenceSpan, matches, word.length),
    // evidenceSpan is rebuilt each render; its two numbers are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content.length, evidenceSpan?.[0], evidenceSpan?.[1], matches, word.length],
  );

  const jump = () => {
    const el = scrollRef.current;
    el?.scrollTo({ top: half === 'bottom' ? 0 : el.scrollHeight, behavior: 'smooth' });
  };

  const finding = word.length > 0;
  const counter = matches.length >= MAX_MATCHES ? `${MAX_MATCHES}+` : String(matches.length);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-gray-200 bg-gray-50 px-3 text-sm text-gray-500 sm:gap-3 sm:px-4">
        <div className="flex h-7 w-60 min-w-0 shrink items-center rounded-md border border-gray-300 bg-white focus-within:border-blue-500 focus-within:ring-[3px] focus-within:ring-blue-500/30 sm:w-72">
          <Search className="ml-2 h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
          <input
            ref={findRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                step(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape' && query) {
                e.preventDefault();
                setQuery('');
              }
            }}
            placeholder={t('textView.find')}
            aria-label={t('textView.find')}
            className="h-full min-w-0 flex-1 bg-transparent px-1.5 font-monlam text-sm text-gray-900 outline-none placeholder:text-gray-400"
          />
          {finding && (
            <>
              {matches.length > 0 ? (
                <span className="shrink-0 px-1 text-xs tabular-nums text-gray-500" aria-live="polite">
                  {current + 1} / {counter}
                </span>
              ) : (
                <span className="shrink-0 px-1 text-xs font-medium text-red-600" aria-live="polite">
                  {t('textView.notFound')}
                </span>
              )}
              <FindButton label={t('textView.previousMatch')} disabled={matches.length === 0} onClick={() => step(-1)}>
                <ChevronUp className="h-4 w-4" />
              </FindButton>
              <FindButton label={t('textView.nextMatch')} disabled={matches.length === 0} onClick={() => step(1)}>
                <ChevronDown className="h-4 w-4" />
              </FindButton>
              <FindButton label={t('textView.clearFind')} onClick={clearFind}>
                <X className="h-3.5 w-3.5" />
              </FindButton>
            </>
          )}
        </div>
        <div className="flex min-w-0 flex-1 items-center">
          {picked ? (
            <Button
              size="sm"
              // Keep the selection when pressed, so the name is still there to search.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onSearchName(picked)}
              className="h-7 min-w-0 cursor-pointer bg-blue-600 text-white hover:bg-blue-700"
            >
              <Search /> {t('textView.search')} <span className="truncate font-monlam">{picked}</span>
            </Button>
          ) : (
            <span className="hidden truncate xl:inline">{t('textView.selectHint')}</span>
          )}
        </div>
        {half !== 'none' && (
          <button
            type="button"
            onClick={jump}
            // On a phone the arrow alone, its words on hover and for screen readers.
            aria-label={t(half === 'bottom' ? 'textView.toTop' : 'textView.toEnd')}
            title={t(half === 'bottom' ? 'textView.toTop' : 'textView.toEnd')}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
          >
            {half === 'bottom' ? (
              <>
                <ArrowUpToLine className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t('textView.toTop')}</span>
              </>
            ) : (
              <>
                <ArrowDownToLine className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t('textView.toEnd')}</span>
              </>
            )}
          </button>
        )}
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div ref={textRef} lang="bo" className="mx-auto max-w-3xl whitespace-pre-wrap break-words font-monlam text-base leading-[2.1] text-gray-900 xl:text-lg xl:leading-[2.2]">
          {pieces.map(({ start, end, evidence: inEvidence, match }) => {
            const text = content.slice(start, end);
            // The evidence keeps its ref on whichever piece it starts with, so it can still be scrolled to.
            const ref = start === evidenceSpan?.[0] ? markRef : undefined;
            if (match >= 0) {
              const isCurrent = match === current;
              return (
                <mark
                  key={start}
                  ref={ref}
                  data-match={match}
                  // One color family, the current match darker; yellow stays the evidence's own.
                  className={`rounded-sm text-gray-900 ${isCurrent ? 'bg-sky-300' : 'bg-sky-100'}`}
                >
                  {text}
                </mark>
              );
            }
            if (inEvidence) {
              return (
                <mark key={start} ref={ref} className={`rounded bg-amber-200 text-gray-900 ${finding ? '' : 'px-0.5'}`}>
                  {text}
                </mark>
              );
            }
            return <span key={start}>{text}</span>;
          })}
        </div>
      </div>
    </div>
  );
}

function FindButton({
  label,
  disabled,
  onClick,
  children,
}: Readonly<{ label: string; disabled?: boolean; onClick: () => void; children: ReactNode }>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      // Keep typing in the box after a click.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-800 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}
