"use client";

// xenaxio step 157: the language of the guest pages (booking, meeting,
// webinar). German and English are always there; Russian and Ukrainian load
// their strings first, so a switch shows the page in the new language at once.
import { useCallback, useEffect, useRef, useState } from "react";
import type { GuestLang } from "@/lib/xenaxio/booking";
import { loadXenaxioCatalog } from "@/lib/xenaxio/i18n";

/**
 * The page's language and a setter that switches once the language's strings
 * are loaded. `version` changes when strings arrive: put it next to the
 * language in the dependencies of whatever translates.
 */
export function useGuestLang(initial: GuestLang | (() => GuestLang)) {
  const [lang, setShown] = useState<GuestLang>(initial);
  const [version, setVersion] = useState(0);
  const wanted = useRef<GuestLang>(lang);

  // The first language, which may need its strings too.
  useEffect(() => {
    let live = true;
    loadXenaxioCatalog(lang).then(
      () => live && setVersion((v) => v + 1),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [lang]);

  const setLang = useCallback((next: GuestLang) => {
    wanted.current = next;
    // Without the strings the page shows English for them, as everywhere.
    void loadXenaxioCatalog(next)
      .catch(() => undefined)
      .then(() => {
        if (wanted.current === next) setShown(next);
      });
  }, []);

  return { lang, setLang, version };
}
