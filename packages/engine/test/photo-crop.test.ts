import { describe, expect, it } from "vitest";
import { coverCrop, movePhotoInFrame, photoZoomLimits, usablePhotoZoom, wholePhotoPlacement, zoomPhotoInFrame } from "../src/index.ts";
import type { FaceBox, Outline, Photo, PhotoCrop } from "../src/index.ts";

const sizes = [[4000, 3000], [3000, 4000], [1, 5000], [5000, 1], [12000, 2000], [100, 100]] as const;
const frames = [[300, 200], [200, 300], [250, 250], [2000, 3], [3, 2000]] as const;
const bad = [NaN, Infinity, -Infinity, -3, 0, 1e39];
const view = { scale: 0.7, offsetX: 40, offsetY: -9 };

describe("coverCrop with faces", () => {
  const face = (x: number, y: number, width: number, height: number): FaceBox => ({ x, y, width, height });
  const shown = (faces: FaceBox[], [width, height]: readonly number[] = [3000, 4000], ratio = 3 / 2, outline: Outline = "rectangle") => {
    const [x, y, partWidth, partHeight] = coverCrop(width!, height!, ratio, 1, { zoom: 1, faces }, outline);
    return { left: x / width!, top: y / height!, right: (x + partWidth) / width!, bottom: (y + partHeight) / height! };
  };
  const holds = (part: ReturnType<typeof shown>, { x, y, width, height }: FaceBox) =>
    part.left <= x + 1e-9 && part.right >= x + width - 1e-9 && part.top <= y + 1e-9 && part.bottom >= y + height - 1e-9;

  it("keeps a face whole wherever it is, in every frame it fits", () => {
    for (const size of [[3000, 4000], [4000, 3000], [2000, 2000]])
      for (const ratio of [1 / 2, 1, 3 / 2, 2])
        for (let x = 0; x <= 0.8; x += 0.1) for (let y = 0; y <= 0.8; y += 0.1) {
          const found = face(x, y, 0.2, 0.2);
          expect(holds(shown([found], size, ratio), found)).toBe(true);
        }
  });

  it("changes nothing when the usual part has the face with some room, or when there are none", () => {
    const usual = coverCrop(3000, 4000, 3, 2, undefined, "rectangle");
    expect(coverCrop(3000, 4000, 3, 2, { zoom: 1, faces: [face(0.4, 0.25, 0.2, 0.2)] }, "rectangle")).toEqual(usual);
    expect(coverCrop(3000, 4000, 3, 2, { zoom: 1, faces: [] }, "rectangle")).toEqual(usual);
  });

  it("leaves room below faces that are low in their photo, when asked to", () => {
    const partOf = (faces: FaceBox[], hasRoomBelow: boolean, [width, height]: readonly number[] = [900, 1200], ratio = 1.8, outline: Outline = "rectangle") => {
      const [, y, , part] = coverCrop(width!, height!, ratio, 1, { zoom: 1, faces, hasRoomBelow }, outline);
      return { top: y / height!, bottom: (y + part) / height!, length: part / height! };
    };
    const two = [face(0.2, 0.5, 0.22, 0.2), face(0.55, 0.47, 0.22, 0.2)];
    const [before, after] = [partOf(two, false), partOf(two, true)];
    expect(before.bottom - 0.7).toBeLessThan(0.03);
    expect(after.bottom - 0.7).toBeGreaterThan(0.06);
    expect(0.47 - after.top).toBeGreaterThan(0.2 * 0.35 - 1e-9); // With their hair.
    // At the end of the photo there is no more.
    expect(partOf([face(0.3, 0.78, 0.2, 0.2)], true).bottom).toBeCloseTo(1);
    // One that is high enough stays.
    expect(partOf([face(0.4, 0.12, 0.2, 0.2)], true)).toEqual(partOf([face(0.4, 0.12, 0.2, 0.2)], false));
  });

  it("cuts no face and no hair for that room", () => {
    let last = 3, moved = 0;
    const random = (from: number, to: number) => from + ((last = (last * 48271) % 2147483647) / 2147483647) * (to - from);
    for (let i = 0; i < 3000; i++) {
      const faces = Array.from({ length: 1 + (i % 4) }, () => face(random(0, 0.6), random(0, 0.7), random(0.05, 0.4), random(0.05, 0.3))).sort((one, other) => other.width * other.height - one.width * one.height);
      const ratio = random(0.6, 3), outline = (["rectangle", "circle", "hexagon"] as const)[i % 3]!;
      const [without, now] = [false, true].map((hasRoomBelow) => {
        const [, y, , part] = coverCrop(900, 1200, ratio, 1, { zoom: 1, faces, hasRoomBelow }, outline);
        return [y / 1200, (y + part) / 1200] as const;
      }) as [readonly [number, number], readonly [number, number]];
      if (now[0] !== without[0]) moved++;
      expect(now[0]).toBeGreaterThanOrEqual(without[0]);
      const large = faces.filter(({ height }) => height >= faces[0]!.height / 2);
      for (const { y, height } of large) for (const top of [y, y - 0.35 * height]) if (without[0] <= top && without[1] >= y + height) expect(now[0], `${i}`).toBeLessThanOrEqual(top + 1e-9);
      for (const { y, height } of faces) if (without[0] <= y && without[1] >= y + height) expect(now[0] <= y + 1e-9 && now[1] >= y + height - 1e-9, `${i}`).toBe(true);
    }
    expect(moved).toBeGreaterThan(300);
  });

  it("shows eyes and mouth of a face that is larger than the frame", () => {
    for (const ratio of [3 / 2, 2]) {
      const { top, bottom } = shown([face(0.1, 0.1, 0.8, 0.8)], [3000, 4000], ratio);
      expect(top).toBeLessThan(0.1 + 0.8 * 0.35);
      expect(bottom).toBeGreaterThan(0.1 + 0.8 * 0.7);
    }
  });

  it("keeps the largest face, and the next ones that fit with it", () => {
    const [large, near, far] = [face(0.1, 0.6, 0.3, 0.25), face(0.6, 0.45, 0.15, 0.12), face(0.4, 0, 0.1, 0.1)];
    const part = shown([large, far, near]);
    expect([large, near, far].map((one) => holds(part, one))).toEqual([true, true, false]);
  });

  it("keeps a face away from the curve of a circle and the corners of a hexagon", () => {
    for (const outline of ["circle", "hexagon"] as const) for (const y of [0.1, 0.45, 0.65]) {
      const one = face(0.35, y, 0.3, 0.25);
      const { left, top, right, bottom } = shown([one], [3000, 4500], 1, outline);
      for (const down of [one.y, one.y + one.height]) for (const across of [one.x, one.x + one.width])
        expect(Math.hypot((across - left) / (right - left) - 0.5, (down - top) / (bottom - top) - 0.5)).toBeLessThan(0.5);
    }
  });

  it("lets a person's own point win, in the direction that was chosen", () => {
    const faces = [face(0.4, 0.8, 0.2, 0.2)];
    expect(coverCrop(3000, 4000, 3, 2, { zoom: 1, y: 0, faces }, "rectangle")).toEqual(coverCrop(3000, 4000, 3, 2, { zoom: 1, y: 0 }, "rectangle"));
    expect(movePhotoInFrame({ id: "a", width: 3000, height: 4000, crop: { zoom: 1, faces } }, { width: 300, height: 200 }, 0, view, 0, 10, "rectangle")).not.toHaveProperty("faces");
  });

  it("zooms in without a jump", () => {
    const faces = [face(0.7, 0.7, 0.2, 0.2), face(0, 0.5, 0.1, 0.1)];
    for (const [frameWidth, frameHeight] of frames) {
      let before = coverCrop(3000, 4000, frameWidth, frameHeight, { zoom: 1, faces }, "rectangle");
      for (let zoom = 1.01; zoom <= 8; zoom *= 1.01) {
        const next = coverCrop(3000, 4000, frameWidth, frameHeight, { zoom, faces }, "rectangle");
        expect(Math.abs(next[0] - before[0])).toBeLessThan(40);
        expect(Math.abs(next[1] - before[1])).toBeLessThan(40);
        before = next;
      }
    }
  });

  it("never leaves the photo, whatever boxes it gets", () => {
    const numbers = [-2, 0, 0.5, 1, 3];
    for (const [width, height] of sizes) for (const [frameWidth, frameHeight] of frames)
      for (const x of numbers) for (const size of [0, 0.3, 2, 50]) {
        const [left, top, partWidth, partHeight] = coverCrop(width, height, frameWidth, frameHeight, { zoom: 1.5, faces: [face(x, x, size, size), face(0.2, 0.9, size, 0.1)] }, "rectangle");
        expect(left).toBeGreaterThanOrEqual(0);
        expect(top).toBeGreaterThanOrEqual(0);
        expect(left + partWidth).toBeLessThanOrEqual(width * (1 + 1e-9));
        expect(top + partHeight).toBeLessThanOrEqual(height * (1 + 1e-9));
      }
  });
});

