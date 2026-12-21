// The 3D transform reads (Figma beta, typings Transform3dMixin / Scene3dMixin): transformOrigin, transform3d,
// scene3d. Each is written only when it differs from Figma's default, so a file without 3D work reads as before.
// The API "is subject to change": every read is guarded (`in` + try/catch), and a shape this code does not
// recognise yields nothing rather than a guess, so a Figma without these properties (or one where a getter
// throws) changes nothing.
import type { NodeTransformOrigin, NodeTransformOriginAxis, NodeTransform3d, NodeScene3d } from "../../bridge/src/doc-types.ts";
import { round, lower } from "./util";

// A beta getter that may throw -> its value, or undefined.
function readBeta(get: () => unknown): unknown {
  try {
    return get();
  } catch (e) {
    return undefined;
  }
}

const isRecord = (v: unknown): v is { [k: string]: unknown } => !!v && typeof v === "object";
const isNum = (v: unknown): v is number => typeof v === "number" && isFinite(v);

function originAxis(v: unknown): NodeTransformOriginAxis | undefined {
  if (!isRecord(v) || !isNum(v.value)) return undefined;
  if (v.unit === "PERCENT") return { unit: "percent", value: round(v.value) };
  if (v.unit === "PIXELS") return { unit: "pixels", value: round(v.value) };
  return undefined;
}

// transformOrigin -> {x, y}, both axes, only when either is not Figma's default (50 percent). An axis that is not
// a recognised {unit, value} drops the whole field: half an origin would be read as the default for the other half.
export function transformOriginOf(node: SceneNode): NodeTransformOrigin | undefined {
  const o = "transformOrigin" in node ? readBeta(() => node.transformOrigin) : undefined;
  if (!isRecord(o)) return undefined;
  const x = originAxis(o.x), y = originAxis(o.y);
  if (!x || !y) return undefined;
  const centred = (a: NodeTransformOriginAxis) => a.unit === "percent" && a.value === 50;
  return centred(x) && centred(y) ? undefined : { x, y };
}

// transform3d -> {type, …}, only when its type is not NONE. FIXED_ORDER keeps all four numbers (zeros included);
// FREEFORM carries no matrix in the API, so only its flags. The two flags default to true and are written only
// when false.
export function transform3dOf(node: SceneNode): NodeTransform3d | undefined {
  const t = "transform3d" in node ? readBeta(() => node.transform3d) : undefined;
  if (!isRecord(t) || typeof t.type !== "string" || !t.type || t.type === "NONE") return undefined;
  const out: NodeTransform3d = { type: lower(t.type) };
  if (t.type === "FIXED_ORDER") {
    if (!isNum(t.translateZ) || !isNum(t.rotateX) || !isNum(t.rotateY) || !isNum(t.rotateZ)) return undefined;
    out.translateZ = round(t.translateZ);
    out.rotateX = round(t.rotateX);
    out.rotateY = round(t.rotateY);
    out.rotateZ = round(t.rotateZ);
  }
  if (t.backfaceVisible === false) out.backfaceVisible = false;
  if (t.visible === false) out.visible = false;
  return out;
}

// scene3d -> {perspective, preserve3d, visible?}, only when one is configured (non-null). `perspective` is kept as
// stored (negative = disabled, -1 the default).
export function scene3dOf(node: SceneNode): NodeScene3d | undefined {
  const s = "scene3d" in node ? readBeta(() => node.scene3d) : undefined;
  if (!isRecord(s) || !isNum(s.perspective) || typeof s.preserve3d !== "boolean") return undefined;
  const out: NodeScene3d = { perspective: round(s.perspective), preserve3d: s.preserve3d };
  if (s.visible === false) out.visible = false;
  return out;
}
