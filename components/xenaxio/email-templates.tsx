"use client";

// Step 154, part D: templates of the email API for the company's admin. A list of templates;
// the editor with the code on the left (subject, HTML, text, example data as JSON) and the
// preview on the right, rendered by the platform; "Testmail an mich"; the company's layout
// (logo and colour by default, or its own HTML with {{content}}). No visual builder. The open
// language and whether the layout is shown are kept on the platform (rule 10); colours only
// from the theme (rule 11).
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice, Spinner } from "@/components/xenaxio/ui";
import { cn } from "@/lib/utils";
import {
  type ApiSender,
  type EmailTemplateSummary,
  errorText,
  type TemplateDraft,
  type TemplateLocale,
  type TemplatePreview,
  type TemplateProblem,
  templateProblems,
  xenaxio,
} from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";
import { useViewPrefs } from "@/lib/xenaxio/view-prefs";

const field = "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm";
const code = "w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-xs";
const LOCALES: TemplateLocale[] = ["de", "en"];

const parsePrefs = (raw: Record<string, unknown>) => ({
  locale: (raw.locale === "en" ? "en" : "de") as TemplateLocale,
  layoutOpen: raw.layoutOpen === true,
});

const EMPTY: TemplateDraft = {
  key: "",
  name: "",
  texts: { de: { subject: "", html: "<p>Hallo {{name}},</p>\n<p></p>", text: null } },
  useLayout: true,
  sample: { name: "Erika Musterfrau" },
};

