import DOMPurify from "dompurify";
import TurndownService from "turndown";
import { marked } from "marked";

// Configure Turndown for clean Markdown generation
const turndownService = new TurndownService({
  headingStyle: "atx",
  hr: "---",
  bulletListMarker: "-",
  codeBlockStyle: "fenced",
  emDelimiter: "*",
  strongDelimiter: "**",
});

// Remove script and style tags completely
turndownService.remove(["script", "style", "noscript", "iframe"]);

export function htmlToMarkdown(html: string): string {
  if (!html || !html.trim()) return "";
  try {
    return turndownService.turndown(html);
  } catch (error) {
    console.error("HTML to Markdown conversion error:", error);
    return html;
  }
}

export function markdownToHtml(markdown: string): string {
  if (!markdown || !markdown.trim()) return "";
  try {
    return marked.parse(markdown, { async: false }) as string;
  } catch (error) {
    console.error("Markdown to HTML conversion error:", error);
    return markdown;
  }
}

export function textToHtml(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<p>${escaped.replace(/\n\n/g, "</p><p>").replace(/\n/g, "<br/>")}</p>`;
}

/** Pasted content is untrusted: keep its formatting, but drop scripts, event handlers and page-wide styles. */
export function toSafePreviewHtml(html: string): string {
  return DOMPurify.sanitize(html, { FORBID_TAGS: ["style"] });
}
