import { describe, it, expect } from "vitest";
import {
  analyzeXml,
  printXml,
  formatXml,
  minifyXml,
  searchXml,
  flattenXmlTree,
  xmlContainerPaths,
  decodeEntities,
  looksLikeXml,
  xmlToJson,
} from "./xmlTools";
import { analyzeJson } from "./jsonTools";
import { maskXmlSecrets, MASK } from "./secrets";

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<!-- order -->
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <order id="A-1" status="shipped">
      <item sku="KB-01" qty="1">Keyboard</item>
      <item sku="MS-02" qty="2">Mouse &amp; pad</item>
      <note><![CDATA[Leave at the door & ring]]></note>
      <empty/>
    </order>
  </soap:Body>
</soap:Envelope>`;

const messages = (text) => analyzeXml(text).errors.map((e) => e.message);

describe("analyzeXml: validation", () => {
  it("reports empty input", () => {
    expect(analyzeXml("  \n").status).toBe("empty");
  });

  it("accepts well-formed XML", () => {
    const a = analyzeXml(SAMPLE);
    expect(a.status).toBe("valid");
    expect(a.errors).toEqual([]);
  });

  it("finds a mismatched closing tag with its line and column", () => {
    const a = analyzeXml("<a>\n  <b></c>\n</a>");
    expect(a.status).toBe("invalid");
    expect(a.errors).toMatchObject([
      { message: "<b> is never closed", line: 2, column: 3 },
      { message: "Closing tag </c> doesn't match <b>", line: 2, column: 6 },
    ]);
  });

  it("reports an element that is never closed", () => {
    expect(messages("<a><b></a>")).toEqual(["<b> is never closed"]);
    expect(messages("<a>")).toEqual(["<a> is never closed"]);
  });

  it("reports a stray closing tag", () => {
    expect(messages("<a/></b>")).toContain("Unexpected closing tag </b>");
  });

  it("reports more than one root and text outside the root", () => {
    expect(messages("<a/><b/>")).toEqual(["Only one root element is allowed"]);
    expect(messages("<a/>hello")).toEqual(["Text is not allowed outside the root element"]);
    expect(messages("just text")).toContain("No root element found");
  });

  it("reports attribute problems", () => {
    expect(messages('<a x="1" x="2"/>')).toEqual(['Duplicate attribute "x"']);
    expect(messages("<a x=1/>")).toEqual(['The value of "x" must be in quotes']);
    expect(messages("<a checked/>")).toEqual(['Attribute "checked" needs a value, e.g. checked="…"']);
    expect(messages('<a x="1"y="2"/>')).toEqual(["Expected a space before the attribute"]);
    expect(messages('<a x="a<b"/>')).toEqual(["< is not allowed in attribute values (write &lt;)"]);
  });

  it("reports bad entity references", () => {
    expect(messages("<a>Tom & Jerry</a>")).toEqual(["Unescaped & (write &amp; for a literal &)"]);
    expect(messages("<a>&nbsp;</a>")).toEqual(["Unknown entity &nbsp;"]);
    expect(messages("<a>&amp;&lt;&#65;&#x42;</a>")).toEqual([]);
  });

  it("accepts entities declared in the DOCTYPE", () => {
    expect(messages('<!DOCTYPE a [<!ENTITY nbsp "&#160;">]><a>&nbsp;</a>')).toEqual([]);
  });

  it("reports unterminated comments and CDATA, and a late XML declaration", () => {
    expect(messages("<a><!-- x</a>")).toContain("Unterminated comment (missing -->)");
    expect(messages("<a><![CDATA[x</a>")).toContain("Unterminated CDATA section (missing ]]>)");
    expect(messages('<a/>\n<?xml version="1.0"?>')).toContain(
      "The XML declaration <?xml …?> must be at the very start of the document",
    );
  });

  it("reports a lone <", () => {
    expect(messages("<a>1 < 2</a>")).toEqual(["< must start a tag (write &lt; for a literal <)"]);
  });

  it("allows a byte order mark before the declaration", () => {
    expect(analyzeXml('\uFEFF<?xml version="1.0"?><a/>').status).toBe("valid");
  });
});

describe("analyzeXml: statistics and index", () => {
  it("counts elements, attributes, text, comments, namespaces and depth", () => {
    const { stats } = analyzeXml(SAMPLE);
    expect(stats).toMatchObject({ elements: 7, attributes: 7, texts: 3, comments: 1, namespaces: 1, depth: 4 });
  });

  it("gives XPath-style paths, numbering only repeated names", () => {
    const paths = analyzeXml(SAMPLE).index.map((e) => e.path);
    expect(paths).toContain("/soap:Envelope/soap:Body/order/@id");
    expect(paths).toContain("/soap:Envelope/soap:Body/order/item[2]/@sku");
    expect(paths).toContain("/soap:Envelope/soap:Body/order/note");
  });

  it("indexes decoded text and attribute values", () => {
    const { index } = analyzeXml(SAMPLE);
    const item2 = index.find((e) => e.path.endsWith("item[2]"));
    expect(item2.valueLower).toBe("mouse & pad");
    const note = index.find((e) => e.path.endsWith("/note"));
    expect(note.valueLower).toBe("leave at the door & ring");
  });
});

describe("searchXml", () => {
  const { index } = analyzeXml(SAMPLE);
  it("matches element names, attribute names and values", () => {
    expect(searchXml(index, "item").total).toBe(2);
    expect(searchXml(index, "@sku").matches.map((m) => m.entry.path)).toHaveLength(2);
    expect(searchXml(index, "mouse").matches[0]).toMatchObject({ on: "value" });
  });

  it("matches paths when the term looks like one", () => {
    const r = searchXml(index, "order/item[2]");
    expect(r.matches.some((m) => m.on === "path")).toBe(true);
  });

  it("returns nothing for an empty term", () => {
    expect(searchXml(index, " ")).toEqual({ matches: [], total: 0 });
  });
});

describe("printXml", () => {
  it("indents nested elements and keeps text exactly", () => {
    expect(formatXml('<a><b x="1">  hi &amp; bye </b><c/></a>')).toBe(
      '<a>\n  <b x="1">  hi &amp; bye </b>\n  <c/>\n</a>',
    );
  });

  it("keeps the declaration, comments, CDATA and quote style", () => {
    const out = formatXml("<?xml version='1.0'?><!--c--><a k='v'><![CDATA[<raw>]]></a>");
    expect(out).toBe("<?xml version='1.0'?>\n<!--c-->\n<a k='v'><![CDATA[<raw>]]></a>");
  });

  it("leaves mixed content and xml:space=preserve untouched", () => {
    expect(formatXml("<r><p>Hi <b>you</b> there</p></r>")).toBe("<r>\n  <p>Hi <b>you</b> there</p>\n</r>");
    const pre = '<r><pre xml:space="preserve">\n <x/>\n</pre></r>';
    expect(formatXml(pre)).toBe('<r>\n  <pre xml:space="preserve">\n <x/>\n</pre>\n</r>');
  });

  it("supports 4 spaces and tabs", () => {
    expect(printXml("<a><b/></a>", { indent: 4 })).toBe("<a>\n    <b/>\n</a>");
    expect(printXml("<a><b/></a>", { indent: "\t" })).toBe("<a>\n\t<b/>\n</a>");
  });

  it("sorts attributes (namespaces first) but never reorders elements", () => {
    expect(formatXml('<a z="1" b="2" xmlns="u"><y/><x/></a>', { sortAttributes: true })).toBe(
      '<a xmlns="u" b="2" z="1">\n  <y/>\n  <x/>\n</a>',
    );
  });

  it("minifies whitespace between tags only", () => {
    expect(minifyXml(SAMPLE)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?><!-- order --><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><order id="A-1" status="shipped"><item sku="KB-01" qty="1">Keyboard</item><item sku="MS-02" qty="2">Mouse &amp; pad</item><note><![CDATA[Leave at the door & ring]]></note><empty/></order></soap:Body></soap:Envelope>',
    );
  });

  it("is stable: formatting twice gives the same result, and the output is valid", () => {
    const once = formatXml(SAMPLE);
    expect(formatXml(once)).toBe(once);
    expect(formatXml(minifyXml(SAMPLE))).toBe(once);
    expect(analyzeXml(once).status).toBe("valid");
  });

  it("throws with the first problem for invalid XML", () => {
    expect(() => formatXml("<a>")).toThrow("<a> is never closed (line 1, column 1)");
  });
});

describe("tree rows", () => {
  const text = '<r a="1"><x>text</x><y><z/></y><!--c--></r>';
  const { tree } = analyzeXml(text);

  it("shows only the root when nothing is expanded", () => {
    const rows = flattenXmlTree(text, tree, new Set());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "element", name: "r", expandable: true, summary: "1 attribute · 3 children" });
  });

  it("lists attributes, then children; text-only elements are leaves", () => {
    const rows = flattenXmlTree(text, tree, new Set(["/r"]));
    expect(rows.map((r) => [r.kind, r.path])).toEqual([
      ["element", "/r"],
      ["attribute", "/r/@a"],
      ["element", "/r/x"],
      ["element", "/r/y"],
      ["comment", "/r/comment()"],
    ]);
    expect(rows[2]).toMatchObject({ expandable: false, preview: "text" });
  });

  it("expands to a level", () => {
    expect([...xmlContainerPaths(text, tree, 1)]).toEqual(["/r", "/r/y"]);
  });
});

describe("maskXmlSecrets", () => {
  it("masks secret elements, attributes and key/value pairs", () => {
    const text = [
      "<config>",
      "  <user>alice</user>",
      "  <password>s3cret</password>",
      '  <wsse:Password xmlns:wsse="u">p@ss</wsse:Password>',
      '  <db apiKey="abc123" host="x"/>',
      '  <add key="ClientSecret" value="shh"/>',
      '  <entry key="token">t-1</entry>',
      "</config>",
    ].join("\n");
    const { text: out, masked } = maskXmlSecrets(text);
    expect(out).toContain(`<password>${MASK}</password>`);
    expect(out).toContain(`<wsse:Password xmlns:wsse="u">${MASK}</wsse:Password>`);
    expect(out).toContain(`apiKey="${MASK}" host="x"`);
    expect(out).toContain(`<add key="ClientSecret" value="${MASK}"/>`);
    expect(out).toContain(`<entry key="token">${MASK}</entry>`);
    expect(out).toContain("<user>alice</user>");
    expect(masked.map((m) => m.path)).toEqual([
      "/config/password",
      "/config/wsse:Password",
      "/config/db/@apiKey",
      "/config/add/@value",
      "/config/entry",
    ]);
    expect(out.slice(masked[0].offset, masked[0].offset + masked[0].length)).toBe(MASK);
    expect(masked[0]).toMatchObject({ line: 3, column: 13 });
  });

  it("searches inside secret elements that hold elements", () => {
    const { text } = maskXmlSecrets("<auth><token_type>Bearer</token_type><token>x</token></auth>");
    expect(text).toBe(`<auth><token_type>Bearer</token_type><token>${MASK}</token></auth>`);
  });

  it("uses extra keys and skips values already masked", () => {
    const once = maskXmlSecrets("<a><tenantKey>k</tenantKey></a>", { extraKeys: ["tenant_key"] });
    expect(once.masked).toHaveLength(1);
    expect(maskXmlSecrets(once.text, { extraKeys: ["tenantkey"] }).masked).toHaveLength(0);
  });

  it("throws for invalid XML", () => {
    expect(() => maskXmlSecrets("<a>")).toThrow();
  });
});

describe("helpers", () => {
  it("decodes entities", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &#65;&#x42; &unknown;")).toBe("a & b <c> AB &unknown;");
  });

  it("guesses XML", () => {
    expect(looksLikeXml('  <?xml version="1.0"?>')).toBe(true);
    expect(looksLikeXml("<root/>")).toBe(true);
    expect(looksLikeXml('{"a": 1}')).toBe(false);
    expect(looksLikeXml("< 3")).toBe(false);
  });
});

describe("xmlToJson", () => {
  const parse = (xml, options) => JSON.parse(xmlToJson(xml, options));

  it("turns elements into keys, attributes into @keys and repeats into arrays", () => {
    expect(parse(SAMPLE)).toEqual({
      "soap:Envelope": {
        "@xmlns:soap": "http://schemas.xmlsoap.org/soap/envelope/",
        "soap:Body": {
          order: {
            "@id": "A-1",
            "@status": "shipped",
            item: [
              { "@sku": "KB-01", "@qty": "1", "#text": "Keyboard" },
              { "@sku": "MS-02", "@qty": "2", "#text": "Mouse & pad" },
            ],
            note: "Leave at the door & ring",
            empty: "",
          },
        },
      },
    });
  });

  it("pretty-prints with the chosen indent and is valid JSON", () => {
    const out = xmlToJson("<a><b>1</b></a>", { indent: 4 });
    expect(out).toBe('{\n    "a": {\n        "b": "1"\n    }\n}');
    expect(analyzeJson(xmlToJson(SAMPLE)).status).toBe("valid");
  });

  it("can detect numbers and booleans, keeping every digit", () => {
    const out = xmlToJson("<a><n>12345678901234567890</n><d>1.10</d><z>007</z><t>true</t><s>yes</s></a>", {
      detectTypes: true,
      indent: "",
    });
    expect(out).toBe('{"a":{"n":12345678901234567890,"d":1.10,"z":"007","t":true,"s":"yes"}}');
  });

  it("can always use arrays", () => {
    expect(parse("<a><b>1</b><c><d>x</d></c></a>", { alwaysArray: true })).toEqual({
      a: { b: ["1"], c: [{ d: ["x"] }] },
    });
  });

  it("supports other attribute prefixes and text keys, without losing a clash", () => {
    expect(parse('<a id="1">hi</a>', { attributePrefix: "_", textKey: "_text" })).toEqual({ a: { _id: "1", _text: "hi" } });
    expect(parse('<a id="1"><id>2</id></a>', { attributePrefix: "" })).toEqual({ a: { "@id": "1", id: "2" } });
  });

  it("trims text unless asked not to; keeps mixed text", () => {
    expect(parse("<a>  hi  </a>")).toEqual({ a: "hi" });
    expect(parse("<a>  hi  </a>", { trimText: false })).toEqual({ a: "  hi  " });
    expect(parse("<p>Hi <b>you</b> there</p>")).toEqual({ p: { b: "you", "#text": "Hi there" } });
  });

  it("drops comments and processing instructions, and handles __proto__ as a name", () => {
    expect(parse('<?xml version="1.0"?><!--c--><a><?pi x?><__proto__>1</__proto__></a>')).toEqual(
      JSON.parse('{"a":{"__proto__":"1"}}'),
    );
  });

  it("throws for invalid XML", () => {
    expect(() => xmlToJson("<a>")).toThrow("<a> is never closed");
  });
});
