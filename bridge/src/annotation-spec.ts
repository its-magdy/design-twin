// An annotate op's text (docs/write-plane-spec.md decision 28): one Figma annotation added to a layer, beside the ones it
// has. Pure: the dry run, the wire check and the plugin read it.

/** The most characters one annotation takes: the review card shows all of it. */
export const MAX_ANNOTATION_CHARS = 1000;

/** Why `text` cannot be an annotation (starting with the op's path), or null. */
export function annotationTextError(text: unknown, at: string): string | null {
  if (typeof text !== "string" || !text.trim()) return "`" + at + ".text`: an annotation needs a text";
  if (text.length > MAX_ANNOTATION_CHARS) return "`" + at + ".text`: is " + text.length + " characters; an annotation takes at most " + MAX_ANNOTATION_CHARS;
  return null;
}

/** The plugin's answer for an op whose layer has the text already (the dry run's `change`). */
export const ALREADY_NOTED = "it has this annotation already, so nothing changes";

/** The op in one sentence: the dry run's `change`, and the card's Details (its line has the text). */
export const describeAnnotation = (nodeId: string | undefined): string =>
  "node " + (nodeId || "?") + ": one annotation more, beside the ones it has (none, when it has this text already); always waits for the designer's review";
