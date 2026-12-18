import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import { getAuth0AccessToken } from '@/lib/auth0AccessToken';
import { proxiedImageUrl } from '@/lib/imageProxy';

/** Headers for the backend image proxy (restricted pages). Never sent to IIIF itself. */
export function useProxyHeaders() {
  const { getAccessTokenSilently, isAuthenticated } = useAuth0();
  return useCallback(async (): Promise<HeadersInit | undefined> => {
    if (!isAuthenticated) return undefined;
    const token = await getAuth0AccessToken(getAccessTokenSilently);
    return token ? { Authorization: `Bearer ${token}` } : undefined;
  }, [getAccessTokenSilently, isAuthenticated]);
}

// BDRC takes seconds to make each page and fails some when asked for many at once, so pages
// are fetched a few at a time, each given a few tries before the reader is told. Pages loaded
// ahead of the reader use at most MAX_AHEAD_AT_ONCE of those places, so a page the reader is
// looking at never waits for all of them.
const MAX_AT_ONCE = 4;
const MAX_AHEAD_AT_ONCE = 2;
const TIMEOUT_MS = 30_000;
const RETRY_DELAYS_MS = [1_500, 4_000];

// Pages already loaded are kept, so going back to them shows them at once: the most
// recently seen, up to this much memory (a page in the list is a few hundred kB, a zoomed
// one a few MB).
const MAX_KEPT_BYTES = 200 * 1024 * 1024;

// Image groups BDRC refused a direct page of (401/403): their pages go to the proxy first.
const restrictedGroups = new Set<string>();

type Priority = 'now' | 'ahead';

let running = 0;
let runningAhead = 0;
const waiting: Record<Priority, Array<() => void>> = { now: [], ahead: [] };

const canStart = (priority: Priority) =>
  running < MAX_AT_ONCE && (priority === 'now' || runningAhead < MAX_AHEAD_AT_ONCE);

function take(priority: Priority) {
  running++;
  if (priority === 'ahead') runningAhead++;
}

/** Lets the next ones waiting start: pages being looked at before pages loaded ahead. */
function startWaiting() {
  for (;;) {
    if (waiting.now.length > 0 && canStart('now')) waiting.now.shift()!();
    else if (waiting.ahead.length > 0 && canStart('ahead')) waiting.ahead.shift()!();
    else return;
  }
}

/**
 * Runs `task` once there is a free place for it; gives up its place in the queue if aborted
 * while waiting (a task already running is not stopped: see `loadPage`).
 */
async function inTurn<T>(signal: AbortSignal, priority: Priority, task: () => Promise<T>): Promise<T> {
  if (canStart(priority)) take(priority);
  else {
    await new Promise<void>((resolve, reject) => {
      const go = () => {
        signal.removeEventListener('abort', leave);
        take(priority);
        resolve();
      };
      const leave = () => {
        const queue = waiting[priority];
        const i = queue.indexOf(go);
        if (i >= 0) queue.splice(i, 1);
        reject(signal.reason);
      };
      waiting[priority].push(go);
      signal.addEventListener('abort', leave, { once: true });
    });
  }
  try {
    return await task();
  } finally {
    running--;
    if (priority === 'ahead') runningAhead--;
    startWaiting();
  }
}

type Outcome = { blob: Blob } | { status: number | null };

/**
 * One request, cut off after TIMEOUT_MS. `status` null: no answer (network, timeout). Not
 * stopped when the reader moves on: a page half loaded is finished and kept, for coming back.
 */
async function fetchOnce(url: string, headers?: HeadersInit): Promise<Outcome> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: timeout.signal, headers });
    if (!res.ok) return { status: res.status };
    return { blob: await res.blob() };
  } catch {
    return { status: null };
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/**
 * A page image: straight from IIIF, or through the proxy for pages BDRC restricts (access
 * is per page, so a page of an open volume can still be refused). Throws only when aborted.
 */
async function loadPage(
  url: string,
  imageGroup: string,
  getHeaders: () => Promise<HeadersInit | undefined>,
  signal: AbortSignal,
  priority: Priority,
): Promise<Blob | null> {
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (attempt > 0) await sleep(RETRY_DELAYS_MS[attempt - 1], signal);
    const blob = await tryPage(url, imageGroup, getHeaders, signal, priority);
    if (blob) return blob;
  }
  return null;
}

