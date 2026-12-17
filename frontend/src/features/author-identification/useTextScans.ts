import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchVolume, locateText } from '@/features/dedup/api/volumes';
import { useOutlinePlace, useScanList } from '@/features/dedup/hooks/useReview';
import { bestRange, outlineRange, scanIndexAtChar, textPlaceRange, type ScanRange } from '@/features/dedup/scanPlace';
import { searchVolume, textEnds } from '@/features/dedup/textPlace';
import type { TextVersion } from './types';

/**
 * A version's scans, and the pages its text is on, found as the Deduplicator finds them:
 * BDRC's catalogue page range for texts from its outlines; otherwise the text's own place in
 * its OCR volume, or, when that volume does not open, a search for the text's words in
 * another OCR of the same volume. Only the text shown (`text`) can be searched for.
 */
export function useTextScans(version: TextVersion, text: string | null) {
  const queryClient = useQueryClient();
  const imageGroup = version.scanGroup;
  const listQuery = useScanList(imageGroup);
  const pages = useMemo(() => listQuery.data?.pages ?? [], [listQuery.data]);
  const volumeNumber = listQuery.data?.volumeNumber ?? null;

  const outlineQuery = useOutlinePlace(version.id, Boolean(imageGroup));
  const outline = useMemo(
    () => (outlineQuery.data && pages.length > 0 ? outlineRange(outlineQuery.data, pages, volumeNumber) : null),
    [outlineQuery.data, pages, volumeNumber],
  );
  const outlineSettled = !imageGroup || !outlineQuery.isPending;

  const { volume_id, cstart, cend } = version.inVolume;
  const searching = Boolean(imageGroup) && outlineSettled && listQuery.isSuccess && !outline?.exact;
  const placeQuery = useQuery({
    queryKey: ['author-identification', 'text-place', version.id, Boolean(text)],
    queryFn: ({ signal }) =>
      locateText(
        version.inVolume,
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
  const finding = !outlineSettled || (searching && placeQuery.isFetching);

  return { imageGroup, listQuery, pages, outlineSettled, range, finding };
}
