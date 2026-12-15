// Verifies signature insertion in backend/worker/src/index.ts: the signature
// must sit before the "On … wrote:" quote section with exactly one blank line
// separating it from the reply body and from the quote.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "backend/worker/src/index.ts"), "utf8");

const start = source.indexOf("const QUOTE_HTML_MARKERS");
const end = source.indexOf("function postalRecipientEntries");
if (start < 0 || end < 0 || end <= start) throw new Error("Could not locate signature helpers in index.ts");

const block = source.slice(start, end)
  .replace(/value: string/g, "value")
  .replace(/bodyHtml: string/g, "bodyHtml")
  .replace(/quoteIndex: number/g, "quoteIndex")
  .replace(/signatureHtml: string/g, "signatureHtml")
  .replace(/bodyText: string/g, "bodyText")
  .replace(/signatureText: string/g, "signatureText")
  .replace(/\): string \{/g, ") {")
  .replace(/\): number \{/g, ") {")
  .replace(/let tagMatch: RegExpExecArray \| null;/g, "let tagMatch;");

const { insertSignatureHtml, insertSignatureText } = new Function(
  `const SIGNATURE_TEXT_MARKER = 'data-hpsa-signature="true"';\n${block}\nreturn { insertSignatureHtml, insertSignatureText };`
)();

const SIG = "Best,<br>Jane Doe";
const QUOTE_INNER = '<div class="gmail_quote gmail_quote_container hpsa-quote-container"><div dir="ltr" class="gmail_attr hpsa-quote-attribution" data-role="quote-attribution">On Dec 14, 2026, John Doe &lt;<a href="mailto:john@example.com">john@example.com</a>&gt; wrote:<br></div><blockquote class="gmail_quote hpsa-quoted-message" style="margin:4px 0 0 0;padding-left:9px;border-left:1px solid #9aa0a6;color:#a4a49b"><div class="email-html-content email-quoted-content"><div class="email-html-scale"><div>Original message text.</div></div></div></blockquote></div>';

let failures = 0;
function check(name, actual, expected) {
  const ok = actual === expected;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) {
    failures++;
    console.log("  expected: " + expected);
    console.log("  actual:   " + actual);
  }
}
function checkTrue(name, condition) {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}`);
  if (!condition) failures++;
}

// 1. Standard reply: attribution inside the container, div-based body.
check(
  "standard reply: signature before quote, one blank line each side",
  insertSignatureHtml(`<div>Hi John,</div><div><br></div><div>Please see the attached report.</div><br>${QUOTE_INNER}`, SIG),
  `<div>Hi John,</div><div><br></div><div>Please see the attached report.</div><br>${SIG}<br><br>${QUOTE_INNER}`
);

// 2. Reported bug: attribution is a sibling before the quote container.
const siblingQuote = '<div class="gmail_attr">On Dec 14, 2026, John Doe &lt;john@example.com&gt; wrote:<br></div><div class="gmail_quote gmail_quote_container hpsa-quote-container"><blockquote class="gmail_quote">Original.</blockquote></div>';
const siblingResult = insertSignatureHtml(`<div>Hi John,</div><div>Please see attached.</div><br>${siblingQuote}`, SIG);
check(
  "sibling attribution: signature inserted before 'On … wrote:'",
  siblingResult,
  `<div>Hi John,</div><div>Please see attached.</div><br>${SIG}<br><br>${siblingQuote}`
);
checkTrue("sibling attribution: signature precedes attribution text", siblingResult.indexOf("Best,") < siblingResult.indexOf("On Dec"));

// 3. KV signature with leading/trailing breaks and an empty trailing line.
check(
  "messy signature trimmed; block-ending signature uses single break before quote",
  insertSignatureHtml(`<div>Hi John,</div><div>Please see attached.</div><br>${QUOTE_INNER}`, "<br><br><div>Best,</div><div>Jane Doe</div><div><br></div><br>"),
  `<div>Hi John,</div><div>Please see attached.</div><br><div>Best,</div><div>Jane Doe</div><br>${QUOTE_INNER}`
);

// 4. New message without a quote.
check(
  "no quote: one blank line between body and signature",
  insertSignatureHtml("<div>Hi team,</div><div>Here is the update.</div><br><br>", SIG),
  `<div>Hi team,</div><div>Here is the update.</div><br>${SIG}`
);

// 5. Flat br-based body (no div lines).
check(
  "flat br body: two breaks produce one blank line",
  insertSignatureHtml(`Hi John,<br>Please see attached.<br><br><div class="gmail_quote gmail_quote_container hpsa-quote-container"><blockquote class="gmail_quote">Original.</blockquote></div>`, SIG),
  `Hi John,<br>Please see attached.<br><br>${SIG}<br><br><div class="gmail_quote gmail_quote_container hpsa-quote-container"><blockquote class="gmail_quote">Original.</blockquote></div>`
);

// 6. Collapsed details wrapper still present (e.g. unsanitized draft).
const detailsQuote = '<details data-hpsa-trimmed-quote="true"><summary aria-label="Show quoted text">Show quoted text</summary><div class="gmail_attr">On Dec 14, John wrote:<br></div><div class="gmail_quote">Original.</div></details>';
check(
  "details wrapper: signature before the whole collapsed section",
  insertSignatureHtml(`<div>Hi,</div>${detailsQuote}`, SIG),
  `<div>Hi,</div><br>${SIG}<br><br>${detailsQuote}`
);

// 7. Existing signature in the new section suppresses insertion.
const signedBody = `<div>Hi,</div><div data-hpsa-signature="true">Best,<br>Jane Doe</div><br>${QUOTE_INNER}`;
check("existing signature marker suppresses insertion", insertSignatureHtml(signedBody, SIG), signedBody);

// 8. Plain-text part: exactly one blank line at each join.
check(
  "text part: one blank line body↔signature↔quote",
  insertSignatureText("Hi John,\n\nPlease see attached.\n\nOn Dec 14, John wrote:\n> Original.", "Best,\nJane Doe"),
  "Hi John,\n\nPlease see attached.\n\nBest,\nJane Doe\n\nOn Dec 14, John wrote:\n> Original."
);
check(
  "text part: trailing breaks in stored signature trimmed",
  insertSignatureText("Hi John,\n\nOn Dec 14, John wrote:\n> Original.", "Best,<br>Jane Doe<br><br>"),
  "Hi John,\n\nBest,<br>Jane Doe\n\nOn Dec 14, John wrote:\n> Original."
);

// 9. Empty reply body: no leading blank line before the signature.
check(
  "empty body: signature first, then quote",
  insertSignatureHtml(`<br>${QUOTE_INNER}`, SIG),
  `${SIG}<br><br>${QUOTE_INNER}`
);

// 10. Trailing empty paragraph in the body must not add a second blank line.
check(
  "trailing empty div stripped before joining signature",
  insertSignatureHtml(`<div>Hi John,</div><div>Please see attached.</div><div><br></div><br>${QUOTE_INNER}`, SIG),
  `<div>Hi John,</div><div>Please see attached.</div><br>${SIG}<br><br>${QUOTE_INNER}`
);

// 11. Bare blockquote with sibling attribution (fallback marker path).
const bareQuote = '<div class="gmail_attr">On Dec 14, John wrote:<br></div><blockquote>Original.</blockquote>';
check(
  "bare blockquote + sibling attribution: signature before attribution",
  insertSignatureHtml(`<div>Hi,</div><br>${bareQuote}`, SIG),
  `<div>Hi,</div><br>${SIG}<br><br>${bareQuote}`
);

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
