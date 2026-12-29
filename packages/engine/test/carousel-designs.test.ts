import { describe, expect, it } from "vitest";
import { carouselDesigns, carouselMoods, MOST_SLIDES, placeCarousel } from "../src/carousel-designs.ts";
import type { PhotoOfCarousel } from "../src/carousel-designs.ts";

const canvas = { width: 1080, height: 1350 };
const photosOf = (count: number): readonly PhotoOfCarousel[] => Array.from({ length: count }, (_, i) => ({ id: `photo-${i}`, width: [300, 200, 400, 300][i % 4]!, height: [200, 300, 225, 300][i % 4]! }));

describe("carousel designs", () => {
  it("have ids and names of their own", () => {
    expect(new Set(carouselDesigns.map(({ id }) => id)).size).toBe(carouselDesigns.length);
    expect(new Set(carouselDesigns.map(({ name }) => name)).size).toBe(carouselDesigns.length);
  });

  it("has at least four for each mood", () => {
    for (const mood of carouselMoods) expect([mood, carouselDesigns.filter(({ moods }) => moods.includes(mood)).length >= 4]).toEqual([mood, true]);
  });

  describe.each(carouselDesigns.map((design) => [design.name, design] as const))("%s", (_, design) => {
    it.each([2, 3, 4, 5, 7, 10, 22, 61, 300, 1000])("places every one of %i photos once, on slides that all have some", (count) => {
      for (const hasTitle of [false, true]) {
        const { slides, title, things } = placeCarousel(design, photosOf(count), canvas, hasTitle);
        expect(slides.length).toBeGreaterThan(1);
        expect(slides.length).toBeLessThanOrEqual(MOST_SLIDES);
        expect(slides.flatMap(({ photos }) => photos.map(({ photoId }) => photoId)).toSorted()).toEqual(photosOf(count).map(({ id }) => id).toSorted());
        slides.forEach(({ photos, goesOver }, i) => {
          expect(photos.length).toBeGreaterThan(0);
          for (const { x, y, width, height } of photos) {
            expect(Math.min(width, height)).toBeGreaterThan(5);
            expect([x > 0, x <= canvas.width + 1e-6, y > 0, y < canvas.height]).toEqual([true, true, true, true]);
          }
          if (!goesOver) return;
          expect(i).toBeLessThan(slides.length - 1);
          expect(photos.at(-1)).toMatchObject({ photoId: goesOver });
          const { x, width } = photos.at(-1)!;
          expect([x <= canvas.width, x + width / 2 > canvas.width]).toEqual([true, true]);
        });
        expect(title !== undefined).toBe(hasTitle);
        if (title) expect(title.slide).toBeLessThan(slides.length - 1);
        for (const { slide } of things) expect(slide).toBeLessThan(slides.length);
      }
    });

    it("keeps photos off the title", () => {
      const { slides, title } = placeCarousel(design, photosOf(22), canvas, true);
      const [top, bottom] = [(title!.y - title!.height * 0.3) * canvas.height, (title!.y + title!.height * 0.3) * canvas.height];
      for (const { photos } of [slides[title!.slide]!, slides[title!.slide + 1]!]) {
        for (const { y, height } of photos) expect(y + height / 2 <= top || y - height / 2 >= bottom).toBe(true);
      }
    });

    it("lies the same way for the same photos", () => {
      expect(placeCarousel(design, photosOf(13), canvas, true)).toEqual(placeCarousel(design, photosOf(13), canvas, true));
    });
  });

  it("lets people lead, in the place that is seen first", () => {
    for (const design of carouselDesigns.filter(({ way }) => "opening" in way)) {
      const photos = photosOf(12).map((photo, i) => ({ ...photo, width: 300, height: 300, hasFace: i === 1 }));
      const [first] = placeCarousel(design, photos, canvas, false).slides;
      const largest = first!.photos.reduce((best, photo) => (photo.width * photo.height > best.width * best.height ? photo : best));
      expect([design.name, largest.photoId]).toEqual([design.name, "photo-1"]);
    }
  });

  it("lets a photo without a face in the middle go over the cut", () => {
    const loud = carouselDesigns.find(({ id }) => id === "comic-strip")!;
    const photos = photosOf(12).map((photo, i) => ({ ...photo, width: 300, height: 200, hasFaceInMiddle: i % 4 !== 1 }));
    const over = placeCarousel(loud, photos, canvas, false).slides.flatMap(({ goesOver }) => goesOver ?? []);
    expect(over.length).toBeGreaterThan(0);
    for (const id of over) expect(photos.find((photo) => photo.id === id)!.hasFaceInMiddle).toBe(false);
  });
});