/** One try: directly (unless the group is known restricted), then through the proxy. */
async function tryPage(
  url: string,
  imageGroup: string,
  getHeaders: () => Promise<HeadersInit | undefined>,
  signal: AbortSignal,
  priority: Priority,
): Promise<Blob | null> {
  if (!restrictedGroups.has(imageGroup)) {
    const direct = await inTurn(signal, priority, () => fetchOnce(url));
    if ('blob' in direct) return direct.blob;
    if (direct.status === 401 || direct.status === 403) restrictedGroups.add(imageGroup);
  }
  const proxied = proxiedImageUrl(url);
  if (!proxied || proxied === url) return null;
  const headers = await getHeaders();
  const viaProxy = await inTurn(signal, priority, () => fetchOnce(proxied, headers));
  return 'blob' in viaProxy ? viaProxy.blob : null;
}

// --- pages kept ------------------------------------------------------------------------

/** Loaded pages by URL, as object URLs, the least recently used first. */
const kept = new Map<string, { src: string; bytes: number }>();
let keptBytes = 0;

/** A kept page, without counting it as used (for rendering). */
const peekKept = (url: string) => kept.get(url)?.src ?? null;

/** A kept page, now the most recently used. */
function touchKept(url: string): string | null {
  const page = kept.get(url);
  if (!page) return null;
  kept.delete(url);
  kept.set(url, page);
  return page.src;
}

function keep(url: string, blob: Blob): string {
  const held = touchKept(url);
  if (held) return held;
  const src = URL.createObjectURL(blob);
  kept.set(url, { src, bytes: blob.size });
  keptBytes += blob.size;
  // The least recently used go first; the page just kept always stays.
  for (const [oldUrl, old] of kept) {
    if (keptBytes <= MAX_KEPT_BYTES || oldUrl === url) break;
    kept.delete(oldUrl);
    keptBytes -= old.bytes;
    URL.revokeObjectURL(old.src);
  }
  return src;
}

/** Pages being loaded ahead, so a page asked for meanwhile waits for that same request. */
const loadingAhead = new Map<string, Promise<string | null>>();

/** Resolves with `promise`, or rejects as soon as `signal` aborts. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** A page's object URL: kept, being loaded ahead, or loaded now. Null when it failed. */
async function pageSrc(
  url: string,
  imageGroup: string,
  getHeaders: () => Promise<HeadersInit | undefined>,
  signal: AbortSignal,
): Promise<string | null> {
  const held = touchKept(url);
  if (held) return held;
  const ahead = loadingAhead.get(url);
  if (ahead) {
    const src = await untilAborted(ahead, signal);
    if (src) return src;
  }
  const blob = await loadPage(url, imageGroup, getHeaders, signal, 'now');
  return blob && keep(url, blob);
}

/**
 * Loads a page before it is shown, behind the pages being looked at; kept for when it is.
 * Aborting `signal` drops it if it has not started yet.
 */
export function loadScanImageAhead(
  url: string,
  imageGroup: string,
  getHeaders: () => Promise<HeadersInit | undefined>,
  signal: AbortSignal,
): void {
  if (kept.has(url) || loadingAhead.has(url)) return;
  const loading = loadPage(url, imageGroup, getHeaders, signal, 'ahead')
    .then((blob) => blob && keep(url, blob))
    .catch(() => null)
    .finally(() => loadingAhead.delete(url));
  loadingAhead.set(url, loading);
}

export type ScanImage = {
  /** Object URL of the loaded page; null while loading or after failing. */
  src: string | null;
  /** Every try failed: show the reader, with `retry`. */
  failed: boolean;
  retry: () => void;
};

/** One scanned page, loaded with retries; nothing is fetched while `url` is null. */
export function useScanImage(
  url: string | null,
  imageGroup: string,
  getHeaders: () => Promise<HeadersInit | undefined>,
): ScanImage {
  const [state, setState] = useState<{ url: string | null; src: string | null; failed: boolean }>({
    url: null,
    src: null,
    failed: false,
  });
  const [round, setRound] = useState(0);
  const headersRef = useRef(getHeaders);
  headersRef.current = getHeaders;

  useEffect(() => {
    if (!url) return;
    const held = touchKept(url);
    if (held) {
      setState({ url, src: held, failed: false });
      return;
    }
    const ac = new AbortController();
    setState({ url, src: null, failed: false });
    pageSrc(url, imageGroup, () => headersRef.current(), ac.signal)
      .then((src) => {
        if (!ac.signal.aborted) setState({ url, src, failed: !src });
      })
      .catch(() => {
        // Aborted: the row scrolled away or the page changed. A page whose request had
        // started is still kept when it arrives.
      });
    return () => ac.abort();
  }, [url, imageGroup, round]);

  const retry = useCallback(() => setRound((r) => r + 1), []);
  const current = state.url === url;
  // A kept page shows at once, even before the effect has run.
  let src = current ? state.src : null;
  if (!current && url) src = peekKept(url);
  return { src, failed: current && state.failed, retry };
}
