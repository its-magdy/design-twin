// code-connect-batch — reads one Code Connect batch file (`*.figma.batch.json`), which connects many components
// through one template: https://developers.figma.com/docs/code-connect/batch-files/
//
//   { "templateFile": "./icons.figma.batch.ts", "components": [{ "url": "…?node-id=1-2", "name": "ArrowIcon" }] }
//
// or an array of such objects. Figma's CLI resolves `templateFile` beside the JSON file, and takes an entry's `source`
// and `component` from the entry, else from the template's header comments. `migrate` puts a value every entry shares
// only in that header, so the template has to be read as well.
//
// Figma's CLI refuses the whole file for one bad entry. The seeder only wants the mappings, so it keeps the good
// entries and returns what is wrong with the rest as `problems`.

import fs from "node:fs";
import path from "node:path";
import { isRecord, isUnknownArray } from "./json-util.ts";
import { parseNodeId } from "./node-id.ts";

export const BATCH_EXT = /\.figma\.batch\.json$/;
const TEMPLATE_EXT = /\.figma\.batch\.[tj]s$/;
/** What a name must look like to be taken for a code component: `name` is a free-form field in a batch entry. */
const CODE_NAME = /^[A-Za-z_$][\w$.]*$/;
/** How many bad entries a message names before it only counts the rest. */
const NAMED = 3;
/** Said when only the template is wrong. */
const READ = "; the entries were read without it";

/** `identifier` is the code component; `name` tells entries that share one apart (icons drawn by one `Icon`). */
export interface BatchMapping { url: string; identifier?: string | undefined; name?: string | undefined; source?: string | undefined }

const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const codeName = (v: unknown): string | undefined => { const s = text(v); return s && CODE_NAME.test(s) ? s : undefined; };
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The `// url=`, `// component=` and `// source=` lines of the comment block a template starts with, read as Figma's CLI
 *  does: the key in any case, the value to the end of the line. */
export function templateHeader(template: string): { url?: string; component?: string; source?: string } {
  const out: { url?: string; component?: string; source?: string } = {};
  for (const line of template.replace(/^\uFEFF/, "").split("\n")) {
    const l = line.trim();
    if (l && !l.startsWith("//")) break;
    const m = l.match(/^\/\/\s*(\w+)=(.+)$/);
    const key = m?.[1]?.toLowerCase();
    const value = text(m?.[2]);
    if (value && (key === "url" || key === "component" || key === "source")) out[key] = value;
  }
  return out;
}

/** "a, b, c and 4 more" */
const some = (items: string[]): string => items.slice(0, NAMED).join(", ") + (items.length > NAMED ? ` and ${items.length - NAMED} more` : "");

export function readBatchFile(file: string): { mappings: BatchMapping[]; problems: string[] } {
  const mappings: BatchMapping[] = [];
  const problems: string[] = [];
  let parsed: unknown;
  try { parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown; } catch (e) {
    return { mappings, problems: [e instanceof SyntaxError ? `not valid JSON (${e.message}), so nothing in it was read` : `could not be read (${message(e)})`] };
  }
  const groups = isUnknownArray(parsed) ? parsed : [parsed];
  if (!groups.length) problems.push("an empty list, so it connects nothing");
  groups.forEach((group, g) => {
    const at = isUnknownArray(parsed) ? `group ${g + 1}: ` : "";
    if (!isRecord(group)) { problems.push(`${at}expected an object with "templateFile" and "components"`); return; }

    let header: ReturnType<typeof templateHeader> = {};
    const templateFile = text(group.templateFile);
    if (!templateFile) problems.push(`${at}"templateFile" is missing${READ}`);
    else if (!TEMPLATE_EXT.test(templateFile)) problems.push(`${at}"templateFile" must end in .figma.batch.ts or .figma.batch.js: ${templateFile}${READ}`);
    else {
      try { header = templateHeader(fs.readFileSync(path.resolve(path.dirname(file), templateFile), "utf8")); }
      catch (e) { problems.push(`${at}the template ${templateFile} could not be read (${message(e)})${READ}`); }
    }

    if (!isUnknownArray(group.components) || !group.components.length) { problems.push(`${at}"components" must be a list with at least one entry`); return; }
    const bad: string[] = [];
    const notText: string[] = [];
    group.components.forEach((entry, i) => {
      const url = isRecord(entry) ? text(entry.url) : undefined;
      if (!isRecord(entry) || !url || !url.includes("node-id=") || !parseNodeId(url)) {
        const label = isRecord(entry) ? text(entry.component) ?? text(entry.name) : undefined;
        bad.push(label ? `"${label}"` : `entry ${i + 1}`);
        return;
      }
      const wrong = (["component", "source"] as const).filter((k) => entry[k] != null && typeof entry[k] !== "string");
      if (wrong.length) notText.push(`entry ${i + 1} (${wrong.join(", ")})`);
      const component = text(entry.component);
      const own = codeName(entry.componentName) ?? codeName(entry.name);
      mappings.push({
        url,
        identifier: component ?? header.component ?? own,
        name: component ?? own ?? (header.component && (text(entry.name) ?? header.component)),
        source: text(entry.source) ?? header.source,
      });
    });
    if (bad.length) {
      problems.push(`${at}${bad.length} of ${group.components.length} entries skipped, with no "url" that has a node-id: ${some(bad)}`);
    }
    if (notText.length) problems.push(`${at}"component" and "source" must be text, so these were ignored: ${some(notText)}`);
  });
  return { mappings, problems };
}
