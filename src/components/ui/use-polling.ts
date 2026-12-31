"use client";

import { useEffect, useRef, useState } from "react";

const ACTIVITY = ["pointerdown", "pointermove", "keydown", "scroll", "focus"] as const;

/**
 * Runs `check` every `seconds` (null = off). It stops while the tab is hidden, and after `idleMinutes`
 * without any mouse, touch or keyboard use, so a forgotten tab doesn't keep the database awake all
 * day. It checks again at once when the person comes back. Returns whether it is paused.
 */
export function usePolling(check: () => Promise<void>, seconds: number | null, idleMinutes = 10): boolean {
  const [paused, setPaused] = useState(false);
  const checkRef = useRef(check);
  useEffect(() => {
    checkRef.current = check;
  });

  useEffect(() => {
    if (seconds === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastActive = Date.now();
    let sleeping = false;
    let stopped = false;

    async function tick() {
      if (document.hidden || Date.now() - lastActive > idleMinutes * 60_000) {
        sleeping = true;
        setPaused(true);
        return;
      }
      // A failed check (e.g. no connection for a moment) is simply tried again next time.
      await checkRef.current().catch(() => undefined);
      if (!stopped) timer = setTimeout(tick, seconds! * 1000);
    }
    function wake() {
      if (document.hidden) return;
      lastActive = Date.now();
      if (!sleeping) return;
      sleeping = false;
      setPaused(false);
      void tick();
    }

    timer = setTimeout(tick, seconds * 1000);
    for (const event of ACTIVITY) window.addEventListener(event, wake, { passive: true });
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      clearTimeout(timer);
      for (const event of ACTIVITY) window.removeEventListener(event, wake);
      document.removeEventListener("visibilitychange", wake);
      setPaused(false);
    };
  }, [seconds, idleMinutes]);

  return paused;
}
