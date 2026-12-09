import { describe, it, expect } from "vitest";
import {
  jsonToCsv,
  jsonTextToCsv,
  parseCsv,
  withBom,
  selectColumns,
  WHOLE_OBJECT,
  __testing,
} from "./jsonToCsv";

const { protectFormula } = __testing;

describe("jsonToCsv: basic conversion", () => {
  it("flattens nested objects and joins primitive arrays", () => {
    const r = jsonToCsv([
      { id: 1, address: { city: "Seattle" }, tags: ["admin", "beta"] },
      { id: 2, address: { city: "Austin" }, tags: [] },
    ]);
    expect(r.headers).toEqual(["id", "address.city", "tags"]);
    expect(r.rows).toEqual([
      ["1", "Seattle", "admin; beta"],
      ["2", "Austin", ""],
    ]);
    expect(r.csv).toBe('"id","address.city","tags"\n"1","Seattle","admin; beta"\n"2","Austin",""');
    expect(r.source).toBe("top-level array");
  });

  it("quotes delimiters and doubles quotes (RFC 4180)", () => {
    const r = jsonToCsv([{ name: 'Carol, "Jr."' }]);
    expect(r.csv).toBe('"name"\n"Carol, ""Jr."""');
  });

  it("serialises arrays that contain objects as JSON", () => {
    const r = jsonToCsv([{ items: [{ a: 1 }] }]);
    expect(r.rows[0][0]).toBe('[{"a":1}]');
  });

  it("uses custom separators", () => {
    const r = jsonToCsv([{ a: { b: 1 }, t: ["x", "y"] }], {
      flattenSeparator: "_",
      arraySeparator: "|",
    });
    expect(r.headers).toEqual(["a_b", "t"]);
    expect(r.rows[0]).toEqual(["1", "x|y"]);
  });
});

describe("jsonToCsv: header collisions (issue 1)", () => {
  it("keeps both values when a literal key and a nested key flatten to the same name", () => {
    const r = jsonToCsv([{ "a.b": 1, a: { b: 2 } }]);
    expect(r.headers).toEqual(["a.b", "a.b (2)"]);
    expect(r.rows[0]).toEqual(["1", "2"]);
    expect(r.renamedHeaders).toEqual([{ from: "a.b", to: "a.b (2)" }]);
  });

  it("names columns consistently across rows", () => {
    const r = jsonToCsv([{ a: { b: 2 } }, { "a.b": 1 }]);
    expect(r.headers).toEqual(["a.b", "a.b (2)"]);
    expect(r.rows).toEqual([
      ["2", ""],
      ["", "1"],
    ]);
  });
});

describe("jsonToCsv: formula protection (issue 2)", () => {
  it("prefixes formula-like cells by default", () => {
    const r = jsonToCsv([{ f: "=SUM(A1)", p: "+cmd", at: "@x", m: "-x" }]);
    expect(r.rows[0]).toEqual(["'=SUM(A1)", "'+cmd", "'@x", "'-x"]);
  });

  it("leaves plain numbers alone", () => {
    const r = jsonToCsv([{ a: -2, b: "+1.5", c: "-1e3" }]);
    expect(r.rows[0]).toEqual(["-2", "+1.5", "-1e3"]);
  });

  it("can be turned off", () => {
    const r = jsonToCsv([{ f: "=1+1" }], { protectFormulas: false });
    expect(r.rows[0]).toEqual(["=1+1"]);
  });

  it("protectFormula ignores safe text", () => {
    expect(protectFormula("hello")).toBe("hello");
  });
});

describe("jsonToCsv: skipped items (issue 3)", () => {
  it("counts non-object items it drops", () => {
    const r = jsonToCsv([1, { a: 1 }, "x", [2]]);
    expect(r.rowCount).toBe(1);
    expect(r.skipped).toBe(3);
  });

  it("reports when nothing is an object", () => {
    const r = jsonToCsv([1, 2]);
    expect(r.csv).toBe("");
    expect(r.source).toBe("no object rows found");
    expect(r.skipped).toBe(2);
  });
});

describe("jsonToCsv: choosing the rows array (issue 4)", () => {
  const doc = { users: [{ n: "u" }], admins: [{ n: "a1" }, { n: "a2" }], total: 3 };

  it("lists array properties and defaults to the first", () => {
    const r = jsonToCsv(doc);
    expect(r.arrayProperties).toEqual(["users", "admins"]);
    expect(r.source).toBe('property "users"');
    expect(r.rows).toEqual([["u"]]);
  });

  it("uses the chosen array", () => {
    const r = jsonToCsv(doc, { rowsKey: "admins" });
    expect(r.rowCount).toBe(2);
    expect(r.source).toBe('property "admins"');
  });

  it("can wrap the whole object as one row", () => {
    const r = jsonToCsv(doc, { rowsKey: WHOLE_OBJECT });
    expect(r.rowCount).toBe(1);
    expect(r.headers).toEqual(["users", "admins", "total"]);
  });

  it("falls back to the first array when the chosen key is missing", () => {
    expect(jsonToCsv(doc, { rowsKey: "nope" }).source).toBe('property "users"');
  });

  it("wraps an object without arrays", () => {
    expect(jsonToCsv({ a: 1 }).source).toBe("single object (wrapped)");
  });
});

describe("jsonToCsv: empty nested objects (issue 5)", () => {
  it("keeps a column for an empty object", () => {
    const r = jsonToCsv([{ a: {}, b: 1 }]);
    expect(r.headers).toEqual(["a", "b"]);
    expect(r.rows[0]).toEqual(["", "1"]);
  });
});

describe("BOM handling (issue 6)", () => {
  it("withBom adds the mark once", () => {
    expect(withBom("x")).toBe("﻿x");
    expect(withBom(withBom("x"))).toBe("﻿x");
  });

  it("parseCsv ignores a leading BOM", () => {
    expect(parseCsv(withBom('"id"\n"1"')).headers).toEqual(["id"]);
  });
});

describe("round trip", () => {
  it("parseCsv reads back what jsonToCsv writes, for every delimiter", () => {
    for (const delimiter of [",", ";", "\t", "|"]) {
      const r = jsonTextToCsv('[{"a":"x\\ny","b":"q\\"z","c":"1,2;3|4\\t5"}]', { delimiter });
      const back = parseCsv(r.csv, { delimiter });
      expect(back.headers).toEqual(r.headers);
      expect(back.rows).toEqual(r.rows);
    }
  });

  it("jsonTextToCsv throws on invalid JSON", () => {
    expect(() => jsonTextToCsv("{nope")).toThrow();
  });
});

describe("selectColumns", () => {
  const result = jsonToCsv([
    { id: 1, name: "A", city: "X" },
    { id: 2, name: "B", city: "Y" },
  ]);

  it("keeps only the chosen columns, in their original order", () => {
    const out = selectColumns(result.headers, result.rows, new Set(["city", "id"]));
    expect(out.headers).toEqual(["id", "city"]);
    expect(out.csv).toBe('"id","city"\n"1","X"\n"2","Y"');
  });

  it("accepts a predicate and the delimiter option", () => {
    const out = selectColumns(result.headers, result.rows, (h) => h !== "name", { delimiter: ";" });
    expect(out.csv.split("\n")[0]).toBe('"id";"city"');
  });

  it("returns empty CSV when no column is kept", () => {
    expect(selectColumns(result.headers, result.rows, new Set()).csv).toBe("");
  });
});
