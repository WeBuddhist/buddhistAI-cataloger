import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, ArrowUpToLine, ExternalLink, Loader2 } from 'lucide-react';
import { List, useListRef } from 'react-window';
import { Note, PageRow, RetryButton, type PageRowProps } from '@/features/dedup/components/ScanPanel';
import { pageListImageUrl } from '@/features/dedup/api/scans';
import { loadScanImageAhead, useProxyHeaders } from '@/features/dedup/hooks/useScanImage';
import { bdrcViewerUrl } from '@/features/dedup/hooks/useScanView';
import { pageWidth } from '@/features/dedup/scanPlace';
import { formatNumber } from '@/features/dedup/utils';
import { useT } from '../i18n';
import type { TextVersion } from '../types';
import { useTextScans } from '../useTextScans';

// Space under each page for its number, and between pages.
const FOOTER_PX = 22;
const GAP_PX = 10;
// Row padding on each side, plus room for a classic (non-overlay) scrollbar.
const ROW_INSET_PX = 12 + 12 + 16;
// Pages loaded ahead of the reader, the way they are going.
const AHEAD = 5;
// How long the scans wait for the text to be found before opening at the volume's start.
const FIND_WAIT_MS = 10_000;

/**
 * A version's scanned pages, read straight from BDRC (restricted pages through our image
 * proxy, which holds the BDRC key), as the Deduplicator shows them. They open at the page the
 * text starts on, and jump to its start and end, where its title and colophon usually are.
 * `text` is the version's text when it is the one shown, to find it in the scans by.
 * `children` go at the start of the bar above them.
 */
