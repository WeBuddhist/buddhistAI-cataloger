import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchVolume, locateText } from '@/features/dedup/api/volumes';
import { useOutlinePlace, useScanList } from '@/features/dedup/hooks/useReview';
import { bestRange, outlineRange, scanIndexAtChar, textPlaceRange, type ScanRange } from '@/features/dedup/scanPlace';
import { searchVolume, textEnds } from '@/features/dedup/textPlace';
import { findBookScans } from './api/scans';
import type { TextVersion, VersionInVolume } from './types';

const NO_PLACE: VersionInVolume = { rep_id: null, volume_id: null, etext_source: null, cstart: null, cend: null };

/**
 * Which scans a version has: those its link gives, or, for a typed e-text (no link), those
 * of the printed book it was typed from. A book of several volumes whose volume BDRC does
 * not say can be chosen by hand (`choose`), as can any other volume of the book.
 */
export function useScanSource(version: TextVersion | undefined) {
  const lookup = useQuery({
    queryKey: ['author-identification', 'book-scans', version?.id],
    queryFn: ({ signal }) => findBookScans(version!, signal),
    enabled: Boolean(version && !version.scanGroup && version.collection),
    staleTime: Infinity,
    retry: 1,
  });
  const [chosen, setChosen] = useState<{ versionId: string; group: string } | null>(null);
  const book = !version || version.scanGroup ? null : (lookup.data ?? null);
  const picked = version && chosen?.versionId === version.id ? chosen.group : null;
  const imageGroup = version?.scanGroup ?? picked ?? book?.group ?? null;
  // The book's OCR of that volume is what the text is searched for in.
  const inVolume: VersionInVolume = book
    ? { rep_id: book.repId, volume_id: imageGroup, etext_source: null, cstart: null, cend: null }
    : (version?.inVolume ?? NO_PLACE);
  return {
    imageGroup,
    inVolume,
    /** The scans are the printed book's, found for an e-text. */
    fromBook: book != null,
    /** The book's volumes, to choose from. */
    volumes: book?.volumes ?? [],
    /** Its volume is not known and none was chosen yet. */
    unchosen: book != null && imageGroup == null,
    looking: lookup.isLoading,
    choose: (group: string) => version && setChosen({ versionId: version.id, group }),
  };
}

/**
 * A version's scans, and the pages its text is on, found as the Deduplicator finds them:
 * BDRC's catalogue page range for texts from its outlines; otherwise the text's own place in
 * its OCR volume, or, when that volume does not open, a search for the text's words in
 * another OCR of the same volume. Only the text shown (`text`) can be searched for.
 */
export function useTextScans(version: TextVersion, text: string | null) {
  const queryClient = useQueryClient();
  const source = useScanSource(version);
  const { imageGroup, inVolume } = source;
  const listQuery = useScanList(imageGroup);
  const pages = useMemo(() => listQuery.data?.pages ?? [], [listQuery.data]);
  const volumeNumber = listQuery.data?.volumeNumber ?? null;

  const outlineQuery = useOutlinePlace(version.id, Boolean(imageGroup));
  const outline = useMemo(
    () => (outlineQuery.data && pages.length > 0 ? outlineRange(outlineQuery.data, pages, volumeNumber) : null),
    [outlineQuery.data, pages, volumeNumber],
  );
  const outlineSettled = !imageGroup || !outlineQuery.isPending;

  const { volume_id, cstart, cend } = inVolume;
  const searching = Boolean(imageGroup) && outlineSettled && listQuery.isSuccess && !outline?.exact;
  const placeQuery = useQuery({
    queryKey: ['author-identification', 'text-place', version.id, imageGroup, Boolean(text)],
    queryFn: ({ signal }) =>
      locateText(
        inVolume,
        { source_volume_id: volume_id, source_cstart: cstart, source_cend: cend },
        text ?? '',
        // Shared with the Deduplicator's cache: a volume is several megabytes.
        (id) =>
          queryClient.fetchQuery({
            queryKey: ['dedup', 'volume', id],
            queryFn: () => fetchVolume(id),
            staleTime: Infinity,
            retry: false,
          }),
        { signal },
      ),
    enabled: searching,
    staleTime: Infinity,
    retry: false,
  });
  const located = searching ? (placeQuery.data ?? null) : null;
  const found = useMemo(() => (located ? textPlaceRange(located, pages) : null), [located, pages]);
  // A search finds where the text starts, not where it ends: its closing lines are looked
  // for too, so "End of text" knows its page.
  const end = useMemo(() => {
    if (!located?.text || located.span != null || !text) return null;
    const { tail } = textEnds(text);
    const at = searchVolume({ text: located.text, pages: located.pages }, tail);
    return at ? scanIndexAtChar(located, pages, at.start + tail.length) : null;
  }, [located, text, pages]);
  const range = useMemo((): ScanRange | null => {
    const best = bestRange(outline, found);
    if (best && best.end == null && end != null && end >= best.start) return { ...best, end };
    return best;
  }, [outline, found, end]);
  // Until the search has answered (it starts a moment after it is enabled, so not only while
  // fetching).
  const finding = !outlineSettled || (searching && (placeQuery.isPending || placeQuery.isFetching));

  return { source, imageGroup, listQuery, pages, range, finding };
}