describe("coverCrop", () => {
  it("shows the usual part without a crop, and at zoom 1 without a point", () => {
    for (const [width, height] of sizes)
      for (const [frameWidth, frameHeight] of frames) {
        const usual = coverCrop(width, height, frameWidth, frameHeight, undefined, "rectangle");
        expect(coverCrop(width, height, frameWidth, frameHeight, { zoom: 1 }, "rectangle")).toEqual(usual);
        expect(usual[0]).toBe((width - usual[2]) / 2);
        expect(usual[1]).toBeCloseTo(Math.min((height - usual[3]) / 3, height * 0.08), 9);
      }
  });

  it("keeps a head near the top of an upright photo, however wide the frame is", () => {
    // A standing person: the head goes from 10% to 25% of the height.
    for (const [width, height] of [[1080, 1920], [2000, 3000], [3000, 4000]] as const)
      for (const shape of [1, 3 / 2, 16 / 9, 2]) {
        const [, top, , shownHeight] = coverCrop(width, height, shape, 1, undefined, "rectangle");
        expect(top / height).toBeLessThan(0.1);
        expect((top + shownHeight) / height).toBeGreaterThan(0.25);
      }
  });

  it("zooms in from the usual part without a jump, and stays inside it", () => {
    for (const [width, height] of sizes)
      for (const [frameWidth, frameHeight] of frames) {
        let [, top, , shownHeight] = coverCrop(width, height, frameWidth, frameHeight, undefined, "rectangle");
        for (let zoom = 1.01; zoom <= 8; zoom *= 1.01) {
          const [, nextTop, , nextHeight] = coverCrop(width, height, frameWidth, frameHeight, { zoom }, "rectangle");
          expect(nextTop).toBeGreaterThanOrEqual(top - 1e-9 * height);
          expect(nextTop + nextHeight).toBeLessThanOrEqual(top + shownHeight + 1e-9 * height);
          expect(nextTop - top).toBeLessThan(height * 0.01);
          [top, shownHeight] = [nextTop, nextHeight];
        }
      }
  });

  it("always fills the frame without stretching, whatever is asked for", () => {
    const points = [undefined, 0, 0.1, 0.5, 0.9, 1, ...bad];
    for (const [width, height] of sizes)
      for (const [frameWidth, frameHeight] of frames)
        for (const zoom of [1, 1.3, 4, 8, 1000, ...bad])
          for (const x of points) for (const y of points) {
            const [left, top, shownWidth, shownHeight] = coverCrop(width, height, frameWidth, frameHeight, { zoom, x, y } as PhotoCrop, "rectangle");
            const problem = `${width}x${height} in ${frameWidth}x${frameHeight}, zoom ${zoom} at ${x}, ${y}: ${[left, top, shownWidth, shownHeight]}`;
            if (!(left >= 0 && top >= 0 && shownWidth > 0 && shownHeight > 0)) expect.fail(problem);
            if (left + shownWidth > width * (1 + 1e-12) || top + shownHeight > height * (1 + 1e-12)) expect.fail(problem);
            if (Math.abs(shownWidth / shownHeight / (frameWidth / frameHeight) - 1) > 1e-9) expect.fail(problem);
          }
  });

  it("keeps the chosen point in the middle, or in view near the photo's edge, in every frame", () => {
    for (const [frameWidth, frameHeight] of frames)
      for (const x of [0, 0.2, 0.5, 0.97]) for (const y of [0.03, 0.4, 1]) {
        const [left, top, width, height] = coverCrop(4000, 3000, frameWidth, frameHeight, { zoom: 2, x, y }, "rectangle");
        expect(x * 4000).toBeGreaterThanOrEqual(left - 1e-9);
        expect(x * 4000).toBeLessThanOrEqual(left + width + 1e-9);
        expect(y * 3000).toBeGreaterThanOrEqual(top - 1e-9);
        expect(y * 3000).toBeLessThanOrEqual(top + height + 1e-9);
      }
    const [left, top, width, height] = coverCrop(4000, 3000, 200, 200, { zoom: 2, x: 0.4, y: 0.6 }, "rectangle");
    expect(left + width / 2).toBeCloseTo(1600, 9);
    expect(top + height / 2).toBeCloseTo(1800, 9);
  });

  it("gives the same part of any copy of the photo", () => {
    const crop = { zoom: 2.5, x: 0.3, y: 0.8 };
    coverCrop(4000, 3000, 210, 160, crop, "rectangle").forEach((value, i) => expect(coverCrop(400, 300, 210, 160, crop, "rectangle")[i]! * 10).toBeCloseTo(value, 8));
  });

  it("limits the zoom", () => {
    expect([undefined, 0, NaN, 0.5, 3, 99, Infinity].map((zoom) => usablePhotoZoom(zoom === undefined ? undefined : { zoom })))
      .toEqual([1, 1, 1, 1, 3, photoZoomLimits.max, photoZoomLimits.max]);
  });
});

