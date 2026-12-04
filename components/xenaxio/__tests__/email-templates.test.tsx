import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { XenaxioApiError, type EmailTemplate, type TemplatePreview } from "@/lib/xenaxio/api";

const mocks = vi.hoisted(() => ({
  emailTemplates: vi.fn(),
  emailTemplate: vi.fn(),
  createEmailTemplate: vi.fn(),
  updateEmailTemplate: vi.fn(),
  removeEmailTemplate: vi.fn(),
  previewEmailTemplate: vi.fn(),
  testEmailTemplate: vi.fn(),
  setEmailLayout: vi.fn(),
  emailApi: vi.fn(),
}));
const views = vi.hoisted(() => ({ store: {} as Record<string, Record<string, unknown>> }));

vi.mock("next-intl", () => ({ useLocale: () => "de", useTranslations: () => (key: string) => key }));
vi.mock("@/lib/xenaxio/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/xenaxio/api")>()),
  xenaxio: mocks,
}));
vi.mock("@/lib/xenaxio/view-prefs", async () => {
  const React = await import("react");
  return {
    useViewPrefs: (place: string, parse: (raw: Record<string, unknown>) => unknown) => {
      const [raw, setRaw] = React.useState<Record<string, unknown>>(views.store[place] ?? {});
      return [
        parse(raw),
        (c: Record<string, unknown>) => {
          views.store[place] = { ...views.store[place], ...c };
          setRaw((r) => ({ ...r, ...c }));
        },
      ];
    },
  };
});

import { Templates } from "../email-templates";

const invoice: EmailTemplate = {
  id: "t1",
  key: "invoice",
  name: "Rechnung",
  locales: ["de"],
  variables: ["customer", "number"],
  useLayout: true,
  updatedAt: "2026-12-04T10:00:00.000Z",
  createdAt: "2026-12-04T10:00:00.000Z",
  texts: { de: { subject: "Rechnung {{number}}", html: "<p>Hallo {{customer.name}}</p>", text: null } },
  sample: { number: "R-1", customer: { name: "Erika" } },
};
const rendered: TemplatePreview = { problems: [], rendered: { locale: "de", subject: "Rechnung R-1", html: "<p>Hallo Erika</p>", text: "Hallo Erika" }, variables: ["customer", "number"] };

