import MarkdownIt from "markdown-it";

/** Configure markdown-it so external links open in a new window. */
export function createMarkdown(): MarkdownIt {
  const md = new MarkdownIt({ linkify: true });
  const defaultRender = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    const targetIndex = tokens[idx].attrIndex("target");
    if (targetIndex < 0) tokens[idx].attrPush(["target", "_blank"]);
    else tokens[idx].attrs![targetIndex][1] = "_blank";
    return defaultRender(tokens, idx, options, env, self);
  };
  return md;
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Escape user text and turn bare URLs into safe external links. */
export function linkify(text: string): string {
  const escaped = escapeHtml(text);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    const clean = url.replace(/[),.;]+$/, "");
    const suffix = url.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${suffix}`;
  });
}