describe("movePhotoInFrame", () => {
  /** Where a point of the photo is on screen, relative to the frame's center. */
  function onScreen(photo: Photo, frame: { width: number; height: number }, angle: number, scale: number, x: number, y: number) {
    const [left, top, width, height] = coverCrop(photo.width, photo.height, frame.width, frame.height, photo.crop, "rectangle");
    const across = ((x * photo.width - left) / width - 0.5) * frame.width * scale;
    const down = ((y * photo.height - top) / height - 0.5) * frame.height * scale;
    const radians = angle * Math.PI / 180;
    return { x: across * Math.cos(radians) - down * Math.sin(radians), y: across * Math.sin(radians) + down * Math.cos(radians) };
  }

  it("keeps the photo under the pointer, turned and at any view zoom", () => {
    const frame = { width: 300, height: 200 };
    for (const crop of [{ zoom: 3 }, { zoom: 4, x: 0.5, y: 0.5 }])
      for (const angle of [0, 30, 90, -135, 180])
        for (const scale of [0.05, 1, 12]) {
          const photo = { id: "a", width: 4000, height: 3000, crop };
          const [dx, dy] = [17 * scale, -11 * scale];
          const before = onScreen(photo, frame, angle, scale, 0.45, 0.4);
          const moved = movePhotoInFrame(photo, frame, angle, { ...view, scale }, dx, dy, "rectangle");
          const after = onScreen({ ...photo, crop: moved }, frame, angle, scale, 0.45, 0.4);
          expect(after.x - before.x).toBeCloseTo(dx, 6);
          expect(after.y - before.y).toBeCloseTo(dy, 6);
          expect(moved.zoom).toBe(crop.zoom);
        }
  });

  it("stops at the photo's edge, and comes back from there in the next drag", () => {
    const photo = { id: "a", width: 4000, height: 3000, crop: { zoom: 2 } };
    const frame = { width: 400, height: 300 };
    const atEdge = movePhotoInFrame(photo, frame, 0, view, 1e6, 1e6, "rectangle");
    expect(coverCrop(4000, 3000, 400, 300, atEdge, "rectangle").slice(0, 2)).toEqual([0, 0]);
    const back = movePhotoInFrame({ ...photo, crop: atEdge }, frame, 0, view, -7, 0, "rectangle");
    expect(coverCrop(4000, 3000, 400, 300, back, "rectangle")[0]).toBeCloseTo(7 / view.scale * 5, 9);
  });

  it("keeps the edge it was dragged to in every other frame shape and at every higher zoom", () => {
    for (const [width, height] of sizes)
      for (const [frameWidth, frameHeight] of frames)
        for (const zoom of [1, 1.5, 3])
          for (const side of [1, -1]) {
            const photo = { id: "a", width, height, crop: { zoom } };
            const [, , shownWidth, shownHeight] = coverCrop(width, height, frameWidth, frameHeight, photo.crop, "rectangle");
            // Far enough to reach the edge, and far beyond it.
            for (const far of [1.01, 50]) {
              const moved = movePhotoInFrame(photo, { width: frameWidth, height: frameHeight }, 0, { ...view, scale: 1 },
                side * far * width * frameWidth / shownWidth, side * far * height * frameHeight / shownHeight, "rectangle");
              for (const [otherWidth, otherHeight] of frames) for (const more of [1, 2, 8]) {
                const [left, top, partWidth, partHeight] = coverCrop(width, height, otherWidth, otherHeight, { ...moved, zoom: more }, "rectangle");
                const problem = JSON.stringify({ width, height, frameWidth, frameHeight, zoom, side, moved, otherWidth, otherHeight, more });
                if (shownWidth < width) expect(side > 0 ? left : width - left - partWidth, problem).toBeCloseTo(0, 6);
                if (shownHeight < height) expect(side > 0 ? top : height - top - partHeight, problem).toBeCloseTo(0, 6);
              }
            }
          }
  });

  it("takes null for unset, as a saved collage can have it", () => {
    const saved = JSON.parse('{ "zoom": 1.5, "x": null, "y": null }') as PhotoCrop;
    expect(coverCrop(4000, 3000, 200, 200, saved, "rectangle")).toEqual(coverCrop(4000, 3000, 200, 200, { zoom: 1.5 }, "rectangle"));
    expect(movePhotoInFrame({ id: "a", width: 4000, height: 3000, crop: saved }, { width: 200, height: 200 }, 0, view, 0, 0, "rectangle")).toEqual({ zoom: 1.5 });
  });

  it("leaves a direction alone that has nothing to move, so another frame shape still shows heads", () => {
    const photo = { id: "a", width: 4000, height: 3000 };
    const moved = movePhotoInFrame(photo, { width: 200, height: 200 }, 0, view, 20, 15, "rectangle");
    expect(moved.x).toBeLessThan(0.5);
    expect("y" in moved).toBe(false);
    expect(coverCrop(4000, 3000, 400, 100, moved, "rectangle")[1]).toBe(coverCrop(4000, 3000, 400, 100, undefined, "rectangle")[1]);
    const upright = movePhotoInFrame({ id: "a", width: 3000, height: 4000, crop: { zoom: 1, x: 0.9 } }, { width: 200, height: 200 }, 90, view, 20, 15, "rectangle");
    expect(upright.x).toBe(0.9);
    expect(upright.y).toBeGreaterThan(0);
  });

  it("changes nothing without a movement, and stays usable with broken input", () => {
    const crop = { zoom: 2, x: 0.01 };
    expect(movePhotoInFrame({ id: "a", width: 400, height: 300, crop }, { width: 40, height: 30 }, 45, view, 0, 0, "rectangle")).toEqual(crop);
    for (const value of bad) {
      for (const [size, frame, angle, scale, move] of [
        [value, 30, 0, 1, 5], [300, value, 0, 1, 5], [300, 30, value, 1, 5], [300, 30, 0, value, 5], [300, 30, 0, 1, value],
      ] as const) {
        const moved = movePhotoInFrame({ id: "a", width: size, height: 300, crop: { zoom: 2 } }, { width: frame, height: 30 }, angle, { ...view, scale }, move, move, "rectangle");
        const shown = coverCrop(400, 300, 50, 40, moved, "rectangle");
        expect(shown.every(Number.isFinite) && shown[0] >= 0 && shown[0] + shown[2] <= 400, JSON.stringify([size, frame, angle, scale, move, moved])).toBe(true);
      }
    }
  });
});

