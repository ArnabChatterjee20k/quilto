import { figuresOf, noAdjustments, placePhotos, wholePhotoPlacement, type Collage, type PhotoFrame } from "@quilto/engine";
import { createRenderer as createNew } from "../../src/index.ts";
import { createRenderer as createOld } from "../../old-src/index.ts";
let state = 5; const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
const upTo = (most: number) => random() * most, one = <T,>(all: readonly T[]) => all[Math.floor(random() * all.length)]!, maybe = (chance = 0.5) => random() < chance;
const color = () => [random(), random(), random(), maybe(0.8) ? 1 : random()] as const;
async function bitmap(i: number, width: number, height: number) {
  const image = new ImageData(width, height);
  for (let p = 0; p < width * height; p++) image.data.set([(p % width) * 5 + i * 40, Math.floor(p / width) * 7, i * 60, i % 4 === 3 ? (p * 9) % 256 : 255], p * 4);
  return createImageBitmap(image);
}
const look = () => ({ ...noAdjustments, brightness: upTo(80) - 40, contrast: upTo(60) - 30, saturation: upTo(200) - 100, warmth: upTo(100) - 50, fade: upTo(50), vignette: maybe() ? upTo(100) : 0, grain: maybe() ? upTo(100) : 0, shadowTint: maybe() ? 40 : 0, effect: maybe(0.3) ? one(["glow", "light-leak", "duotone", "halftone", "print-dots", "prism"]) as never : "none" });
(window as any).compare = async (count: number) => {
  const drawn: Record<string, number> = {}; const differing: string[] = []; let largest = 0, compared = 0, empty = 0;
  const canvases = [0, 1].map(() => document.body.appendChild(document.createElement("canvas")));
  const renderers = [createOld(canvases[0]!, { showsCheckerboard: false } as never), createNew(canvases[1]!, { showsCheckerboard: false } as never)];
  const sizes = Array.from({ length: 12 }, (_, i) => [[48, 32], [32, 48], [40, 40], [64, 20]][i % 4]! as [number, number]);
  for (const [i, [w, h]] of sizes.entries()) { const b = await bitmap(i, w, h); for (const r of renderers) if (i !== 5) r.setThumbnail(`photo-${i}`, b, { width: w * 40, height: h * 40 }, { width: 4, height: 4, pixels: new Uint8ClampedArray(64).fill(i * 20) } as never); }
  const differ = (name: string, about: unknown, [one, other]: ArrayLike<number>[]) => {
    compared++; let most = 0, pixels = 0; const seen = new Set<number>();
    for (let i = 0; i < one!.length; i++) { const d = Math.abs(one![i]! - other![i]!); if (d) pixels++; if (d > most) most = d; if (i % 97 === 0) seen.add(one![i]!); }
    if (seen.size < 3) empty++;
    if (most) { largest = Math.max(largest, most); differing.push(`${name}: ${most} in ${pixels} of ${one!.length} ${JSON.stringify(about).slice(0, 700)}`); }
  };
  for (let round = 0; round < count; round++) {
    const width = 100 + Math.floor(upTo(140)), height = 80 + Math.floor(upTo(120)), ratio = one([1, 1, 1.5, 2]);
    const photos = 1 + Math.floor(upTo(12)), ids = Array.from({ length: photos }, (_, i) => `photo-${i}`);
    const kind = one(["border", "print", "paper", "double", "framed", "film", "stamp", "tape", "torn", "magnet"] as const);
    const frame = maybe(0.6) ? { kind, width: 2 + upTo(14), color: color(), ...(kind === "border" && maybe() && { edge: upTo(12), most: 0.3 }) } as PhotoFrame : undefined;
    const shadow = maybe(0.75) ? { strength: 0.1 + upTo(0.9), softness: maybe(0.15) ? 0 : upTo(30), distance: upTo(14), ...(maybe(0.3) && { lying: true as const }) } : undefined;
    const isShape = maybe(0.2);
    const layout = isShape ? { kind: "shape", form: one(["heart", "star", "circle"]) } : { kind: "grid", columns: "auto" };
    const collage = { canvas: { width, height }, layout, margin: upTo(12), gap: upTo(8), cornerRadius: maybe() ? 0 : upTo(25), ...(!isShape && maybe(0.5) && { outline: one(["hexagon", "circle", "rectangle"]) }),
      background: maybe(0.7) ? color() : { kind: "gradient", colors: [color(), color()], angle: upTo(360) }, ...((shadow || frame) && { photoStyle: { ...(shadow && { shadow }), ...(frame && { frame }) } }),
      ...(maybe(0.4) && { adjustments: look() }), ...(maybe(0.15) && !isShape && { captionStrips: { heights: ids.map(() => upTo(9)), color: [1, 1, 1, 1] } }) } as unknown as Collage;
    const inputs = ids.map((id, i) => ({ id, width: sizes[i]![0], height: sizes[i]![1] }));
    const placements = isShape || maybe() ? placePhotos(inputs, collage) : Float32Array.from(ids.flatMap(() => [upTo(width * 0.7), upTo(height * 0.7), 15 + upTo(90), 15 + upTo(70)]));
    const angles = !isShape && maybe() ? Float32Array.from(ids.map(() => (maybe(0.3) ? 0 : upTo(60) - 30))) : undefined;
    const crops = maybe(0.3) ? ids.map(() => (maybe() ? { zoom: 1 + upTo(2), x: random(), y: random() } : undefined)) : undefined;
    const own = maybe(0.3) ? ids.map(() => (maybe() ? look() : undefined)) : undefined;
    const tints = maybe(0.15) ? Float32Array.from({ length: photos * 4 }, () => upTo(0.8)) : undefined;
    const w = Math.floor(upTo(photos)), whole = !isShape && maybe(0.12) ? { index: w, placement: [10, 10, 60, 40] as const } : undefined;
    const about = { round, width, height, ratio, photos, layout, frame, shadow, outline: collage.outline, corner: collage.cornerRadius, angles: !!angles, own: !!own, tints: !!tints, whole: !!whole, adj: !!collage.adjustments, strips: !!collage.captionStrips };
    for (const key of [shadow ? "shadow" : "no shadow", frame ? frame.kind : "no frame", isShape ? "shape" : collage.outline ?? "none", ...(collage.adjustments ? ["colors"] : []), ...(own ? ["own colors"] : []), ...(tints ? ["tints"] : []), ...(whole ? ["whole"] : []), ...(shadow?.lying ? ["lying"] : [])]) drawn[key] = (drawn[key] ?? 0) + 1;
    const view = maybe() ? { scale: 1, offsetX: 0, offsetY: 0 } : { scale: 0.3 + upTo(3), offsetX: upTo(80) - 60, offsetY: upTo(80) - 60 };
    const read = (r: (typeof renderers)[number], canvas: HTMLCanvasElement) => { const gl = canvas.getContext("webgl2")!, pixels = new Uint8Array(canvas.width * canvas.height * 4); gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return pixels; };
    const show = () => renderers.map((r, i) => { r.resize(width, height, ratio); r.setView(view); r.setCollage(collage, ids, placements, angles, crops as never, whole, own, tints); r.draw(); return read(r, canvases[i]!); });
    try {
      if (round % 3 === 0) for (const r of renderers) await r.prepareAdjustments();
      differ("screen", about, show());
      if (round % 4 === 0) { const both = []; for (const r of renderers) both.push((await r.drawApart(90, Math.round(90 * height / width), collage, ids, placements, angles, crops as never, own, tints))!.data); differ("apart", about, both); differ("screen after apart", about, show()); }
      if (round % 5 === 0) differ("under photos", about, renderers.map((r, i) => { r.drawUnderPhotos(0); return read(r, canvases[i]!); }));
    } catch (error) { differing.push(`error ${error} ${(error as Error).stack?.slice(0, 300)} ${JSON.stringify(about)}`); if (differing.length > 5) break; }
    if (round % 20 === 0) await new Promise((r) => setTimeout(r));
  }
  return { compared, empty, largest, differing: differing.length, first: differing.slice(0, 6), drawn };
};
void figuresOf; void wholePhotoPlacement;
