import { describe, expect, it } from "vitest";
import { addressFromName, temporaryPassword } from "../new-employee";

// Platform step 167, part C.
describe("temporary password", () => {
  it("is long enough, easy to read and never the same", () => {
    const made = Array.from({ length: 200 }, temporaryPassword);
    for (const p of made) expect(p).toMatch(/^[a-hjkmnp-z2-9]{4}(-[a-hjkmnp-z2-9]{4}){2}$/);
    expect(new Set(made).size).toBe(200);
  });
});

describe("address from the name", () => {
  it.each([
    ["Max Schulz", "max.schulz"],
    ["  Jörg  Müller-Weiß ", "joerg.mueller-weiss"],
    ["Zoë O'Neil", "zoe.oneil"],
    ["Łukasz Dvořák", "lukasz.dvorak"],
    ["Щукин Юрий", "shchukin.iurii"],
    ["Dr. Eva - Lang", "dr.eva.lang"],
    ["李雷", ""],
    ["", ""],
  ])("%s → %s", (name, address) => expect(addressFromName(name)).toBe(address));

  it("reads Cyrillic the Ukrainian way in the Ukrainian interface", () => {
    expect(addressFromName("Григорій Бойко", "uk")).toBe("hryhorii.boiko");
    expect(addressFromName("Григорий Бойко", "ru")).toBe("grigorii.boiko");
  });

  it("always is one the platform takes", () => {
    const rule = /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/;
    for (const name of ["-Ann- .Lee.", "a".repeat(63) + " b", "Ann--Lee (HR)"]) {
      expect(addressFromName(name)).toMatch(rule);
      expect(addressFromName(name)).not.toContain("..");
    }
  });
});