describe("zoomPhotoInFrame", () => {
  /** The place in the photo that is at a point on screen, from the middle of the frame. */
  const placeAt = (photo: Photo, frame: { width: number; height: number }, angle: number, at: { x: number; y: number }) => {
    const [x, y, width, height] = coverCrop(photo.width, photo.height, frame.width, frame.height, photo.crop, "rectangle");
    const radians = (-angle * Math.PI) / 180;
    const across = (at.x * Math.cos(radians) - at.y * Math.sin(radians)) / view.scale;
    const down = (at.x * Math.sin(radians) + at.y * Math.cos(radians)) / view.scale;
    return [x + (across / frame.width + 0.5) * width, y + (down / frame.height + 0.5) * height];
  };

  it("keeps what is under the pointer there, turned or not, and comes back when it is undone", () => {
    const frame = { width: 300, height: 200 };
    for (const crop of [undefined, { zoom: 2, x: 0.4, y: 0.55 }]) for (const angle of [0, 30, -90, 180]) for (const at of [{ x: 0, y: 0 }, { x: 40, y: -25 }]) {
      const photo: Photo = { id: "a", width: 4000, height: 3000, ...(crop && { crop }) };
      const nearer = { ...photo, crop: zoomPhotoInFrame(photo, frame, angle, view, 1.7, at, "rectangle") };
      expect(nearer.crop.zoom).toBeCloseTo((crop?.zoom ?? 1) * 1.7, 9);
      const [before, after] = [placeAt(photo, frame, angle, at), placeAt(nearer, frame, angle, at)];
      after.forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 6));
      const back = { ...photo, crop: zoomPhotoInFrame(nearer, frame, angle, view, 1 / 1.7, at, "rectangle") };
      placeAt(back, frame, angle, at).forEach((value, i) => expect(value).toBeCloseTo(before[i]!, 6));
    }
  });

  it("stays within the limits and gives usable numbers, whatever is asked for", () => {
    for (const [width, height] of sizes) for (const [frameWidth, frameHeight] of frames)
      for (const factor of [0.01, 1, 3, 1000, ...bad]) for (const at of [{ x: 0, y: 0 }, { x: 1e4, y: -1e4 }]) {
        const { zoom, x, y } = zoomPhotoInFrame({ id: "a", width, height, crop: { zoom: 2, x: 0.1 } }, { width: frameWidth, height: frameHeight }, 20, view, factor, at, "rectangle");
        expect(zoom).toBeGreaterThanOrEqual(photoZoomLimits.min);
        expect(zoom).toBeLessThanOrEqual(photoZoomLimits.max);
        for (const point of [x ?? 0, y ?? 0]) if (!(point >= 0 && point <= 1)) expect.fail(`${point}`);
      }
  });
});

