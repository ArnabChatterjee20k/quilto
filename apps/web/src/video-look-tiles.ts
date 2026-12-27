import type { CanvasSize, Placements } from "@quilto/engine";
import type { ShadeKind } from "./light-and-shadow.ts";
import type { Picture } from "./picture.ts";
import { movement, notInPhotomosaics, notInShapes } from "./video-looks.ts";
import type { VideoLook, VideoStill } from "./video-looks.ts";
import { turnWheelSideways } from "./wheel-sideways.ts";

const groups = {
  arrive: ["fly-in", "one-by-one", "dealt-out", "dropped", "from-the-middle", "from-both-sides", "turn-over"],
  camera: ["slow-zoom", "tour", "close-ups"],
  movement: ["on-the-beat", "trading-places", "gentle-float", "light"],
} as const satisfies Record<string, readonly VideoLook[]>;
type Group = keyof typeof groups;

const names: Record<VideoLook, string> = {
  "fly-in": "Fly in", "one-by-one": "One by one", "dealt-out": "Dealt out", dropped: "Dropped", "from-the-middle": "From the middle", "from-both-sides": "From both sides", "turn-over": "Turn over",
  "slow-zoom": "Slow zoom", tour: "Tour", "close-ups": "Close-ups", "on-the-beat": "On the beat", "trading-places": "Trading places", "gentle-float": "Gentle float", light: "Light",
};
const notes: Record<VideoLook, string> = {
  "fly-in": "the photos come in from below.", "one-by-one": "each photo grows in its place.", "dealt-out": "a pile of photos is dealt out like cards.", dropped: "photos fall onto the page like prints.",
  "from-the-middle": "photos grow from the middle outwards.", "from-both-sides": "rows slide in from the left and the right.", "turn-over": "photos turn over like cards.", "slow-zoom": "it starts close and ends wide.",
  tour: "the camera goes from photo to photo.", "close-ups": "some photos are large first, one after the other.", "on-the-beat": "two beats a second, for music that you add later.",
  "trading-places": "photos swap places and go back.", "gentle-float": "all photos move a little.", light: "only light and shadow move.",
};

/** A small collage that shows each look well, however many photos the real one has. */
const canvas: CanvasSize = { width: 96, height: 72 };
export const samplePlacements: Placements = Float32Array.from([
  [4, 4, 34, 20], [40, 4, 18, 20], [60, 4, 32, 20],
  [4, 26, 40, 20], [46, 26, 46, 20],
  [4, 48, 20, 20], [26, 48, 34, 20], [62, 48, 30, 20],
].flat());
const COUNT = samplePlacements.length / 4;
const SECONDS = 5;
/** So that photos are sharp when they are close. */
const SAMPLE_SCALE = 2;
const MS_BETWEEN = 1000 / 24;
/** Of the light, for the bands of shadow in its tile. */
const BANDS = 3;
const reasonsAgainst = (look: VideoLook, picture: Picture, isPhotomosaic: boolean): string | undefined => {
  if (look === "light" && !picture.light) return "First add Light and shadow";
  if (isPhotomosaic && notInPhotomosaics.has(look)) return "Not for a photomosaic";
  if (picture.collage.layout.kind === "shape" && notInShapes.has(look)) return "Not for photos in a shape";
  return undefined;
};

export interface VideoLookTiles {
  readonly chosen: VideoLook;
  /** For the collage as it is now. The tiles in sight move until `rest`. */
  show(picture: Picture, isPhotomosaic: boolean): void;
  rest(): void;
}

