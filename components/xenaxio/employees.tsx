"use client";

// Employees (scenario 2, A2, C1): everyone in one table with search, filter and
// sorting; a click opens the person at the side (platform step 167, part C).
// The filter and sorting are kept on the platform (rule 10).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "next-intl";
import { avatarInitials } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowDown, ArrowUp, Plus } from "@/components/icons";
import { AddEmployee, EmployeeCard, useBytes } from "@/components/xenaxio/employee-panel";
import { Field, Notice } from "@/components/xenaxio/ui";
import { useMe } from "@/components/xenaxio/workspace-shell";
import { withBasePath } from "@/lib/browser-navigation";
import { errorKey, type WorkspaceDomain, type WorkspaceUser, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { useViewPrefs } from "@/lib/xenaxio/view-prefs";
import { cn } from "@/lib/utils";

const SHOW = ["all", "admins", "temporary", "blocked"] as const;
const SORT = ["name", "used"] as const;
type View = { show: (typeof SHOW)[number]; sort: (typeof SORT)[number]; desc: boolean };

/** The stored view, with anything unknown or old dropped. */
export function parseEmployeesView(raw: Record<string, unknown>): View {
  return {
    show: SHOW.find((s) => s === raw.show) ?? "all",
    sort: SORT.find((s) => s === raw.sort) ?? "name",
    desc: raw.desc === true,
  };
}

const shown: Record<View["show"], (u: WorkspaceUser) => boolean> = {
  all: () => true,
  admins: (u) => u.role === "admin",
  temporary: (u) => u.mustChangePassword,
  blocked: (u) => u.status === "disabled",
};

/** The people to show: every typed word is in the name or an address. */
export function employeesInView(users: WorkspaceUser[], view: View, query: string, locale: string): WorkspaceUser[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const byName = new Intl.Collator(locale).compare;
  const list = users
    .filter(shown[view.show])
    .filter((u) => words.every((w) => `${u.displayName} ${u.email} ${u.aliases.join(" ")}`.toLowerCase().includes(w)))
    .sort((a, b) => (view.sort === "used" ? (a.usedBytes ?? 0) - (b.usedBytes ?? 0) : 0) || byName(a.displayName, b.displayName));
  return view.desc ? list.reverse() : list;
}

function Picture({ user }: { user: WorkspaceUser }) {
  return (
    <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary/15 text-xs font-semibold text-primary">
      {user.avatarUrl ? <img src={withBasePath(user.avatarUrl)} alt="" className="h-full w-full object-cover" /> : avatarInitials(user.displayName, user.email)}
    </span>
  );
}

function Note({ user }: { user: WorkspaceUser }) {
  const t = useXT();
  if (user.status === "disabled") return <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs text-destructive">{user.blockedByOperator ? t("users.operator_blocked_badge") : t("users.disabled_badge")}</span>;
  if (user.mustChangePassword) return <span className="rounded-full bg-warning/20 px-2.5 py-0.5 text-xs text-foreground">{t("users.must_change")}</span>;
  return null;
}

export function EmployeesView() {
  const t = useXT();
  const locale = useLocale();
  const me = useMe();
  const bytes = useBytes();
  const [view, setView] = useViewPrefs("workspace.users", parseEmployeesView);
  const [query, setQuery] = useState("");
  const [domains, setDomains] = useState<WorkspaceDomain[]>([]);
  const [users, setUsers] = useState<WorkspaceUser[] | null>(null);
  const [limits, setLimits] = useState({ maxMailboxes: 0, mailboxQuotaBytes: 0 });
  const [ai, setAi] = useState<Map<string, boolean> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const [res, company, aiInfo] = await Promise.all([
        xenaxio.users(),
        xenaxio.domains(),
        // AI per person is shown only when the platform has AI configured.
        xenaxio.aiAdmin().catch(() => null),
      ]);
      setDomains(company.domains);
      setAi(aiInfo?.configured ? new Map(aiInfo.users.map((u) => [u.id, u.aiEnabled])) : null);
      setLimits(res.limits);
      setUsers(res.users);
    } catch (err) {
      setMessage({ kind: "error", text: t(errorKey(err)) });
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Home links straight to a person or to the form for a new one; the address
  // is cleaned at once, so a reload does not open it again.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search);
    if (!asked.has("person") && !asked.has("add")) return;
    setOpen(asked.get("person"));
    setAdding(asked.has("add"));
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);

  const list = useMemo(() => (users ? employeesInView(users, view, query, locale) : []), [users, view, query, locale]);

  if (!users) return message ? <Notice kind="error">{message.text}</Notice> : <p className="text-sm text-muted-foreground">{t("common.loading")}</p>;

  const person = users.find((u) => u.id === open);
  const sortBy = (sort: View["sort"]) => setView({ sort, desc: view.sort === sort ? !view.desc : sort === "used" });
  const column = (sort: View["sort"], label: string, className?: string) => (
    <th scope="col" aria-sort={view.sort === sort ? (view.desc ? "descending" : "ascending") : undefined} className={cn("px-4 py-2 font-medium", className)}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => sortBy(sort)}>
        {label}
        {view.sort === sort && (view.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t("users.count", { count: users.length, limit: limits.maxMailboxes })}</p>
        <Button
          onClick={() => {
            setMessage(null);
            setAdding(true);
          }}
        >
          <Plus className="mr-1.5 h-4 w-4" />
          {t("users.add")}
        </Button>
      </div>
      {message && <Notice kind={message.kind}>{message.text}</Notice>}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[14rem] flex-1">
          <Field label={t("users.find")} htmlFor="find-employee">
            <Input id="find-employee" type="search" autoComplete="off" placeholder={t("users.find_hint")} value={query} onChange={(e) => setQuery(e.target.value)} />
          </Field>
        </div>
        <Field label={t("users.show")} htmlFor="show-employees">
          <select id="show-employees" className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={view.show} onChange={(e) => setView({ show: e.target.value as View["show"] })}>
            {SHOW.map((s) => (
              <option key={s} value={s}>{t(`users.show_${s}`)}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="border-b border-border text-left text-xs text-muted-foreground">
            <tr>
              {column("name", t("users.col_name"))}
              <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">{t("users.col_role")}</th>
              {ai && <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">{t("users.col_ai")}</th>}
              {column("used", t("users.col_used"), "hidden sm:table-cell")}
              <th scope="col" className="hidden px-4 py-2 font-medium sm:table-cell">{t("users.col_note")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {list.map((u) => (
              <tr key={u.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOpen(u.id)}>
                <th scope="row" className="max-w-0 px-4 py-2.5 text-left font-normal sm:w-1/2">
                  {/* The row's click opens it too; the button is for the keyboard and screen readers. */}
                  <button type="button" className="flex w-full min-w-0 items-center gap-3 text-left">
                    <Picture user={u} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{u.displayName}</span>
                      <span className="block truncate text-muted-foreground">{u.email}</span>
                    </span>
                    <span className="shrink-0 sm:hidden"><Note user={u} /></span>
                  </button>
                </th>
                <td className="hidden px-4 py-2.5 sm:table-cell">{u.role === "admin" ? t("users.role_admin") : t("users.role_user")}</td>
                {ai && <td className="hidden px-4 py-2.5 sm:table-cell">{ai.get(u.id) ? t("users.on") : t("users.off")}</td>}
                <td className="hidden whitespace-nowrap px-4 py-2.5 tabular-nums sm:table-cell">{u.usedBytes != null ? bytes(u.usedBytes) : "–"}</td>
                <td className="hidden px-4 py-2.5 sm:table-cell"><Note user={u} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length === 0 && <p className="p-4 text-sm text-muted-foreground">{t("users.none")}</p>}
      </div>

      {adding && <AddEmployee domains={domains} fallbackDomain={me.user.email.split("@")[1] ?? ""} onClose={() => setAdding(false)} onAdded={load} />}
      {person && !adding && (
        <EmployeeCard
          key={person.id}
          user={person}
          isSelf={person.id === me.user.id}
          maxQuotaBytes={limits.mailboxQuotaBytes}
          aiEnabled={ai?.get(person.id)}
          onClose={() => setOpen(null)}
          onChanged={load}
          onDeleted={(email) => {
            setOpen(null);
            setMessage({ kind: "success", text: t("users.deleted", { email }) });
            void load();
          }}
        />
      )}
    </div>
  );
}
