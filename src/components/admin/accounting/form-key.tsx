"use client";

import { useEffect, useRef } from "react";

/**
 * Lets the server recognise a form that is sent twice and save it once. The key is made in the
 * browser each time a form opens: one sent along with the page would be used again after the Back
 * button, and the next entry would be mistaken for the last one.
 */
export function FormKey() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.value = crypto.randomUUID();
  }, []);
  // No value or defaultValue here: React would put it back on the next render and empty the key.
  return <input ref={ref} type="hidden" name="idempotencyKey" />;
}