describe("photos in hexagons and circles", () => {
  it("lie where they are drawn, and move and zoom from there", () => {
    const [frame, size] = [[100, 50, 200, 250] as const, { width: 200, height: 250 }];
    for (const outline of ["hexagon", "circle"] as const) for (const crop of [undefined, { zoom: 2 }]) {
      const photo: Photo = { id: "a", width: 1000, height: 4000, ...(crop && { crop }) };
      const [, top, , height] = coverCrop(photo.width, photo.height, size.width, size.height, photo.crop, outline);
      const [, y, , wholeHeight] = wholePhotoPlacement(photo, frame, 0, outline);
      expect((frame[1] - y) / wholeHeight).toBeCloseTo(top / photo.height, 9);
      const moved = coverCrop(photo.width, photo.height, size.width, size.height, movePhotoInFrame(photo, size, 0, view, 0, -20, outline), outline);
      expect(moved[1] - top).toBeCloseTo((20 / view.scale / size.height) * height, 6);
      const nearer = coverCrop(photo.width, photo.height, size.width, size.height, zoomPhotoInFrame(photo, size, 0, view, 1.5, { x: 0, y: 0 }, outline), outline);
      expect(nearer[1] + nearer[3] / 2).toBeCloseTo(top + height / 2, 6);
    }
  });
});

