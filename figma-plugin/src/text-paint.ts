// The paint a TEXT shows, when the layer's own fields say another. Once a plugin has recoloured every part of a text on its
// own (setRangeFills), Figma keeps the paint the text had before in the node's `fills` (seen live, #429: a text drawn grey
// still answered black, one drawn in a solid still answered its old gradient). In different colours, `fills` is figma.mixed
// but `boundVariables.fills` still names the old paint's variable, and by hand too the variable of a part. (Recoloured by
// hand to one colour, part after part, both were right.) The styled-text segments are what is drawn, so they win.
import { isList } from "./util";

/** `fills` / `styleId` are figma.mixed when the parts differ, as Figma answers for a text it knows is mixed. `drawn`: every
 *  visible paint of every part. */
export interface TextPaint { fills: ReadonlyArray<Paint> | PluginAPI["mixed"]; styleId: string | PluginAPI["mixed"]; drawn: ReadonlyArray<Paint> }

const visible = (paints: ReadonlyArray<Paint>): Paint[] => paints.filter((p) => p.visible !== false);
const idOf = (id: unknown): string => (typeof id === "string" ? id : "");

/** What `node` is painted with when its own `fills` or fill style is left over, or its `fills` is figma.mixed; null when
 *  they are right, when the segments cannot be read, and on any node that is no text. */
export function leftoverPaint(node: SceneNode): TextPaint | null {
  if (node.type !== "TEXT" && node.type !== "TEXT_PATH") return null;
  const own = node.fills;
  if (own !== figma.mixed && !isList(own)) return null;
  const parts: Array<{ fills: ReadonlyArray<Paint>; styleId: string }> = [];
  try {
    for (const s of node.getStyledTextSegments(["fills", "fillStyleId"])) {
      if (!isList(s.fills)) return null;
      parts.push({ fills: s.fills, styleId: idOf(s.fillStyleId) });
    }
  } catch (e) {
    return null;
  }
  const first = parts[0];
  if (!first) return null; // an empty text: the layer's own paint is all there is
  // Compared as they show: a hidden paint is never exported.
  const look = (fills: ReadonlyArray<Paint>): string => JSON.stringify(visible(fills));
  const oneLook = parts.every((p) => look(p.fills) === look(first.fills)), oneStyle = parts.every((p) => p.styleId === first.styleId);
  if (isList(own) && oneLook && oneStyle && look(first.fills) === look(own) && first.styleId === idOf(node.fillStyleId)) return null;
  const drawn: Paint[] = [];
  for (const p of parts) drawn.push(...visible(p.fills));
  return { fills: oneLook ? first.fills : figma.mixed, styleId: oneStyle ? first.styleId : figma.mixed, drawn };
}
