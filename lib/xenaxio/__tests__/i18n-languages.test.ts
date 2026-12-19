import { describe, expect, it } from "vitest";
import de from "../messages-de.json";
import en from "../messages-en.json";
import ru from "../messages-ru.json";
import uk from "../messages-uk.json";
import { format, loadXenaxioCatalog, translate } from "../i18n";
import { intlLocale, mailLocale } from "../bff";
import { guestLangOf, guestLocale } from "../booking";

// Step 157: Russian and Ukrainian next to German and English.

type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, prefix = ""): [string, string][] =>
  Object.entries(tree).flatMap(([k, v]) => (typeof v === "string" ? [[prefix + k, v] as [string, string]] : flat(v, `${prefix}${k}.`)));

/** Variable names a string uses, plural branches included. */
function names(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/\{\s*(\w+)\s*(?:,\s*plural\s*,|\})/g)) found.add(m[1]);
  return [...found].sort();
}

describe("xenaxio catalogs", () => {
  const english = new Map(flat(en as Tree));
  // German is complete; Russian and Ukrainian may lag behind a new English
  // string, which then shows in English (step 157), but carry no stray keys
  // and keep the placeholders of every string they have.
  for (const [lang, catalog, complete] of [["de", de, true], ["ru", ru, false], ["uk", uk, false]] as [string, Tree, boolean][]) {
    it(`${lang} has the keys and placeholders of English`, () => {
      const own = new Map(flat(catalog));
      expect([...own.keys()].filter((k) => !english.has(k))).toEqual([]);
      if (complete) expect([...english.keys()].filter((k) => !own.has(k))).toEqual([]);
      const wrong = [...own].filter(([k, v]) => english.has(k) && names(english.get(k)!).join() !== names(v).join()).map(([k]) => k);
      expect(wrong).toEqual([]);
    });
  }

  it("gives every Russian and Ukrainian plural the forms one, few, many, other", () => {
    for (const catalog of [ru, uk] as Tree[]) {
      for (const [key, text] of flat(catalog)) {
        if (!/,\s*plural\s*,/.test(text)) continue;
        for (const form of ["one", "few", "many", "other"]) expect(text, key).toMatch(new RegExp(`\\b${form}\\s*\\{`));
      }
    }
  });
});

describe("format", () => {
  const files = "{count, plural, one {# файл} few {# файла} many {# файлов} other {# файла}}";

  it("fills names as before", () => {
    expect(format("en", "{count} of {limit} domains", { count: 2, limit: 5 })).toBe("2 of 5 domains");
    expect(format("en", "Hello {name}, {unknown}", { name: "Ana" })).toBe("Hello Ana, {unknown}");
  });

  it("picks the Russian plural form", () => {
    expect(format("ru", files, { count: 1 })).toBe("1 файл");
    expect(format("ru", files, { count: 3 })).toBe("3 файла");
    expect(format("ru", files, { count: 5 })).toBe("5 файлов");
    expect(format("ru", files, { count: 21 })).toBe("21 файл");
    expect(format("ru", files, { count: 1.5 })).toBe("1,5 файла");
  });

  it("reads exact matches and names inside a branch", () => {
    const text = "{n, plural, =0 {Нет писем в {folder}} one {# письмо в {folder}} few {# письма} many {# писем} other {# письма}}";
    expect(format("ru", text, { n: 0, folder: "Входящие" })).toBe("Нет писем в Входящие");
    expect(format("ru", text, { n: 1, folder: "Входящие" })).toBe("1 письмо в Входящие");
    expect(format("uk", "{count, plural, one {# лист} few {# листи} many {# листів} other {# листа}}", { count: 12 })).toBe("12 листів");
  });

  it("leaves a plural without its number as written", () => {
    expect(format("ru", files, { other: 1 })).toBe(files);
  });
});

describe("translate", () => {
  it("falls back to English until a lazy catalog is loaded, then uses it", async () => {
    expect(translate("ru", "common.save")).toBe(translate("en", "common.save"));
    await loadXenaxioCatalog("ru");
    expect(translate("ru", "common.save")).toBe((ru as Tree & { common: Tree }).common.save);
    expect(translate("ru-RU", "common.save")).toBe((ru as Tree & { common: Tree }).common.save);
  });
});

describe("language helpers", () => {
  it("writes emails in German or English", () => {
    expect(mailLocale("de")).toBe("de");
    expect(mailLocale("en")).toBe("en");
    expect(mailLocale("ru")).toBe("en");
    expect(mailLocale("uk")).toBe("en");
    expect(mailLocale("fr")).toBeUndefined();
    expect(mailLocale(undefined)).toBeUndefined();
  });

  it("formats dates for the interface language", () => {
    expect(intlLocale("de")).toBe("de-DE");
    expect(intlLocale("en")).toBe("en-GB");
    expect(intlLocale("ru")).toBe("ru-RU");
    expect(intlLocale("uk")).toBe("uk-UA");
  });
});

describe("guest pages (booking, meeting, webinar)", () => {
  it("speak the browser's first language they know, else English", () => {
    const at = (languages: string[]) => {
      Object.defineProperty(navigator, "languages", { value: languages, configurable: true });
      return guestLocale();
    };
    expect(at(["uk-UA", "ru-RU"])).toBe("uk");
    expect(at(["fr-FR", "ru"])).toBe("ru");
    expect(at(["de-AT"])).toBe("de");
    expect(at(["fr-FR"])).toBe("en");
    expect(guestLangOf("pl")).toBeNull();
  });
});
