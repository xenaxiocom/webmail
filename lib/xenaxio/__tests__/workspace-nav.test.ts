import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadXenaxioCatalog, translate, XENAXIO_LANGUAGES } from "@/lib/xenaxio/i18n";
import { isRoomsPath } from "@/lib/xenaxio/portal";
import { WORKSPACE_SECTIONS, workspacePageAt, workspaceSections } from "@/lib/xenaxio/workspace-nav";

// Platform step 167: the administration's menu.
const ROOT = join(process.cwd(), "app/(main)/[locale]/workspace");

function pagesOnDisk(dir = ROOT, path = "/workspace"): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === "page.tsx") return [path];
    const child = join(dir, name);
    return name !== "__tests__" && statSync(child).isDirectory() ? pagesOnDisk(child, `${path}/${name}`) : [];
  });
}

type Who = Parameters<typeof workspaceSections>[0];
const person = (role: "admin" | "user", product: "workspace" | "rooms", plan: "free" | "paid" | null = null) =>
  ({ user: { id: "u", email: "a@b.de", displayName: "A", role, mustChangePassword: false }, tenant: { id: "t", name: "T", status: "active", product, plan } }) as Who;
const paths = (who: Who) => workspaceSections(who).flatMap((s) => s.pages.map((p) => p.path));

describe("step 167: the administration's menu", () => {
  it("has every page exactly once", () => {
    const inMenu = WORKSPACE_SECTIONS.flatMap((s) => s.pages.map((p) => p.path));
    expect([...inMenu].sort()).toEqual(pagesOnDisk().sort());
    expect(new Set(inMenu).size).toBe(inMenu.length);
  });

  it("shows an admin of Xenaxio everything but XenRooms' own page of people", () => {
    expect(workspaceSections(person("admin", "workspace")).map((s) => s.id)).toEqual(["home", "people", "company", "apps", "ai", "security", "advanced", "mine"]);
    expect(paths(person("admin", "workspace")).sort()).toEqual(pagesOnDisk().filter((p) => p !== "/workspace/rooms/people").sort());
  });

  it("shows employees only their own pages", () => {
    expect(workspaceSections(person("user", "workspace")).map((s) => s.id)).toEqual(["home", "mine"]);
  });

  it("shows XenRooms only pages XenRooms has, and Free no AI pages but the one that explains it", () => {
    const paid = paths(person("admin", "rooms", "paid"));
    for (const path of paid) expect(isRoomsPath(`/de${path}/`)).toBe(true);
    expect(paid).toContain("/workspace/rooms/people");
    expect(paid).not.toContain("/workspace/users");
    const free = paths(person("admin", "rooms", "free"));
    expect(free.filter((p) => p.startsWith("/workspace/ai"))).toEqual(["/workspace/ai"]);
    expect(paths(person("user", "rooms", "free"))).toEqual(["/workspace", "/workspace/password"]);
  });

  it("finds the page of an address, with a slash or a query at the end", () => {
    expect(workspacePageAt("/workspace/ai/tools/?x=1")).toMatchObject({ section: "advanced", page: { path: "/workspace/ai/tools" } });
    expect(workspacePageAt("/workspace/")).toMatchObject({ section: "home" });
    expect(workspacePageAt("/workspace/nothing")).toBeNull();
  });

  it("has a name for every section and page in every language", async () => {
    for (const locale of XENAXIO_LANGUAGES) {
      await loadXenaxioCatalog(locale);
      for (const s of WORKSPACE_SECTIONS) {
        for (const key of [`wsnav.${s.id}`, ...s.pages.flatMap((p) => [p.title, p.menu ?? p.title])]) expect(translate(locale, key), `${locale} ${key}`).not.toBe(key);
        const names = s.pages.map((p) => translate(locale, p.menu ?? p.title));
        expect(new Set(names).size).toBe(names.length);
      }
    }
  });
});
