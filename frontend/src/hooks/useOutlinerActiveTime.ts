import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addOutlinerActiveTime, getActiveTimeTurn } from '@/api/outliner';
import { useActiveTimer } from './useActiveTimer';

// Outliner work means long reading of text and page images without touching the mouse.
const IDLE_AFTER_MS = 5 * 60 * 1000;

interface DocumentState {
  status?: string | null;
  segments?: ReadonlyArray<{ status?: string | null }> | null;
}

/**
 * Time per task in the Outliner: counts my active time on this document while it is my
 * turn. The annotator's turn is while outlining, and after submitting only while the
 * reviewer has sent segments back. The reviewer's turn is while segments wait for a
 * decision. Opening finished work just to look counts nothing.
 *
 * The server decides whose turn it is; it is asked again when the document's status or
 * its segments' statuses change (a submit, a rejection, a fix, an approval) and when the
 * window regains focus.
 */
export function useOutlinerActiveTime(documentId: string | undefined, doc: DocumentState | null | undefined) {
  const stateKey = useMemo(() => {
    if (!doc) return '';
    const counts: Record<string, number> = {};
    for (const s of doc.segments ?? []) {
      const k = s.status ?? 'none';
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return `${doc.status ?? ''}|${Object.keys(counts)
      .sort()
      .map((k) => `${k}:${counts[k]}`)
      .join(',')}`;
  }, [doc]);

  const { data } = useQuery({
    queryKey: ['outliner-active-time-turn', documentId, stateKey],
    queryFn: () => getActiveTimeTurn(documentId!),
    enabled: !!documentId && !!doc,
    // Keep this document's last answer while asking again, so the timer does not stop and
    // restart; never carry one document's answer over to another.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === documentId ? previous : undefined,
    refetchOnWindowFocus: true,
    staleTime: 0,
    retry: 1,
  });

  useActiveTimer({
    visitKey: documentId,
    enabled: !!data?.role,
    idleAfterMs: IDLE_AFTER_MS,
    send: addOutlinerActiveTime,
  });
}
