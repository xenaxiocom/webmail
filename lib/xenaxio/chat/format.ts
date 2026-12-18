// Step 43, part B: message text. The composer writes Slack-like Markdown
// (**bold**, _italic_, ~~strike~~, `code`, ``` blocks ```, > quotes, lists,
// links, @mentions); it is sent as plain text plus Matrix HTML. Incoming HTML
// is sanitized before it is shown (colleagues' messages are untrusted).
import DOMPurify from "dompurify";
import { emoticonsToEmoji } from "./emoji";
import { languageOf, SNIPPET_FIELD } from "./snippet";
import { pollOf } from "./poll";

export interface Mention {
  userId: string;
  displayName: string;
}

/** A channel that "#name" in a message links to. */
export interface ChannelRef {
  roomId: string;
  name: string;
}

/** "@channel" and "@here" notify everyone in the channel (Matrix: a room mention). */
export const ROOM_MENTIONS = ["@channel", "@here"] as const;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]]/g;

/** A Matrix permalink to a room (other clients show it as a room pill). */
export function roomPermalink(roomId: string): string {
  const server = roomId.includes(":") ? roomId.slice(roomId.indexOf(":") + 1) : "";
  return `https://matrix.to/#/${encodeURIComponent(roomId)}${server ? `?via=${encodeURIComponent(server)}` : ""}`;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * "#name" of a known channel becomes a link, as in Slack. The text is
 * HTML-escaped; links go into `links` and leave placeholders, so Markdown
 * markers do not touch them. Not inside words or addresses ("a#b", "/#x", "&#39;").
 */
function linkChannels(escaped: string, channels: ChannelRef[], links: string[]): string {
  let out = escaped;
  for (const ch of [...channels].sort((a, b) => b.name.length - a.name.length)) {
    const label = escapeHtml(`#${ch.name}`);
    if (!ch.name || !out.includes(label)) continue;
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}&#/])${escapeRe(label)}(?![\\p{L}\\p{N}_-])`, "gu"), (_, pre: string) => {
      links.push(`<a href="${roomPermalink(ch.roomId)}">${label}</a>`);
      return `${pre}\uE000${links.length - 1}\uE001`;
    });
  }
  return out;
}

const restoreLinks = (s: string, links: string[]) => s.replace(/\uE000(\d+)\uE001/g, (_, i) => links[Number(i)] as string);

