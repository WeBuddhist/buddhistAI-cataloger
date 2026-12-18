import { useEffect, useRef, useState } from 'react'

export type UseAbortableBlobUrlOptions = {
  /**
   * When false, in-flight fetches are aborted and new ones are not started.
   * An object URL that was already created for the current `src` is kept until
   * `src` changes or the component unmounts.
   */
  fetchEnabled?: boolean
  /** Extra headers for `fetch` (e.g. `Authorization: Bearer` on the outliner image proxy). */
  getFetchHeaders?: () => Promise<HeadersInit | undefined>
  /**
   * URL to retry when `src` fails. BDRC IIIF applies access per page, not per volume,
   * so individual pages of an otherwise-public volume can still 401.
   */
  fallbackSrc?: string | null
  getFallbackFetchHeaders?: () => Promise<HeadersInit | undefined>
}

// Pages already loaded are kept (up to KEEP_BYTES, the least recently shown dropped first),
// so a page scrolled away and back, or shown again, appears at once instead of reloading.
const KEEP_BYTES = 200 * 1024 * 1024
const kept = new Map<string, { url: string; bytes: number }>()
let keptBytes = 0

/** The kept object URL for `src`, marked as just used. */
function takeKept(src: string | null): string | null {
  if (!src) return null
  const entry = kept.get(src)
  if (!entry) return null
  kept.delete(src)
  kept.set(src, entry)
  return entry.url
}

function keep(src: string, url: string, bytes: number) {
  const old = kept.get(src)
  if (old) {
    kept.delete(src)
    keptBytes -= old.bytes
    if (old.url !== url) URL.revokeObjectURL(old.url)
  }
  kept.set(src, { url, bytes })
  keptBytes += bytes
  // Never the page just loaded, even if it alone is over the limit.
  for (const [key, entry] of kept) {
    if (keptBytes <= KEEP_BYTES || key === src) break
    kept.delete(key)
    keptBytes -= entry.bytes
    URL.revokeObjectURL(entry.url)
  }
}

/**
 * Fetches a URL into a blob object URL. Loaded pages are kept (see KEEP_BYTES), so the same
 * `src` shown again needs no fetch. AbortController cancels the network request when the
 * consuming component unmounts (e.g. react-window row scrolled away) or when `fetchEnabled`
 * becomes false.
 */
export function useAbortableBlobUrl(
  src: string | null,
  options?: UseAbortableBlobUrlOptions
): string | null {
  const fetchEnabled = options?.fetchEnabled !== false
  // A kept page is shown from the first render, without a loading flash.
  const [objectUrl, setObjectUrl] = useState<string | null>(() => takeKept(src))
  const prevSrcRef = useRef<string | null>(null)
  /** `src` for which `objectUrl` was last created successfully — avoids refetch when `fetchEnabled` flips (e.g. scroll pause). */
  const blobSrcRef = useRef<string | null>(null)
  const getFetchHeadersRef = useRef(options?.getFetchHeaders)
  getFetchHeadersRef.current = options?.getFetchHeaders
  const fallbackSrc = options?.fallbackSrc ?? null
  const getFallbackFetchHeadersRef = useRef(options?.getFallbackFetchHeaders)
  getFallbackFetchHeadersRef.current = options?.getFallbackFetchHeaders

  useEffect(() => {
    // Object URLs belong to the kept pages and are freed there, never here.
    if (!src) {
      prevSrcRef.current = null
      blobSrcRef.current = null
      setObjectUrl(null)
      return
    }

    const prev = prevSrcRef.current
    if (prev !== src) {
      const keptUrl = takeKept(src)
      blobSrcRef.current = keptUrl ? src : null
      setObjectUrl(keptUrl)
    }
    prevSrcRef.current = src
  }, [src])

  useEffect(() => {
    if (!src || !fetchEnabled) return
    if (blobSrcRef.current === src) return

    const ac = new AbortController()
    let cancelled = false
    const requestSrc = src

    /** Null on failure so the caller can try the fallback. */
    const fetchBlob = async (
      url: string,
      getHeaders?: () => Promise<HeadersInit | undefined>
    ): Promise<Blob | null> => {
      try {
        const extra = getHeaders ? await getHeaders() : undefined
        const headers = extra ? new Headers(extra) : undefined
        const res = await fetch(url, { signal: ac.signal, headers })
        if (!res.ok) return null
        return await res.blob()
      } catch {
        return null
      }
    }

    ;(async () => {
      let blob = await fetchBlob(requestSrc, getFetchHeadersRef.current)

      // A direct IIIF page can 401 even when the volume's first page is public.
      if (!blob && fallbackSrc && fallbackSrc !== requestSrc && !ac.signal.aborted) {
        blob = await fetchBlob(fallbackSrc, getFallbackFetchHeadersRef.current)
      }

      if (!blob || cancelled || ac.signal.aborted) return
      const u = URL.createObjectURL(blob)
      keep(requestSrc, u, blob.size)
      if (cancelled || requestSrc !== prevSrcRef.current) return
      blobSrcRef.current = requestSrc
      setObjectUrl(u)
    })()

    return () => {
      cancelled = true
      ac.abort()
    }
  }, [src, fetchEnabled, fallbackSrc])

  return objectUrl
}
