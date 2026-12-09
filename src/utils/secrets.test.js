import { describe, it, expect } from "vitest";
import { isSecretKey, maskSecrets, normalizeKey, parseExtraKeys, MASK } from "./secrets";

describe("isSecretKey", () => {
  it.each([
    "accesstoken", "refreshtoken", "accessToken", "refreshToken",
    "access_token", "REFRESH-TOKEN", "password", "Password", "client_secret",
    "client_assertion", "rsaKey", "AccessKey", "aws_secret_access_key", "x-api-key",
    "apiKey", "private_key", "Authorization", "set-cookie", "db_password", "githubToken",
    "stripeSecretKey", "credentials", "rsaKeyPath", "rsa_key_path", "privateKeyPath",
    "sshKeyFile", "signingKeyId", "passwordFilePath",
  ])("masks %s", (key) => expect(isSecretKey(key)).toBe(true));

  it.each([
    "token_type", "tokenType", "expires_in", "tokenUrl", "token_endpoint", "secretName",
    "passwordHint", "certPath", "username", "email", "id", "author", "key", "keys", "pinned", "description",
  ])("leaves %s alone", (key) => expect(isSecretKey(key)).toBe(false));

  it("uses extra keys in any spelling", () => {
    expect(isSecretKey("tenantKey")).toBe(false);
    expect(isSecretKey("tenant_key", ["tenantKey"])).toBe(true);
  });

  it("ignores array indexes (null keys)", () => expect(isSecretKey(null)).toBe(false));
});

describe("normalizeKey / parseExtraKeys", () => {
  it("normalises case and separators", () => expect(normalizeKey("Access-Token_ID.x")).toBe("accesstokenidx"));
  it("splits on commas and newlines", () =>
    expect(parseExtraKeys(" tenantKey, merchant_pin\nfoo ,, ")).toEqual(["tenantkey", "merchantpin", "foo"]));
});

describe("maskSecrets", () => {
  it("masks only secret values and keeps formatting", () => {
    const text = '{\n  "user": "ann",\n  "accessToken": "eyJabc",\n  "nested": {"refresh_token":"r1",   "n": 12345678901234567890}\n}';
    const { text: out, masked } = maskSecrets(text);
    expect(out).toBe(
      '{\n  "user": "ann",\n  "accessToken": "********",\n  "nested": {"refresh_token":"********",   "n": 12345678901234567890}\n}',
    );
    expect(masked.map((m) => m.path)).toEqual(["accessToken", "nested.refresh_token"]);
    expect(masked[0]).toMatchObject({ line: 3, column: 18, length: 10 });
    expect(out.slice(masked[1].offset, masked[1].offset + masked[1].length)).toBe(`"${MASK}"`);
  });

  it("masks inside arrays; searches inside objects instead of hiding them", () => {
    const text =
      '{"items":[{"password":1},{"password":null}],"auth":{"accessToken":"a","token_type":"Bearer"},' +
      '"tokens":["t1","t2"],"credentials":[{"user":"u","secret":"s"}],"keys":[1]}';
    const { text: out, masked } = maskSecrets(text);
    expect(JSON.parse(out)).toEqual({
      items: [{ password: MASK }, { password: MASK }],
      auth: { accessToken: MASK, token_type: "Bearer" },
      tokens: MASK,
      credentials: [{ user: "u", secret: MASK }],
      keys: [1],
    });
    expect(masked.map((m) => m.path)).toEqual([
      "items[0].password",
      "items[1].password",
      "auth.accessToken",
      "tokens",
      "credentials[0].secret",
    ]);
  });

  it("does not count values that are already masked", () => {
    const once = maskSecrets('{"password":"x"}').text;
    expect(maskSecrets(once)).toEqual({ text: once, masked: [] });
  });

  it("applies extra keys", () => {
    expect(maskSecrets('{"tenantKey":"abc"}', { extraKeys: ["tenant_key"] }).text).toBe('{"tenantKey":"********"}');
  });

  it("throws on invalid JSON", () => {
    expect(() => maskSecrets('{"a":')).toThrow(/line 1/);
  });
});
