"use client";

// Platform step 167, part C: the panel at the side of the Employees page — one
// person with everything the admin can change (C1, I8, steps 18, 41, 101, 108),
// and the form for a new one. Xenaxio makes the temporary password and shows it
// once; an own one can be typed instead.
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import { Check, Copy, X } from "@/components/icons";
import { ToggleSwitch } from "@/components/settings/settings-section";
import { AvatarEditor } from "@/components/xenaxio/avatar-editor";
import { NameForm, saveMyName } from "@/components/xenaxio/name-setting";
import { Field, Notice, PasswordField, TextField } from "@/components/xenaxio/ui";
import { useEdgeSwipeClose } from "@/components/xenaxio/use-close-gestures";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { errorText, type WorkspaceDomain, type WorkspaceUser, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { addressFromName, temporaryPassword } from "@/lib/xenaxio/new-employee";

const MB = 1024 * 1024;
const GB = 1024 * MB;
/** The shortest password the platform takes. */
const PASSWORD_MIN = 10;

type Message = { kind: "error" | "success"; text: string };

/** "0.4 GB", "12 MB" in the interface language. */
export function useBytes(): (bytes: number) => string {
  const t = useXT();
  const locale = useLocale();
  return (bytes) => {
    const gb = bytes >= GB;
    const n = bytes / (gb ? GB : MB);
    // Small mailboxes would otherwise all read "0 MB".
    return t(gb ? "users.gb" : "users.mb", { n: n.toLocaleString(locale, { maximumFractionDigits: gb || n < 10 ? 1 : 0 }) });
  };
}

/** `locked`: only its own buttons close it, not a click beside it or Escape (a password shown once). */
export function SidePanel({ title, onClose, locked = false, children }: { title: string; onClose: () => void; locked?: boolean; children: ReactNode }) {
  const t = useXT();
  const id = useId();
  const slip = () => {
    if (!locked) onClose();
  };
  const ref = useFocusTrap({ isActive: true, onEscape: slip, restoreFocus: true });
  const swipe = useEdgeSwipeClose(onClose, !locked);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onMouseDown={(e) => e.target === e.currentTarget && slip()}>
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className="flex h-full w-full max-w-md flex-col border-l border-border bg-background pt-[var(--app-top-inset)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] shadow-xl"
        style={swipe.style}
        {...swipe.handlers}
      >
        <div className="flex items-center gap-2 border-b border-border px-4 py-3">
          <h2 id={id} className="min-w-0 flex-1 truncate text-lg font-semibold">{title}</h2>
          <button type="button" className="rounded p-2 text-muted-foreground hover:bg-muted" onClick={onClose} aria-label={t("common.close")}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">{children}</div>
      </aside>
    </div>
  );
}

/** The password to pass on, shown once. */
function ShownPassword({ password }: { password: string }) {
  const t = useXT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      // No clipboard here: the password can be selected and copied by hand.
    }
  };
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-4">
      <p className="text-sm font-medium">{t("users.temp_password")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <code className="select-all break-all text-lg" data-testid="temporary-password">{password}</code>
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
          {copied ? <Check className="mr-1.5 h-4 w-4" /> : <Copy className="mr-1.5 h-4 w-4" />}
          {copied ? t("users.password_copied") : t("users.password_copy")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">{t("users.password_once")}</p>
    </div>
  );
}

/** Xenaxio makes the password (`own` is null) or the admin types one. */
function PasswordChoice({ own, onChange }: { own: string | null; onChange: (own: string | null) => void }) {
  const t = useXT();
  return (
    <div className="space-y-2">
      {own === null ? (
        <p className="text-sm text-muted-foreground">{t("users.password_made")}</p>
      ) : (
        <PasswordField label={t("users.temp_password")} hint={t("users.password_own_hint")} autoComplete="new-password" value={own} onChange={(e) => onChange(e.target.value)} autoFocus required />
      )}
      <button type="button" className="text-sm text-primary hover:underline" onClick={() => onChange(own === null ? "" : null)}>
        {own === null ? t("users.password_own") : t("users.password_auto")}
      </button>
    </div>
  );
}

