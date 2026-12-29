// Realistic texts of ordinary pages, made from a seed: articles, documentation, navigation, tables, cards, prices, footers, forms, paths, text
// read from the right, long texts; in several fonts, sizes and widths, in blocks and in auto-layouts. A capture must get each as right as
// it can, whatever its lines just fill (test/capture-text-corpus.test.ts). Invented words only.

/** `gaps`: the room the page itself puts between its characters, px (none of it: 0). */
export interface CorpusCase { name: string; group: string; html: string; gaps: number[] }
type Rand = <T>(of: readonly T[]) => T;
const seeded = (seed: number): (() => number) => {
  let s = seed | 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
export const CORPUS_FONTS = ["Arial", "Georgia", "Verdana", "Helvetica", "Times New Roman", "Trebuchet MS", "Tahoma"] as const;
const SENTENCES = [
  "Every plan gives your team access to monthly reports, and invoices can be downloaded from any device.", "Changes you make here apply to everyone in the workspace, so review them before you save.",
  "The first version took three weeks to build; the second took an afternoon.", "Most customers are up and running in less than ten minutes, without a call or a contract.",
  "If something goes wrong, the previous configuration is restored automatically and nobody notices.", "Notifications are sent once a day, unless a member turns them off in their own preferences.",
  "We measured 1,204 sessions over six months (24/7) and found that response times fell by 38%.", "It's a long-standing, well-known problem: end-to-end tests are slow, and nobody runs them.",
  "She walked down to the harbour, where the boats were already coming in.", "Internationalization needs more than translation: dates, numbers and reading direction change too.",
  "Payments are processed by our partners; we never store your card number.", "Ask an administrator to invite you, or create a workspace of your own.",
] as const;
const PATHS = ["src/components/navigation/Button.tsx", "/usr/local/share/applications/settings.json", "https://example.com/docs/install", "https://docs.example.com/guides/getting-started/first-project?lang=en", "packages/core/lib", "~/projects/website/public/index.html",
  "owner/administrator/editor", "www.example.org/about-us", "C:\\Users\\Public\\Documents\\report-final.docx", "api/v2/customers/{id}/invoices", "and/or", "input/output"] as const;
const COMMANDS = ["bun install", "git status", "npm run build", "--verbose", "config.json", "NODE_ENV", "useState()", "true", "main", "/etc/hosts"] as const;
const HEBREW = ["\u05de\u05d9\u05dc\u05d9\u05dd", "\u05d1\u05e9\u05d5\u05e8\u05d4", "\u05d0\u05d7\u05ea", "\u05d5\u05e2\u05d5\u05d3", "\u05db\u05de\u05d4", "\u05d0\u05e8\u05d5\u05db\u05d5\u05ea", "\u05d9\u05d5\u05ea\u05e8"] as const;
const MONO = "font-family:'Courier New',monospace;font-size:.875em";

/** `n` texts, the same ones for the same seed. `long`: only texts of hundreds of words. */
export function textCorpus(n: number, seed: number, long = false): CorpusCase[] {
  const next = seeded(seed), pick: Rand = (of) => of[Math.floor(next() * of.length)] as (typeof of)[number], int = (a: number, b: number): number => a + Math.floor(next() * (b - a + 1)), odds = (p: number): boolean => next() < p;
  const sentences = (k: number): string => Array.from({ length: k }, () => pick(SENTENCES)).join(" ");
  /** what is laid in a block, or an item of a column or a row, `w` wide */
  const placed = (el: string, style: string, html: string, w: number): string => {
    const on = `margin:0;${style}`, item = `<${el} style="${on}">${html}</${el}>`;
    switch (pick(["block", "block", "painted", "column", "column", "painted column", "row", "grid", "card"] as const)) {
      case "block": return `<div style="width:${w}px">${item}</div>`;
      case "painted": return `<${el} style="${on};width:${w}px;padding:10px 12px;background:#f3f4f6;border-radius:8px">${html}</${el}>`;
      case "column": return `<div style="display:flex;flex-direction:column;gap:8px;width:${w}px">${item}<span>Below it</span></div>`;
      case "painted column": return `<div style="display:flex;flex-direction:column;width:${w}px"><${el} style="${on};padding:8px;background:#f3f4f6">${html}</${el}><span>Below it</span></div>`;
      case "row": return `<div style="display:flex;gap:8px;width:${w}px"><b>1</b><${el} style="${on};flex:1;min-width:0">${html}</${el}></div>`;
      case "grid": return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;width:${w + 60}px">${item}<span>Beside it</span></div>`;
      case "card": return `<div style="display:flex;flex-direction:column;gap:6px;padding:12px;border:1px solid #d1d5db;width:${w}px"><h3 style="margin:0;font-size:1.2em">${pick(["Team plan", "Getting started with it", "What is new", "Availability"])}</h3>${item}</div>`;
    }
  };
  const code = (t: string, pad: number): string => `<code style="${MONO}${pad ? `;padding:2px ${pad}px;background:#e5e7eb;border-radius:4px` : ""}">${t}</code>`;
  const link = (t: string): string => `<a href="#" style="color:#1d4ed8">${t}</a>`;
  const makers: Record<string, () => { html: string; gaps?: number[] }> = {
    article: () => {
      const w = int(150, 340) + pick([0, 0.5, 0.33]), align = pick(["", "", "", "text-align:center", "text-align:justify", "text-align:right"]), words = sentences(int(1, 3)).split(" ");
      const html = words.map((v) => (odds(0.04) ? `<b>${v}</b>` : odds(0.04) ? `<em>${v}</em>` : odds(0.04) ? link(v) : v)).join(" ");
      return { html: placed("p", align, html, w) };
    },
    heading: () => ({ html: placed(pick(["h1", "h2"]), `font-size:${int(20, 34)}px;line-height:1.2;font-weight:${pick([400, 700])}${pick(["", ";letter-spacing:-0.5px", ";text-align:center"])}`, pick(["Everything your team needs to ship", "Pricing that grows with you", "Internationalization, end to end", "Frequently asked questions", "A well-known state-of-the-art approach"]), int(180, 340)), gaps: [0, -0.5] }),
    docs: () => {
      const pad = pick([0, 0, 4, 6]), words = sentences(int(1, 3)).split(" "), html = words.map((v, i) => (i % int(5, 9) === 3 ? code(pick(COMMANDS), pad) : odds(0.05) ? link(v) : v)).join(" ");
      return { html: placed("p", "", html, int(200, 340)), gaps: [0, pad] };
    },
    path: () => {
      const at = pick(PATHS), said = pick([(t: string) => `Open the file ${t} and change it, then save.`, (t: string) => `Read more at ${link(t)} before you start.`, (t: string) => `Run ${code(t, 0)} first, and look at what it says.`, (t: string) => `${t} is where all of it is kept.`, (t: string) => `Pick a role: ${t}`]);
      return { html: placed("p", pick(["", "", "overflow-wrap:anywhere", "overflow-wrap:break-word"]), said(at), int(140, 340)) };
    },
    nav: () => {
      const items = ["Home", "Products", "Pricing", "Documentation", "About us", "Sign in"].slice(0, int(3, 5)), gap = int(8, 20), way = int(0, 3);
      if (way === 0) return { html: `<nav style="display:flex;gap:${gap}px;width:max-content">${items.map(link).join("")}</nav>` };
      if (way === 1) return { html: `<nav>${items.map((t) => `<a href="#" style="color:#334155;text-decoration:none;margin-right:${gap}px">${t}</a>`).join("")}</nav>`, gaps: [0, gap] };
      if (way === 2) return { html: `<ul style="display:flex;flex-direction:column;gap:6px;list-style:none;margin:0;padding:0;width:max-content">${items.map((t) => `<li>${t}</li>`).join("")}</ul>` };
      return { html: `<nav style="display:flex;flex-wrap:wrap;gap:4px ${gap}px;width:${int(140, 300)}px">${items.map((t) => `<span>${t}</span>`).join("")}</nav>` };
    },
    breadcrumb: () => {
      const items = pick([["Home", "Docs", "Install"], ["Shop", "Garden", "Chairs and tables"], ["Settings", "Members"]]), sep = pick(["/", "\u203a", "\u00b7"]), pad = int(4, 10);
      return pick([() => ({ html: `<p style="margin:0">${items.map(link).join(`<span style="margin:0 ${pad}px">${sep}</span>`)}</p>`, gaps: [0, pad] }), () => ({ html: `<p style="margin:0">${items.map(link).join(` ${sep} `)}</p>` }),
        () => ({ html: `<ol style="display:flex;list-style:none;margin:0;padding:0">${items.map((t, i) => `<li>${i ? `<span style="padding:0 ${pad}px;color:#9ca3af">${sep}</span>` : ""}${t}</li>`).join("")}</ol>`, gaps: [0, pad] })])();
    },
    table: () => {
      const rows = [["Name", "Role", "Last seen"], ["Ada Lovelace", "Administrator", "2 days ago"], ["Bob", "Editor / Viewer", "12 May 2026"]];
      return { html: `<table style="border-collapse:collapse;${pick(["", `width:${int(240, 340)}px`])}">${rows.map((r, i) => `<tr style="border-bottom:1px solid #d1d5db">${r.map((c) => `<${i ? "td" : "th"} style="text-align:left;padding:6px ${pick([6, 8])}px">${c}</${i ? "td" : "th"}>`).join("")}</tr>`).join("")}</table>` };
    },
    buttons: () => ({ html: `<div style="display:flex;gap:8px;${pick(["", "flex-direction:column;width:max-content", `flex-direction:column;width:${int(120, 220)}px`])}">${[pick(["Save changes", "Subscribe", "Get started"]), pick(["Cancel", "Learn more"])].map((t) => `<${pick(["a", "div"])} style="padding:8px 16px;border-radius:6px;background:#111827;color:#fff;text-align:center">${t}</a>`.replace(/<div(.*)<\/a>$/, "<div$1</div>")).join("")}</div>` }),
    price: () => {
      const gap = int(4, 12);
      return pick([() => ({ html: `<div><b>Total</b> <span style="margin-left:${gap}px">$20</span></div>`, gaps: [0, gap] }), () => ({ html: `<div style="display:flex;justify-content:space-between;width:${int(160, 320)}px"><span>Subtotal (3 items)</span><b>$1,204.50</b></div>` }),
        () => ({ html: `<div><s style="color:#6b7280">$30</s> <span style="padding-left:${gap}px">$20</span> per month</div>`, gaps: [0, gap] }), () => ({ html: `<div><span style="font-size:2em;font-weight:700">$49</span> <span style="color:#6b7280">/ month</span></div>` })])();
    },
    footer: () => ({ html: `<div style="display:flex;flex-direction:column;gap:4px;width:${int(150, 330)}px;${pick(["", "text-align:center"])}"><span>\u00a9 2026 Example Company, Inc. All rights reserved.</span><span>${["Terms", "Privacy", "Cookies"].map(link).join(" \u00b7 ")}</span></div>` }),
    form: () => ({ html: `<div style="display:flex;flex-direction:column;gap:4px;width:${int(150, 320)}px"><label>Email address <span style="color:#b91c1c">*</span></label><small style="font-size:.85em;color:#6b7280">${pick(["We only use this to send you receipts.", "At least 12 characters, with a number and a symbol.", "Must be a valid work e-mail address."])}</small></div>` }),
    list: () => ({ html: `<ul style="margin:0;padding-left:22px;width:${int(160, 340)}px">${Array.from({ length: int(2, 3) }, () => `<li>${pick(SENTENCES)}</li>`).join("")}</ul>` }),
    rtl: () => ({ html: placed("p", "direction:rtl", Array.from({ length: int(3, 26) }, () => (odds(0.08) ? `<b>${pick(HEBREW)}</b>` : pick(HEBREW))).join(" "), int(160, 320)) }),
    mixed: () => ({ html: placed("p", "", sentences(2).split(" ").map((v) => (odds(0.06) ? `<small style="font-size:.8em">${v}</small>` : odds(0.03) ? `<span style="font-size:1.3em">${v}</span>` : v)).join(" "), int(200, 340)) }),
    aligned: () => ({ html: `<div style="display:flex;flex-direction:${pick(["column", "row"])};gap:6px;width:${int(200, 320)}px;height:${int(90, 140)}px;align-items:${pick(["stretch", "center", "flex-start"])}"><span>First of them</span><${pick(["span", "p", "div"])} style="margin:0;align-self:${pick(["center", "flex-end", "flex-start", "stretch"])}${pick(["", ";padding:4px 8px;background:#dbeafe"])}">${pick(["Second one", "Aligned by itself"])}</${"span"}><b>Last</b></div>`.replace(/<(p|div)( style="margin:0;align-self.*?)<\/span>/, "<$1$2</$1>") }),
    spaced: () => { const by = pick([0.3, 1, -0.2]), words = pick([0, 0, 3]); return { html: placed("p", `letter-spacing:${by}px;word-spacing:${words}px`, sentences(int(1, 2)), int(180, 340)), gaps: [0, by, by + words] }; },
    long: () => { const pad = pick([0, 5]); return { html: placed("p", pick(["", "", "text-align:justify"]), sentences(int(28, 45)).split(" ").map((v) => (odds(0.01) ? code(pick(COMMANDS), pad) : odds(0.01) ? `<b>${v}</b>` : v)).join(" "), int(280, 340)), gaps: [0, pad] }; },
  };
  const kinds = Object.keys(makers).filter((k) => (k === "long") === long), all: CorpusCase[] = [];
  for (let i = 0; i < n; i++) {
    const group = kinds[i % kinds.length] ?? "article", size = pick([12, 13, 14, 15, 16, 16, 18]), font = pick(CORPUS_FONTS), family = group === "rtl" ? pick(["Arial", "Times New Roman", "Tahoma"]) : font, high = pick([1.4, 1.5, 1.5, 1.6]), lh = pick([String(high), `${Math.round(size * high)}px`]), made = makers[group]?.();
    if (made) all.push({ name: `${seed}.${i} ${group} ${family} ${size}/${lh}`, group, html: `<div style="font:${size}px/${lh} '${family}'">${made.html}</div>`, gaps: made.gaps ?? [0] });
  }
  return all;
}

export const CORPUS_COLUMNS = 4, CORPUS_W = 460;
/** The page they stand on, each in a cell of its own `h` high. */
export const corpusSheet = (cases: readonly CorpusCase[], h: number): string => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Text</title><style>*{box-sizing:border-box}body{margin:0;font:16px/20px Arial;color:#18181b;background:#fff}</style><body>` +
  cases.map((c, i) => `<section style="position:absolute;left:${20 + (i % CORPUS_COLUMNS) * CORPUS_W}px;top:${20 + Math.floor(i / CORPUS_COLUMNS) * h}px;width:420px">${c.html}</section>`).join("\n") + "</body></html>";