export default function VersionScans({
  version,
  text,
  children,
}: Readonly<{ version: TextVersion; text: string | null; children?: ReactNode }>) {
  const t = useT();
  const { source, imageGroup, listQuery, pages, range, finding } = useTextScans(version, text);
  const getHeaders = useProxyHeaders();
  const listRef = useListRef(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  // The pages on screen: the first (for the page box) and the last.
  const [seen, setSeen] = useState({ first: 0, last: 0 });
  const seenFirst = useRef(0);
  seenFirst.current = seen.first;
  const hidden = useRef(false);
  // The page the list is about to open at, if it has not opened yet.
  const openTarget = useRef<number | null>(null);
  const [jump, setJump] = useState('');
  const bdrcUrl = bdrcViewerUrl(imageGroup);

  // While another page of the version is shown, this one is hidden and measures 0: the last
  // real size is kept, so the list stays, and on coming back it returns to the page it was on
  // (a hidden element can lose its scroll position).
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      const { width, height } = e.contentRect;
      if (width === 0) {
        hidden.current = true;
        return;
      }
      setBox({ width: Math.floor(width), height: Math.floor(height) });
      if (hidden.current) {
        hidden.current = false;
        const index = openTarget.current ?? seenFirst.current;
        requestAnimationFrame(() => listRef.current?.scrollToRow({ index, align: 'start' }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [listRef]);

  // A new version, or another volume of the book, starts afresh.
  const shown = `${version.id} ${imageGroup}`;
  const [shownKey, setShownKey] = useState(shown);
  if (shownKey !== shown) {
    setShownKey(shown);
    setSeen({ first: 0, last: 0 });
  }

  // The scans open once the text is found (seconds at most), at its first page; they never
  // move by themselves after that. A search that takes too long is not waited for: they open
  // at the volume's first page, and "Start of text" appears when it is found.
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  useEffect(() => {
    if (!finding) return;
    const timer = setTimeout(() => setGaveUp(shown), FIND_WAIT_MS);
    return () => clearTimeout(timer);
  }, [finding, shown]);
  const ready = !finding || gaveUp === shown;

  const imageWidth = Math.max(0, box.width - ROW_INSET_PX);
  // The panel is wide: a book-shaped page as wide as it would not fit on the screen, so
  // each page is at most as tall as the panel.
  const maxImageHeight = Math.max(40, box.height - FOOTER_PX - GAP_PX - 10);
  const rowHeight = useCallback(
    (index: number) => {
      const p = pages[index];
      return Math.ceil((pageWidth(p, imageWidth, maxImageHeight) * p.height) / p.width) + FOOTER_PX + GAP_PX;
    },
    [pages, imageWidth, maxImageHeight],
  );
  const rowProps = useMemo(
    (): PageRowProps => ({
      pages,
      imageGroup: imageGroup ?? '',
      imageWidth,
      maxImageHeight,
      getHeaders,
      pageLabel: (n: number) => t('scans.page', { n: formatNumber(n), total: formatNumber(pages.length) }),
      failedLabel: t('scans.pageFailed'),
      retryLabel: t('scans.retry'),
    }),
    [pages, imageGroup, imageWidth, maxImageHeight, getHeaders, t],
  );

  const showScan = useCallback((index: number) => listRef.current?.scrollToRow({ index, align: 'start' }), [listRef]);
  const goToPage = (n: number) => showScan(Math.min(pages.length, Math.max(1, n)) - 1);

  const listShown = imageWidth > 0 && pages.length > 0 && ready;
  const start = range?.start ?? null;
  // The list opens at the text's first page. Just after it appears it cannot be scrolled yet
  // (react-window sets up its scroll element a moment later), so it stays invisible, is
  // tried again each frame until it can scroll, jumps, and shows itself on the next frame:
  // page 1 is never seen first.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const opening = listShown && openedAt !== shown;
  openTarget.current = opening ? start : null;
  useEffect(() => {
    if (!opening) return;
    if (start == null) {
      setOpenedAt(shown);
      return;
    }
    let frame = requestAnimationFrame(function tryOpen() {
      const list = listRef.current;
      if (list?.element && list.element.clientHeight > 0) {
        list.scrollToRow({ index: start, align: 'start' });
        frame = requestAnimationFrame(() => setOpenedAt(shown));
      } else frame = requestAnimationFrame(tryOpen);
    });
    return () => cancelAnimationFrame(frame);
  }, [opening, start, shown, listRef]);

  // The image a page's row asks for (see PageRow): the same URL, so a page loaded ahead is
  // the one shown.
  const listUrlOf = useCallback(
    (index: number) => {
      const page = pages[index];
      const pixels = pageWidth(page, imageWidth, maxImageHeight) * (globalThis.devicePixelRatio || 1);
      return pageListImageUrl(imageGroup ?? '', page, pixels);
    },
    [pages, imageGroup, imageWidth, maxImageHeight],
  );
  const loadAhead = useCallback(
    (indexes: number[], signal: AbortSignal) => {
      for (const index of indexes) {
        if (index >= 0 && index < pages.length) loadScanImageAhead(listUrlOf(index), imageGroup ?? '', getHeaders, signal);
      }
    },
    [pages.length, listUrlOf, imageGroup, getHeaders],
  );

  // The next pages the way the reader is going; those no longer ahead are dropped if they
  // have not started.
  const previousFirst = useRef(0);
  useEffect(() => {
    if (!listShown) return;
    const down = seen.first >= previousFirst.current;
    previousFirst.current = seen.first;
    const ac = new AbortController();
    const ahead = Array.from({ length: AHEAD }, (_, i) => (down ? seen.last + 1 + i : seen.first - 1 - i));
    loadAhead(ahead, ac.signal);
    return () => ac.abort();
  }, [seen, listShown, loadAhead]);

  // Where the text starts and ends; the whole volume when that is not known.
  const known = range != null;
  const first = range?.start ?? 0;
  const last = known ? range.end : pages.length - 1;
  // Only the way that leads somewhere: at the start, its end; at the end, its start.
  const showStart = pages.length > 0 && seen.first > first;
  const showEnd = pages.length > 0 && last != null && seen.last < last;

  // The pages "Start of text" and "End of text" go to, ready before they are asked for.
  useEffect(() => {
    if (!listShown) return;
    const ac = new AbortController();
    loadAhead([first, ...(last == null ? [] : [last])], ac.signal);
    return () => ac.abort();
  }, [listShown, first, last, loadAhead]);

  let body: ReactNode;
  if (source.looking) body = <Note><Loader2 className="h-5 w-5 animate-spin" /></Note>;
  else if (source.unchosen) body = <Note>{t('scans.chooseVolume')}</Note>;
  else if (!imageGroup) body = <Note>{t('scans.none')}</Note>;
  else if (listQuery.isLoading) body = <Note><Loader2 className="h-5 w-5 animate-spin" /></Note>;
  else if (listQuery.error)
    body = (
      <Note>
        <span className="flex flex-col items-center gap-2">
          {t('scans.loadFailed')}
          <RetryButton label={t('scans.retry')} onClick={() => void listQuery.refetch()} />
        </span>
      </Note>
    );
  else if (pages.length === 0) body = <Note>{t('scans.noPages')}</Note>;
  else if (!ready)
    body = (
      <Note>
        <span className="flex items-center gap-2">
          <Loader2 className="h-5 w-5 animate-spin" /> {t('scans.finding')}
        </span>
      </Note>
    );
  else
    body = listShown && (
      <List
        key={imageGroup}
        listRef={listRef}
        className={`h-full [scrollbar-gutter:stable] ${opening ? 'invisible' : ''}`}
        rowCount={pages.length}
        rowHeight={rowHeight}
        rowComponent={PageRow}
        rowProps={rowProps}
        overscanCount={2}
        // Not while hidden: the list then shows nothing, and the place would be lost.
        onRowsRendered={({ startIndex, stopIndex }) => hidden.current || setSeen({ first: startIndex, last: stopIndex })}
      />
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-1.5 text-sm">
        {children}
        {source.fromBook && (
          <span className="text-gray-500" title={t('scans.fromBookTitle')}>
            {t('scans.fromBook')}
          </span>
        )}
        {source.volumes.length > 1 && (
          <label className="flex items-center gap-1.5 text-gray-600">
            {t('scans.volume')}
            <select
              value={imageGroup ?? ''}
              onChange={(e) => source.choose(e.target.value)}
              className={`cursor-pointer rounded-md border bg-white px-1.5 py-1 tabular-nums text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30 ${
                source.unchosen ? 'border-amber-400' : 'border-gray-300'
              }`}
            >
              {imageGroup == null && (
                <option value="" disabled>
                  {t('scans.pickVolume')}
                </option>
              )}
              {source.volumes.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.number == null ? v.id : formatNumber(v.number)}
                </option>
              ))}
            </select>
          </label>
        )}
        {pages.length > 0 && (
          <form
            className="flex items-center gap-1 tabular-nums text-gray-500"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(jump);
              if (Number.isFinite(n) && n > 0) goToPage(n);
              setJump('');
            }}
          >
            <input
              value={jump}
              onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
              placeholder={formatNumber(seen.first + 1)}
              inputMode="numeric"
              aria-label={t('scans.goToPage')}
              title={t('scans.goToPage')}
              className="w-14 rounded-md border border-gray-300 px-1.5 py-1 text-center text-gray-900 placeholder:text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30"
            />
            / {formatNumber(pages.length)}
          </form>
        )}
        {ready && finding && pages.length > 0 && <span className="text-gray-500">{t('scans.finding')}</span>}
        {range && (
          <span className="tabular-nums text-gray-600" title={range.exact ? undefined : t('scans.textPagesApproxTitle')}>
            {range.end == null
              ? t(range.exact ? 'scans.textFrom' : 'scans.textFromApprox', { from: formatNumber(range.start + 1) })
              : t(range.exact ? 'scans.textPages' : 'scans.textPagesApprox', {
                  from: formatNumber(range.start + 1),
                  to: formatNumber(range.end + 1),
                })}
          </span>
        )}
        {showStart && (
          <JumpButton onClick={() => showScan(first)}>
            <ArrowUpToLine className="h-3.5 w-3.5" /> {t(known ? 'scans.textStart' : 'scans.firstPage')}
          </JumpButton>
        )}
        {showEnd && last != null && (
          <JumpButton onClick={() => showScan(last)}>
            <ArrowDownToLine className="h-3.5 w-3.5" /> {t(known ? 'scans.textEnd' : 'scans.lastPage')}
          </JumpButton>
        )}
        {bdrcUrl && (
          <a
            href={bdrcUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-auto inline-flex shrink-0 items-center gap-1 font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
          >
            {t('scans.openOnBdrc')} <ExternalLink className="h-3.5 w-3.5" />
          </a>
        )}
      </div>
      <div ref={boxRef} className="min-h-0 flex-1 bg-gray-100">
        {body}
      </div>
    </div>
  );
}

function JumpButton({ onClick, children }: Readonly<{ onClick: () => void; children: ReactNode }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-blue-600 underline-offset-2 hover:text-blue-800 hover:underline"
    >
      {children}
    </button>
  );
}
