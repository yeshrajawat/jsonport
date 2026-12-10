import { describe, it, expect } from "vitest";
import {
  TAB_IDENTITY_KEY,
  DEFAULT_TITLE,
  DEFAULT_FAVICON,
  MAX_NAME_LENGTH,
  cleanName,
  loadTabIdentity,
  saveTabIdentity,
  titleFor,
  faviconSvg,
  faviconHref,
} from "./tabIdentity";

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = String(v);
    },
    removeItem: (k) => {
      delete data[k];
    },
  };
}

describe("cleanName", () => {
  it("trims, collapses spaces and limits length", () => {
    expect(cleanName("  prod   response ")).toBe("prod response");
    expect(cleanName("x".repeat(100))).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName(undefined)).toBe("");
  });
});

describe("load / save", () => {
  it("round-trips a name and colour", () => {
    const s = memoryStorage();
    saveTabIdentity(s, { name: " staging ", color: "blue" });
    expect(loadTabIdentity(s)).toEqual({ name: "staging", color: "blue" });
  });

  it("removes the entry when both are empty", () => {
    const s = memoryStorage({ [TAB_IDENTITY_KEY]: '{"name":"a","color":"red"}' });
    saveTabIdentity(s, { name: "  ", color: null });
    expect(s.data[TAB_IDENTITY_KEY]).toBeUndefined();
  });

  it("ignores broken JSON and unknown colours", () => {
    expect(loadTabIdentity(memoryStorage({ [TAB_IDENTITY_KEY]: "{oops" }))).toEqual({ name: "", color: null });
    expect(loadTabIdentity(memoryStorage({ [TAB_IDENTITY_KEY]: '{"name":"a","color":"plaid"}' }))).toEqual({
      name: "a",
      color: null,
    });
  });

  it("survives storage that throws", () => {
    const bad = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {},
    };
    expect(loadTabIdentity(bad)).toEqual({ name: "", color: null });
    expect(() => saveTabIdentity(bad, { name: "a", color: null })).not.toThrow();
  });
});

describe("titleFor", () => {
  it("puts the name first", () => {
    expect(titleFor("prod")).toBe("prod — JSONPort");
  });
  it("falls back to the default title", () => {
    expect(titleFor("   ")).toBe(DEFAULT_TITLE);
  });
});

describe("favicon", () => {
  it("uses the normal icon without a colour", () => {
    expect(faviconSvg({ name: "prod", color: null })).toBeNull();
    expect(faviconHref({ name: "prod", color: null })).toBe(DEFAULT_FAVICON);
  });

  it("draws the first letter on the colour", () => {
    const svg = faviconSvg({ name: "staging", color: "blue" });
    expect(svg).toContain('fill="#2563eb"');
    expect(svg).toContain(">S</text>");
  });

  it("draws the anchor when unnamed", () => {
    expect(faviconSvg({ name: "", color: "red" })).toContain("⚓");
  });

  it("escapes XML characters", () => {
    expect(faviconSvg({ name: "<b>", color: "red" })).toContain(">&lt;</text>");
    expect(faviconSvg({ name: "&co", color: "red" })).toContain(">&amp;</text>");
  });

  it("returns a data URL", () => {
    expect(faviconHref({ name: "a", color: "green" })).toMatch(/^data:image\/svg\+xml,/);
  });
});
