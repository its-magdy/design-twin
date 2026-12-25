// The paint a TEXT shows, when the layer's own fields say another. Once every part of a text has been recoloured on its
// own, Figma keeps the paint the text had before in the node's `fills` (seen live, #429: a text drawn grey still answered
// black, one drawn in a solid still answered its old gradient). Its styled-text segments are what is drawn, so they win.
import { isList } from "./util";

/** `fills` / `styleId` are figma.mixed when the parts differ, as Figma answers for a text it knows is mixed. */
export interface TextPaint { fills: ReadonlyArray<Paint> | PluginAPI["mixed"]; styleId: string | PluginAPI["mixed"] }

const visible = (paints: ReadonlyArray<Paint>): ReadonlyArray<Paint> => paints.filter((p) => p.visible !== false);
const idOf = (id: unknown): string => (typeof id === "string" ? id : "");

/** What `node` is painted with when its own `fills` or fill style is left over; null when they are right, when Figma
 *  already answers figma.mixed, when the segments cannot be read, and on any node that is no text. */
export function leftoverPaint(node: SceneNode): TextPaint | null {
  if (node.type !== "TEXT" && node.type !== "TEXT_PATH") return null;
  const own = node.fills;
  if (!isList(own)) return null;
  const parts: TextPaint[] = [];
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
  const look = (p: TextPaint): string => JSON.stringify(isList(p.fills) ? visible(p.fills) : []);
  const oneLook = parts.every((p) => look(p) === look(first)), oneStyle = parts.every((p) => p.styleId === first.styleId);
  if (oneLook && oneStyle && look(first) === look({ fills: own, styleId: "" }) && first.styleId === idOf(node.fillStyleId)) return null;
  return { fills: oneLook ? first.fills : figma.mixed, styleId: oneStyle ? first.styleId : figma.mixed };
}
