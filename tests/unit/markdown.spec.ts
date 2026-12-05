import { describe, expect, it } from "vitest";
import { createMarkdown, linkify } from "../../src/lib/markdown";

describe("markdown helpers", () => {
  it("linkifies bare urls and escapes html", () => {
    const html = linkify('<script>alert("x")</script> https://example.com/a?b=1');
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://example.com/a?b=1"');
    expect(html).toContain('target="_blank"');
  });

  it("renders markdown with external link targets", () => {
    const html = createMarkdown().render("[Vertea](https://github.com/elemental898/vertea)");
    expect(html).toContain('target="_blank"');
    expect(html).toContain("https://github.com/elemental898/vertea");
  });
});
