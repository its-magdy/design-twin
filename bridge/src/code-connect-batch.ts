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

export interface BatchMapping { url: string; identifier?: string | undefined; source?: string | undefined }

const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const codeName = (v: unknown): string | undefined => { const s = text(v); return s && CODE_NAME.test(s) ? s : undefined; };
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `// component=` and `// source=` in the comment block a template starts with. */
function templateHeader(template: string): { component?: string; source?: string } {
  const out: { component?: string; source?: string } = {};
  for (const line of template.replace(/^\uFEFF/, "").split("\n")) {
    const l = line.trim();
    if (l && !l.startsWith("//")) break;
    const m = l.match(/^\/\/\s*(component|source)=(.*)$/);
    const value = text(m?.[2]);
    if (value) out[m?.[1] === "component" ? "component" : "source"] = value;
  }
  return out;
}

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
    if (!templateFile) problems.push(`${at}"templateFile" is missing`);
    else if (!TEMPLATE_EXT.test(templateFile)) problems.push(`${at}"templateFile" must end in .figma.batch.ts or .figma.batch.js: ${templateFile}`);
    else {
      try { header = templateHeader(fs.readFileSync(path.resolve(path.dirname(file), templateFile), "utf8")); }
      catch (e) { problems.push(`${at}the template ${templateFile} could not be read (${message(e)})`); }
    }

    if (!isUnknownArray(group.components) || !group.components.length) { problems.push(`${at}"components" must be a list with at least one entry`); return; }
    const bad: string[] = [];
    group.components.forEach((entry, i) => {
      const url = isRecord(entry) ? text(entry.url) : undefined;
      if (!isRecord(entry) || !url || !url.includes("node-id=") || !parseNodeId(url)) {
        const label = isRecord(entry) ? text(entry.component) ?? text(entry.name) : undefined;
        bad.push(label ? `"${label}"` : `entry ${i + 1}`);
        return;
      }
      mappings.push({
        url,
        identifier: text(entry.component) ?? header.component ?? codeName(entry.componentName) ?? codeName(entry.name),
        source: text(entry.source) ?? header.source,
      });
    });
    if (bad.length) {
      const more = bad.length > NAMED ? ` and ${bad.length - NAMED} more` : "";
      problems.push(`${at}${bad.length} of ${group.components.length} entries skipped, with no "url" that has a node-id: ${bad.slice(0, NAMED).join(", ")}${more}`);
    }
  });
  return { mappings, problems };
}
