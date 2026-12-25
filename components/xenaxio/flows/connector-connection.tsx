"use client";

// xenaxio step 160: a connection of a flow to a connector. The connector knows
// the address, the hosts and how to sign in; the flow's owner fills in the
// settings (an account in the address, say) and the key, or signs in with
// OAuth2. The key is written here and never shown again; "Check connection"
// calls one reading action of the connector with what is stored.
import { type FormEvent, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { Button } from "@/components/ui/button";
import { Notice, TextField } from "@/components/xenaxio/ui";
import { errorText, type FlowConnection, type FlowConnectorCall, type FlowConnectorDef, type FlowDetail, type FlowTexts, xenaxio } from "@/lib/xenaxio/api";
import { useXT } from "@/lib/xenaxio/i18n";

type Msg = { kind: "error" | "success" | "info"; text: string } | null;

export function pickText(t: FlowTexts | null | undefined, locale: string, fallback = ""): string {
  if (!t) return fallback;
  if (typeof t === "string") return t;
  return t[locale] ?? t.en ?? Object.values(t)[0] ?? fallback;
}

/** The fields of a key, by the way the service signs in: [field, label key, input type]. */
export function keyFields(auth: string | undefined): [string, string, "text" | "password"][] {
  switch (auth) {
    case "api_key":
      return [["value", "flows.conn_key", "password"]];
    case "basic":
      return [
        ["user", "flows.conn_user", "text"],
        ["password", "flows.conn_password", "password"],
      ];
    case "bearer":
      return [["token", "flows.conn_token", "password"]];
    case "oauth2":
      return [
        ["client_id", "flows.conn_client_id", "text"],
        ["client_secret", "flows.conn_client_secret", "password"],
      ];
    default:
      return [];
  }
}

/** A short line for the answer of a check or a test call. */
export function CallResult({ result }: { result: FlowConnectorCall }) {
  const t = useXT();
  return (
    <div className="space-y-1">
      <Notice kind={result.ok ? "success" : "error"}>
        {result.ok ? t("flows.check_ok", { status: result.status, ms: result.ms }) : t("flows.check_failed", { status: result.status || "—", error: result.error ?? "" })}
      </Notice>
      {result.output !== null && result.output !== undefined && (
        <pre className="max-h-60 overflow-auto rounded-md border border-border bg-muted p-2 font-mono text-xs">{JSON.stringify(result.output, null, 2)}</pre>
      )}
    </div>
  );
}

export function ConnectorConnection({ flow, conn, onSaved }: { flow: FlowDetail; conn: FlowConnection; onSaved: (f: FlowDetail) => void }) {
  const t = useXT();
  const locale = useLocale();
  const [def, setDef] = useState<FlowConnectorDef | null>(null);
  const [values, setValues] = useState<Record<string, string>>(conn.values ?? {});
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Msg>(null);
  const [check, setCheck] = useState<FlowConnectorCall | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!conn.connector || conn.problem) return;
    let off = false;
    xenaxio.flows
      .connector(conn.connector)
      .then((d) => !off && setDef(d.definition))
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [conn.connector, conn.problem]);
  const fields = keyFields(conn.auth);
  const typed = Object.values(secret).some((v) => v.trim());
  const ready = conn.isSet && (conn.auth === "none" || conn.hasSecret) && (conn.auth !== "oauth2" || conn.signedIn);
  const status = conn.problem
    ? t(`flows.conn_problem_${conn.problem}`)
    : !conn.isSet
      ? t("flows.conn_not_set")
      : conn.auth !== "none" && !conn.hasSecret
        ? t("flows.conn_no_key")
        : conn.auth === "oauth2" && !conn.signedIn
          ? t("flows.conn_not_signed_in")
          : t("flows.conn_ready");
  const fail = (err: unknown) => setMsg({ kind: "error", text: errorText(t, err) });
  const save = (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setCheck(null);
    xenaxio.flows
      .setConnection(flow.id, conn.name, { settings: values, ...(typed ? { secret } : {}) })
      .then((f) => {
        setSecret({});
        setMsg({ kind: "success", text: t("flows.saved") });
        onSaved(f);
      })
      .catch(fail);
  };
  const runCheck = async () => {
    setMsg(null);
    setCheck(null);
    setBusy(true);
    try {
      setCheck(await xenaxio.flows.checkConnection(flow.id, conn.name));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  const signIn = async () => {
    setMsg(null);
    try {
      const r = await xenaxio.flows.signIn(flow.id, conn.name);
      window.location.assign(r.url);
    } catch (err) {
      fail(err);
    }
  };
  return (
    <form onSubmit={save} className="space-y-2 rounded-md border border-border p-3" noValidate>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {pickText(conn.label, locale, conn.name)} <span className="font-normal text-muted-foreground">· {def ? pickText(def.title, locale, conn.title) : conn.title}</span>
        </span>
        <span className={conn.problem ? "text-xs text-destructive" : ready ? "text-xs text-success" : "text-xs text-muted-foreground"}>{status}</span>
      </div>
      {conn.note && <p className="text-xs text-muted-foreground">{pickText(conn.note, locale)}</p>}
      {conn.inDraftOnly && <p className="text-xs text-muted-foreground">{t("flows.conn_draft_only")}</p>}
      {conn.problem ? (
        <Notice kind="info">{t(`flows.conn_problem_${conn.problem}_hint`)}</Notice>
      ) : (
        <>
          {(conn.settings ?? []).map((name) => {
            const s = def?.settings?.[name];
            return (
              <TextField
                key={name}
                label={s ? pickText(s.label, locale, name) : name}
                hint={s?.hint ? pickText(s.hint, locale) : undefined}
                placeholder={s?.example ?? ""}
                value={values[name] ?? ""}
                onChange={(e) => setValues({ ...values, [name]: e.target.value })}
              />
            );
          })}
          {conn.auth === "oauth2" && conn.redirectUri && <p className="text-xs text-muted-foreground">{t("flows.conn_redirect_uri", { uri: conn.redirectUri })}</p>}
          {fields.map(([key, label, type]) => (
            <TextField
              key={key}
              label={t(label)}
              type={type}
              autoComplete="off"
              placeholder={conn.hasSecret && type === "password" ? t("flows.conn_key_kept") : ""}
              value={secret[key] ?? ""}
              onChange={(e) => setSecret({ ...secret, [key]: e.target.value })}
            />
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">
              {t("flows.save")}
            </Button>
            {conn.auth === "oauth2" && (
              <Button type="button" size="sm" variant="outline" disabled={!conn.isSet || !conn.hasSecret} onClick={() => void signIn()}>
                {conn.signedIn ? t("flows.conn_sign_in_again") : t("flows.conn_sign_in")}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={!ready || busy} onClick={() => void runCheck()}>
              {busy ? t("flows.checking") : t("flows.check_connection")}
            </Button>
            {conn.isSet && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  void xenaxio.flows
                    .removeConnection(flow.id, conn.name)
                    .then((f) => {
                      setValues({});
                      setCheck(null);
                      onSaved(f);
                    })
                    .catch(fail)
                }
              >
                {t("flows.conn_remove")}
              </Button>
            )}
          </div>
        </>
      )}
      {check && <CallResult result={check} />}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </form>
  );
}