export function AddEmployee({ domains, fallbackDomain, onClose, onAdded }: { domains: WorkspaceDomain[]; fallbackDomain: string; onClose: () => void; onAdded: () => Promise<void> }) {
  const t = useXT();
  const locale = useLocale();
  const [name, setName] = useState("");
  /** Null: follows the name. */
  const [typed, setTyped] = useState<string | null>(null);
  const [domainId, setDomainId] = useState("");
  const [own, setOwn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<{ email: string; password: string } | null>(null);
  const localPart = typed ?? addressFromName(name, locale);
  const domain = domains.find((d) => d.id === domainId) ?? domains[0];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const password = own ?? temporaryPassword();
    try {
      const user = await xenaxio.createUser({ displayName: name.trim(), localPart: localPart.trim().toLowerCase(), password, ...(domainId ? { domainId } : {}) });
      setAdded({ email: user.email, password });
      void onAdded();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  if (added)
    return (
      <SidePanel title={t("users.added_title")} onClose={onClose} locked>
        <Notice kind="success">{t("users.created", { email: added.email })}</Notice>
        <ShownPassword password={added.password} />
        <Button onClick={onClose} autoFocus>{t("users.done")}</Button>
      </SidePanel>
    );

  return (
    <SidePanel title={t("users.add")} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
        <TextField label={t("users.full_name")} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={100} required />
        <Field label={t("users.address")} htmlFor="new-user-address">
          <div className="flex items-center gap-2">
            <Input id="new-user-address" value={localPart} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} className="min-w-0 flex-1" required />
            {domains.length > 1 ? (
              <select aria-label={t("users.domain")} className="h-10 max-w-[55%] rounded-md border border-input bg-background px-2 text-sm" value={domain?.id} onChange={(e) => setDomainId(e.target.value)}>
                {domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {`@${d.name}${d.status === "active" ? "" : ` (${t("domain.status_pending")})`}`}
                  </option>
                ))}
              </select>
            ) : (
              <span className="max-w-[50%] truncate text-sm text-muted-foreground">@{domain?.name ?? fallbackDomain}</span>
            )}
          </div>
        </Field>
        {domain?.status === "pending" && <p className="text-xs text-muted-foreground">{t("users.domain_pending_hint")}</p>}
        <PasswordChoice own={own} onChange={setOwn} />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy || !name.trim() || !localPart.trim() || (own !== null && own.length < PASSWORD_MIN)}>
          {busy ? t("users.creating") : t("users.add")}
        </Button>
      </form>
    </SidePanel>
  );
}

function Part({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="space-y-3 border-t border-border pt-5">
      {title && <h3 className="text-sm font-medium">{title}</h3>}
      {children}
    </section>
  );
}

