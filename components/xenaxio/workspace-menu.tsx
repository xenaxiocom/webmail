"use client";

// Platform step 167: the administration's menu. On a computer a column on the
// left with the open section's pages under it; on a phone two rows at the top
// (sections, then the open section's pages) that scroll sideways.
import { useEffect, useRef } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { type AppIcon, Building, Home, LayoutGrid, Settings, ShieldCheck, SlidersHorizontal, Sparkles, Users } from "@/components/icons";
import { cn } from "@/lib/utils";
import { useXT } from "@/lib/xenaxio/i18n";
import type { Me } from "@/lib/xenaxio/api";
import { workspacePageAt, workspaceSections, type WorkspacePage, type WorkspaceSectionId } from "@/lib/xenaxio/workspace-nav";

const ICONS: Record<WorkspaceSectionId, AppIcon> = {
  home: Home,
  people: Users,
  company: Building,
  apps: LayoutGrid,
  ai: Sparkles,
  security: ShieldCheck,
  advanced: SlidersHorizontal,
  mine: Settings,
};

const ITEM = "flex min-h-[44px] shrink-0 items-center gap-3 whitespace-nowrap rounded-md px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-10 md:whitespace-normal";
const ROW = "flex gap-1 overflow-x-auto [scrollbar-width:none] md:flex-col md:gap-0.5 md:overflow-visible";

export function WorkspaceMenu({ me }: { me: Me }) {
  const t = useXT();
  const pathname = usePathname();
  const nav = useRef<HTMLElement>(null);
  const sections = workspaceSections(me);
  const open = workspacePageAt(pathname);

  // On a phone the open section and page can lie outside the row: bring them into view.
  useEffect(() => {
    nav.current?.querySelectorAll<HTMLElement>("[data-open=true]").forEach((el) => {
      const row = el.closest<HTMLElement>("[data-row]");
      if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = el.offsetLeft - (row.clientWidth - el.offsetWidth) / 2;
    });
  }, [pathname]);

  const pages = (list: WorkspacePage[], className: string) => (
    <ul data-row className={cn(ROW, "relative", className)}>
      {list.map((p) => {
        const current = p.path === open?.page.path;
        return (
          <li key={p.path} data-open={current} className="shrink-0">
            <Link href={p.path} aria-current={current ? "page" : undefined} className={cn(ITEM, current ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              {t(p.menu ?? p.title)}
            </Link>
          </li>
        );
      })}
    </ul>
  );

  const opened = sections.find((s) => s.id === open?.section);
  return (
    <nav
      ref={nav}
      aria-label={t("wsnav.label")}
      className="border-b border-border pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:sticky md:top-[calc(3.5rem+var(--app-top-inset))] md:max-h-[calc(100dvh-3.5rem-var(--app-top-inset))] md:w-60 md:shrink-0 md:self-start md:overflow-y-auto md:border-b-0 md:p-0"
    >
      <ul data-row className={cn(ROW, "relative px-2 py-1.5 md:px-3 md:py-6")}>
        {sections.map((s) => {
          const Icon = ICONS[s.id];
          const active = s.id === open?.section;
          // A section with one page is that page; one with more shows them below.
          const single = s.pages.length === 1;
          return (
            <li key={s.id} data-open={active} className={cn("shrink-0", s.id === "mine" && "md:mt-3 md:border-t md:border-border md:pt-3")}>
              <Link
                href={s.pages[0].path}
                aria-current={active ? (single ? "page" : "true") : undefined}
                className={cn(ITEM, active ? "font-medium text-foreground" : "text-foreground hover:bg-muted", active && (single ? "bg-primary/10 text-primary" : "bg-muted md:bg-transparent"))}
              >
                <Icon className={cn("h-5 w-5 shrink-0", active ? "text-primary" : "text-muted-foreground")} aria-hidden />
                {t(`wsnav.${s.id}`)}
              </Link>
              {active && !single && <div className="hidden pl-8 md:block">{pages(s.pages, "")}</div>}
            </li>
          );
        })}
      </ul>
      {opened && opened.pages.length > 1 && <div className="border-t border-border md:hidden">{pages(opened.pages, "px-2 py-1")}</div>}
    </nav>
  );
}
