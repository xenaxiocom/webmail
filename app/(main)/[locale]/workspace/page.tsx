"use client";

// Home of the administration (platform step 167): what an admin does often and
// how the company stands; the pages themselves are in the menu on the left.
// Everyone else finds their own pages here.
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { AlertTriangle, type AppIcon, Brain, CheckCircle, ChevronRight, FileText, Inbox, KeyRound, LayoutGrid, MessagesSquare, Palette, Share2, ShieldCheck, Smartphone, Terminal, UserPlus } from "@/components/icons";
import { Notice } from "@/components/xenaxio/ui";
import { useMe, WorkspaceShell } from "@/components/xenaxio/workspace-shell";
import { useXT } from "@/lib/xenaxio/i18n";
import { domainPending } from "@/lib/xenaxio/me-store";
import { workspaceSections } from "@/lib/xenaxio/workspace-nav";

/** A person's own pages: icon and one line about each. */
const MINE: Record<string, { icon: AppIcon; description: string }> = {
  "/workspace/password": { icon: KeyRound, description: "workspace.password_desc" },
  "/workspace/mail-apps": { icon: Smartphone, description: "workspace.mail_apps_desc" },
  "/workspace/menu": { icon: LayoutGrid, description: "workspace.my_menu_desc" },
  "/workspace/assistant": { icon: Brain, description: "workspace.assistant_desc" },
  "/workspace/permissions": { icon: ShieldCheck, description: "workspace.permissions_desc" },
  "/workspace/mcp": { icon: Terminal, description: "workspace.mcp_desc" },
  "/workspace/connections": { icon: Share2, description: "workspace.connections_desc" },
};

/** What admins come for most, per product. */
const OFTEN: Record<"workspace" | "rooms", { path: string; icon: AppIcon; label: string }[]> = {
  workspace: [
    { path: "/workspace/users", icon: UserPlus, label: "wshome.add_employee" },
    { path: "/workspace/shared-mailboxes", icon: Inbox, label: "wshome.add_shared" },
    { path: "/workspace/appearance", icon: Palette, label: "wshome.change_look" },
    { path: "/workspace/audit", icon: FileText, label: "wshome.who_did_what" },
  ],
  rooms: [
    { path: "/workspace/rooms/people", icon: UserPlus, label: "wshome.invite_people" },
    { path: "/workspace/chat", icon: MessagesSquare, label: "wshome.set_up_rooms" },
    { path: "/workspace/appearance", icon: Palette, label: "wshome.change_look" },
    { path: "/workspace/audit", icon: FileText, label: "wshome.who_did_what" },
  ],
};

const ROW = "flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-3";

function Row({ label, href, children }: { label: string; href?: string; children: ReactNode }) {
  const body = (
    <>
      <span className="flex-1 font-medium">{label}</span>
      <span className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">{children}</span>
    </>
  );
  if (!href) return <div className={ROW}>{body}</div>;
  return (
    <Link href={href} className={`${ROW} transition-colors hover:bg-accent`}>
      {body}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

function AdminHome() {
  const t = useXT();
  const me = useMe();
  const rooms = me.tenant.product === "rooms";
  const pending = domainPending(me);
  return (
    <div className="space-y-8">
      {!rooms && me.tenant.status !== "active" && <Notice kind="info">{t("workspace.status_onboarding")}</Notice>}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("wshome.often")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {OFTEN[rooms ? "rooms" : "workspace"].map(({ path, icon: Icon, label }) => (
            <Link key={path} href={path} className="flex min-h-[52px] items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 font-medium transition-colors hover:bg-accent">
              <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              {t(label)}
            </Link>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{t("wshome.company")}</h2>
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          <Row label={t("wshome.name")}>{me.tenant.name}</Row>
          {!rooms && me.domain && (
            <Row label={t("wshome.email")} href="/workspace/domain">
              <span className="inline-flex items-center gap-1.5">
                {pending ? <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden /> : <CheckCircle className="h-4 w-4 shrink-0 text-success" aria-hidden />}
                {t(pending ? "wshome.email_pending" : "wshome.email_works", { domain: me.domain.name })}
              </span>
            </Row>
          )}
          {!rooms && me.portal?.url && (
            <Row label={t("wshome.sign_in_address")} href="/workspace/appearance">
              {me.portal.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}
            </Row>
          )}
          <Row label={t("wshome.you")}>{me.user.email}</Row>
        </div>
      </section>
    </div>
  );
}

function PersonHome() {
  const t = useXT();
  const me = useMe();
  const pages = workspaceSections(me).find((s) => s.id === "mine")?.pages ?? [];
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">{t("workspace.signed_in_as", { email: me.user.email })}</p>
      <div className="grid gap-3">
        {pages.map((p) => {
          const { icon: Icon, description } = MINE[p.path];
          return (
            <Link key={p.path} href={p.path} className="flex items-center gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:bg-accent">
              <Icon className="h-5 w-5 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t(p.title)}</span>
                <span className="block text-sm text-muted-foreground">{t(description)}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

function Home() {
  return useMe().user.role === "admin" ? <AdminHome /> : <PersonHome />;
}

export default function WorkspacePage() {
  const t = useXT();
  return (
    <WorkspaceShell title={t("wsnav.home")}>
      <Home />
    </WorkspaceShell>
  );
}