/** Inline Markdown of one line, already HTML-escaped (code spans stay untouched). */
function inline(escaped: string, mentions: Mention[], channels: ChannelRef[] = []): string {
  const parts = escaped.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (/^`[^`]+`$/.test(part)) return `<code>${part.slice(1, -1)}</code>`;
      let out = part;
      // Links first, so the markers below do not touch addresses.
      const links: string[] = [];
      // Step 99: [text](https://…) from the link button.
      out = out.replace(/\[([^\]\n]{1,300})\]\((https?:\/\/[^\s<>"')]+)\)/g, (_, label: string, url: string) => {
        links.push(`<a href="${url}">${label}</a>`);
        return `\uE000${links.length - 1}\uE001`;
      });
      out = out.replace(URL_RE, (url) => {
        links.push(`<a href="${url}">${url}</a>`);
        return `\uE000${links.length - 1}\uE001`;
      });
      out = linkChannels(out, channels, links);
      out = out
        .replace(/\*\*(?=\S)([^*]*?\S)\*\*/g, "<strong>$1</strong>")
        .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, "$1<em>$2</em>")
        .replace(/(^|[^\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1<em>$2</em>")
        .replace(/~~(?=\S)([^~]*?\S)~~/g, "<del>$1</del>");
      for (const m of [...mentions].sort((a, b) => b.displayName.length - a.displayName.length)) {
        const label = escapeHtml(`@${m.displayName}`);
        out = out.split(label).join(`<a href="https://matrix.to/#/${encodeURIComponent(m.userId)}">${label}</a>`);
      }
      return restoreLinks(out, links);
    })
    .join("");
}

/** Composer text → Matrix HTML (null when the text needs none). */
export function toHtml(text: string, mentions: Mention[] = [], channels: ChannelRef[] = []): string | null {
  const line1 = (l: string) => inline(escapeHtml(l), mentions, channels);
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (line.trim().startsWith("```")) {
      const code: string[] = [];
      const first = line.trim().slice(3);
      if (first.endsWith("```") && first.length > 3) {
        out.push(`<pre><code>${escapeHtml(first.slice(0, -3))}</code></pre>`);
        i++;
        continue;
      }
      // Step 99: ```python names the language (Matrix clients read class="language-…").
      const lang = /^[\w+#.-]{1,20}$/.test(first) ? languageOf(first) : null;
      if (first && !lang) code.push(first);
      i++;
      while (i < lines.length && !(lines[i] as string).trim().startsWith("```")) code.push(lines[i++] as string);
      i++;
      out.push(`<pre><code${lang && lang !== "plaintext" ? ` class="language-${lang}"` : ""}>${escapeHtml(code.join("\n"))}</code></pre>`);
      continue;
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i] as string)) quote.push((lines[i++] as string).replace(/^>\s?/, ""));
      out.push(`<blockquote>${quote.map((l) => line1(l)).join("<br>")}</blockquote>`);
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i] as string)) items.push((lines[i++] as string).replace(/^\s*[-*•]\s+/, ""));
      out.push(`<ul>${items.map((l) => `<li>${line1(l)}</li>`).join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i] as string)) items.push((lines[i++] as string).replace(/^\s*\d+[.)]\s+/, ""));
      out.push(`<ol>${items.map((l) => `<li>${line1(l)}</li>`).join("")}</ol>`);
      continue;
    }
    out.push(line1(line));
    i++;
  }
  // Join plain lines with <br>, but not around block elements.
  let html = "";
  out.forEach((part, idx) => {
    const block = /^<(pre|blockquote|ul|ol)>/.test(part);
    const prevBlock = idx > 0 && /^<(pre|blockquote|ul|ol)>/.test(out[idx - 1] as string);
    if (idx > 0 && !block && !prevBlock) html += "<br>";
    html += part;
  });
  return html === escapeHtml(text).replace(/\n/g, "<br>") ? null : html;
}

/** The content of a text message from the composer; typed emoticons go out as emoji (step 87). */
export function textContent(text: string, mentions: Mention[] = [], channels: ChannelRef[] = []): Record<string, unknown> {
  const body = emoticonsToEmoji(text.trim());
  const used = mentions.filter((m) => body.includes(`@${m.displayName}`));
  const room = ROOM_MENTIONS.some((m) => new RegExp(`(^|\\s)${m}\\b`).test(body));
  const html = toHtml(body, used, channels.filter((c) => c.name && body.includes(`#${c.name}`)));
  return {
    msgtype: "m.text",
    body,
    ...(html ? { format: "org.matrix.custom.html", formatted_body: html } : {}),
    "m.mentions": { ...(used.length ? { user_ids: [...new Set(used.map((m) => m.userId))] } : {}), ...(room ? { room: true } : {}) },
  };
}

/** HTML elements and attributes a chat message may use (Matrix spec, without images and colours). */
const ALLOWED_TAGS = ["a", "b", "strong", "i", "em", "u", "del", "s", "strike", "code", "pre", "blockquote", "p", "br", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "span", "sup", "sub", "hr", "table", "thead", "tbody", "tr", "th", "td"];

