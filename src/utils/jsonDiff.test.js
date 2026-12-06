import { describe, it, expect } from "vitest";
import { diffJson, normalizeNumber, summarize, toJsonPatch } from "./jsonDiff";

const kinds = (d) => d.changes.map((c) => `${c.kind} ${c.path}`);

/** Minimal RFC 6902 applier (add/remove/replace) to check generated patches. */
function applyPatch(doc, patch) {
  const root = { v: structuredClone(doc) };
  for (const { op, path, value } of patch) {
    const segs = ["v", ...path.split("/").slice(1).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))];
    const last = segs.pop();
    const parent = segs.reduce((o, s) => o[Array.isArray(o) ? Number(s) : s], root);
    if (Array.isArray(parent)) {
      const i = last === "-" ? parent.length : Number(last);
      if (op === "add") parent.splice(i, 0, value);
      else if (op === "remove") parent.splice(i, 1);
      else parent[i] = value;
    } else if (op === "remove") delete parent[last];
    else parent[last] = value;
  }
  return root.v;
}

describe("normalizeNumber", () => {
  it.each([
    ["1", "1.0"],
    ["10e-1", "0.1e1"],
    ["-0.50", "-5e-1"],
    ["0", "0.000"],
  ])("%s equals %s", (a, b) => expect(normalizeNumber(a)).toBe(normalizeNumber(b)));

  it("keeps big integers exact", () => {
    expect(normalizeNumber("12345678901234567890")).not.toBe(normalizeNumber("12345678901234567000"));
  });
});

describe("diffJson", () => {
  it("ignores formatting and key order", () => {
    const d = diffJson('{"a":1,"b":[1,2]}', '{\n  "b": [ 1, 2 ],\n  "a": 1.0\n}');
    expect(d.ok).toBe(true);
    expect(d.changes).toEqual([]);
    expect(summarize(d.counts)).toBe("No differences");
  });

  it("reports added, removed and changed values by path", () => {
    const d = diffJson('{"user":{"name":"A","age":1},"x":1}', '{"user":{"name":"B","email":"e"},"x":1}');
    expect(kinds(d)).toEqual(["changed user.name", "removed user.age", "added user.email"]);
    expect(d.changes[0].left.preview).toBe('"A"');
    expect(d.changes[0].right.preview).toBe('"B"');
    expect(summarize(d.counts)).toBe("+1 added · −1 removed · ~1 changed");
  });

  it("flags type changes", () => {
    const d = diffJson('{"n":"1"}', '{"n":1}');
    expect(d.changes[0]).toMatchObject({ kind: "changed", typeChanged: true, path: "n" });
  });

  it("tells big numbers apart", () => {
    expect(diffJson("[12345678901234567890]", "[12345678901234567000]").changes).toHaveLength(1);
  });

  it("points at source positions, key included", () => {
    const right = '{\n  "a": 2\n}';
    const c = diffJson('{"a":1}', right).changes[0];
    expect(right.substr(c.right.offset, c.right.length)).toBe('"a": 2');
    expect(right.substr(c.right.valueOffset, c.right.valueLength)).toBe("2");
  });

  it("aligns arrays so an insert doesn't shift everything", () => {
    const d = diffJson("[1,2,3,4]", "[0,1,2,3,4]");
    expect(kinds(d)).toEqual(["added [0]"]);
  });

  it("compares by position when asked", () => {
    expect(diffJson("[1,2]", "[0,1,2]", { arrays: "position" }).changes).toHaveLength(3);
  });

  it("pairs array items by key and reports moves", () => {
    const l = '[{"id":1,"v":"a"},{"id":2,"v":"b"},{"id":3,"v":"c"}]';
    const r = '[{"id":2,"v":"b"},{"id":1,"v":"A"},{"id":4,"v":"d"}]';
    const d = diffJson(l, r, { arrays: "key", arrayKey: "id" });
    expect(kinds(d).sort()).toEqual(["added [2]", "changed [1].v", "moved [1]", "removed [2]"].sort());
    const moved = d.changes.find((c) => c.kind === "moved");
    expect([moved.from, moved.to]).toEqual([0, 1]);
  });

  it("falls back from key matching with a note", () => {
    const d = diffJson('[{"x":1}]', '[{"x":2}]', { arrays: "key", arrayKey: "id" });
    expect(kinds(d)).toEqual(["changed [0].x"]);
    expect(d.notes[0]).toMatch(/unique "id"/);
  });

  it("doesn't warn about key matching for lists of plain values", () => {
    expect(diffJson('{"t":["a"]}', '{"t":["b","a"]}', { arrays: "key" }).notes).toEqual([]);
  });

  it("is not ok when a side is invalid", () => {
    const d = diffJson("{", "{}");
    expect(d.ok).toBe(false);
    expect(d.left.status).toBe("invalid");
  });

  it("reports root replacement", () => {
    expect(kinds(diffJson("1", '"1"'))).toEqual(["changed (root)"]);
  });
});

describe("toJsonPatch", () => {
  const cases = [
    ['{"a":1,"b":2}', '{"a":1,"c":[1,2]}'],
    ["[1,2,3,4,5]", "[0,2,3,9,5,6]"],
    ['{"list":[{"id":1},{"id":2}],"x":{"y":"z"}}', '{"list":[{"id":2}],"x":{"y":"w","a/b":1}}'],
    ['{"k":"v"}', "[1]"],
    ["[1,2,3]", "[]"],
    ["[]", "[1,2,3]"],
  ];
  it.each(cases)("patch(%s) → %s applies cleanly", (l, r) => {
    const patch = JSON.parse(toJsonPatch(l, r));
    expect(applyPatch(JSON.parse(l), patch)).toEqual(JSON.parse(r));
  });

  it("is empty for equal documents", () => {
    expect(JSON.parse(toJsonPatch('{"a":[1]}', '{ "a" : [ 1 ] }'))).toEqual([]);
  });

  it("escapes pointer segments and keeps big numbers", () => {
    const patch = toJsonPatch("{}", '{"a/b~c":12345678901234567890}');
    expect(patch).toContain('"/a~1b~0c"');
    expect(patch).toContain("12345678901234567890");
  });

  it("refuses invalid input", () => {
    expect(() => toJsonPatch("{", "{}")).toThrow(/valid JSON/);
  });
});
