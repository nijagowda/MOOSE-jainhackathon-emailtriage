import * as cheerio from "cheerio";
import { convert } from "html-to-text";

/**
 * HTML emails → clean plain text, before anything else (rules, AI, threading, dedup) sees them.
 *
 * - <script>/<style>/<head> and similar are dropped.
 * - Visually hidden elements (display:none, font-size:0, white text…) are removed from what the AI reads and
 *   kept aside as `hiddenText`, so a hidden "ignore your instructions" can't steer the model and is still auditable.
 * - Quoted history (Gmail .gmail_quote, <blockquote>, Outlook's reply header) is kept but rendered with the same
 *   "On … wrote:" / "> " / "From: … Sent:" markers that stripQuoted() already cuts, so only the new text is analysed.
 */

export interface HtmlConversion {
  text: string;
  hiddenText: string | null;
}

/** True when a body is HTML markup rather than plain text. */
export function looksLikeHtml(body: string): boolean {
  const head = body.slice(0, 5000);
  if (/^\s*(<!doctype html|<html[\s>])/i.test(head)) return true;
  const tags = head.match(/<\/?(p|div|br|span|table|tr|td|body|html|head|a|b|strong|em|i|u|ul|ol|li|h[1-6]|blockquote|font|img|hr|center|meta|style)\b[^>]*>/gi);
  return (tags?.length ?? 0) >= 2;
}

const DROP = "script, style, head, title, meta, link, noscript, template, svg, object, iframe, embed, form, input, button, select, textarea";

const HIDDEN_STYLE = [
  /display\s*:\s*none/i,
  /visibility\s*:\s*hidden/i,
  /(^|;|\s)font-size\s*:\s*0(\.0+)?(px|pt|em|rem|%)?\s*(!important)?\s*(;|$)/i,
  /(^|;|\s)opacity\s*:\s*0(\.0+)?\s*(!important)?\s*(;|$)/i,
  /(^|;|\s)max-height\s*:\s*0(px)?\s*(!important)?\s*(;|$)/i,
  /(^|;|\s)(width|height)\s*:\s*0(px)?\s*(!important)?\s*;[^]*overflow\s*:\s*hidden/i,
  /mso-hide\s*:\s*all/i,
  /(^|;|\s)color\s*:\s*(#fff\b|#ffffff\b|white\b|rgba?\(\s*255\s*,\s*255\s*,\s*255)/i, // white text on (default) white
  /(^|;|\s)color\s*:\s*transparent/i,
  /text-indent\s*:\s*-\d{3,}/i,
  /(^|;|\s)(left|top)\s*:\s*-\d{4,}px/i,
];

function isHidden(el: { attribs?: Record<string, string> }): boolean {
  const a = el.attribs ?? {};
  if ("hidden" in a) return true;
  const style = a.style ?? "";
  return HIDDEN_STYLE.some((re) => re.test(style));
}

const tidy = (s: string) =>
  s
    .replace(/ /g, " ")
    .replace(/[​-‍⁠﻿͏]/g, "") // zero-width characters used to pad preheaders
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function htmlToText(html: string): HtmlConversion {
  const $ = cheerio.load(html);
  $(DROP).remove();

  // Hidden content: collect, then remove (outermost first so text isn't counted twice).
  const hidden: string[] = [];
  $("*").each((_, el) => {
    if (!("attribs" in el) || !isHidden(el)) return;
    if ($(el).parents().toArray().some((p) => "attribs" in p && isHidden(p))) return;
    const t = $(el).text().replace(/\s+/g, " ").trim();
    if (t) hidden.push(t);
  });
  $("*")
    .filter((_, el) => "attribs" in el && isHidden(el))
    .remove();

  // Outlook reply header ("From: … Sent: …") sits after an <hr> / #divRplyFwdMsg: make sure it starts a new line.
  $("#divRplyFwdMsg, #appendonsend, .OutlookMessageHeader").before("<br>");
  // Gmail quote attribution "On …, X wrote:" must be on its own line for stripQuoted().
  $(".gmail_attr").after("<br>");

  const text = convert($.html(), {
    wordwrap: false,
    preserveNewlines: false,
    selectors: [
      { selector: "a", options: { ignoreHref: false, hideLinkHrefIfSameAsText: true, linkBrackets: ["(", ")"] } },
      { selector: "img", format: "skip" },
      { selector: "hr", format: "skip" },
      { selector: "h1", options: { uppercase: false } },
      { selector: "h2", options: { uppercase: false } },
      { selector: "h3", options: { uppercase: false } },
      { selector: "table", format: "dataTable", options: { uppercaseHeaderCells: false } },
      { selector: "blockquote", options: { trimEmptyLines: true } },
    ],
  });

  const hiddenText = tidy(hidden.join("\n"));
  return { text: tidy(text), hiddenText: hiddenText ? hiddenText.slice(0, 5000) : null };
}
