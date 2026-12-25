"use client";

// The booking page inside a company's website (?embed=1) and the website talk
// by postMessage:
//   page → website  { xenaxio: "booking", event: "ready" }
//                   { xenaxio: "booking", event: "height", height: 612 }
//   website → page  { xenaxio: "booking", guest: { name, email } }
// The website learns only that the page is there and how tall it is. A guest's
// name and e-mail come as a message, not in the address: addresses end up in
// server logs, statistics and the browser history.
import { type RefObject, useEffect, useState } from "react";

export interface EmbedGuest {
  name: string;
  email: string;
}

/** The guest a website's message names; null for any other message. */
export function guestOfMessage(data: unknown): EmbedGuest | null {
  const message = data as { xenaxio?: unknown; guest?: { name?: unknown; email?: unknown } | null } | null;
  if (typeof message !== "object" || message?.xenaxio !== "booking" || typeof message.guest !== "object" || !message.guest) return null;
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const guest = { name: text(message.guest.name, 100), email: text(message.guest.email, 254) };
  return guest.name || guest.email ? guest : null;
}

/** Tells the website the page's height (`content` and the margins around it) and returns the guest it names. */
export function useEmbedMessages(on: boolean, content: RefObject<HTMLElement | null>): EmbedGuest | null {
  const [guest, setGuest] = useState<EmbedGuest | null>(null);

  useEffect(() => {
    if (!on || window.parent === window) return;
    const read = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const named = guestOfMessage(e.data);
      if (named) setGuest(named);
    };
    window.addEventListener("message", read);
    // Nothing private in what goes out, so any website may read it.
    const tell = (message: Record<string, unknown>) => window.parent.postMessage({ xenaxio: "booking", ...message }, "*");
    tell({ event: "ready" });

    const box = content.current;
    let observer: ResizeObserver | null = null;
    if (box && typeof ResizeObserver !== "undefined") {
      let last = 0;
      observer = new ResizeObserver(() => {
        // The margin above the content is the same as the one below.
        const height = Math.ceil(box.offsetHeight + 2 * box.offsetTop);
        if (height !== last) tell({ event: "height", height: (last = height) });
      });
      observer.observe(box);
    }
    return () => {
      window.removeEventListener("message", read);
      observer?.disconnect();
    };
  }, [on, content]);

  return guest;
}
