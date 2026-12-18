"use client";

// xenaxio stage E4, part D (platform step 157): "describe it in words". The
// company's model writes the draft from a description (new flow) or changes
// it from a sentence (here, in the editor); the platform checks the result
// and says what changed. Spends the company's AI tokens. Theme colours only.
import { type FormEvent, useState } from "react";
import { Sparkles, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/xenaxio/ui";
import { errorText, type FlowChange, type FlowDraftState, type FlowWritten, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

const MAX = 4000;
const SHOWN = 30;
const OPEN_UP_TO = 5;

/** One change in the person's language: "Added step “hr”", "Changed title". */
export function changeText(t: ReturnType<typeof useXT>, c: FlowChange): string {
  const part = t(`flow_editor.part_${c.part}`);
  return c.name ? t(`flow_editor.change_${c.change}_named`, { part, name: c.name }) : t(`flow_editor.change_${c.change}`, { part });
}

/** What the model wrote: its summary, whether the check passed, and what changed. */
export function WrittenView({ written, onClose }: { written: FlowWritten; onClose: () => void }) {
  const t = useXT();
  const rest = written.changes.length - SHOWN;
  return (
    <section className="space-y-2 rounded-md border border-border bg-card p-3 text-sm" aria-label={t("flow_editor.written_title")} data-testid="flow-written">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium">{t("flow_editor.written_title")}</p>
          {written.summary && <p className="text-muted-foreground">{written.summary}</p>}
        </div>
        <Button size="sm" variant="ghost" onClick={onClose} title={t("flow_editor.written_dismiss")} aria-label={t("flow_editor.written_dismiss")}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      {written.ok ? (
        <p className="text-success">{t("flow_editor.written_ok")}</p>
      ) : (
        <p className="text-destructive">{t("flow_editor.written_errors", { count: written.errors.length })}</p>
      )}
      {written.changes.length === 0 ? (
        <p className="text-muted-foreground">{t("flow_editor.written_no_changes")}</p>
      ) : (
        // A long list (a whole new flow) starts folded; a few changes show at once.
        <details open={written.changes.length <= OPEN_UP_TO}>
          <summary className="cursor-pointer text-xs font-medium uppercase text-muted-foreground">
            {t("flow_editor.written_changes")} ({written.changes.length})
          </summary>
          <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
            {written.changes.slice(0, SHOWN).map((c, i) => (
              <li key={i} className={c.change === "removed" ? "text-muted-foreground" : undefined}>
                {changeText(t, c)}
              </li>
            ))}
            {rest > 0 && <li className="list-none text-muted-foreground">{t("flow_editor.written_more", { count: rest })}</li>}
          </ul>
        </details>
      )}
    </section>
  );
}

/** "Change in words": a sentence goes to the company's model, the new draft comes back checked. */
export function DescribeBar({
  id,
  before,
  onWritten,
  onClose,
}: {
  id: string;
  /** Saves what is still unsaved, so the model sees the draft as it is on screen. */
  before: () => Promise<void>;
  onWritten: (state: FlowDraftState & { written: FlowWritten }) => void;
  onClose: () => void;
}) {
  const t = useXT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await before();
      const r = await xenaxio.flows.describe(id, text.trim());
      onWritten(r);
      setText("");
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="space-y-2 border-b border-border bg-muted/40 px-4 py-3" data-testid="flow-describe">
      <div className="flex items-center gap-2">
        <label htmlFor="flow-describe-text" className="text-sm font-medium">
          {t("flow_editor.describe_label")}
        </label>
        <span className="text-xs text-muted-foreground">{t("flow_editor.describe_note")}</span>
        <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={onClose} aria-label={t("flow_editor.describe_close")} title={t("flow_editor.describe_close")}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <textarea
          id="flow-describe-text"
          rows={2}
          maxLength={MAX}
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm"
          placeholder={t("flow_editor.describe_placeholder")}
          value={text}
          disabled={busy}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void submit(e);
          }}
        />
        <Button type="submit" size="sm" disabled={busy || !text.trim()}>
          <Sparkles className="mr-1 h-4 w-4" />
          {busy ? t("flow_editor.describe_busy") : t("flow_editor.describe_submit")}
        </Button>
      </div>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  );
}