/** `drawSamples` draws the first photos of the collage at the places, on the color of a tile. */
export function createVideoLookTiles(drawSamples: (canvas: CanvasSize, placements: Placements, scale: number) => Promise<ImageData | undefined>): VideoLookTiles {
  const strip = document.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#video-look")!;
  const groupChoice = document.querySelector<HTMLElementTagNameMap["ui-segmented-control"]>("#video-look-group")!;
  const note = document.querySelector("#video-look-note")!;
  const wantsLessMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const scale = Math.max(1, Math.min(2, devicePixelRatio));
  const tiles = (Object.keys(groups) as Group[]).flatMap((group) => groups[group].map((look) => {
    const item = document.createElement("ui-segmented-control-item");
    item.setAttribute("value", look);
    const picture = Object.assign(document.createElement("canvas"), { width: canvas.width * scale, height: canvas.height * scale, ariaHidden: "true" });
    const name = Object.assign(document.createElement("span"), { textContent: names[look] });
    const reason = Object.assign(document.createElement("span"), { className: "note" });
    item.append(picture, name, reason);
    return { look, group, item, reason, context: picture.getContext("2d")!, isInSight: false, at: undefined as ((second: number) => VideoStill) | undefined };
  }));
  strip.append(...tiles.map(({ item }) => item));
  const chosen = () => strip.value as VideoLook;
  const groupOf = (look: VideoLook) => tiles.find((tile) => tile.look === look)!.group;
  let shown: AbortController | undefined;
  let samples: ImageBitmap | undefined;

  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) tiles.find(({ item }) => item === target)!.isInSight = isIntersecting;
  }, { root: strip });
  for (const { item } of tiles) seen.observe(item);

  // The end fades only while more of them follow.
  const noteMore = () => strip.toggleAttribute("data-more", strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1);
  strip.addEventListener("scroll", noteMore, { passive: true });
  new ResizeObserver(noteMore).observe(strip);
  turnWheelSideways(strip);

  /** With its name, because another group can be open. */
  const showNote = () => (note.textContent = `${names[chosen()]}: ${notes[chosen()]}`);

  function showGroup(group: Group): void {
    groupChoice.value = group;
    for (const tile of tiles) {
      tile.item.hidden = tile.group !== group;
      tile.item.toggleAttribute("disabled", tile.item.hidden || tile.reason.textContent !== ""); // So the arrow keys skip it.
    }
    strip.scrollLeft = 0;
    noteMore();
    if (groupOf(chosen()) === group) tiles.find(({ look }) => look === chosen())!.item.scrollIntoView({ inline: "nearest", block: "nearest" });
  }

  function draw({ context, look, at }: (typeof tiles)[number], second: number): void {
    if (!samples) return;
    const still = at!(second);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    context.clearRect(0, 0, context.canvas.width, context.canvas.height);
    const whole = () => context.drawImage(samples!, 0, 0, canvas.width, canvas.height);
    if (still.whole < 1) {
      const { zoom, fixed, placements, angles } = still;
      context.setTransform(scale * zoom, 0, 0, scale * zoom, fixed.x * (1 - zoom) * scale, fixed.y * (1 - zoom) * scale);
      for (const photo of still.order ?? angles.keys()) {
        const [x, y, width, height] = placements.subarray(photo * 4) as unknown as [number, number, number, number];
        const [left, top, wide, high] = samplePlacements.subarray(photo * 4) as unknown as [number, number, number, number];
        context.save();
        context.translate(x + width / 2, y + height / 2);
        context.rotate((angles[photo]! * Math.PI) / 180);
        context.drawImage(samples, left * scale * SAMPLE_SCALE, top * scale * SAMPLE_SCALE, wide * scale * SAMPLE_SCALE, high * scale * SAMPLE_SCALE, -width / 2, -height / 2, width, height);
        context.restore();
      }
      context.fillStyle = "#cfc9be";
      for (const { x, y, width, height } of still.backs ?? []) context.fillRect(x - width / 2, y - height / 2, width, height);
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.globalAlpha = still.whole;
    if (still.whole > 0) whole();
    context.globalAlpha = 1;
    if (look === "light") drawBands(context, still);
  }

  /** The shadow of blinds, which is told apart also this small. It moves more than on the collage. */
  function drawBands(context: CanvasRenderingContext2D, { light }: VideoStill): void {
    const across = (light?.x ?? 0) * 260 + (light?.turn ?? 0) * 2;
    context.globalCompositeOperation = "source-atop";
    context.fillStyle = "rgb(0 0 0 / 0.5)";
    context.transform(1, 0, -0.5, 1, across, 0);
    for (let band = -1; band <= BANDS; band++) context.fillRect((band * canvas.width) / BANDS + 14, 0, canvas.width / BANDS / 2, canvas.height);
    context.globalCompositeOperation = "source-over";
  }

  async function move({ signal }: AbortController): Promise<void> {
    const image = await drawSamples(canvas, samplePlacements, scale * SAMPLE_SCALE);
    if (!image || signal.aborted) return;
    samples = await createImageBitmap(image);
    if (signal.aborted) return;
    for (const tile of tiles) draw(tile, 0);
    const begunAt = performance.now();
    let last = begunAt;
    while (!signal.aborted) {
      if (wantsLessMotion.matches) {
        for (const tile of tiles) draw(tile, 0);
        await new Promise((resolve) => {
          wantsLessMotion.addEventListener("change", resolve, { once: true, signal });
          signal.addEventListener("abort", resolve, { once: true });
        });
      }
      const now = await new Promise<number>(requestAnimationFrame); // Not while the page is hidden.
      if (signal.aborted) return;
      if (now - last < MS_BETWEEN) continue;
      last = now;
      const second = Math.max(0, (now - begunAt) / 1000) % SECONDS;
      for (const tile of tiles) if (tile.isInSight && !tile.item.hidden) draw(tile, tile.reason.textContent ? 0 : second);
    }
  }

  groupChoice.addEventListener("valuechange", ({ detail }) => showGroup(detail.value as Group));
  strip.addEventListener("valuechange", () => queueMicrotask(showNote));

  return {
    get chosen() {
      return chosen();
    },
    show(picture, isPhotomosaic) {
      const light: ShadeKind = picture.light?.kind ?? "palm";
      for (const tile of tiles) {
        tile.reason.textContent = reasonsAgainst(tile.look, picture, isPhotomosaic) ?? "";
        tile.at = movement(tile.look, { canvas, placements: samplePlacements, angles: new Float32Array(COUNT), seconds: SECONDS, light, hasTexts: false, hasStickers: false, focus: { left: 60, top: 4, right: 92, bottom: 24 } });
      }
      if (tiles.find(({ look }) => look === chosen())!.reason.textContent) {
        showGroup("arrive"); // One that is off can't be chosen.
        strip.value = "fly-in";
      }
      showNote();
      showGroup(groupOf(chosen()));
      shown?.abort();
      shown = new AbortController();
      void move(shown).catch((error: unknown) => console.warn("The looks have no picture:", error));
    },
    rest() {
      shown?.abort();
      shown = undefined;
    },
  };
}