export function EmployeeCard({ user, isSelf, maxQuotaBytes, aiEnabled, onClose, onChanged, onDeleted }: {
  user: WorkspaceUser;
  isSelf: boolean;
  maxQuotaBytes: number;
  /** Undefined: the platform has no AI. */
  aiEnabled: boolean | undefined;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onDeleted: (email: string) => void;
}) {
  const t = useXT();
  const bytes = useBytes();
  const savedAliases = user.aliases.join(", ");
  const savedGb = String(Math.round((user.quotaBytes / GB) * 100) / 100);
  const [aliases, setAliases] = useState(savedAliases);
  const [gb, setGb] = useState(savedGb);
  const [busy, setBusy] = useState(false);
  /** Step 18: errors and confirmations show next to what they are about. */
  const [notice, setNotice] = useState<(Message & { at: "aliases" | "quota" | "ai" | "password" | "account" }) | null>(null);
  const [asking, setAsking] = useState<"block" | "delete" | null>(null);
  /** The part for a new password: closed, open (own: typed by the admin) or done. */
  const [reset, setReset] = useState<{ own: string | null } | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  const run = async (at: NonNullable<typeof notice>["at"], action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ at, kind: "success", text: success });
      await onChanged();
      return true;
    } catch (err) {
      setNotice({ at, kind: "error", text: errorText(t, err) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const said = (at: NonNullable<typeof notice>["at"]) => notice?.at === at && <Notice kind={notice.kind}>{notice.text}</Notice>;

  const saveAliases = (e: FormEvent) => {
    e.preventDefault();
    const list = aliases.split(/[,\s]+/).map((a) => a.trim().toLowerCase()).filter(Boolean);
    void run("aliases", async () => setAliases((await xenaxio.setAliases(user.id, list)).aliases.join(", ")), t("users.aliases_saved"));
  };
  const saveQuota = (e: FormEvent) => {
    e.preventDefault();
    void run("quota", () => xenaxio.setQuota(user.id, Math.round(Number(gb) * 1024)), t("users.quota_saved"));
  };
  const setNewPassword = (e: FormEvent) => {
    e.preventDefault();
    const next = reset?.own ?? temporaryPassword();
    void run("password", async () => {
      await xenaxio.resetPassword(user.id, next);
      // Shown before the list loads again: it cannot be asked for a second time.
      setPassword(next);
      setReset(null);
    });
  };
  const remove = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await xenaxio.deleteUser(user.id);
      onDeleted(user.email);
    } catch (err) {
      setNotice({ at: "account", kind: "error", text: errorText(t, err) });
      setBusy(false);
    }
  };

  const blocked = user.status === "disabled";
  return (
    <SidePanel title={user.displayName} onClose={onClose} locked={password !== null}>
      <div className="space-y-3">
        <AvatarEditor key={user.avatarUrl ?? "none"} target={{ kind: "users", id: user.id }} url={user.avatarUrl} name={user.displayName} email={user.email} size="lg" onChanged={() => void onChanged()} />
        <p className="break-all text-sm text-muted-foreground">
          {user.email} · {user.role === "admin" ? t("users.role_admin") : t("users.role_user")}
        </p>
        {/* Step 108: blocked by Xenaxio — only Xenaxio lifts it. */}
        {blocked && <Notice kind="error">{user.blockedByOperator ? t("users.operator_blocked_hint") : t("users.disabled_note")}</Notice>}
        {!blocked && user.mustChangePassword && !password && <Notice kind="info">{t("users.must_change_note")}</Notice>}
      </div>

      {/* Step 101: the name everywhere (portal, colleagues, Rooms, sender name). */}
      <div className="space-y-1.5">
        <label htmlFor={`name-${user.id}`} className="text-sm font-medium">{t("name.label")}</label>
        <NameForm id={`name-${user.id}`} initial={user.displayName} save={isSelf ? saveMyName : async (name) => (await xenaxio.setUserName(user.id, name)).displayName} onSaved={() => void onChanged()} />
      </div>

      {aiEnabled !== undefined && (
        <Part>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">{t("users.ai_can")}</span>
            <ToggleSwitch checked={aiEnabled} disabled={busy} ariaLabel={t("users.ai_can")} onChange={(on) => void run("ai", () => xenaxio.setUserAi(user.id, on))} />
          </div>
          {said("ai")}
        </Part>
      )}

      <Part>
        <form onSubmit={saveAliases} className="space-y-2">
          <TextField label={t("users.aliases")} hint={t("users.aliases_hint", { domain: user.email.split("@")[1] ?? "" })} value={aliases} onChange={(e) => setAliases(e.target.value)} autoCapitalize="none" spellCheck={false} />
          <Button type="submit" size="sm" variant="outline" disabled={busy || aliases.trim() === savedAliases}>{t("users.aliases_save")}</Button>
        </form>
        {said("aliases")}
      </Part>

      <Part>
        <form onSubmit={saveQuota} className="space-y-2">
          <TextField label={t("users.size")} hint={`${t("users.used", { used: user.usedBytes != null ? bytes(user.usedBytes) : "–", quota: bytes(user.quotaBytes) })}. ${t("users.size_hint", { max: bytes(maxQuotaBytes) })}`} type="number" inputMode="decimal" step="any" min={0.1} max={maxQuotaBytes / GB} value={gb} onChange={(e) => setGb(e.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={busy || !(Number(gb) > 0) || gb === savedGb}>{t("users.quota_save")}</Button>
        </form>
        {said("quota")}
      </Part>

      {!isSelf && (
        <Part title={t("users.password_title")}>
          {password ? (
            <ShownPassword password={password} />
          ) : reset ? (
            <form onSubmit={setNewPassword} className="space-y-3" noValidate>
              <p className="text-sm">{t("users.reset_note")}</p>
              <PasswordChoice own={reset.own} onChange={(own) => setReset({ own })} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={busy || (reset.own !== null && reset.own.length < PASSWORD_MIN)}>{t("users.reset_submit")}</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setReset(null)}>{t("common.cancel")}</Button>
              </div>
            </form>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setReset({ own: null })}>{t("users.reset")}</Button>
          )}
          {said("password")}
        </Part>
      )}

      {!isSelf && (
        <Part title={t("users.account_title")}>
          <div className="flex flex-wrap gap-2">
            {!user.blockedByOperator && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => (blocked ? void run("account", () => xenaxio.setUserStatus(user.id, "active")) : setAsking("block"))}>
                {blocked ? t("users.enable") : t("users.disable")}
              </Button>
            )}
            <Button size="sm" variant="outline" className="text-destructive" disabled={busy} onClick={() => setAsking("delete")}>{t("users.delete")}</Button>
          </div>
          {said("account")}
        </Part>
      )}

      <ConfirmDialog
        isOpen={asking === "block"}
        onClose={() => setAsking(null)}
        title={t("users.disable_title", { name: user.displayName })}
        message={t("users.disable_confirm")}
        confirmText={t("users.disable")}
        cancelText={t("common.cancel")}
        variant="destructive"
        onConfirm={() => {
          setAsking(null);
          void run("account", () => xenaxio.setUserStatus(user.id, "disabled"));
        }}
      />
      <PromptDialog
        isOpen={asking === "delete"}
        onClose={() => setAsking(null)}
        title={t("users.delete_title", { name: user.displayName })}
        message={t("users.delete_prompt", { email: user.email })}
        confirmText={t("users.delete")}
        cancelText={t("common.cancel")}
        validate={(v) => (v.toLowerCase() === user.email.toLowerCase() ? null : t("users.delete_mismatch"))}
        onSubmit={() => void remove()}
      />
    </SidePanel>
  );
}