describe("wholePhotoPlacement", () => {
  it("has the frame's part of the photo exactly over the frame", () => {
    for (const angle of [0, 37, -90]) for (const crop of [undefined, { zoom: 3, x: 0.2, y: 0.9 }]) {
      const photo: Photo = { id: "a", width: 4000, height: 3000, ...(crop && { crop }) };
      const frame = [100, 50, 200, 250] as const;
      const [x, y, width, height] = wholePhotoPlacement(photo, frame, angle, "rectangle");
      expect(width / height).toBeCloseTo(4 / 3, 9);
      // From the photo's middle to the middle of the part that shows, turned.
      const [partX, partY, partWidth, partHeight] = coverCrop(4000, 3000, 200, 250, crop, "rectangle");
      expect(width / 4000).toBeCloseTo(200 / partWidth, 9);
      const [dx, dy] = [(partX + partWidth / 2 - 2000) * (width / 4000), (partY + partHeight / 2 - 1500) * (width / 4000)];
      const radians = (angle * Math.PI) / 180;
      expect(x + width / 2 + dx * Math.cos(radians) - dy * Math.sin(radians)).toBeCloseTo(200, 6);
      expect(y + height / 2 + dx * Math.sin(radians) + dy * Math.cos(radians)).toBeCloseTo(175, 6);
    }
  });
});
