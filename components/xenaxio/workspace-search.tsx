"use client";

// "What do you want to change?" on the administration's Home (platform step
// 167, part B): the pages of the menu, found here by their names, and the
// platform's catalog of settings, found by the words people use for them.
import { useDeferredValue, useEffect, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import { ChevronRight, Search } from "@/components/icons";
import { Input } from "@/components/ui/input";
import { type FoundSetting, type Me, xenaxio, errorText } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { settingInReach, workspacePageAt, workspacePagesNamed } from "@/lib/xenaxio/workspace-nav";

const SHOWN = 6;
const PAUSE_MS = 200;

/** Sections of the app a setting can be in besides Settings and the administration. */
const APPS: Record<string, string> = {
  chat: "chatadmin.title",
  meetings: "meetadmin.title",
  flows: "flows.title",
  projects: "projects.title",
  files: "wsnav.files",
};

interface Hit {
  key: string;
  title: string;
  path: string;
}

export function WorkspaceSearch({ me }: { me: Me }) {
  const t = useXT();
  const tSettings = useTranslations("settings");
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const [query, setQuery] = useState("");
  const asked = useDeferredValue(query.trim());
  const [answer, setAnswer] = useState<{ q: string; settings: FoundSetting[]; error: unknown }>({ q: "", settings: [], error: null });

  useEffect(() => {
    if (asked.length < 2) return;
    let stale = false;
    const timer = setTimeout(() => {
      xenaxio.searchSettings(asked, locale.split("-")[0]).then(
        ({ settings }) => !stale && setAnswer({ q: asked, settings, error: null }),
        (error: unknown) => !stale && setAnswer({ q: asked, settings: [], error }),
      );
    }, PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, locale]);

  const pages: Hit[] = asked.length < 2 ? [] : workspacePagesNamed(me, asked, t).map((p) => ({ key: p.path, title: t(p.title), path: p.path }));
  // Until the new answer is here the last one stays, so the list does not flicker.
  const settings: Hit[] = asked.length < 2 ? [] : answer.settings
    .map((s) => ({ key: s.id, title: s.title, path: s.path.replace(/\/+$/, "") }))
    // The page itself is above: its settings would say the same twice.
    .filter((s) => settingInReach(me, s.path) && !pages.some((p) => p.path === s.path));
  const hits = [...pages, ...settings].slice(0, SHOWN);
  const answered = answer.q === asked;

  /** Where it is, as the menus say it: "People › Employees", "Settings › Out of office"; not the title once more. */
  function place({ path, title }: Hit): string {
    const [, area, tab] = path.split("/");
    if (area === "settings") {
      const label = tab && tSettings.has(`tabs.${tab}`) ? tSettings(`tabs.${tab}`) : "";
      return label ? `${tSettings("title")} › ${label}` : tSettings("title");
    }
    const at = workspacePageAt(path);
    if (at) {
      const [section, page] = [t(`wsnav.${at.section}`), t(at.page.menu ?? at.page.title)];
      return page === title ? section : `${section} › ${page}`;
    }
    return APPS[area] ? t(APPS[area]) : "";
  }

  return (
    <form
      role="search"
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (hits[0]) router.push(hits[0].path);
      }}
    >
      <label htmlFor={id} className="block font-medium">
        {t("wshome.search")}
      </label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input id={id} type="search" value={query} maxLength={200} autoComplete="off" onChange={(e) => setQuery(e.target.value)} placeholder={t("wshome.search_example")} className="h-12 pl-10 text-base" />
      </div>
      {hits.length > 0 && (
        <ul aria-label={t("wshome.search_results")} className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {hits.map((h) => (
            <li key={h.key}>
              <Link href={h.path} className="flex min-h-[52px] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-accent">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium [overflow-wrap:anywhere]">{h.title}</span>
                  <span className="block text-sm text-muted-foreground">{place(h)}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-sm text-muted-foreground empty:hidden">
        {asked.length >= 2 && answered && hits.length === 0 ? (answer.error ? errorText(t, answer.error) : t("wshome.search_nothing")) : ""}
      </p>
    </form>
  );
}
