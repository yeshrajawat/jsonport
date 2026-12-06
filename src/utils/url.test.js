import { describe, it, expect } from "vitest";
import {
  encodeFullUrl,
  encodeComponent,
  percentDecode,
  decodeUrl,
  inspectUrl,
  paramsToJson,
  rebuildUrl,
  utf8Length,
} from "./url";

describe("encodeFullUrl", () => {
  it("keeps the URL structure", () => {
    expect(encodeFullUrl("https://x.com/a b?q=c d&e=f#g h").text).toBe("https://x.com/a%20b?q=c%20d&e=f#g%20h");
  });

  it("doesn't double-encode existing escapes", () => {
    const r = encodeFullUrl("https://x.com/a%20b c");
    expect(r.text).toBe("https://x.com/a%20b%20c");
    expect(r.notes[0]).toMatch(/Kept 1 existing %-escape/);
  });

  it("encodes a lone % that isn't an escape", () => {
    expect(encodeFullUrl("100% sure").text).toBe("100%25%20sure");
  });

  it("converts international domains to punycode", () => {
    const r = encodeFullUrl("https://user@münchen.de:8080/straße");
    expect(r.text).toBe("https://user@xn--mnchen-3ya.de:8080/stra%C3%9Fe");
    expect(r.notes[0]).toMatch(/münchen\.de.*xn--mnchen-3ya\.de/);
  });

  it("explains unencodable text with its position", () => {
    expect(() => encodeFullUrl("ab\uD800c")).toThrow(/Character 3 .*unpaired surrogate/);
  });
});

describe("encodeComponent", () => {
  it("escapes reserved characters", () => {
    expect(encodeComponent("a&b=c/d?").text).toBe("a%26b%3Dc%2Fd%3F");
  });

  it("strict mode escapes ! ' ( ) *", () => {
    expect(encodeComponent("it's (a)*!").text).toBe("it's%20(a)*!");
    expect(encodeComponent("it's (a)*!", { strict: true }).text).toBe("it%27s%20%28a%29%2A%21");
  });

  it("can write spaces as +", () => {
    expect(encodeComponent("a b+c", { plusForSpace: true }).text).toBe("a+b%2Bc");
  });
});

describe("percentDecode", () => {
  it("decodes UTF-8 escapes", () => {
    expect(percentDecode("S%C3%A3o%20Paulo%20%F0%9F%9A%80").text).toBe("São Paulo 🚀");
  });

  it("reads + as space only in the query of a URL", () => {
    const r = percentDecode("https://x.com/a+b?q=c+d");
    expect(r.text).toBe("https://x.com/a+b?q=c d");
    expect(r.notes).toEqual(['Read 1 "+" as a space.']);
  });

  it("reads + as space everywhere in a bare value", () => {
    expect(percentDecode("hello+big+world").text).toBe("hello big world");
  });

  it("honours always / never", () => {
    expect(percentDecode("https://x.com/a+b", { plus: "always" }).text).toBe("https://x.com/a b");
    expect(percentDecode("a+b", { plus: "never" }).text).toBe("a+b");
  });

  it.each([
    ["100%", /"%" at position 4 is not a valid escape/],
    ["a%zzb", /"%zz" at position 2/],
    ["%E0%A4%A", /"%A" at position 7/],
    ["x%E0%A4", /"%E0%A4" at position 2 is not valid UTF-8/],
  ])("explains %s", (input, msg) => {
    expect(() => percentDecode(input)).toThrow(msg);
  });
});

describe("decodeUrl", () => {
  it("flags double-encoded input", () => {
    const r = decodeUrl("hello%2520world");
    expect(r.text).toBe("hello%20world");
    expect(r.stillEncoded).toBe(true);
  });

  it("decodes fully on request", () => {
    const r = decodeUrl("hello%252520world", { full: true });
    expect(r.text).toBe("hello world");
    expect(r.rounds).toBe(3);
    expect(r.notes).toContain("Decoded 3 times.");
  });

  it("stops cleanly when a later round is invalid", () => {
    const r = decodeUrl("100%2525%25", { full: true });
    expect(r.text).toBe("100%25%");
    expect(r.notes[0]).toMatch(/Stopped after 1 round/);
  });
});

describe("inspectUrl", () => {
  it("keeps encoded & and = inside values", () => {
    const r = inspectUrl("https://x.com/?q=a%26b%3Dc&n=1&name=Jane+Doe");
    expect(r.params).toEqual([
      { key: "q", value: "a&b=c" },
      { key: "n", value: "1" },
      { key: "name", value: "Jane Doe" },
    ]);
  });

  it("returns every part", () => {
    const r = inspectUrl("https://us%20er:p%40ss@example.com:8080/a%20b/c?x=1#sec%202");
    expect(r).toMatchObject({
      origin: "https://example.com:8080",
      protocol: "https:",
      username: "us er",
      password: "p@ss",
      hostname: "example.com",
      port: "8080",
      pathname: "/a b/c",
      search: "?x=1",
      hash: "#sec 2",
    });
  });

  it.each(["example.com/a?b=1", "//example.com/a", "localhost:3000/x"])("assumes https for %s", (input) => {
    const r = inspectUrl(input);
    expect(r.protocol).toBe("https:");
    expect(r.notes[0]).toMatch(/assumed/);
  });

  it("keeps real schemes", () => {
    expect(inspectUrl("mailto:a@b.com").protocol).toBe("mailto:");
  });

  it("notes punycode domains", () => {
    expect(inspectUrl("https://münchen.de").notes[0]).toMatch(/xn--mnchen-3ya\.de/);
  });

  it("explains invalid URLs", () => {
    expect(() => inspectUrl("https://exa mple.com")).toThrow(/space at position 12/);
  });
});

describe("params", () => {
  it("exports JSON with arrays for repeated keys", () => {
    const json = paramsToJson([
      { key: "tag", value: "a" },
      { key: "q", value: "x" },
      { key: "tag", value: "b" },
      { key: "__proto__", value: "safe" },
    ]);
    expect(JSON.parse(json)).toEqual({ tag: ["a", "b"], q: "x", ["__proto__"]: "safe" });
  });

  it("rebuilds the query string", () => {
    const href = "https://x.com/p?old=1#h";
    expect(rebuildUrl(href, [{ key: "q", value: "a&b c" }, { key: "", value: "" }])).toBe("https://x.com/p?q=a%26b+c#h");
  });

  it("counts bytes", () => {
    expect(utf8Length("é")).toBe(2);
  });
});