let hooked = false;
function purifier() {
  if (!hooked) {
    hooked = true;
    DOMPurify.addHook("afterSanitizeAttributes", (node) => {
      // Classes only for the language of code (step 99) and our mentions below.
      if (node.tagName !== "A" && node.hasAttribute("class")) {
        const lang = node.tagName === "CODE" ? /^language-([\w+#-]{1,20})$/.exec(node.getAttribute("class") ?? "") : null;
        if (lang) node.setAttribute("class", `language-${lang[1]}`);
        else node.removeAttribute("class");
      }
      if (node.tagName === "A") {
        node.removeAttribute("class");
        const href = node.getAttribute("href") ?? "";
        const target = /^https:\/\/matrix\.to\/#\/([^/?]+)/.exec(href);
        let user: string | null = null;
        try {
          user = target ? decodeURIComponent(target[1] as string) : null;
        } catch {
          user = null;
        }
        if (user?.startsWith("@")) {
          node.setAttribute("data-mention", user);
          node.removeAttribute("href");
          node.setAttribute("class", "chat-mention");
          return;
        }
        // A channel: its id (!…) or address (#…:server); the interface opens it.
        if (user && /^[!#][^\s<>"]{1,254}$/.test(user)) {
          node.setAttribute("data-room", user);
          node.removeAttribute("href");
          node.setAttribute("class", "chat-channel");
          return;
        }
        if (!/^(https?:|mailto:)/i.test(href)) node.removeAttribute("href");
        node.setAttribute("target", "_blank");
        node.setAttribute("rel", "noopener noreferrer nofollow");
      }
    });
  }
  return DOMPurify;
}

function linkify(escaped: string, channels: ChannelRef[]): string {
  const links: string[] = [];
  const out = escaped.replace(URL_RE, (url) => {
    links.push(`<a href="${url}">${url}</a>`);
    return `\uE000${links.length - 1}\uE001`;
  });
  return restoreLinks(linkChannels(out, channels, links), links);
}

/**
 * Safe HTML of a message for display. Mentions become `<a data-mention>`,
 * channels `<a data-room>`; the interface styles them and opens them. In plain
 * text (other clients, older messages) "#name" of a known channel is linked here.
 */
export function messageHtml(content: Record<string, unknown>, channels: ChannelRef[] = []): string {
  const body = typeof content.body === "string" ? content.body : "";
  const raw = content.format === "org.matrix.custom.html" && typeof content.formatted_body === "string" ? content.formatted_body : linkify(escapeHtml(body), channels).replace(/\n/g, "<br>");
  // Thread fallbacks quote the replied-to message; Matrix marks them for removal.
  const withoutFallback = raw.replace(/<mx-reply>[\s\S]*?<\/mx-reply>/g, "");
  return withCompanyEmoji(purifier().sanitize(withoutFallback, { ALLOWED_TAGS, ALLOWED_ATTR: ["href", "target", "rel", "data-mention", "class"], ALLOW_DATA_ATTR: false }) as string);
}

/**
 * Step 99, part E: the first outside link of a message for its preview — not
 * in code, not the chat's own address (those are links to messages).
 */
export function firstLink(body: string, ownOrigin: string | null = null): string | null {
  const text = body.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0];
    if (!url.startsWith("https://")) continue;
    try {
      if (ownOrigin && new URL(url).origin === ownOrigin) continue;
    } catch {
      continue;
    }
    return url;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Step 99, part H: the company's own emoji (":logo:"), as in Slack.

const companyEmoji = new Map<string, string>();

/** The company's emoji: name → picture address (set when the chat starts). */
export function setCompanyEmoji(list: { name: string; url: string }[]): void {
  companyEmoji.clear();
  for (const e of list) companyEmoji.set(e.name, e.url);
}

export function companyEmojiUrl(key: string): string | null {
  const m = /^:([a-z0-9_-]{2,32}):$/.exec(key);
  return m ? (companyEmoji.get(m[1] as string) ?? null) : null;
}

/** ":name:" of the company's emoji as pictures — in text, never in code or inside tags. */
export function withCompanyEmoji(html: string): string {
  if (companyEmoji.size === 0 || !html.includes(":")) return html;
  return html
    .split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<[^>]+>)/g)
    .map((part) =>
      part.startsWith("<")
        ? part
        : part.replace(/:([a-z0-9_-]{2,32}):/g, (m, name: string) => {
            const url = companyEmoji.get(name);
            return url ? `<img class="chat-emoji" src="${escapeHtml(url)}" alt="${m}" title="${m}">` : m;
          }),
    )
    .join("");
}

/**
 * Step 99, part H: "@vertrieb" in the text mentions every member of the group
 * (as Slack's user groups); the text stays as typed.
 */
export function withGroupMentions(content: Record<string, unknown>, body: string, groups: { handle: string; addresses: string[] }[], me: string): Record<string, unknown> {
  const used = groups.filter((g) => new RegExp(`(^|\\s)@${g.handle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(body));
  if (!used.length) return content;
  const mentions = (content["m.mentions"] ?? {}) as { user_ids?: string[]; room?: boolean };
  const ids = [...new Set([...(mentions.user_ids ?? []), ...used.flatMap((g) => g.addresses)])].filter((a) => a !== me);
  return { ...content, "m.mentions": { ...mentions, user_ids: ids } };
}

/**
 * Step 99: a link to this chat (a channel's or a message's, "Copy link")
 * opens here, not in a new tab. Links of another account (`as`) stay links.
 */
export function chatLinkTarget(href: string, origin: string): { roomId: string; eventId: string | null } | null {
  try {
    const u = new URL(href, origin);
    if (u.origin !== origin || !/\/chat\/?$/.test(u.pathname) || u.searchParams.has("as")) return null;
    const roomId = u.searchParams.get("room");
    return roomId && /^!/.test(roomId) ? { roomId, eventId: u.searchParams.get("event") } : null;
  } catch {
    return null;
  }
}

/** Does the message mention this person (or everyone)? */
export function mentionsUser(content: Record<string, unknown>, userId: string): boolean {
  const m = content["m.mentions"] as { user_ids?: string[]; room?: boolean } | undefined;
  return !!m && (m.room === true || (m.user_ids ?? []).includes(userId));
}

/** One line of text for previews, search results and notifications. */
export function plainPreview(content: Record<string, unknown>, max = 140): string {
  const type = content.msgtype;
  const body = typeof content.body === "string" ? content.body : "";
  // Step 99, part E2b: a poll by its question.
  const poll = pollOf(content);
  if (poll) return `📊 ${poll.question.length > max ? `${poll.question.slice(0, max - 1)}…` : poll.question}`;
  // Step 99: a snippet by its title.
  const snippet = content[SNIPPET_FIELD] as { title?: unknown } | undefined;
  if (snippet && typeof snippet === "object") {
    const title = typeof snippet.title === "string" && snippet.title.trim() ? snippet.title.trim() : "Snippet";
    return `</> ${title.length > max ? `${title.slice(0, max - 1)}…` : title}`;
  }
  // Step 139: a voice message (MSC3245) is not music.
  const voice = type === "m.audio" && "org.matrix.msc3245.voice" in content;
  const prefix = type === "m.image" ? "🖼 " : type === "m.file" ? "📎 " : type === "m.video" ? "🎬 " : voice ? "🎤 " : type === "m.audio" ? "🎵 " : "";
  const text = body.replace(/\s+/g, " ").trim();
  return prefix + (text.length > max ? `${text.slice(0, max - 1)}…` : text);
}

// ---------------------------------------------------------------------------
// Step 43, part D: messages of integrations and e-mails shared into the chat.

/** An integration (incoming webhook) shows its name and an "App" label, like in Slack. */
export interface ChatApp {
  /** The name the call gave itself (Slack's `username`); else the integration's name. */
  name: string | null;
  icon: string | null;
}

/** Bots of integrations have addresses like @xenaxio.hook.1a2b3c4d5e6f:company.de; apps' bots (step 156) @xenaxio.app.…. */
export function isAppSender(userId: string): boolean {
  return /^@xenaxio\.(hook|app)\.[0-9a-f]+:/.test(userId);
}

// ---------------------------------------------------------------------------
// Step 156, part D: buttons of apps (Slack's Block Kit), in "com.xenaxio.blocks".

export interface ChatButton {
  actionId: string;
  text: string;
  value?: string;
  style?: "primary" | "danger";
  /** A link button opens the page; the others ask the app. */
  url?: string;
}
export type ChatBlock = { type: "html"; html: string } | { type: "actions"; blockId: string; buttons: ChatButton[] };

const str = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
function webUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 3000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** The blocks of an app's message, checked field by field (they come from outside); null without buttons. */
export function chatBlocksOf(content: Record<string, unknown>): ChatBlock[] | null {
  const raw = content["com.xenaxio.blocks"] as { v?: unknown; blocks?: unknown } | undefined;
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !Array.isArray(raw.blocks)) return null;
  const out: ChatBlock[] = [];
  for (const b of raw.blocks.slice(0, 60) as Record<string, unknown>[]) {
    if (!b || typeof b !== "object") continue;
    if (b.type === "html") {
      const html = str(b.html, 60_000);
      if (html) out.push({ type: "html", html });
    } else if (b.type === "actions" && Array.isArray(b.buttons)) {
      const blockId = str(b.blockId, 255);
      if (!blockId) continue;
      const buttons: ChatButton[] = [];
      for (const x of b.buttons.slice(0, 25) as Record<string, unknown>[]) {
        const actionId = str(x?.actionId, 255);
        const text = str(x?.text, 75);
        if (!actionId || !text) continue;
        const url = webUrl(x.url);
        const value = str(x.value, 2000);
        buttons.push({ actionId, text, ...(value ? { value } : {}), ...(x.style === "primary" || x.style === "danger" ? { style: x.style } : {}), ...(url ? { url } : {}) });
      }
      if (buttons.length) out.push({ type: "actions", blockId, buttons });
    }
  }
  return out.some((b) => b.type === "actions") ? out : null;
}

export function appOf(content: Record<string, unknown>, sender: string): ChatApp | null {
  if (!isAppSender(sender)) return null;
  const hook = (content["com.xenaxio.webhook"] ?? {}) as { name?: unknown; icon?: unknown };
  const name = typeof hook.name === "string" && hook.name.trim() ? hook.name.trim().slice(0, 80) : null;
  // One emoji at most: the field comes from outside.
  const icon = typeof hook.icon === "string" && /^\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]{0,6}$/u.test(hook.icon) ? hook.icon : null;
  return { name, icon };
}

/** An e-mail shared into a channel: a card; the link opens it for those who have access. */
export interface SharedEmail {
  emailId: string;
  subject: string;
  from: string;
  fromEmail: string;
  preview: string;
  /** ISO date the e-mail was received. */
  date: string | null;
  /** What the person who shared it wrote. */
  note: string;
}

const clip = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** The card of a message, if it is one; other people's fields are checked, never trusted. */
export function sharedEmailOf(content: Record<string, unknown>): SharedEmail | null {
  const e = content["com.xenaxio.email"] as Record<string, unknown> | undefined;
  if (!e || typeof e !== "object" || typeof e.emailId !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(e.emailId)) return null;
  return {
    emailId: e.emailId,
    subject: clip(e.subject, 300),
    from: clip(e.from, 200),
    fromEmail: clip(e.fromEmail, 200),
    preview: clip(e.preview, 400),
    date: typeof e.date === "string" && !Number.isNaN(Date.parse(e.date)) ? e.date : null,
    note: clip(e.note, 4000),
  };
}

/** The message that shares an e-mail: the card for our client, readable text for any other. */
export function emailShareContent(email: Omit<SharedEmail, "note">, note: string, noSubject: string): Record<string, unknown> {
  const card = { ...email, subject: email.subject.slice(0, 300), preview: email.preview.replace(/\s+/g, " ").trim().slice(0, 400), note: note.trim().slice(0, 4000) };
  const sender = card.from && card.fromEmail && card.from !== card.fromEmail ? `${card.from} <${card.fromEmail}>` : card.from || card.fromEmail;
  const fallback = `📧 ${card.subject || noSubject} — ${sender}${card.preview ? `\n${card.preview}` : ""}`;
  return { msgtype: "m.text", body: card.note ? `${card.note}\n\n${fallback}` : fallback, "com.xenaxio.email": card };
}

// ---------------------------------------------------------------------------
// Step 99, part E: forwarded messages ("Share message" in Slack).

export const FORWARD_FIELD = "com.xenaxio.forward";

export interface Forwarded {
  roomId: string;
  eventId: string;
  sender: string;
  senderName: string;
  /** Channel name; null for a direct message. */
  roomName: string | null;
  ts: number;
  /** Link to the original (opens for those who are in that channel). */
  link: string;
}

/** Where a forwarded message comes from; other people's fields are checked, never trusted. */
export function forwardedOf(content: Record<string, unknown>): Forwarded | null {
  const f = content[FORWARD_FIELD] as Record<string, unknown> | undefined;
  if (!f || typeof f !== "object" || typeof f.eventId !== "string" || typeof f.roomId !== "string") return null;
  const link = typeof f.link === "string" && /^https:\/\//.test(f.link) ? f.link.slice(0, 1000) : "";
  return {
    roomId: clip(f.roomId, 255),
    eventId: clip(f.eventId, 255),
    sender: clip(f.sender, 255),
    senderName: clip(f.senderName, 120) || clip(f.sender, 255),
    roomName: typeof f.roomName === "string" && f.roomName ? f.roomName.slice(0, 120) : null,
    ts: typeof f.ts === "number" && Number.isFinite(f.ts) ? f.ts : 0,
    link,
  };
}

/**
 * The message that forwards another one. A file or picture goes along itself
 * (same upload); text is quoted. Other Matrix clients read a quote in the body.
 */
export function forwardContent(original: Record<string, unknown>, source: Forwarded, note: string, label: string): Record<string, unknown> {
  const field = { [FORWARD_FIELD]: source };
  const media = ["m.image", "m.file", "m.video", "m.audio"].includes(String(original.msgtype));
  const text = note.trim().slice(0, 4000);
  if (media) {
    const { "m.relates_to": _r, "m.new_content": _n, [FORWARD_FIELD]: _f, ...copy } = original;
    return { ...copy, ...field, ...(text ? { "com.xenaxio.forward_note": text } : {}) };
  }
  const body = typeof original.body === "string" ? original.body : "";
  const quote = body
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
  const head = `${label}: ${source.senderName}${source.roomName ? ` (#${source.roomName})` : ""}`;
  return { msgtype: "m.text", body: `${text ? `${text}\n\n` : ""}${head}\n${quote}`, ...field, "com.xenaxio.forward_text": body.slice(0, 20000), ...(text ? { "com.xenaxio.forward_note": text } : {}), "m.mentions": {} };
}

/** The note and the forwarded text of a forwarded message, as our client shows them. */
export function forwardParts(content: Record<string, unknown>): { note: string; text: string } {
  return { note: clip(content["com.xenaxio.forward_note"], 4000), text: clip(content["com.xenaxio.forward_text"], 20000) };
}