describe("Templates (step 154, part D)", () => {
  beforeEach(() => {
    vi.useRealTimers();
    for (const m of Object.values(mocks)) m.mockReset();
    views.store = {};
    mocks.emailTemplates.mockResolvedValue({ templates: [invoice], layout: { html: null, default: "<div>{{content}}</div>" } });
    mocks.emailTemplate.mockResolvedValue(invoice);
    mocks.previewEmailTemplate.mockResolvedValue(rendered);
    mocks.emailApi.mockResolvedValue({
      keys: [],
      usage: { today: 0, dailyLimit: 1000 },
      senders: [
        { kind: "shared", id: "s1", email: "info@acme.de", name: "Info", aliases: [], allowed: true },
        { kind: "user", id: "u1", email: "lea@acme.de", name: "Lea", aliases: [], allowed: false },
      ],
    });
  });

  it("lists the templates with their languages and variables", async () => {
    render(<Templates />);
    const item = await screen.findByTestId("template");
    expect(item.textContent).toContain("Rechnung");
    expect(item.textContent).toContain("invoice");
    expect(item.textContent).toContain("Sprachen: DE · Variablen: customer, number");
  });

  it("edits a template: the preview comes from the platform, problems of a save are shown at their place", async () => {
    mocks.updateEmailTemplate.mockRejectedValueOnce(
      new XenaxioApiError(422, "template_invalid", { problems: [{ locale: "de", field: "html", expression: "customer.", message: "a name is expected" }] }),
    );
    render(<Templates />);
    fireEvent.click(within(await screen.findByTestId("template")).getByText("Bearbeiten"));
    const editor = await screen.findByTestId("template-editor");
    expect((await within(editor).findByTestId("template-subject", undefined, { timeout: 2000 })).textContent).toBe("Rechnung R-1");
    expect(mocks.previewEmailTemplate).toHaveBeenCalledWith(expect.objectContaining({ locale: "de", sample: invoice.sample, useLayout: true }));
    expect(editor.textContent).toContain("Das Programm sendet: customer, number");

    fireEvent.change(within(editor).getByDisplayValue("<p>Hallo {{customer.name}}</p>"), { target: { value: "<p>{{customer.}}</p>" } });
    fireEvent.click(within(editor).getByText("Speichern"));
    await waitFor(() => expect(mocks.updateEmailTemplate).toHaveBeenCalledWith("t1", expect.objectContaining({ key: "invoice", texts: { de: { subject: "Rechnung {{number}}", html: "<p>{{customer.}}</p>", text: null } } })));
    // Without a code (an older platform) the platform's own text is shown.
    expect((await screen.findByTestId("template-problems")).textContent).toContain("DE · HTML · {{customer.}}: a name is expected");

    mocks.updateEmailTemplate.mockResolvedValueOnce(invoice);
    fireEvent.click(within(editor).getByText("Speichern"));
    expect(await screen.findByTestId("template")).toBeTruthy();
  });

  it("a new template with an English version and example data; invalid JSON blocks saving", async () => {
    mocks.createEmailTemplate.mockResolvedValue({ ...invoice, id: "t2", key: "welcome" });
    render(<Templates />);
    await screen.findByTestId("template");
    fireEvent.click(screen.getByText("Neue Vorlage"));
    const editor = await screen.findByTestId("template-editor");
    fireEvent.change(within(editor).getByPlaceholderText("invoice"), { target: { value: "Welcome" } });
    fireEvent.change(within(editor).getByLabelText("Name"), { target: { value: "Willkommen" } });
    fireEvent.change(within(editor).getByLabelText("Betreff"), { target: { value: "Hallo {{name}}" } });
    fireEvent.click(within(editor).getByLabelText("Englisch"));
    fireEvent.change(within(editor).getByLabelText("Betreff"), { target: { value: "Hello {{name}}" } });
    fireEvent.change(within(editor).getByLabelText("HTML"), { target: { value: "<p>Hi {{name}}</p>" } });
    const sample = within(editor).getByLabelText(/Beispieldaten/);
    fireEvent.change(sample, { target: { value: "{ kaputt" } });
    expect(editor.textContent).toContain("Kein gültiges JSON-Objekt.");
    expect((within(editor).getByText("Speichern") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(sample, { target: { value: '{"name": "Erika"}' } });
    fireEvent.click(within(editor).getByText("Speichern"));
    await waitFor(() =>
      expect(mocks.createEmailTemplate).toHaveBeenCalledWith({
        key: "welcome",
        name: "Willkommen",
        useLayout: true,
        sample: { name: "Erika" },
        texts: {
          de: { subject: "Hallo {{name}}", html: "<p>Hallo {{name}},</p>\n<p></p>", text: null },
          en: { subject: "Hello {{name}}", html: "<p>Hi {{name}}</p>", text: null },
        },
      }),
    );
    // The language shown in the editor is kept on the platform (rule 10).
    expect(views.store["workspace.email-api.templates"]).toEqual({ locale: "en" });
  });

  it("test mail to me from an allowed mailbox", async () => {
    mocks.testEmailTemplate.mockResolvedValue({ to: "max@acme.de", from: "info@acme.de" });
    render(<Templates />);
    fireEvent.click(within(await screen.findByTestId("template")).getByText("Bearbeiten"));
    const editor = await screen.findByTestId("template-editor");
    await within(editor).findByTestId("template-subject", undefined, { timeout: 2000 });
    expect(within(editor).queryByText("lea@acme.de")).toBeNull();
    fireEvent.click(within(editor).getByText("Testmail an mich"));
    await waitFor(() => expect(mocks.testEmailTemplate).toHaveBeenCalledWith({ texts: invoice.texts, useLayout: true, sample: invoice.sample, locale: "de" }));
    expect(await within(editor).findByText("Testmail an max@acme.de gesendet (von info@acme.de).")).toBeTruthy();
  });

  it("the layout: open state on the platform, start from the default, problems, saved, back to the default", async () => {
    mocks.setEmailLayout
      .mockRejectedValueOnce(new XenaxioApiError(422, "template_invalid", { problems: [{ field: "layout", expression: "content", code: "layout_content", message: "the layout needs {{content}}" }] }))
      .mockResolvedValueOnce({ html: "<div>{{content}}</div>", default: "<div>{{content}}</div>" })
      .mockResolvedValueOnce({ html: null, default: "<div>{{content}}</div>" });
    render(<Templates />);
    await screen.findByTestId("template");
    const layout = screen.getByTestId("template-layout");
    expect(layout.textContent).toContain("Standard: Logo und Farbe der Firma");
    fireEvent.click(within(layout).getByText("Layout der E-Mails"));
    expect(views.store["workspace.email-api.templates"]).toEqual({ layoutOpen: true });
    const area = within(layout).getByPlaceholderText(/Leer: Standard-Layout/) as HTMLTextAreaElement;
    fireEvent.change(area, { target: { value: "<div>{{subject}}</div>" } });
    fireEvent.click(within(layout).getByText("Layout speichern"));
    expect((await within(layout).findByTestId("template-problems")).textContent).toContain("Layout · {{content}}: Das Layout braucht {{content}}: die Stelle der Nachricht.");
    fireEvent.click(within(layout).getByText("Standard als Ausgangspunkt"));
    expect(area.value).toBe("<div>{{content}}</div>");
    fireEvent.click(within(layout).getByText("Layout speichern"));
    expect(await within(layout).findByText("Layout gespeichert.")).toBeTruthy();
    expect(layout.textContent).toContain("eigenes Layout");
    fireEvent.click(within(layout).getByText("Standard wiederherstellen"));
    await waitFor(() => expect(mocks.setEmailLayout).toHaveBeenLastCalledWith(null));
    await waitFor(() => expect(layout.textContent).toContain("Standard: Logo und Farbe der Firma"));
  });

  it("reasons come in the person's language by their code, with their values", async () => {
    mocks.previewEmailTemplate.mockResolvedValue({
      problems: [
        { locale: "de", field: "html", expression: "shout(x)", code: "unknown_function", params: { name: "shout" }, message: "unknown function shout()" },
        { locale: "de", field: "html", expression: "customer.", code: "syntax", message: 'expected a name after "." but found end of expression' },
        { locale: "de", field: "subject", expression: "format_number(total) + 1", code: "format_number_whole", message: "format_number() must be the whole placeholder" },
      ],
      rendered: null,
      variables: [],
    });
    render(<Templates />);
    fireEvent.click(within(await screen.findByTestId("template")).getByText("Bearbeiten"));
    const list = await screen.findByTestId("template-problems", undefined, { timeout: 2000 });
    expect(list.textContent).toContain("DE · HTML · {{shout(x)}}: Unbekannte Funktion shout().");
    expect(list.textContent).toContain("DE · HTML · {{customer.}}: Der Ausdruck ist unvollständig oder fehlerhaft.");
    expect(list.textContent).toContain("format_number() muss allein im Platzhalter stehen, z. B. {{format_number(bestellung.summe, 2)}}.");
    expect(list.textContent).not.toContain("expected a name");
  });

  it("removes a template after a confirmation", async () => {
    mocks.removeEmailTemplate.mockResolvedValue(undefined);
    render(<Templates />);
    fireEvent.click(within(await screen.findByTestId("template")).getByText("Entfernen"));
    expect(screen.getByText(/Vorlage „invoice“ entfernen\?/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getAllByText("Entfernen").at(-1)!);
    });
    await waitFor(() => expect(mocks.removeEmailTemplate).toHaveBeenCalledWith("t1"));
    expect(screen.queryByTestId("template")).toBeNull();
  });
});
