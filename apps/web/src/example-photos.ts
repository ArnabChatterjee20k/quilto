import { THUMBNAIL_SIZE } from "@quilto/renderer";
import type { Photo } from "@quilto/engine";

export interface ExamplePhoto extends Photo {
  readonly bitmap: ImageBitmap;
}

type Draw = (width: number, height: number) => void;

/** The drawings of the start page as photos, for a design that has none. Loaded only when somebody opens a link to one. */
export function examplePhotos(): readonly ExamplePhoto[] {
  const canvas = new OffscreenCanvas(1, 1), context = canvas.getContext("2d", { willReadFrequently: true })!;
  const sky = (top: string, bottom: string): Draw => (width, height) => {
    const colors = context.createLinearGradient(0, 0, width * 0.3, height);
    colors.addColorStop(0, top);
    colors.addColorStop(1, bottom);
    context.fillStyle = colors;
    context.fillRect(0, 0, width, height);
  };
  /** In parts of the picture's width and height. A circle has its radius in parts of the shorter side. */
  const round = (color: string, x: number, y: number, radius: number, high?: number): Draw => (width, height) => {
    const shorter = Math.min(width, height);
    context.fillStyle = color;
    context.beginPath();
    context.ellipse(x * width, y * height, high === undefined ? radius * shorter : radius * width, high === undefined ? radius * shorter : high * height, 0, 0, Math.PI * 2);
    context.fill();
  };
  const block = (color: string, x: number, y: number, right: number): Draw => (width, height) => {
    context.fillStyle = color;
    context.fillRect(x * width, y * height, (right - x) * width, (1 - y) * height);
  };
  const hills = (top: string, bottom: string, sun: string, near: string, far: string) => [sky(top, bottom), round(sun, 0.3, 0.28, 0.13), round(far, 0.88, 1.12, 0.85, 0.62), round(near, 0.15, 1.08, 0.7, 0.48)];
  const person = (top: string, bottom: string, hair: string, skin: string, coat: string) => [sky(top, bottom), round(coat, 0.5, 1.08, 0.44, 0.44), round(hair, 0.5, 0.39, 0.28), round(skin, 0.5, 0.44, 0.22)];
  const petals = [[0.5, 0.26], [0.68, 0.4], [0.61, 0.63], [0.39, 0.63], [0.32, 0.4]] as const;
  const scenes: readonly (readonly Draw[])[] = [
    [sky("#f6b48a", "#e9785e"), block("#2f5d73", 0, 0.54, 1), block("#234c61", 0, 0.78, 1), round("#ffe9c4", 0.68, 0.4, 0.15)],
    person("#e8f1ef", "#a9d3ea", "#2f5b45", "#8a573c", "#5d8f5a"),
    hills("#a9d3ea", "#e8f1ef", "#fff6d8", "#2f5b45", "#5d8f5a"),
    [sky("#2f5d73", "#173a4c"), ...petals.map(([x, y], i) => round(i % 2 ? "#f6b48a" : "#e9785e", x, y, 0.2)), round("#ffe9c4", 0.5, 0.46, 0.12)],
    person("#f6e7df", "#e9c9d3", "#5b2438", "#d99e78", "#a8485c"),
    hills("#e9c9d3", "#f6e7df", "#f3c79f", "#5b2438", "#a8485c"),
    [sky("#2a3560", "#6a5a94"), round("#ffdf9a", 0.78, 0.2, 0.08), block("#15192f", 0.08, 0.42, 0.24), block("#15192f", 0.58, 0.42, 0.8), block("#e8a05c", 0.26, 0.58, 0.52), block("#e8a05c", 0.82, 0.58, 0.97)],
  ];
  // Twelve make a shape or a row of strips look as it does with real photos.
  return [0, 1, 2, 3, 4, 5, 6, 2, 1, 0, 5, 3].map((scene, i) => {
    const isUpright = scene === 1 || scene === 3 || scene === 4;
    [canvas.width, canvas.height] = isUpright ? [THUMBNAIL_SIZE * 0.75, THUMBNAIL_SIZE] : [THUMBNAIL_SIZE, THUMBNAIL_SIZE * 0.75];
    const { width, height } = canvas;
    for (const draw of scenes[scene]!) draw(width, height);
    return { id: `example-${i}`, width, height, bitmap: canvas.transferToImageBitmap() };
  });
}
