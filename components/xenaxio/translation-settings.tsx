"use client";

// Step 140: the company's switch for translating messages in Rooms (off until
// the admin switches it on). The model is the one the company uses for the AI
// (Xenaxio or its own); in XenRooms Free a monthly allowance of characters.
import { useCallback, useEffect, useState } from "react";
import { xenaxio, type AiAdmin } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

export function TranslationSettings({ value, onSaved }: { value: NonNullable<AiAdmin["translation"]>; onSaved: () => Promise<void> | void }) {
  const t = useXT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const free = value.freeChars !== undefined;
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-4" aria-labelledby="translation-title">
      <h2 id="translation-title" className="font-medium">
        {t("aiadmin.translation_title")}
      </h2>
      <p className="text-sm text-muted-foreground">{t(free ? "aiadmin.translation_intro_free" : "aiadmin.translation_intro")}</p>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={value.enabled}
          disabled={busy}
          onChange={(e) => {
            setBusy(true);
            setError(false);
            xenaxio
              .setTranslation(e.target.checked)
              .then(() => onSaved())
              .catch(() => setError(true))
              .finally(() => setBusy(false));
          }}
        />
        {t("aiadmin.translation_switch")}
      </label>
      {free && (
        <p className="text-xs text-muted-foreground">
          {t("aiadmin.translation_free_usage", { used: (value.usedChars ?? 0).toLocaleString(), limit: (value.freeChars ?? 0).toLocaleString() })}
        </p>
      )}
      {error && <p className="text-sm text-destructive">{t("aiadmin.translation_error")}</p>}
    </section>
  );
}

/** XenRooms Free: the page has no AI, only this switch. */
export function FreeTranslationSettings() {
  const [value, setValue] = useState<AiAdmin["translation"] | null>(null);
  const load = useCallback(async () => {
    try {
      setValue((await xenaxio.aiAdmin()).translation ?? null);
    } catch {
      setValue(null);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return value ? <TranslationSettings value={value} onSaved={load} /> : null;
}
