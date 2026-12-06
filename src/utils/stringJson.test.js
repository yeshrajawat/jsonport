import { describe, it, expect } from "vitest";
import { stringToJson, jsonToString } from "./stringJson";

const BIG = '{"id":12345678901234567890,"price":1.10}';

describe("stringToJson", () => {
  it("extracts JSON from a quoted string", () => {
    const r = stringToJson(String.raw`"{\"name\":\"John\",\"age\":25}"`);
    expect(r.kind).toBe("json");
    expect(r.levels).toBe(1);
    expect(JSON.parse(r.output)).toEqual({ name: "John", age: 25 });
    expect(r.output).toBe('{\n  "name": "John",\n  "age": 25\n}');
  });

  it("reads escaped text without outer quotes", () => {
    const r = stringToJson(String.raw`{\"name\":\"John\"}`);
    expect(r.kind).toBe("json");
    expect(r.notes[0]).toMatch(/outer quotes were missing/);
  });

  it("strips single quotes", () => {
    const r = stringToJson(`'{"a":"it\\'s"}'`);
    expect(r.kind).toBe("json");
    expect(JSON.parse(r.output)).toEqual({ a: "it's" });
    expect(r.notes).toContain("Removed the outer single quotes.");
  });

  it("unwraps several levels of escaping", () => {
    // JSON text, then a string of it, then a string of that string: 2 layers
    const twice = JSON.stringify(JSON.stringify(JSON.stringify({ a: [1] })));
    const r = stringToJson(twice);
    expect(r.kind).toBe("json");
    expect(r.levels).toBe(2);
    expect(r.notes.at(-1)).toMatch(/Unwrapped 2 levels/);
  });

  it("keeps numbers exactly", () => {
    const r = stringToJson(JSON.stringify(BIG));
    expect(r.output).toContain("12345678901234567890");
    expect(r.output).toContain("1.10");
  });

  it("recognises JSON that isn't a string", () => {
    const r = stringToJson(BIG);
    expect(r.kind).toBe("already-json");
    expect(r.output).toContain("12345678901234567890");
  });

  it("shows plain text from a string", () => {
    const r = stringToJson(String.raw`"line one\nline \"two\""`);
    expect(r.kind).toBe("text");
    expect(r.output).toBe('line one\nline "two"');
  });

  it("locates errors inside the extracted JSON", () => {
    const r = stringToJson(String.raw`"{\"a\":1,}"`);
    expect(r.kind).toBe("invalid");
    expect(r.output).toBe('{"a":1,}');
    expect(r.error).toMatch(/inside the string .*Line 1, column 8/);
  });

  it("explains input that is neither", () => {
    const r = stringToJson("{a: 1");
    expect(r.kind).toBe("invalid");
    expect(r.error).toMatch(/neither a JSON string nor JSON\. Line 1, column 2/);
  });

  it("returns null for empty input", () => {
    expect(stringToJson("   ")).toBeNull();
  });
});

describe("jsonToString", () => {
  it("produces an escaped, quoted, minified string", () => {
    expect(jsonToString('{\n  "a": "x",\n  "b": [1, 2]\n}').text).toBe(String.raw`"{\"a\":\"x\",\"b\":[1,2]}"`);
  });

  it("escapes backslashes and newlines in values correctly", () => {
    const out = jsonToString(String.raw`{"path":"C:\\new","t":"a\nb"}`).text;
    expect(out).toBe(String.raw`"{\"path\":\"C:\\\\new\",\"t\":\"a\\nb\"}"`);
    expect(JSON.parse(JSON.parse(out))).toEqual({ path: "C:\\new", t: "a\nb" });
  });

  it("can keep formatting, drop quotes and use ASCII only", () => {
    expect(jsonToString('{"a":1}', { minify: false }).text).toBe(String.raw`"{\n  \"a\": 1\n}"`);
    expect(jsonToString('{"a":1}', { quotes: false }).text).toBe(String.raw`{\"a\":1}`);
    expect(jsonToString('{"c":"café"}', { asciiOnly: true }).text).toBe(String.raw`"{\"c\":\"caf\u00e9\"}"`);
  });

  it("keeps numbers exactly", () => {
    expect(jsonToString(BIG).text).toBe(String.raw`"{\"id\":12345678901234567890,\"price\":1.10}"`);
  });

  it("round-trips through stringToJson", () => {
    const back = stringToJson(jsonToString(BIG).text);
    expect(back.output).toBe('{\n  "id": 12345678901234567890,\n  "price": 1.10\n}');
  });

  it("explains invalid JSON with its position", () => {
    expect(() => jsonToString('{"a":1,}')).toThrow(/Line 1, column 8/);
  });
});

