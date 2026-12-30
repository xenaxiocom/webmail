// Platform step 167: the administration's sections and pages in one place. The
// menu (WorkspaceShell), the assistant's "what is open" label and the test that
// every page is in the menu exactly once all read this list. A new page under
// app/(main)/[locale]/workspace gets its line here.
import type { Me } from "@/lib/xenaxio/api";
import { isRoomsPath } from "@/lib/xenaxio/portal";

export type WorkspaceSectionId = "home" | "people" | "company" | "apps" | "ai" | "security" | "advanced" | "mine";

export interface WorkspacePage {
  /** Path after the language, as in the address. */
  path: string;
  /** Key of the page's title; the menu shows the same words. */
  title: string;
  /** Key of a different name in the menu, where the title does not fit there. */
  menu?: string;
  /** The only product that has the page; without it, XenRooms gets what `isRoomsPath` allows. */
  only?: "workspace" | "rooms";
  /** Needs the AI, which XenRooms Free does not include (step 97). */
  ai?: boolean;
}

export interface WorkspaceSection {
  id: WorkspaceSectionId;
  pages: WorkspacePage[];
}

/** "home" and "mine" are for everyone, the other sections for the company's admins. */
export const WORKSPACE_SECTIONS: readonly WorkspaceSection[] = [
  { id: "home", pages: [{ path: "/workspace", title: "wsnav.home" }] },
  {
    id: "people",
    pages: [
      { path: "/workspace/users", title: "users.title", only: "workspace" },
      { path: "/workspace/rooms/people", title: "rooms.people_title", menu: "wsnav.all_people", only: "rooms" },
      { path: "/workspace/groups", title: "groups_page.title" },
      { path: "/workspace/shared-mailboxes", title: "shared.title" },
    ],
  },
  {
    id: "company",
    pages: [
      { path: "/workspace/appearance", title: "appearance.title" },
      { path: "/workspace/domain", title: "domain.title" },
      { path: "/workspace/resources", title: "resources.title" },
    ],
  },
  {
    id: "apps",
    pages: [
      { path: "/workspace/chat", title: "chatadmin.title" },
      { path: "/workspace/meetings", title: "meetadmin.title" },
      { path: "/workspace/files", title: "adminfiles.title", menu: "wsnav.files" },
      { path: "/workspace/projects", title: "projects.title" },
      { path: "/workspace/flows", title: "flows.title" },
    ],
  },
  {
    id: "ai",
    pages: [
      // In XenRooms Free too: the page says where the AI is and translates messages (step 140).
      { path: "/workspace/ai", title: "aiadmin.title", menu: "wsnav.overview" },
      { path: "/workspace/ai/knowledge", title: "memory.company_title", ai: true },
      { path: "/workspace/ai/skills", title: "skills.admin_title", ai: true },
      { path: "/workspace/ai/permissions", title: "permissions.admin_title", ai: true },
    ],
  },
  {
    id: "security",
    pages: [
      { path: "/workspace/audit", title: "audit.title" },
      { path: "/workspace/outgoing", title: "outgoing.title" },
    ],
  },
  {
    id: "advanced",
    pages: [
      { path: "/workspace/email-api", title: "emailApi.title" },
      { path: "/workspace/ai/limits", title: "aiadmin.limits_title", ai: true },
      { path: "/workspace/ai/tools", title: "external.admin_title", ai: true },
      { path: "/workspace/ai/own-model", title: "ownmodel.title", ai: true },
      { path: "/workspace/ai/helpers", title: "helpers.title", ai: true },
      { path: "/workspace/object-types", title: "typeeditor.title" },
      { path: "/workspace/extensions", title: "packages.title" },
    ],
  },
  {
    // Until part E of the step moves these pages into Settings.
    id: "mine",
    pages: [
      { path: "/workspace/password", title: "password.title" },
      { path: "/workspace/mail-apps", title: "mail_apps.title" },
      { path: "/workspace/menu", title: "my_menu.title" },
      { path: "/workspace/assistant", title: "memory.title", ai: true },
      { path: "/workspace/permissions", title: "permissions.title", ai: true },
      { path: "/workspace/mcp", title: "mcp.title", ai: true },
      { path: "/workspace/connections", title: "external.user_title" },
    ],
  },
];

/** The sections and pages this person has; sections without a page are left out. */
export function workspaceSections(me: Pick<Me, "user" | "tenant">): WorkspaceSection[] {
  const rooms = me.tenant.product === "rooms";
  const free = rooms && me.tenant.plan === "free";
  const admin = me.user.role === "admin";
  const has = (p: WorkspacePage) => {
    if (p.only) return p.only === (rooms ? "rooms" : "workspace");
    return !(rooms && !isRoomsPath(`/en${p.path}`)) && !(free && p.ai);
  };
  return WORKSPACE_SECTIONS.filter((s) => admin || s.id === "home" || s.id === "mine")
    .map((s) => ({ ...s, pages: s.pages.filter(has) }))
    .filter((s) => s.pages.length > 0);
}

const fold = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** This person's pages whose name in the menu's language has a word starting like the question; for the search on Home. */
export function workspacePagesNamed(me: Pick<Me, "user" | "tenant">, query: string, t: (key: string) => string): WorkspacePage[] {
  const asked = fold(query);
  return workspaceSections(me)
    .filter((s) => s.id !== "home")
    .flatMap((s) => s.pages)
    .filter((p) => ` ${fold(t(p.title))}`.includes(` ${asked}`));
}

/** Whether this person can open a setting's page: outside the administration always, in it only what the menu has. */
export function settingInReach(me: Pick<Me, "user" | "tenant">, path: string): boolean {
  return !path.startsWith("/workspace") || workspaceSections(me).some((s) => s.pages.some((p) => p.path === path));
}

/** The section and page an address (after the language) belongs to. */
export function workspacePageAt(pathname: string): { section: WorkspaceSectionId; page: WorkspacePage } | null {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "");
  for (const section of WORKSPACE_SECTIONS) {
    const page = section.pages.find((p) => p.path === path);
    if (page) return { section: section.id, page };
  }
  return null;
}
