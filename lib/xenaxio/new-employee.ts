// Platform step 167, part C: what Xenaxio fills in for a new employee — an
// address made from the name and a temporary password.

/** No 0/o, 1/l/i: the password is read aloud or copied from paper. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** Three groups of four, e.g. "k7fm-x3pq-9tra" (about 59 random bits). Made in the browser. */
export function temporaryPassword(): string {
  // Bytes past the last whole multiple are dropped, so every letter is equally likely.
  const limit = 256 - (256 % LETTERS.length);
  let out = "";
  while (out.length < 12) {
    for (const byte of crypto.getRandomValues(new Uint8Array(24))) {
      if (byte < limit && out.length < 12) out += LETTERS[byte % LETTERS.length];
    }
  }
  return out.replace(/(.{4})(?=.)/g, "$1-");
}

const LATIN: Record<string, string> = {
  ä: "ae", ö: "oe", ü: "ue", ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ı: "i",
  а: "a", б: "b", в: "v", г: "g", ґ: "g", д: "d", е: "e", ё: "e", є: "ie", ж: "zh", з: "z", и: "i", і: "i", ї: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ў: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "iu", я: "ia",
};
/** Ukrainian reads these letters differently. */
const UKRAINIAN: Record<string, string> = { г: "h", и: "y" };

/** "Jörg Müller" → "joerg.mueller": a suggestion for the part before the @; empty when nothing fits. */
export function addressFromName(name: string, locale = "en"): string {
  const map = locale.startsWith("uk") ? { ...LATIN, ...UKRAINIAN } : LATIN;
  return [...name.normalize("NFC").toLowerCase()]
    .map((c) => map[c] ?? c)
    .join("")
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’ʼ`]/g, "")
    .replace(/[^a-z0-9-]+/g, ".")
    .replace(/-{2,}/g, "-")
    .replace(/[.-]*\.[.-]*/g, ".")
    .slice(0, 64)
    .replace(/^[.-]+|[.-]+$/g, "");
}