export function Templates() {
  const t = useXT();
  const [list, setList] = useState<EmailTemplateSummary[] | null>(null);
  const [layout, setLayout] = useState<{ html: string | null; default: string } | null>(null);
  const [senders, setSenders] = useState<ApiSender[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; draft: TemplateDraft } | null>(null);
  const [removing, setRemoving] = useState<EmailTemplateSummary | null>(null);
  const [prefs, setPrefs] = useViewPrefs("workspace.email-api.templates", parsePrefs);

  const load = useCallback(async () => {
    try {
      const res = await xenaxio.emailTemplates();
      setList(res.templates);
      setLayout(res.layout);
    } catch (err) {
      setError(errorText(t, err));
    }
  }, [t]);
  useEffect(() => {
    void load();
    xenaxio
      .emailApi()
      .then((o) => setSenders(o.senders.filter((s) => s.allowed)))
      .catch(() => undefined);
  }, [load]);

  const open = async (s: EmailTemplateSummary) => {
    setError(null);
    try {
      const full = await xenaxio.emailTemplate(s.id);
      setEditing({ id: full.id, draft: { key: full.key, name: full.name, texts: full.texts, useLayout: full.useLayout, sample: full.sample } });
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  const remove = async (s: EmailTemplateSummary) => {
    setRemoving(null);
    try {
      await xenaxio.removeEmailTemplate(s.id);
      setList((l) => l?.filter((x) => x.id !== s.id) ?? null);
    } catch (err) {
      setError(errorText(t, err));
    }
  };

  if (editing) {
    return (
      <Editor
        id={editing.id}
        initial={editing.draft}
        senders={senders}
        locale={prefs.locale}
        onLocale={(locale) => setPrefs({ locale })}
        onClose={async () => {
          setEditing(null);
          await load();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("emailApi.templates_intro")}</p>
      {error && <Notice kind="error">{error}</Notice>}
      <Button size="sm" onClick={() => setEditing({ id: null, draft: EMPTY })}>
        {t("emailApi.template_new")}
      </Button>
      {!list ? (
        <Spinner label={t("common.loading")} />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("emailApi.no_templates")}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-3" data-testid="template">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">
                  {s.name} <code className="ml-1 rounded bg-muted px-1 text-xs">{s.key}</code>
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("emailApi.template_line", { locales: s.locales.map((l) => l.toUpperCase()).join(", "), variables: s.variables.join(", ") || "—" })}
                  {!s.useLayout && ` · ${t("emailApi.template_no_layout")}`}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => void open(s)}>
                {t("emailApi.template_edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRemoving(s)}>
                {t("emailApi.template_remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {layout && <Layout value={layout} open={prefs.layoutOpen} onOpen={(layoutOpen) => setPrefs({ layoutOpen })} onSaved={setLayout} />}

      <ConfirmDialog
        isOpen={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && void remove(removing)}
        title={t("emailApi.template_remove_title")}
        message={removing ? t("emailApi.template_remove_text", { key: removing.key }) : ""}
        confirmText={t("emailApi.template_remove")}
        variant="destructive"
      />
    </div>
  );
}

/** The reason in the person's language by its code; the platform's English text if the code is unknown here. */
function problemText(t: (key: string, values?: Record<string, string | number>) => string, p: TemplateProblem): string {
  if (!p.code) return p.message;
  const key = `emailApi.problem_${p.code}`;
  const text = t(key, p.params);
  return text === key ? p.message : text;
}

function ProblemList({ problems }: { problems: TemplateProblem[] }) {
  const t = useXT();
  if (problems.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-md border border-destructive p-2 text-xs text-destructive" data-testid="template-problems">
      {problems.map((p, i) => (
        <li key={i}>
          {p.locale ? `${p.locale.toUpperCase()} · ` : ""}
          {t(`emailApi.template_field_${p.field}`)}
          {p.expression !== undefined ? ` · {{${p.expression}}}` : ""}: {problemText(t, p)}
        </li>
      ))}
    </ul>
  );
}

function Editor({
  id,
  initial,
  senders,
  locale,
  onLocale,
  onClose,
}: {
  id: string | null;
  initial: TemplateDraft;
  senders: ApiSender[];
  locale: TemplateLocale;
  onLocale: (l: TemplateLocale) => void;
  onClose: () => void | Promise<void>;
}) {
  const t = useXT();
  const [draft, setDraft] = useState<TemplateDraft>(initial);
  const [sampleText, setSampleText] = useState(() => JSON.stringify(initial.sample, null, 2));
  const [sampleError, setSampleError] = useState(false);
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [problems, setProblems] = useState<TemplateProblem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sender, setSender] = useState("");
  const shown: TemplateLocale = draft.texts[locale] ? locale : draft.texts.de ? "de" : "en";
  const text = draft.texts[shown];
  const seq = useRef(0);

  // The platform renders the draft with the example data, half a second after the last change.
  useEffect(() => {
    const n = ++seq.current;
    const timer = setTimeout(() => {
      xenaxio
        .previewEmailTemplate({ texts: draft.texts, useLayout: draft.useLayout, sample: draft.sample, locale: shown })
        .then((p) => n === seq.current && setPreview(p))
        .catch(() => undefined);
    }, 500);
    return () => clearTimeout(timer);
  }, [draft.texts, draft.useLayout, draft.sample, shown]);

  const setText = (change: Partial<{ subject: string; html: string; text: string | null }>) =>
    setDraft((d) => {
      const current = d.texts[shown] ?? { subject: "", html: "", text: null };
      return { ...d, texts: { ...d.texts, [shown]: { ...current, ...change } } };
    });

  const setLanguage = (l: TemplateLocale, on: boolean) => {
    setDraft((d) => {
      const texts = { ...d.texts };
      if (on) texts[l] = texts[l] ?? { subject: "", html: "", text: null };
      else delete texts[l];
      return { ...d, texts };
    });
    if (on) onLocale(l);
  };

  const setSample = (raw: string) => {
    setSampleText(raw);
    try {
      const v: unknown = JSON.parse(raw || "{}");
      if (v && typeof v === "object" && !Array.isArray(v)) {
        setSampleError(false);
        setDraft((d) => ({ ...d, sample: v as Record<string, unknown> }));
        return;
      }
    } catch {
      // shown below
    }
    setSampleError(true);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setProblems([]);
    try {
      const body = { ...draft, key: draft.key.trim(), name: draft.name.trim() };
      if (id) await xenaxio.updateEmailTemplate(id, body);
      else await xenaxio.createEmailTemplate(body);
      await onClose();
    } catch (err) {
      const list = templateProblems(err);
      if (list.length) setProblems(list);
      else setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const chosen = senders.find((s) => `${s.kind}:${s.id}` === sender);
      const res = await xenaxio.testEmailTemplate({
        texts: draft.texts,
        useLayout: draft.useLayout,
        sample: draft.sample,
        locale: shown,
        ...(chosen ? { sender: { kind: chosen.kind, id: chosen.id } } : {}),
      });
      setInfo(t("emailApi.template_test_sent", { to: res.to, from: res.from }));
    } catch (err) {
      const list = templateProblems(err);
      if (list.length) setProblems(list);
      else setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const shownProblems = problems.length ? problems : (preview?.problems ?? []);
  const canSave = draft.key.trim() !== "" && draft.name.trim() !== "" && Object.keys(draft.texts).length > 0 && !sampleError;

  return (
    <form onSubmit={save} className="space-y-4" data-testid="template-editor">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-base font-semibold">{id ? t("emailApi.template_edit_title", { key: initial.key }) : t("emailApi.template_new")}</h2>
        <Button type="button" size="sm" variant="ghost" onClick={() => void onClose()}>
          {t("emailApi.template_cancel")}
        </Button>
        <Button type="submit" size="sm" disabled={busy || !canSave}>
          {t("emailApi.template_save")}
        </Button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {info && <Notice kind="success">{info}</Notice>}
      <ProblemList problems={shownProblems} />

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium">
              {t("emailApi.template_key")}
              <input className={cn(field, "font-mono")} value={draft.key} maxLength={64} placeholder="invoice" onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value.toLowerCase() }))} />
            </label>
            <label className="block space-y-1 text-xs font-medium">
              {t("emailApi.template_name")}
              <input className={field} value={draft.name} maxLength={100} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {LOCALES.map((l) => (
              <span key={l} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  aria-label={t(`emailApi.template_lang_${l}`)}
                  checked={Boolean(draft.texts[l])}
                  disabled={Boolean(draft.texts[l]) && Object.keys(draft.texts).length === 1}
                  onChange={(e) => setLanguage(l, e.target.checked)}
                />
                <button
                  type="button"
                  disabled={!draft.texts[l]}
                  onClick={() => onLocale(l)}
                  className={cn("rounded px-2 py-0.5", shown === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground disabled:opacity-50")}
                >
                  {t(`emailApi.template_lang_${l}`)}
                </button>
              </span>
            ))}
          </div>

          {text && (
            <>
              <label className="block space-y-1 text-xs font-medium">
                {t("emailApi.template_subject")}
                <input className={field} value={text.subject} maxLength={998} onChange={(e) => setText({ subject: e.target.value })} />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                HTML
                <textarea className={code} rows={14} spellCheck={false} value={text.html} onChange={(e) => setText({ html: e.target.value })} />
              </label>
              <label className="block space-y-1 text-xs font-medium">
                {t("emailApi.template_text")}
                <textarea
                  className={code}
                  rows={4}
                  spellCheck={false}
                  value={text.text ?? ""}
                  placeholder={t("emailApi.template_text_auto")}
                  onChange={(e) => setText({ text: e.target.value === "" ? null : e.target.value })}
                />
              </label>
            </>
          )}

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={draft.useLayout} onChange={(e) => setDraft((d) => ({ ...d, useLayout: e.target.checked }))} />
            {t("emailApi.template_use_layout")}
          </label>

          <label className="block space-y-1 text-xs font-medium">
            {t("emailApi.template_sample")}
            <textarea className={cn(code, sampleError && "border-destructive")} rows={6} spellCheck={false} value={sampleText} onChange={(e) => setSample(e.target.value)} />
            {sampleError && <span className="text-destructive">{t("emailApi.template_sample_invalid")}</span>}
          </label>
          <p className="text-xs text-muted-foreground">{t("emailApi.template_syntax")}</p>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium">{t("emailApi.template_preview")}</p>
          {preview?.rendered ? (
            <>
              <p className="rounded-md border border-border bg-card px-2 py-1 text-sm" data-testid="template-subject">
                {preview.rendered.subject}
              </p>
              <iframe title={t("emailApi.template_preview")} sandbox="" srcDoc={preview.rendered.html} className="h-[480px] w-full rounded-md border border-border bg-background" />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{preview ? t("emailApi.template_preview_none") : t("common.loading")}</p>
          )}
          {preview && preview.variables.length > 0 && <p className="text-xs text-muted-foreground">{t("emailApi.template_variables", { names: preview.variables.join(", ") })}</p>}

          <div className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2">
            <label className="block min-w-0 flex-1 space-y-1 text-xs font-medium">
              {t("emailApi.template_test_from")}
              <select className={field} value={sender} onChange={(e) => setSender(e.target.value)}>
                <option value="">{senders[0] ? senders[0].email : "—"}</option>
                {senders.slice(1).map((s) => (
                  <option key={`${s.kind}:${s.id}`} value={`${s.kind}:${s.id}`}>
                    {s.email}
                  </option>
                ))}
              </select>
            </label>
            <Button type="button" size="sm" variant="outline" disabled={busy || senders.length === 0 || !preview?.rendered} onClick={() => void test()}>
              {t("emailApi.template_test")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("emailApi.template_test_hint")}</p>
        </div>
      </div>
    </form>
  );
}

function Layout({
  value,
  open,
  onOpen,
  onSaved,
}: {
  value: { html: string | null; default: string };
  open: boolean;
  onOpen: (open: boolean) => void;
  onSaved: (v: { html: string | null; default: string }) => void;
}) {
  const t = useXT();
  const [html, setHtml] = useState(value.html ?? "");
  const [problems, setProblems] = useState<TemplateProblem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = async (next: string | null) => {
    setBusy(true);
    setError(null);
    setProblems([]);
    setSaved(false);
    try {
      const res = await xenaxio.setEmailLayout(next);
      onSaved(res);
      setHtml(res.html ?? "");
      setSaved(true);
    } catch (err) {
      const list = templateProblems(err);
      if (list.length) setProblems(list);
      else setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4" data-testid="template-layout">
      <button type="button" className="flex w-full items-center justify-between text-left text-sm font-medium" aria-expanded={open} onClick={() => onOpen(!open)}>
        {t("emailApi.layout_title")}
        <span className="text-xs text-muted-foreground">{value.html ? t("emailApi.layout_own") : t("emailApi.layout_default")}</span>
      </button>
      {open && (
        <>
          <p className="text-xs text-muted-foreground">{t("emailApi.layout_intro")}</p>
          {error && <Notice kind="error">{error}</Notice>}
          {saved && <Notice kind="success">{t("emailApi.layout_saved")}</Notice>}
          <ProblemList problems={problems} />
          <textarea className={code} rows={12} spellCheck={false} value={html} placeholder={t("emailApi.layout_placeholder")} onChange={(e) => setHtml(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy || html.trim() === "" || html === (value.html ?? "")} onClick={() => void save(html)}>
              {t("emailApi.layout_save")}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setHtml(value.default)}>
              {t("emailApi.layout_start_default")}
            </Button>
            {value.html && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save(null)}>
                {t("emailApi.layout_reset")}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
