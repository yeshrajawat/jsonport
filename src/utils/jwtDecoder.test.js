import { describe, it, expect } from "vitest";
import {
  cleanToken,
  decodeJwt,
  deriveTokenStatus,
  extractScopes,
  extractWids,
  claimToText,
  claimToList,
  formatRelative,
  formatDurationFromNow,
  formatUnixTime,
  bytesToBase64Url,
} from "./jwtDecoder";

const enc = (o) => bytesToBase64Url(JSON.stringify(o));
const tok = (payload, header = { alg: "HS256", typ: "JWT" }) => `${enc(header)}.${enc(payload)}.c2ln`;
const NOW = 1_800_000_000;

describe("cleanToken / decodeJwt input clean-up (issue 2)", () => {
  const t = tok({ sub: "1" });
  it.each([
    ["Bearer prefix", `Bearer ${t}`, ['Removed the "Bearer" prefix.']],
    ["Authorization header", `Authorization: Bearer ${t}`, ['Removed the "Authorization:" header name.', 'Removed the "Bearer" prefix.']],
    ["double quotes", `"${t}"`, ["Removed surrounding quotes."]],
    ["line breaks", t.replace(".", ".\n"), ["Removed spaces and line breaks inside the token."]],
  ])("%s", (_, raw, notes) => {
    expect(cleanToken(raw)).toEqual({ token: t, notes });
    expect(decodeJwt(raw).error).toBeNull();
    expect(decodeJwt(raw).payload).toEqual({ sub: "1" });
  });

  it("leaves a clean token alone", () => {
    expect(cleanToken(t)).toEqual({ token: t, notes: [] });
  });
});

describe("decodeJwt errors (issue 7)", () => {
  it("reports both broken segments", () => {
    expect(decodeJwt("x.y.z").errors).toEqual([
      "Header segment is not valid base64url-encoded JSON.",
      "Payload segment is not valid base64url-encoded JSON.",
    ]);
  });

  it("explains encrypted 5-part tokens", () => {
    expect(decodeJwt("a.b.c.d.e").error).toMatch(/encrypted token \(JWE/);
  });

  it("counts parts otherwise", () => {
    expect(decodeJwt("a.b").error).toMatch(/found 2/);
  });

  it("accepts an unsigned token with an empty signature", () => {
    const d = decodeJwt(`${enc({ alg: "none" })}.${enc({ a: 1 })}.`);
    expect(d.error).toBeNull();
    expect(d.signature).toBe("");
  });

  it("asks for input when empty", () => {
    expect(decodeJwt("  ").error).toBe("Paste a JWT to decode it.");
  });

  it("decodes UTF-8 payloads", () => {
    expect(decodeJwt(tok({ name: "José 🚀" })).payload.name).toBe("José 🚀");
  });
});

describe("deriveTokenStatus (issues 3, 4, 5)", () => {
  it("not expired", () => {
    const s = deriveTokenStatus({ exp: NOW + 60 }, NOW);
    expect(s.state).toBe("active");
    expect(s.message).toBe("Not expired.");
    expect(s.message).not.toMatch(/valid/);
  });

  it("expired at exactly exp", () => {
    expect(deriveTokenStatus({ exp: NOW }, NOW).state).toBe("expired");
  });

  it("checks nbf even when exp is set", () => {
    expect(deriveTokenStatus({ exp: NOW + 3600, nbf: NOW + 60 }, NOW).state).toBe("not-yet-valid");
  });

  it("says when there is no exp", () => {
    expect(deriveTokenStatus({ sub: "x" }, NOW).message).toMatch(/never expires/);
  });

  it("warns about string, millisecond and future times", () => {
    const s = deriveTokenStatus({ exp: String(NOW), nbf: NOW * 1000, iat: NOW + 3600 }, NOW);
    expect(s.warnings).toHaveLength(3);
    expect(s.warnings[0]).toMatch(/"exp" should be a number/);
    expect(s.warnings[1]).toMatch(/"nbf" looks like milliseconds/);
    expect(s.warnings[2]).toMatch(/"iat".*future/);
  });

  it("allows small clock skew on iat", () => {
    expect(deriveTokenStatus({ iat: NOW + 30 }, NOW).warnings).toEqual([]);
  });

  it("warns when nbf is not before exp", () => {
    expect(deriveTokenStatus({ exp: NOW - 10, nbf: NOW - 10 }, NOW).warnings[0]).toMatch(/never usable/);
  });

  it("inactive flag", () => {
    expect(deriveTokenStatus({ active: false }, NOW).state).toBe("inactive");
  });

  it("unknown for non-object payloads", () => {
    expect(deriveTokenStatus("x", NOW).state).toBe("unknown");
    expect(deriveTokenStatus([1], NOW).state).toBe("unknown");
  });
});

describe("claim display helpers (issues 1, 9, 10)", () => {
  it("claimToText never returns an object", () => {
    expect(claimToText({ name: "admin" })).toBe('{"name":"admin"}');
    expect(claimToText(["a", 1])).toBe('["a",1]');
    expect(claimToText(5)).toBe("5");
    expect(claimToText(null)).toBe("");
  });

  it("claimToList flattens values to strings", () => {
    expect(claimToList(["api-a", "api-b"])).toEqual(["api-a", "api-b"]);
    expect(claimToList("one")).toEqual(["one"]);
    expect(claimToList([{ name: "admin" }])).toEqual(['{"name":"admin"}']);
    expect(claimToList(undefined)).toEqual([]);
  });

  it("splits scope strings on whitespace only", () => {
    expect(extractScopes({ scope: "read:a,b  write" })).toEqual(["read:a,b", "write"]);
  });

  it("reads scp, arrays and permissions", () => {
    expect(extractScopes({ scp: "User.Read Mail.Send" })).toEqual(["User.Read", "Mail.Send"]);
    expect(extractScopes({ scope: ["a", { x: 1 }] })).toEqual(["a", '{"x":1}']);
    expect(extractScopes({ permissions: ["read:users"] })).toEqual(["read:users"]);
  });

  it("wids", () => {
    expect(extractWids({ wids: ["a", null] })).toEqual(["a"]);
    expect(extractWids({ wid: " b " })).toEqual(["b"]);
  });
});

describe("time formatting", () => {
  it("formatUnixTime", () => {
    expect(formatUnixTime(0)).toBe("Jan 1, 1970 00:00:00 UTC");
    expect(formatUnixTime("0")).toBe("N/A");
  });

  it("formatRelative shows two units", () => {
    expect(formatRelative(NOW + 3 * 3600 + 5 * 60 + 9, NOW)).toBe("in 3 hours 5 minutes");
    expect(formatRelative(NOW - 86400 - 1, NOW)).toBe("1 day 1 second ago");
    expect(formatRelative(NOW, NOW)).toBe("in 0 seconds");
  });

  it("formatDurationFromNow keeps its old shape", () => {
    expect(formatDurationFromNow(NOW + 61, NOW)).toBe("1 minute 1 second");
    expect(formatDurationFromNow(NOW - 61, NOW)).toBe("expired 1 minute 1 second ago");
  });
});
