import { describe, it, expect } from "vitest";
import { verifyJwt, signHmacJwt, keyKindFor, parsePublicKey, secretToBytes } from "./jwtVerify";
import { bytesToBase64Url } from "./jwtDecoder";

const enc = (o) => bytesToBase64Url(JSON.stringify(o));
const subtle = globalThis.crypto.subtle;

/** Sign header.payload with a generated key pair; return token parts and the public key (PEM and JWK). */
async function signWithNewKey(alg, genAlg, signAlg) {
  const pair = await subtle.generateKey(genAlg, true, ["sign", "verify"]);
  const parts = [enc({ alg, typ: "JWT", kid: "k1" }), enc({ sub: "1" })];
  const sig = await subtle.sign(signAlg, pair.privateKey, new TextEncoder().encode(parts.join(".")));
  parts.push(bytesToBase64Url(new Uint8Array(sig)));
  const spki = new Uint8Array(await subtle.exportKey("spki", pair.publicKey));
  const b64 = btoa(String.fromCharCode(...spki)).replace(/(.{64})/g, "$1\n");
  const pem = `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----`;
  const jwk = await subtle.exportKey("jwk", pair.publicKey);
  return { parts, pem, jwk: { ...jwk, kid: "k1" } };
}

const tamper = (parts) => [parts[0], enc({ sub: "2" }), parts[2]];

describe("HMAC", () => {
  it.each(["HS256", "HS384", "HS512"])("%s verifies with the right secret only", async (alg) => {
    const token = await signHmacJwt({ alg, typ: "JWT" }, { sub: "1" }, "s3cret");
    const parts = token.split(".");
    expect((await verifyJwt({ parts, alg, secret: "s3cret" })).status).toBe("verified");
    expect((await verifyJwt({ parts, alg, secret: "wrong" })).status).toBe("invalid");
    expect((await verifyJwt({ parts: tamper(parts), alg, secret: "s3cret" })).status).toBe("invalid");
  });

  it("accepts a base64-encoded secret", async () => {
    const token = await signHmacJwt({ alg: "HS256" }, { a: 1 }, "hello");
    const r = await verifyJwt({ parts: token.split("."), alg: "HS256", secret: btoa("hello"), secretIsBase64: true });
    expect(r.status).toBe("verified");
    expect(new TextDecoder().decode(secretToBytes("aGVsbG8=", true))).toBe("hello");
  });

  it("asks for a secret", async () => {
    const token = await signHmacJwt({ alg: "HS256" }, {}, "x");
    expect((await verifyJwt({ parts: token.split("."), alg: "HS256" })).status).toBe("needs-key");
  });
});

describe("public-key algorithms", () => {
  const cases = [
    ["RS256", { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, { name: "RSASSA-PKCS1-v1_5" }],
    ["PS256", { name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, { name: "RSA-PSS", saltLength: 32 }],
    ["ES256", { name: "ECDSA", namedCurve: "P-256" }, { name: "ECDSA", hash: "SHA-256" }],
    ["ES384", { name: "ECDSA", namedCurve: "P-384" }, { name: "ECDSA", hash: "SHA-384" }],
    ["EdDSA", { name: "Ed25519" }, { name: "Ed25519" }],
  ];

  it.each(cases)("%s verifies with PEM and JWK, rejects tampering", async (alg, genAlg, signAlg) => {
    const { parts, pem, jwk } = await signWithNewKey(alg, genAlg, signAlg);
    expect((await verifyJwt({ parts, alg, publicKey: pem })).status).toBe("verified");
    expect((await verifyJwt({ parts, alg, publicKey: JSON.stringify(jwk) })).status).toBe("verified");
    expect((await verifyJwt({ parts, alg, kid: "k1", publicKey: JSON.stringify({ keys: [jwk] }) })).status).toBe("verified");
    expect((await verifyJwt({ parts: tamper(parts), alg, publicKey: pem })).status).toBe("invalid");
  }, 20000);

  it("rejects a key of the wrong kind with an error, not a crash", async () => {
    const { parts } = await signWithNewKey("ES256", { name: "ECDSA", namedCurve: "P-256" }, { name: "ECDSA", hash: "SHA-256" });
    const other = await signWithNewKey("RS256", { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, { name: "RSASSA-PKCS1-v1_5" });
    expect((await verifyJwt({ parts, alg: "ES256", publicKey: other.pem })).status).toBe("error");
  }, 20000);
});

describe("other cases", () => {
  it("alg none is unsigned", async () => {
    expect((await verifyJwt({ parts: ["a", "b", ""], alg: "none" })).status).toBe("unsigned");
  });

  it("unsupported alg", async () => {
    expect((await verifyJwt({ parts: ["a", "b", "c"], alg: "XY1" })).status).toBe("error");
  });

  it("keyKindFor", () => {
    expect(keyKindFor("HS256")).toBe("secret");
    expect(keyKindFor("ES512")).toBe("public-key");
    expect(keyKindFor("EdDSA")).toBe("public-key");
    expect(keyKindFor("none")).toBe("none");
    expect(keyKindFor(undefined)).toBe("unsupported");
  });

  it("parsePublicKey explains unsupported key formats", () => {
    expect(() => parsePublicKey("-----BEGIN RSA PUBLIC KEY-----\nAA\n-----END RSA PUBLIC KEY-----")).toThrow(/PKCS#1/);
    expect(() => parsePublicKey("-----BEGIN PRIVATE KEY-----\nAA\n-----END PRIVATE KEY-----")).toThrow(/private key/);
    expect(() => parsePublicKey("-----BEGIN CERTIFICATE-----\nAA\n-----END CERTIFICATE-----")).toThrow(/Certificates/);
    expect(() => parsePublicKey('{"kty":"RSA","d":"x"}')).toThrow(/private key/);
    expect(() => parsePublicKey('{"keys":[{"kid":"a"},{"kid":"b"}]}', "c")).toThrow(/No key with kid "c"/);
    expect(() => parsePublicKey("hello")).toThrow(/PEM block/);
  });
});
