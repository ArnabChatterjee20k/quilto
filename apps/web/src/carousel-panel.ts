import { coverCrop } from "@quilto/engine";
import type { Thumbnail } from "@quilto/engine";
import { carouselDesigns, carouselMoods } from "@quilto/engine/carousel";
import type { CarouselDesign, CarouselMood } from "@quilto/engine/carousel";
import type { BackgroundPictures } from "./background-pictures.ts";
import { titleOfCarousel, withCarousel } from "./carousel.ts";
import type { KnownForCarousel } from "./carousel.ts";
import { canvasOf, photoIdsOfAllPages } from "./collage-choices.ts";
import type { CollageChoices } from "./collage-choices.ts";
import { cssColor } from "./collage-frame.ts";
import type { Editing } from "./editing.ts";
import { choicesOfPage, pageCount } from "./pages.ts";
import type { PhotoDates } from "./photo-dates.ts";
import { bitmapOf } from "./photo-sample.ts";
import { onOpenOrClose } from "./section-opening.ts";
import { setText } from "./set-text.ts";
import { drawStickers } from "./sticker-drawing.ts";
import { loadStickers } from "./later-stickers.ts";
import { drawTexts } from "./text-drawing.ts";
import { loadTextFonts } from "./text-fonts.ts";
import { stickersOnPage, textsOnPage } from "./things-across.ts";

export interface CarouselPanel {
  /** Call it after every change, and when photos or their dates have come. */
  show(choices: CollageChoices): void;
}

/** What the panel needs of the collage. */
export interface CollageForCarousel extends Omit<KnownForCarousel, "takenAt"> {
  /** The choices with everything a page needs when it isn't open any more. */
  choicesNow(): CollageChoices;
  sampleOf(photoId: string): Thumbnail | undefined;
  readonly isImporting: boolean;
  /** All photos have another place. */
  noteNewPlaces(): void;
}

const SLIDES_IN_PREVIEW = 3;
/** Of one slide, in pixels of the page. */
const PREVIEW_HEIGHT = 112;
/** While somebody types, the previews wait for this long. */
const REST_MS = 300;

