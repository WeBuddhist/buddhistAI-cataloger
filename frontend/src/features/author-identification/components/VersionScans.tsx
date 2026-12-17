import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { List, useListRef } from 'react-window';
import { Note, PageRow, RetryButton, type PageRowProps } from '@/features/dedup/components/ScanPanel';
import { useScanList } from '@/features/dedup/hooks/useReview';
import { useProxyHeaders } from '@/features/dedup/hooks/useScanImage';
import { bdrcViewerUrl } from '@/features/dedup/hooks/useScanView';
import { pageWidth } from '@/features/dedup/scanPlace';
import { formatNumber } from '@/features/dedup/utils';
import { useT } from '../i18n';

// Space under each page for its number, and between pages.
const FOOTER_PX = 22;
const GAP_PX = 10;
// Row padding on each side, plus room for a classic (non-overlay) scrollbar.
const ROW_INSET_PX = 12 + 12 + 16;

/**
 * A version's scanned pages, read straight from BDRC (restricted pages through our image
 * proxy, which holds the BDRC key), as the Deduplicator shows them. `children` go at the
 * start of the bar above them.
 */
export default function VersionScans({ imageGroup, children }: Readonly<{ imageGroup: string | null; children?: ReactNode }>) {
  const t = useT();
  const listQuery = useScanList(imageGroup);
  const pages = useMemo(() => listQuery.data?.pages ?? [], [listQuery.data]);
  const getHeaders = useProxyHeaders();
  const listRef = useListRef(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [current, setCurrent] = useState(0);
  const [jump, setJump] = useState('');
  const bdrcUrl = bdrcViewerUrl(imageGroup);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A new volume opens at its first page.
  const [shownGroup, setShownGroup] = useState(imageGroup);
  if (shownGroup !== imageGroup) {
    setShownGroup(imageGroup);
    setCurrent(0);
  }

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

  const goToPage = (n: number) => {
    const index = Math.min(pages.length, Math.max(1, n)) - 1;
    listRef.current?.scrollToRow({ index, align: 'start' });
    setCurrent(index);
  };

  let body: ReactNode;
  if (!imageGroup) body = <Note>{t('scans.none')}</Note>;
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
  else
    body = imageWidth > 0 && (
      <List
        key={imageGroup}
        listRef={listRef}
        className="h-full [scrollbar-gutter:stable]"
        rowCount={pages.length}
        rowHeight={rowHeight}
        rowComponent={PageRow}
        rowProps={rowProps}
        overscanCount={2}
        onRowsRendered={({ startIndex }) => setCurrent(startIndex)}
      />
    );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-gray-200 bg-white px-4 py-1.5 text-sm">
        {children}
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
              placeholder={formatNumber(current + 1)}
              inputMode="numeric"
              aria-label={t('scans.goToPage')}
              title={t('scans.goToPage')}
              className="w-14 rounded-md border border-gray-300 px-1.5 py-1 text-center text-gray-900 placeholder:text-gray-700 focus:border-blue-500 focus:outline-none focus:ring-[3px] focus:ring-blue-500/30"
            />
            / {formatNumber(pages.length)}
          </form>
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
