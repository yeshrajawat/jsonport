import { describe, it, expect } from "vitest";
import {
  textToBytes,
  bytesToText,
  encodeBytes,
  encodeText,
  toDataUri,
  decodeBase64Input,
  detectFileType,
  isSvgText,
  hexDump,
  formatBytes,
  utf8Length,
} from "./base64";

const PNG_HEADER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const decodeText = (input) => bytesToText(decodeBase64Input(input).bytes).text;

describe("decoding input (issues 1, 2)", () => {
  it("decodes short input with no special characters", () => {
    expect(decodeText("QUJD")).toBe("ABC");
  });

  it("decodes the URL-safe alphabet and says so", () => {
    const std = encodeText("<<???>>"); // contains + and /
    const url = encodeText("<<???>>", { variant: "url" });
    expect(std).toBe("PDw/Pz8+Pg==");
    expect(url).toBe("PDw_Pz8-Pg");
    const r = decodeBase64Input(url);
    expect(bytesToText(r.bytes).text).toBe("<<???>>");
    expect(r.alphabet).toBe("url");
    expect(r.notes).toEqual(["URL-safe alphabet (- _) detected.", "Added missing = padding."]);
  });

  it("strips a data: URI prefix and keeps its MIME type", () => {
    const r = decodeBase64Input("data:image/png;base64,iVBORw0KGgo=");
    expect(r.dataUriMime).toBe("image/png");
    expect(r.bytes.slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  });

  it("accepts data URIs with extra parameters", () => {
    expect(decodeBase64Input("data:text/plain;charset=utf-8;base64,SGk=").dataUriMime).toBe("text/plain");
  });

  it("rejects non-base64 data URIs", () => {
    expect(() => decodeBase64Input("data:text/plain,Hi")).toThrow(/no ;base64/);
  });

  it("removes whitespace from MIME-wrapped input", () => {
    const r = decodeBase64Input("SGVs\r\nbG8=");
    expect(bytesToText(r.bytes).text).toBe("Hello");
    expect(r.notes).toContain("Removed spaces and line breaks.");
  });

  it.each([
    ["bad character", "SGV$bG8=", /"\$" at position 4/],
    ["= in the middle", "SG=sbG8", /"=" can only appear at the end/],
    ["mixed alphabets", "a+b-", /mixes/],
    ["impossible length", "QUJDR", /length is invalid/],
  ])("explains %s", (_, input, msg) => {
    expect(() => decodeBase64Input(input)).toThrow(msg);
  });

  it("decodes empty input to no bytes", () => {
    expect(decodeBase64Input("").bytes.length).toBe(0);
  });
});

describe("text vs binary (issue 4)", () => {
  it("round-trips UTF-8 text", () => {
    expect(decodeText(encodeText("héllo 🚀"))).toBe("héllo 🚀");
  });

  it("calls invalid UTF-8 binary instead of showing �", () => {
    expect(bytesToText(PNG_HEADER)).toEqual({ isText: false, text: "" });
  });

  it("calls valid UTF-8 with control bytes binary", () => {
    expect(bytesToText(new Uint8Array([0x41, 0x00, 0x42])).isText).toBe(false);
  });

  it("keeps tabs and newlines as text", () => {
    expect(bytesToText(textToBytes("a\tb\r\nc")).isText).toBe(true);
  });

  it("decodes Latin-1", () => {
    expect(bytesToText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), "latin1").text).toBe("café");
  });
});

describe("Latin-1 encoding (issue 5)", () => {
  it("encodes characters up to U+00FF", () => {
    expect(encodeText("café", { charset: "latin1" })).toBe("Y2Fm6Q==");
  });

  it("refuses characters above U+00FF instead of corrupting them", () => {
    expect(() => encodeText("price: €5", { charset: "latin1" })).toThrow(/"€" \(character 8\).*Use UTF-8/);
  });
});

describe("encoding options (issues 3, 6)", () => {
  it("wraps at 76 characters", () => {
    const out = encodeBytes(new Uint8Array(100), { wrap: true });
    expect(out.split("\n").map((l) => l.length)).toEqual([76, 60]);
  });

  it("builds data URIs", () => {
    expect(toDataUri(textToBytes("Hi"), "text/plain")).toBe("data:text/plain;base64,SGk=");
  });

  it("encodes large inputs", () => {
    const big = new Uint8Array(200_000).fill(65);
    expect(decodeBase64Input(encodeBytes(big)).bytes.length).toBe(200_000);
  });
});

describe("file type detection", () => {
  it.each([
    [PNG_HEADER, "image/png"],
    [new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "image/jpeg"],
    [textToBytes("%PDF-1.7"), "application/pdf"],
    [new Uint8Array([0x50, 0x4b, 0x03, 0x04]), "application/zip"],
    [new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]), "image/webp"],
  ])("detects %#", (bytes, mime) => {
    expect(detectFileType(bytes)?.mime).toBe(mime);
  });

  it("returns null for unknown bytes", () => {
    expect(detectFileType(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it("recognises SVG text", () => {
    expect(isSvgText('<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toBe(true);
    expect(isSvgText("<html></html>")).toBe(false);
  });
});

describe("helpers", () => {
  it("hexDump", () => {
    expect(hexDump(PNG_HEADER)).toBe(
      "00000000  89 50 4e 47 0d 0a 1a 0a  00 00 00 0d              |.PNG........|",
    );
  });

  it("formatBytes and utf8Length", () => {
    expect(formatBytes(1536)).toBe("1.50 KB");
    expect(utf8Length("é🚀")).toBe(6);
  });
});