export function createCarouselPanel(editing: Editing, collage: CollageForCarousel, dates: PhotoDates, backgrounds: Pick<BackgroundPictures, "drawWhole">, announce: (text: string) => void): CarouselPanel {
  const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
  const section = element<HTMLDetailsElement>("carousel-section");
  const title = element<HTMLInputElement>("carousel-title");
  const list = element("carousel-designs");
  const hint = element("carousel-hint");
  let resting: ReturnType<typeof setTimeout> | undefined;
  let drawnFor: readonly unknown[] = [];
  /** Counts up, so that previews that were begun for something else stop. */
  let round = 0;
  let isChoosing = false;

  const known: KnownForCarousel = {
    photoOf: collage.photoOf, facesOf: collage.facesOf,
    takenAt(photoId) {
      const date = dates.of(photoId);
      return date && !date.isOfFile ? date.at : undefined; // Copying changes the dates of files.
    },
  };

  const buttons = carouselDesigns.map((design) => {
    const [button, picture, name] = [document.createElement("button"), document.createElement("canvas"), document.createElement("span")];
    button.type = "button";
    picture.ariaHidden = "true";
    name.textContent = design.name;
    const says = document.createElement("small");
    says.id = `carousel-${design.id}-says`;
    says.textContent = design.way.says;
    button.ariaLabel = design.name;
    button.setAttribute("aria-describedby", says.id);
    button.append(picture, name, says);
    button.addEventListener("click", () => void choose(design));
    return { design, button, picture };
  });
  list.append(...buttons.map(({ button }) => button));

  let mood: CarouselMood | undefined;
  const moodButtons = [undefined, ...carouselMoods].map((each) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = each ?? "All";
    button.ariaPressed = `${each === mood}`;
    button.addEventListener("click", () => {
      mood = each;
      for (const { button, each } of moodButtons) button.ariaPressed = `${each === mood}`;
      for (const { button, design } of buttons) button.hidden = mood !== undefined && !design.moods.includes(mood);
      drawnFor = []; // Those that were hidden have no picture yet.
      show(editing.choices);
    });
    return { button, each };
  });
  element("carousel-moods").append(...moodButtons.map(({ button }) => button));

  const hasPhotos = (choices: CollageChoices) => photoIdsOfAllPages(choices).length > 1;

  async function choose(design: CarouselDesign): Promise<void> {
    if (isChoosing || !hasPhotos(editing.choices)) return;
    isChoosing = true;
    try {
      dates.find(photoIdsOfAllPages(editing.choices));
      // The size of the title follows from its letters.
      await Promise.all([loadTextFonts([{ font: design.title.font, words: title.value }]).catch(() => {}), untilDatesAreKnown()]);
      if (!hasPhotos(editing.choices)) return;
      editing.change("Carousel", withCarousel(collage.choicesNow(), design, title.value, known));
      collage.noteNewPlaces();
      announce(`${design.name}: your photos are on ${pageCount(editing.choices)} slides now. Page 1 is open.`);
    } finally {
      isChoosing = false;
    }
    show(editing.choices);
  }

  async function untilDatesAreKnown(): Promise<void> {
    while (dates.isReading) await new Promise((resolve) => setTimeout(resolve, 50));
  }

  function show(choices: CollageChoices): void {
    const isPossible = hasPhotos(choices) && !collage.isImporting;
    for (const { button } of buttons) if (button.disabled === isPossible) button.disabled = !isPossible;
    setText(hint, hasPhotos(choices) ? choices.areThingsAcross && choices.pages ? "Added photos since? Choose a design again, and all of them get a place." : "Slides that belong together. Photos and the title go on from one to the next." : "Add at least 2 photos to make a carousel.");
    if (!section.open || !isPossible) return;
    const words = titleOfCarousel(choices);
    if (words && title.value === "" && document.activeElement !== title) title.value = words.replaceAll("\n", " ");
    const needed = [photoIdsOfAllPages(choices).join(), choices.size, choices.keepBackground && choices.background, title.value, dates.isReading];
    if (needed.every((one, i) => one === drawnFor[i])) return;
    drawnFor = needed;
    dates.find(photoIdsOfAllPages(choices));
    void drawPreviews();
  }

  /** One after the other, so that nothing else waits for them. */
  async function drawPreviews(): Promise<void> {
    const now = ++round;
    for (const preview of buttons) {
      await new Promise((resolve) => setTimeout(resolve));
      if (now !== round || !section.open) return;
      if (preview.button.hidden) continue;
      await drawPreview(preview, () => now === round).catch(() => {}); // Its name still says which one it is.
    }
  }

  async function drawPreview({ design, picture }: (typeof buttons)[number], isWanted: () => boolean): Promise<void> {
    await Promise.all([title.value.trim() && loadTextFonts([{ font: design.title.font, words: title.value }]).catch(() => {}), loadStickers(design.things).catch(() => {})]);
    if (!isWanted()) return;
    const all = withCarousel(editing.choices, design, title.value, known);
    const canvas = canvasOf(all.size), count = pageCount(all), shown = Math.min(count, SLIDES_IN_PREVIEW);
    const height = Math.round(PREVIEW_HEIGHT * Math.min(2, devicePixelRatio)), width = Math.round((height * canvas.width) / canvas.height);
    const behind = await Promise.all(Array.from({ length: shown }, (_, index) => backgrounds.drawWhole(all.background, canvas, { width, height }, undefined, { index, count })));
    if (!isWanted()) return behind.forEach((bitmap) => bitmap?.close());
    [picture.width, picture.height] = [width * shown, height];
    const context = picture.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    for (let index = 0; index < shown; index++) {
      const page = choicesOfPage(all, index);
      const view = { scale: width / canvas.width, offsetX: width * index, offsetY: 0 };
      context.save();
      context.beginPath();
      context.rect(width * index, 0, width, height);
      context.clip();
      if (behind[index]) context.drawImage(behind[index]!, width * index, 0);
      behind[index]?.close();
      const left = page.edges?.left;
      const over = left?.from?.tiles.find(({ photoId }) => photoId === left.photoId);
      for (const tile of [...page.arrangement!.tiles, ...(over ? [{ ...over, x: over.x - canvas.width }] : [])]) {
        const sample = collage.sampleOf(tile.photoId);
        context.save();
        context.translate(view.offsetX + (tile.x + canvas.width / 2) * view.scale, (tile.y + canvas.height / 2) * view.scale);
        context.rotate((tile.angle * Math.PI) / 180);
        drawPhoto(context, sample, tile.width * view.scale, tile.height * view.scale, design, width / 1000);
        context.restore();
      }
      drawStickers(context, stickersOnPage(page), canvas, view);
      drawTexts(context, textsOnPage(page), canvas, view);
      context.restore();
    }
    // Where one slide ends.
    context.fillStyle = "rgb(127 127 127 / 0.55)";
    for (let index = 1; index < shown; index++) context.fillRect(width * index - 0.5, 0, 1, height);
  }

  title.addEventListener("input", () => {
    clearTimeout(resting);
    resting = setTimeout(() => show(editing.choices), REST_MS);
  });
  onOpenOrClose(section, () => {
    if (!section.open) return;
    drawnFor = [];
    show(editing.choices);
  });

  return { show };
}

/** With its frame as a plain edge, around the middle of the context. */
function drawPhoto(context: CanvasRenderingContext2D, sample: Thumbnail | undefined, width: number, height: number, { photoStyle: { frame }, corners }: CarouselDesign, unit: number): void {
  const edge = frame ? frame.width * unit : 0;
  if (frame) {
    context.fillStyle = "color" in frame && frame.color && frame.kind !== "tape" ? cssColor(frame.color) : frame.kind === "film" ? "#161413" : "#ffffff";
    context.fillRect(-width / 2, -height / 2, width, height);
  }
  const [across, down] = [Math.max(1, width - edge * 2), Math.max(1, height - edge * 2)];
  context.beginPath();
  context.roundRect(-across / 2, -down / 2, across, down, corners * unit);
  context.clip();
  context.fillStyle = "#9a9a9a";
  context.fillRect(-across / 2, -down / 2, across, down);
  if (!sample) return;
  const bitmap = bitmapOf(sample);
  const [x, y, partWidth, partHeight] = coverCrop(sample.width, sample.height, across, down, undefined, "rectangle");
  context.drawImage(bitmap, x, y, partWidth, partHeight, -across / 2, -down / 2, across, down);
  bitmap.close();
}
