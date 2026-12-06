import { describe, it, expect } from "vitest";
import {
  analyzeJson,
  formatJson,
  minifyJson,
  printJson,
  formatPath,
  searchIndex,
  repairJson,
  flattenTree,
  containerPaths,
  lineStarts,
  positionAt,
} from "./jsonTools";

describe("lossless formatting (issue 1)", () => {
  it("keeps big numbers, decimals and exponents exactly", () => {
    const src = '{"id":12345678901234567890,"price":1.10,"e":1e2,"neg":-0.0}';
    expect(formatJson(src)).toBe(
      '{\n  "id": 12345678901234567890,\n  "price": 1.10,\n  "e": 1e2,\n  "neg": -0.0\n}',
    );
    expect(minifyJson(formatJson(src))).toBe(src);
  });

  it("keeps key order, including number-like keys", () => {
    expect(minifyJson('{ "b": 1, "2": 0, "1": 0 }')).toBe('{"b":1,"2":0,"1":0}');
  });

  it("keeps duplicate keys", () => {
    expect(minifyJson('{"a": 1, "a": 2}')).toBe('{"a":1,"a":2}');
  });

  it("keeps string escapes as written", () => {
    expect(minifyJson('{ "s": "\\u00e9\\n\\"" }')).toBe('{"s":"\\u00e9\\n\\""}');
  });

  it("handles empty containers and scalars at the root", () => {
    expect(formatJson('{"a":{},"b":[]}')).toBe('{\n  "a": {},\n  "b": []\n}');
    expect(formatJson(" 42 ")).toBe("42");
  });

  it("supports 4 spaces, tabs and key sorting", () => {
    expect(printJson('{"b":1,"a":[1]}', { indent: 4 })).toBe('{\n    "b": 1,\n    "a": [\n        1\n    ]\n}');
    expect(printJson('{"a":1}', { indent: "\t" })).toBe('{\n\t"a": 1\n}');
    expect(printJson('{"b":1,"a":{"d":1,"c":2}}', { indent: "", sortKeys: true })).toBe(
      '{"a":{"c":2,"d":1},"b":1}',
    );
  });

  it("refuses invalid input with a located message", () => {
    expect(() => formatJson('{\n  "a": 1,\n}')).toThrow(/line 3, column 1/);
  });
});

describe("analyzeJson: validation (issue 2)", () => {
  it("empty", () => {
    expect(analyzeJson("  \n").status).toBe("empty");
  });

  it("reports each error with line and column", () => {
    const a = analyzeJson('{\n  "a": 1\n  "b": }');
    expect(a.status).toBe("invalid");
    expect(a.errors[0]).toMatchObject({ message: "Expected a comma", line: 3, column: 3 });
    expect(a.errors.some((e) => e.message === "Expected a value")).toBe(true);
  });

  it.each([
    ["trailing comma", '{"a":1,}'],
    ["comment", '{"a":1 // x\n}'],
    ["single quotes", "{'a':1}"],
    ["NaN", '{"a":NaN}'],
    ["two values", "{} {}"],
    ["control character in string", '"a\tb"'],
  ])("rejects %s", (_, src) => {
    expect(analyzeJson(src).status).toBe("invalid");
  });

  it("finds duplicate keys with their path", () => {
    const a = analyzeJson('{"user":{"id":1,"id":2}}');
    expect(a.status).toBe("valid");
    expect(a.duplicates).toEqual([
      expect.objectContaining({ key: "id", path: "user.id", line: 1, column: 17 }),
    ]);
  });
});

describe("analyzeJson: stats (issue 6)", () => {
  it("counts containers, keys, values and depth", () => {
    const a = analyzeJson('{"users":[{"id":1,"tags":["a"]},{"id":2}]}');
    expect(a.stats).toMatchObject({ objects: 3, arrays: 2, keys: 4, values: 3, depth: 4, lines: 1 });
  });

  it("counts UTF-8 bytes, not characters", () => {
    expect(analyzeJson('"é"').stats.bytes).toBe(4);
  });

  it("has no stats for invalid JSON", () => {
    expect(analyzeJson("{").stats).toBeNull();
  });
});

