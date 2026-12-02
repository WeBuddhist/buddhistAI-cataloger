import { useCallback, useEffect, useRef } from 'react';

// Counts only while the task is on screen, the tab is in front, and there was mouse,
// keyboard, scroll or touch activity in the last `idleAfterMs` (long reading included).
// Each visit's time is sent and added up on the server. Shared by the Deduplicator and
// the Outliner.
//
// With `holdUntilCommit` (read once when the visit begins), the visit's time is only sent
// if the visit ends with `commit`; looking and leaving adds nothing.

// Inside an embedded page (BDRC's viewer) the browser hides the mouse and keys from us, so
// while the pointer is over it or it has focus, time counts for this long after the last
// sign of work we can see (the pointer going into it, a click into it, anything on our
// own page).
const EMBED_IDLE_AFTER_MS = 10 * 60 * 1000;

/** A frame marked `data-counts-active-time` (the BDRC viewer). */
function isCountedFrame(el: EventTarget | Element | null): boolean {
  return el instanceof HTMLIFrameElement && el.dataset.countsActiveTime !== undefined;
}

/** Focus is inside a counted frame. */
function inCountedFrame(): boolean {
  return isCountedFrame(document.activeElement);
}
const TICK_MS = 1000;
const FLUSH_EVERY_MS = 60 * 1000;
const MAX_SECONDS_PER_SEND = 3600;
const ACTIVITY = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart'] as const;

export interface ActiveTimerOptions<K> {
  /** What the time belongs to (a pair, a document). A new key starts a new visit. */
  visitKey: K | null | undefined;
  enabled: boolean;
  /** Without activity for this long, time stops counting. */
  idleAfterMs: number;
  holdUntilCommit?: boolean;
  /** Must be stable (a module-level function): it is called with the visit's own key. */
  send: (key: K, seconds: number, keepalive: boolean) => Promise<unknown>;
}

export function useActiveTimer<K>({ visitKey, enabled, idleAfterMs, holdUntilCommit = false, send }: ActiveTimerOptions<K>) {
  const counted = useRef(0);
  const lastActivity = useRef(Date.now());
  // The key of the running visit, so time is always sent for the task it was spent on.
  const visit = useRef<K | null>(null);
  // Fixed for the visit: answering during the visit does not change how it is counted.
  const holdForCommit = useRef(false);

  const sendNow = useCallback(
    (keepalive: boolean) => {
      const key = visit.current;
      const seconds = Math.floor(counted.current / 1000);
      if (key === null || seconds < 1) return;
      counted.current -= seconds * 1000;
      send(key, Math.min(seconds, MAX_SECONDS_PER_SEND), keepalive).catch(() => {
        if (visit.current === key) counted.current += seconds * 1000; // try again with the next send
      });
    },
    [send],
  );

  // Leaving, tab hidden, or the one-minute save.
  const flush = useCallback(
    (keepalive = false) => {
      if (!holdForCommit.current) sendNow(keepalive);
    },
    [sendNow],
  );

  /** Call when the work is saved: this visit's time always counts then. */
  const commit = useCallback(() => {
    sendNow(false);
    holdForCommit.current = false;
  }, [sendNow]);

  useEffect(() => {
    if (!enabled || visitKey === null || visitKey === undefined) return;
    visit.current = visitKey;
    counted.current = 0;
    lastActivity.current = Date.now();
    holdForCommit.current = holdUntilCommit;

    const onActivity = () => {
      lastActivity.current = Date.now();
    };
    ACTIVITY.forEach((e) => window.addEventListener(e, onActivity, { capture: true, passive: true }));
    // Clicking into the BDRC viewer blurs our window; focus has moved to the frame by the
    // next task.
    let blurCheck: number | undefined;
    const onBlur = () => {
      window.clearTimeout(blurCheck);
      blurCheck = window.setTimeout(() => {
        if (inCountedFrame()) onActivity();
      }, 0);
    };
    window.addEventListener('blur', onBlur);
    // Our page sees the pointer go into the frame (an event on the frame itself), then
    // nothing until it comes back out onto our page. Reading or wheel-scrolling there
    // without clicking is work too.
    let overFrame = false;
    const onOver = (e: MouseEvent) => {
      overFrame = isCountedFrame(e.target);
      if (overFrame) onActivity();
    };
    // Leaving the window: from the frame itself our page does not hear it, so this only
    // clears it when the pointer leaves from our own page.
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget == null && !isCountedFrame(e.target)) overFrame = false;
    };
    window.addEventListener('mouseover', onOver, { capture: true, passive: true });
    window.addEventListener('mouseout', onOut, { capture: true, passive: true });

    const tick = window.setInterval(() => {
      const idleAfter = overFrame || inCountedFrame() ? Math.max(idleAfterMs, EMBED_IDLE_AFTER_MS) : idleAfterMs;
      const inUse =
        document.visibilityState === 'visible' &&
        document.hasFocus() &&
        Date.now() - lastActivity.current < idleAfter;
      if (inUse) counted.current += TICK_MS;
    }, TICK_MS);
    const periodic = window.setInterval(() => flush(), FLUSH_EVERY_MS);

    const onHide = () => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    const onPageHide = () => flush(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      ACTIVITY.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mouseover', onOver, { capture: true });
      window.removeEventListener('mouseout', onOut, { capture: true });
      window.clearTimeout(blurCheck);
      window.clearInterval(tick);
      window.clearInterval(periodic);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
      flush(true); // leaving this task (next / previous / back, or it stopped counting); dropped if held
      counted.current = 0;
      visit.current = null;
    };
    // holdUntilCommit is read once per visit on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, visitKey, idleAfterMs, flush]);

  return { flush, commit };
}