describe("paths and search (issues 3, 4)", () => {
  it("formats paths", () => {
    expect(formatPath(["users", 0, "email"])).toBe("users[0].email");
    expect(formatPath([0, "id"])).toBe("[0].id");
    expect(formatPath(["a.b", "first name", "$ok"])).toBe('["a.b"]["first name"].$ok');
    expect(formatPath([])).toBe("");
  });

  const doc = '{"users":[{"id":1,"name":"Alice","tags":["admin","beta"]},{"id":12,"name":"Bob"}]}';
  const { index } = analyzeJson(doc);

  it("indexes array elements, including primitives", () => {
    expect(index.map((e) => e.path)).toContain("users[0].tags[1]");
  });

  it("matches keys and decoded string values", () => {
    const r = searchIndex(index, "alice");
    expect(r.matches.map((m) => [m.entry.path, m.on])).toEqual([["users[0].name", "value"]]);
    expect(searchIndex(index, "NAME").total).toBe(2);
  });

  it("matches number digits but not container text", () => {
    expect(searchIndex(index, "12").matches.map((m) => m.entry.path)).toEqual(["users[1].id"]);
    expect(searchIndex(index, "object").total).toBe(0);
  });

  it("matches paths when the term looks like a path", () => {
    expect(searchIndex(index, "users[1].").matches.map((m) => m.entry.path)).toEqual([
      "users[1].id",
      "users[1].name",
    ]);
  });

  it("finds matches on a minified single line at their exact offset", () => {
    const m = searchIndex(index, "bob").matches[0].entry;
    expect(doc.substr(m.valueOffset, m.valueLength)).toBe('"Bob"');
  });

  it("limits results but reports the total", () => {
    const r = searchIndex(index, "i", 2);
    expect(r.matches).toHaveLength(2);
    expect(r.total).toBeGreaterThan(2);
  });
});

describe("repairJson (issue 5)", () => {
  it("fixes common problems and reports changes in the repaired text", () => {
    const r = repairJson("{a:1, 'b': 'x',}");
    expect(r.text).toBe('{"a":1, "b": "x"}');
    expect(analyzeJson(r.text).status).toBe("valid");
    expect(r.changes.length).toBeGreaterThan(0);
    for (const c of r.changes) expect(c.line).toBe(1);
  });

  it("reports pure removals (trailing comma)", () => {
    const r = repairJson('{"a":1,}');
    expect(r.text).toBe('{"a":1}');
    expect(r.changes).toEqual([expect.objectContaining({ type: "removed", text: ",", offset: 6 })]);
  });

  it("doesn't turn a removal into a later replace", () => {
    const r = repairJson('{"a":1,}\n');
    expect(r.changes.every((c) => c.type !== "replaced" || c.before !== ",")).toBe(true);
  });

  it("throws when it can't repair", () => {
    expect(() => repairJson("")).toThrow();
  });
});

describe("tree helpers (issue 8)", () => {
  const text = '{"a":{"b":[1,2]},"c":true}';
  const { tree } = analyzeJson(text);

  it("shows only expanded branches", () => {
    const rows = flattenTree(text, tree, new Set([""]));
    expect(rows.map((r) => [r.depth, r.key, r.preview])).toEqual([
      [0, undefined, "{2}"],
      [1, "a", "{1}"],
      [1, "c", "true"],
    ]);
  });

  it("expands to a level", () => {
    expect([...containerPaths(tree, 1)]).toEqual(["", "a"]);
    const rows = flattenTree(text, tree, containerPaths(tree));
    expect(rows.map((r) => r.path)).toEqual(["", "a", "a.b", "a.b[0]", "a.b[1]", "c"]);
  });
});

describe("positions", () => {
  it("handles LF and CRLF", () => {
    const s = lineStarts("a\nb\r\nc");
    expect(s).toEqual([0, 2, 5]);
    expect(positionAt(s, 5)).toEqual({ line: 3, column: 1 });
  });
});
