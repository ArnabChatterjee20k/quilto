import {
  along, downTheWall, drawBranch, drawLeaf, drawLine, drawStem, fadedAtEdge, fillAround, fillPoints, fromCorner, inRoom, lighter, numbersFrom, room, slanted, together,
} from "./shade-drawing.ts";
import type { Context, Cover, Curve, Pair, Shade, Sheet } from "./shade-drawing.ts";
import { SHEET_UNITS, sheetCorner } from "./light-and-shadow.ts";
import type { LaterShadeKind } from "./light-and-shadow.ts";

const FULL = Math.PI * 2;

function fillRound(context: Context, x: number, y: number, across: number, down = across, turn = 0): void {
  context.beginPath();
  context.ellipse(x, y, across, down, turn, 0, FULL);
  context.fill();
}

/** Two layers of leaves from the corner: near ones that get softer away from it, and far ones. */
function hanging(sheet: Sheet, near: (context: Context) => void, far: (context: Context) => void, [sharp, soft, farthest]: readonly [number, number, number]): (softness: number) => Cover {
  const [front, back] = [sheet.shape(sheetCorner, near), sheet.shape(sheetCorner, far)];
  return (softness) => fadedAtEdge(sheet, together(sheet.penumbra(front, sharp * softness, soft * softness, fromCorner(0.85)), lighter(sheet.blurred(back, farthest * softness), 0.8)));
}

/** Narrow leaves in pairs, and an olive here and there. */
function drawOlive(context: Context, curve: Curve, seed: number, pairs: number, size: number, twigs = 0): void {
  const next = numbersFrom(seed);
  drawStem(context, curve, twigs ? 0.007 : 0.0035, 0.0016);
  for (let i = 1; i <= pairs; i++) {
    const part = (i - 0.4) / pairs, { x, y, angle } = along(curve, part);
    if (twigs && i % Math.ceil(pairs / (twigs + 1)) === 0) {
      const side = i % 2 ? 1 : -1, away = angle + side * 0.6, long = size * 3.6 * (1.15 - part * 0.6);
      const at = (ahead: number, aside: number): Pair => [x + Math.cos(away) * long * ahead - Math.sin(away) * aside * long, y + Math.sin(away) * long * ahead + Math.cos(away) * aside * long];
      drawOlive(context, [at(0, 0), at(0.35, side * 0.05), at(0.7, side * 0.02), at(1, side * -0.1)], seed * 5 + i, 8, size * 0.88);
    }
    for (const side of [-1, 1]) {
      const long = size * (0.75 + next() * 0.45) * (1.05 - 0.35 * part), away = angle + side * (0.55 + next() * 0.4);
      drawLeaf(context, x, y, away, long, long * (0.075 + 0.075 * next()), side * -0.06 + (next() - 0.5) * 0.12, 0.45);
      if (next() < 0.17) {
        const [atX, atY] = [x + Math.cos(away + side * 0.7) * size * 0.32, y + Math.sin(away + side * 0.7) * size * 0.32];
        drawLine(context, x, y, atX, atY, 0.0018);
        fillRound(context, atX, atY, size * 0.17, size * 0.125, away + side * 0.7);
      }
    }
  }
  const end = along(curve, 1);
  drawLeaf(context, end.x, end.y, end.angle, size * 0.8, size * 0.09, 0.05, 0.45);
}

/** Round leaves in pairs, smaller towards the tip. */
function drawEucalyptus(context: Context, curve: Curve, seed: number, pairs: number, size: number): void {
  const next = numbersFrom(seed);
  drawStem(context, curve, 0.0055, 0.0015);
  for (let i = 0; i <= pairs; i++) {
    const part = (i + 0.3) / (pairs + 0.3), { x, y, angle } = along(curve, Math.min(1, part));
    for (const side of [-1, 1]) {
      const wide = size * (1.05 - 0.66 * part) * (0.85 + next() * 0.3), away = angle + side * (1.25 - 0.55 * part + (next() - 0.5) * 0.35), narrow = 0.5 + next() * 0.45;
      const [atX, atY] = [x + Math.cos(away) * wide * 1.12, y + Math.sin(away) * wide * 1.12];
      drawLine(context, x, y, atX, atY, 0.0018);
      fillRound(context, atX, atY, wide, wide * narrow, away);
    }
  }
}

/** A cane with its joints, and a fan of leaves at some of them. */
function drawBamboo(context: Context, from: Pair, to: Pair, width: number, joints: number, seed: number, fans: readonly (readonly [joint: number, side: number])[]): void {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]), long = Math.hypot(to[0] - from[0], to[1] - from[1]), each = long / joints;
  context.save();
  context.translate(...from);
  context.rotate(angle);
  context.lineCap = "butt";
  for (let i = 0; i < joints; i++) {
    drawLine(context, i * each + 0.0016, 0, (i + 1) * each - 0.0016, 0, width);
    for (const side of [-1, 1]) fillRound(context, (i + 1) * each - side * 0.004, 0, 0.0032, width * 0.6);
  }
  context.restore();
  const next = numbersFrom(seed);
  for (const [joint, side] of fans) {
    const [x, y] = [from[0] + (to[0] - from[0]) * (joint / joints), from[1] + (to[1] - from[1]) * (joint / joints)];
    const twig: Curve = [[x, y], [x + side * 0.04, y - 0.03], [x + side * 0.1, y - 0.025], [x + side * (0.14 + next() * 0.04), y + 0.015]];
    drawStem(context, twig, 0.0034, 0.0014);
    for (const [part, count] of [[0.55, 3], [1, 5]] as const) for (let i = 0; i < count; i++) {
      const at = along(twig, part), size = 0.11 + next() * 0.055;
      drawLeaf(context, at.x, at.y, Math.PI / 2 - side * (0.95 - (i / (count - 1)) * 1.55 + (next() - 0.5) * 0.2), size, size * (0.07 + next() * 0.045), side * 0.08, 0.3);
    }
  }
}

/** A long leaf that the wind has torn along its veins. */
function drawBanana(context: Context, curve: Curve, half: number, seed: number, tears: number): void {
  const next = numbersFrom(seed), steps = 60;
  for (const side of [-1, 1]) {
    const cuts = Array.from({ length: tears }, (_, i) => (i + 0.6 + next() * 0.6) / (tears + 0.6)).filter((at) => at < 0.95);
    context.beginPath();
    const spine = Array.from({ length: steps + 1 }, (_, i) => along(curve, i / steps));
    const edgeAt = (part: number): Pair => {
      const { x, y, angle } = along(curve, part), wide = half * Math.min(1, part * 7) ** 0.6 * (1 - part ** 2.6) ** 0.8 * (1 + 0.03 * Math.sin(part * 40 + seed));
      const away = angle + side * 1.25;
      return [x + Math.cos(away) * wide, y + Math.sin(away) * wide];
    };
    for (const { x, y } of spine) context.lineTo(x, y);
    for (let i = steps; i >= 0; i--) context.lineTo(...edgeAt(i / steps));
    context.closePath();
    context.fill();
    context.save();
    context.globalCompositeOperation = "destination-out";
    for (const at of cuts) {
      const deep = 0.45 + next() * 0.5, { x, y } = along(curve, Math.max(0, at - 0.01)), open = 0.012 + next() * 0.026;
      const [one, other] = [edgeAt(at), edgeAt(Math.min(1, at + open))];
      const inside: Pair = [x + (one[0] - x) * (1 - deep), y + (one[1] - y) * (1 - deep)];
      const beyond = ([ex, ey]: Pair): Pair => [ex + (ex - x) * 0.1, ey + (ey - y) * 0.1];
      fillPoints(context, [inside, beyond(one), beyond(other)]);
    }
    context.restore();
  }
  context.save();
  context.globalCompositeOperation = "destination-out";
  context.globalAlpha = 0.65;
  for (const side of [-0.0085, 0.0085]) for (let i = 0; i < steps; i++) { // Light along both sides of the thick rib.
    const [from, to] = [along(curve, i / steps), along(curve, (i + 1) / steps)];
    drawLine(context, from.x - Math.sin(from.angle) * side, from.y + Math.cos(from.angle) * side, to.x - Math.sin(to.angle) * side, to.y + Math.cos(to.angle) * side, 0.006 * (1 - i / steps));
  }
  context.restore();
  drawStem(context, curve, 0.013, 0.002);
}

/** Five petals with a notch each. Seen from the side when `tilt` is small. */
function drawBlossom(context: Context, x: number, y: number, size: number, turn: number, tilt: number): void {
  context.save();
  context.translate(x, y);
  context.rotate(turn);
  context.scale(1, tilt);
  for (let i = 0; i < 5; i++) {
    context.save();
    context.rotate((i / 5) * FULL);
    context.beginPath();
    context.moveTo(size * 0.1, 0);
    context.bezierCurveTo(size * 0.3, -size * 0.5, size * 0.85, -size * 0.52, size, -size * 0.13);
    context.lineTo(size * 0.86, 0);
    context.lineTo(size, size * 0.13);
    context.bezierCurveTo(size * 0.85, size * 0.52, size * 0.3, size * 0.5, size * 0.1, 0);
    context.fill();
    context.restore();
  }
  context.globalCompositeOperation = "destination-out";
  context.globalAlpha = 0.7;
  for (let i = 0; i < 5; i++) drawLine(context, 0, 0, Math.cos((i / 5) * FULL + 0.63) * size * 0.75, Math.sin((i / 5) * FULL + 0.63) * size * 0.75, size * 0.05);
  context.restore();
}

function drawCherry(context: Context, curve: Curve, seed: number, clusters: number, size: number, twigs = 0): void {
  const next = numbersFrom(seed);
  drawStem(context, curve, twigs ? 0.011 : 0.005, 0.0022);
  for (let i = 1; i <= clusters; i++) {
    const part = i / clusters, { x, y, angle } = along(curve, part), side = i % 2 ? 1 : -1;
    if (i <= twigs) {
      const away = angle + side * 0.65, long = 0.22 + next() * 0.1;
      const at = (ahead: number, aside: number): Pair => [x + Math.cos(away) * long * ahead - Math.sin(away) * aside * long, y + Math.sin(away) * long * ahead + Math.cos(away) * aside * long];
      drawCherry(context, [at(0, 0), at(0.3, side * 0.06), at(0.7, side * -0.03), at(1, side * 0.05)], seed * 3 + i, 4, size * 0.9);
    }
    for (let k = 0; k < 3; k++) {
      const away = angle + side * (0.5 + k * 0.75) + (next() - 0.5) * 0.5, long = size * (0.7 + next() * 0.9), big = size * (0.75 + next() * 0.35);
      const [atX, atY] = [x + Math.cos(away) * long, y + Math.sin(away) * long];
      drawLine(context, x, y, atX, atY, 0.0017);
      if (next() < 0.22) drawLeaf(context, atX, atY, away, big * 0.8, big * 0.3, 0, 0.55); // A bud.
      else drawBlossom(context, atX, atY, big, next() * FULL, 0.55 + next() * 0.45);
    }
  }
}

/** Grows up from 0, 0. */
function drawFlower(context: Context, x: number, height: number, lean: number, kind: number, next: () => number): void {
  const stem: Curve = [[x, 0.1], [x + lean * 0.1, -height * 0.4], [x + lean * 0.4, -height * 0.75], [x + lean, -height]];
  drawStem(context, stem, 0.0048, 0.0024);
  const head = along(stem, 1);
  if (kind === 0) { // A daisy, seen a little from below.
    const petals = 13, size = 0.043 + next() * 0.014;
    context.save();
    context.translate(head.x, head.y);
    context.rotate(head.angle + Math.PI / 2);
    context.scale(1, 0.72);
    for (let i = 0; i < petals; i++) drawLeaf(context, 0, 0, (i / petals) * FULL, size, size * 0.13, 0, 0.62);
    fillRound(context, 0, 0, size * 0.33);
    context.restore();
  } else if (kind === 1) { // The head of a poppy after its bloom.
    fillRound(context, head.x, head.y - 0.012, 0.0125, 0.017);
    context.fillRect(head.x - 0.013, head.y - 0.034, 0.026, 0.006);
  } else if (kind === 2) { // A flat head of many small blossoms.
    for (let i = -4; i <= 4; i++) {
      const [atX, atY] = [head.x + i * 0.011, head.y - 0.035 + Math.abs(i) * 0.0028];
      drawLine(context, head.x, head.y, atX, atY, 0.0014);
      for (let k = 0; k < 5; k++) fillRound(context, atX + (next() - 0.5) * 0.013, atY + (next() - 0.5) * 0.009, 0.0032);
    }
  } else if (kind === 3) { // Lavender.
    for (let i = 0; i < 13; i++) for (const side of [-1, 1]) {
      const at = along(stem, 1 - i * 0.021);
      drawLeaf(context, at.x, at.y, at.angle + side * 0.75, 0.0135 * (0.6 + Math.min(1, i / 4) * 0.6), 0.0055, 0, 0.5);
    }
  } else { // Grass with its seeds.
    for (let i = 0; i < 12; i++) {
      const at = along(stem, 1 - i * 0.03);
      drawLeaf(context, at.x, at.y, at.angle + (i % 2 ? 0.35 : -0.35), 0.02, 0.0032, 0, 0.4);
    }
  }
  if (kind < 4) for (let i = 0; i < 3; i++) {
    const at = along(stem, 0.35 + i * 0.16), long = 0.05 + next() * 0.035;
    drawLeaf(context, at.x, at.y, at.angle + (i % 2 ? 0.7 : -0.7), long, long * (kind === 1 ? 0.18 : 0.09), i % 2 ? -0.15 : 0.15);
  }
}

/** Panes of a window as light. `points` go around it on the wall. */
function lightThrough(sheet: Sheet, draw: (context: Context) => void): Cover {
  return sheet.shape(room, (context) => {
    fillAround(context);
    draw(context);
  });
}
const around = (at: (across: number, down: number) => Pair, x: number, y: number, across: number, down: number, from = 0, to = FULL, count = 48): Pair[] =>
  Array.from({ length: count + 1 }, (_, i) => at(x + Math.cos(from + ((to - from) * i) / count) * across, y + Math.sin(from + ((to - from) * i) / count) * down));

/**
 * Light that waves of water or glass gather into bright lines: many rays, each bent by how steep the surface is where it goes through.
 * `bend` is how far that moves a ray, one for each color. 1 is as bright as without the surface.
 */
function gathered(sheet: Sheet, waves: readonly (readonly [towards: number, length: number, height: number, shift: number])[], bends: readonly number[]): Cover[] {
  const { side } = sheet, step = SHEET_UNITS / side, rays = side * 2, reach = Math.ceil(side * 0.12), first = -reach * 2, count = rays - first * 2;
  const parts = waves.map(([towards, length, height, shift]) => {
    const [kx, ky] = [(Math.cos(towards) * FULL) / length, (Math.sin(towards) * FULL) / length];
    const at = (turn: (angle: number) => number) => Float32Array.from({ length: count }, (_, i) => turn((kx * (first + i + 0.5) * step) / 2));
    return { across: kx * height, down: ky * height, ky, shift, cos: at(Math.cos), sin: at(Math.sin) };
  });
  const covers = bends.map(() => new Float32Array(side ** 2) as Cover), share = (side / rays) ** 2;
  const [across, down] = [new Float32Array(count), new Float32Array(count)];
  for (let j = first; j < first + count; j++) {
    const y = (j + 0.5) / 2;
    across.fill(0);
    down.fill(0);
    for (const wave of parts) {
      const [cos, sin] = [Math.cos(wave.ky * y * step + wave.shift), Math.sin(wave.ky * y * step + wave.shift)];
      for (let i = 0; i < count; i++) {
        const slope = wave.cos[i]! * cos - wave.sin[i]! * sin;
        across[i]! += wave.across * slope;
        down[i]! += wave.down * slope;
      }
    }
    for (let k = 0; k < bends.length; k++) {
      const cover = covers[k]!, far = bends[k]! / step;
      for (let i = 0; i < count; i++) {
        const atX = (first + i + 0.5) / 2 - 0.5 - across[i]! * far, atY = y - 0.5 - down[i]! * far, left = Math.floor(atX), top = Math.floor(atY);
        if (left < 0 || top < 0 || left >= side - 1 || top >= side - 1) continue;
        const u = atX - left, v = atY - top, at = top * side + left;
        cover[at]! += share * (1 - u) * (1 - v);
        cover[at + 1]! += share * u * (1 - v);
        cover[at + side]! += share * (1 - u) * v;
        cover[at + side + 1]! += share * u * v;
      }
    }
  }
  return covers;
}
/** From how bright it is to how much is covered. The brightest lines are ten times brighter than the rest, which nothing can show. */
const unlit = (light: Cover, ambient: number, gain: number): Cover => light.map((bright) => 1 - Math.min(1, ambient + (1 - ambient) * (1 - Math.exp(-Math.max(0, bright - 0.35) * gain))));

type Colors = readonly [Cover, Cover, Cover];
/** Lamps of any color in a dim room. `glow` gives the light at a place for red, green and blue. */
function lamps(sheet: Sheet, ambient: number, shapes: readonly (readonly [cover: Cover, color: readonly [number, number, number]])[]): Colors {
  return [0, 1, 2].map((channel) => {
    const light: Cover = new Float32Array(sheet.side ** 2).fill(ambient);
    for (const [cover, color] of shapes) for (let i = 0; i < light.length; i++) light[i]! += cover[i]! * color[channel as 0]! * (1 - ambient);
    return light.map((bright) => 1 - Math.min(1, bright));
  }) as unknown as Colors;
}

/** A cat that sits with its back to the room. Stands on 0, 0 and is 1 high to its ears. */
function drawCat(context: Context): void {
  context.beginPath();
  context.moveTo(-0.2, 0);
  context.bezierCurveTo(-0.33, -0.06, -0.31, -0.3, -0.2, -0.45);
  context.bezierCurveTo(-0.13, -0.55, -0.12, -0.6, -0.12, -0.66);
  context.lineTo(0.12, -0.66);
  context.bezierCurveTo(0.12, -0.6, 0.13, -0.55, 0.2, -0.45);
  context.bezierCurveTo(0.31, -0.3, 0.33, -0.06, 0.2, 0);
  context.closePath();
  context.fill();
  context.beginPath(); // The head with both ears.
  context.moveTo(-0.17, -0.74);
  context.bezierCurveTo(-0.18, -0.84, -0.18, -0.93, -0.155, -1);
  context.bezierCurveTo(-0.11, -0.97, -0.08, -0.93, -0.055, -0.895);
  context.quadraticCurveTo(0, -0.91, 0.055, -0.895);
  context.bezierCurveTo(0.08, -0.93, 0.11, -0.97, 0.155, -1);
  context.bezierCurveTo(0.18, -0.93, 0.18, -0.84, 0.17, -0.74);
  context.bezierCurveTo(0.16, -0.6, -0.16, -0.6, -0.17, -0.74);
  context.fill();
  drawStem(context, [[0.17, -0.05], [0.42, 0.04], [0.5, -0.02], [0.52, 0.2]], 0.085, 0.07);
  drawStem(context, [[0.52, 0.2], [0.53, 0.33], [0.46, 0.4], [0.4, 0.34]], 0.07, 0.045);
}

/** Sits on 0, 0 and looks to the right. About 1 long. */
function drawBird(context: Context, x: number, y: number, size: number, looks: number, tilt: number): void {
  context.save();
  context.translate(x, y);
  context.scale(size * looks, size);
  context.rotate(tilt);
  for (const leg of [-0.05, 0.06]) drawLine(context, leg, 0, leg, -0.14, 0.025);
  context.beginPath();
  context.moveTo(-0.72, 0.12); // The tail.
  context.lineTo(-0.62, 0.17);
  context.bezierCurveTo(-0.42, 0, -0.3, -0.06, -0.12, -0.08);
  context.bezierCurveTo(0.14, -0.08, 0.29, -0.24, 0.29, -0.42);
  context.bezierCurveTo(0.3, -0.47, 0.33, -0.5, 0.35, -0.52);
  context.lineTo(0.5, -0.55); // The beak.
  context.lineTo(0.36, -0.6);
  context.bezierCurveTo(0.32, -0.72, 0.13, -0.74, 0.06, -0.6);
  context.bezierCurveTo(0, -0.48, -0.16, -0.42, -0.28, -0.28);
  context.bezierCurveTo(-0.42, -0.14, -0.55, 0, -0.72, 0.12);
  context.fill();
  context.restore();
}
function drawFlyingBird(context: Context, x: number, y: number, size: number, turn: number): void {
  context.save();
  context.translate(x, y);
  context.rotate(turn);
  context.scale(size, size);
  context.beginPath();
  context.moveTo(0.5, 0.02);
  context.bezierCurveTo(0.4, -0.08, 0.24, -0.09, 0.16, -0.08);
  context.bezierCurveTo(0.12, -0.4, -0.1, -0.7, -0.4, -0.86);
  context.bezierCurveTo(-0.28, -0.56, -0.2, -0.3, -0.16, -0.05);
  context.lineTo(-0.62, -0.13);
  context.lineTo(-0.46, 0.01);
  context.lineTo(-0.62, 0.13);
  context.lineTo(-0.16, 0.07);
  context.bezierCurveTo(-0.16, 0.3, -0.24, 0.5, -0.34, 0.66);
  context.bezierCurveTo(-0.06, 0.52, 0.12, 0.34, 0.16, 0.08);
  context.bezierCurveTo(0.26, 0.1, 0.42, 0.1, 0.5, 0.02);
  context.fill();
  context.restore();
}

export const laterShades: Readonly<Record<LaterShadeKind, Shade>> = {
  olive: (sheet) => hanging(sheet,
    (context) => drawOlive(context, [[0.05, -0.02], [-0.2, 0.02], [-0.42, 0.17], [-0.68, 0.24]], 4, 17, 0.088, 4),
    (context) => {
      drawOlive(context, [[0.04, 0.2], [-0.08, 0.3], [-0.2, 0.46], [-0.24, 0.68]], 9, 13, 0.08, 2);
      drawOlive(context, [[-0.36, -0.08], [-0.5, -0.03], [-0.68, 0], [-0.84, 0.05]], 6, 11, 0.075, 1);
    }, [0.0028, 0.0085, 0.012]),
  eucalyptus: (sheet) => hanging(sheet,
    (context) => {
      drawEucalyptus(context, [[0.03, -0.08], [-0.14, 0.06], [-0.32, 0.18], [-0.56, 0.38]], 3, 13, 0.052);
      drawEucalyptus(context, [[-0.18, -0.12], [-0.4, -0.02], [-0.56, 0.02], [-0.8, 0.12]], 8, 11, 0.044);
    },
    (context) => drawEucalyptus(context, [[0.06, 0.06], [-0.04, 0.24], [-0.12, 0.42], [-0.2, 0.66]], 5, 12, 0.05), [0.003, 0.01, 0.012]),
  bamboo: (sheet) => hanging(sheet,
    (context) => {
      drawBamboo(context, [-0.13, -0.34], [-0.2, 1.05], 0.026, 7, 3, [[2, -1], [3, 1], [4, -1]]);
      drawBamboo(context, [-0.33, -0.34], [-0.3, 1.05], 0.018, 8, 12, [[2, -1], [3, -1]]);
    },
    (context) => {
      drawBamboo(context, [-0.03, -0.34], [-0.05, 1.05], 0.03, 6, 5, [[3, -1]]);
      drawBamboo(context, [-0.52, -0.34], [-0.42, 1.05], 0.02, 7, 22, [[2, -1], [4, 1]]);
    }, [0.003, 0.0085, 0.013]),
  banana: (sheet) => hanging(sheet,
    (context) => drawBanana(context, [[0.06, -0.02], [-0.16, -0.01], [-0.44, 0.1], [-0.6, 0.38]], 0.125, 2, 11),
    (context) => drawBanana(context, [[0.1, 0.28], [0, 0.36], [-0.1, 0.52], [-0.12, 0.82]], 0.11, 7, 9), [0.003, 0.0085, 0.012]),
  cherry: (sheet) => hanging(sheet,
    (context) => drawCherry(context, [[0.05, 0], [-0.18, 0.02], [-0.42, 0.18], [-0.66, 0.2]], 7, 8, 0.034, 5),
    (context) => {
      drawCherry(context, [[0.05, 0.22], [-0.05, 0.32], [-0.16, 0.42], [-0.2, 0.6]], 4, 6, 0.032, 2);
      const next = numbersFrom(3); // Petals on their way down.
      for (let i = 0; i < 14; i++) drawLeaf(context, -0.95 + next() * 0.85, 0.3 + next() * 0.5, next() * FULL, 0.024, 0.0095, 0.1, 0.6);
    }, [0.0026, 0.0075, 0.01]),
  wildflowers(sheet) {
    const ground = { x: room.x, y: room.y + 2 / 3 };
    const meadow = (seed: number, count: number, tallest: number) => (context: Context) => {
      const next = numbersFrom(seed);
      for (let i = 0; i < count; i++) {
        const x = -0.2 + ((i + next() * 0.8) / count) * SHEET_UNITS, away = Math.abs(x - 0.72); // Lower where the light comes from.
        drawFlower(context, x, tallest * (0.45 + 0.55 * Math.min(1, away * 1.3)) * (0.6 + next() * 0.45), 0.03 + (next() - 0.5) * 0.09, Math.floor(next() * 5), next);
      }
      for (let i = 0; i < count * 2; i++) {
        const long = tallest * (0.15 + next() * 0.3);
        drawLeaf(context, -0.2 + next() * SHEET_UNITS, 0.1, -Math.PI / 2 + (next() - 0.4) * 0.7, long + 0.1, 0.004, (next() - 0.3) * 0.25, 0.3);
      }
    };
    const [near, far] = [sheet.shape(ground, meadow(5, 15, 0.56)), sheet.shape(ground, meadow(19, 9, 0.6))];
    const up = (_: number, y: number) => (ground.y - y) / 0.5;
    return (softness) => together(sheet.penumbra(near, 0.0026 * softness, 0.005 * softness, up), lighter(sheet.blurred(far, 0.01 * softness), 0.5));
  },
  arch(sheet) {
    const at = slanted(0.33, 0.03, 0.5, 0.62, 0.17, 0.07), round = 0.36;
    const wall = lightThrough(sheet, (context) => {
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
        const [left, right, top, bottom] = [i / 2 + 0.02, (i + 1) / 2 - 0.02, round + 0.012 + (j * (1 - round)) / 3, round - 0.012 + ((j + 1) * (1 - round)) / 3];
        fillPoints(context, [at(left, top), at(right, top), at(right, bottom), at(left, bottom)]);
      }
      const parts = 4;
      for (let i = 0; i < parts; i++) {
        const [from, to] = [Math.PI * (1 + i / parts) + 0.045, Math.PI * (1 + (i + 1) / parts) - 0.045];
        fillPoints(context, [...around(at, 0.5, round - 0.014, 0.48, round, from, to, 14), ...around(at, 0.5, round - 0.014, 0.17, round * 0.36, to, from, 10)]);
      }
      fillPoints(context, around(at, 0.5, round - 0.014, 0.135, round * 0.29, Math.PI, FULL, 16));
    });
    return (softness) => inRoom(sheet, sheet.penumbra(wall, 0.004 * softness, 0.013 * softness, downTheWall(0.66)));
  },
  porthole(sheet) {
    const at = slanted(0.44, 0.31, 0.82, 0.82, 0.16, 0.06);
    const wall = lightThrough(sheet, (context) => {
      for (let i = 0; i < 4; i++) {
        const [from, to] = [(i * Math.PI) / 2, ((i + 1) * Math.PI) / 2], middle = (from + to) / 2, away = 0.012;
        fillPoints(context, [at(0.09 + Math.cos(middle) * away * 1.4, Math.sin(middle) * away * 1.4), ...around(at, 0.09 + Math.cos(middle) * away * 1.4, Math.sin(middle) * away * 1.4, 0.27, 0.27, from, to, 24)]);
      }
    });
    return (softness) => inRoom(sheet, sheet.penumbra(wall, 0.0045 * softness, 0.013 * softness, downTheWall(0.66)));
  },
  shutters(sheet) {
    const at = slanted(0.16, -0.1, 0.94, 0.9, 0.22, 0.1);
    const wall = lightThrough(sheet, (context) => {
      for (const [left, right] of [[0, 0.35], [0.61, 0.96]] as const) for (const [top, bottom, count] of [[0.03, 0.48, 7], [0.54, 0.97, 7]] as const) for (let i = 0; i < count; i++) {
        const from = top + ((bottom - top) * (i + 0.25)) / count, to = from + ((bottom - top) * 0.42) / count, open = left ? -0.02 : 0.02;
        fillPoints(context, [at(left + 0.03, from + open), at(right - 0.03, from - open), at(right - 0.03, to - open), at(left + 0.03, to + open)]);
      }
      fillPoints(context, [at(0.375, 0.02), at(0.585, 0.02), at(0.585, 0.98), at(0.375, 0.98)]); // Between both, open.
    });
    return (softness) => inRoom(sheet, sheet.penumbra(wall, 0.0036 * softness, 0.01 * softness, downTheWall(0.66)));
  },
  lace(sheet) {
    const at = slanted(0.14, -0.08, 0.92, 0.86, 0.14, 0.05);
    const wall = lightThrough(sheet, (context) => fillPoints(context, [at(0, 0), at(1, 0), at(1, 1), at(0, 1)]));
    // Holes in thin cloth, which is thicker along its flowers and its hem.
    const cloth = sheet.shape(room, (context) => {
      context.fillRect(-SHEET_UNITS, -SHEET_UNITS, SHEET_UNITS * 3, SHEET_UNITS * 3);
      context.globalCompositeOperation = "destination-out";
      const hole = (across: number, down: number, long: number, wide: number, turn: number) => {
        const [x, y] = at(across, down);
        fillRound(context, x, y, long, wide, turn);
      };
      const [columns, rows] = [6, 4];
      for (let j = -1; j <= rows; j++) for (let i = -1; i <= columns; i++) {
        const [x, y] = [(i + (j % 2 ? 0.75 : 0.25)) / columns, (j + 0.4) / (rows + 0.4)];
        for (let k = 0; k < 8; k++) hole(x + Math.cos((k / 8) * FULL) * 0.034, y + Math.sin((k / 8) * FULL) * 0.038, 0.0165, 0.0078, (k / 8) * FULL);
        hole(x, y, 0.0085, 0.0085, 0);
        for (let k = 0; k < 16; k++) hole(x + Math.cos((k / 16) * FULL) * 0.065, y + Math.sin((k / 16) * FULL) * 0.073, 0.0056, 0.0056, 0);
        for (const [dx, dy] of [[0.5, 0], [0.5, 0.05], [0.5, -0.05]] as const) hole(x + dx / columns, y + dy, 0.0095, 0.0095, 0);
      }
    });
    const folds = sheet.map(cloth, (covered, x, y) => {
      const across = 5.2 * (x - room.x + (y - room.y) * 0.17), fold = 0.5 + 0.5 * Math.sin(across * FULL + 0.8 * Math.sin(across * 2.3));
      return 0.12 + covered * (0.5 + 0.3 * fold) + 0.16 * fold ** 2;
    });
    return (softness) => inRoom(sheet, together(sheet.penumbra(wall, 0.006 * softness, 0.018 * softness, downTheWall(0.66)), sheet.blurred(folds, 0.0032 * softness)));
  },
  leafyWindow(sheet) {
    const at = slanted(0.24, -0.1, 0.78, 0.82, 0.22, 0.09);
    const wall = lightThrough(sheet, (context) => {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
        const [left, right, top, bottom] = [i / 3 + 0.012, (i + 1) / 3 - 0.012, j / 2 + 0.014, (j + 1) / 2 - 0.014];
        fillPoints(context, [at(left, top), at(right, top), at(right, bottom), at(left, bottom)]);
      }
    });
    const leaves = sheet.shape(room, (context) => {
      drawBranch(context, [[1.05, -0.12], [0.86, 0.02], [0.68, 0.1], [0.42, 0.16]], 14, 13, 0.092);
      drawBranch(context, [[1.08, 0.2], [0.96, 0.3], [0.84, 0.42], [0.7, 0.5]], 8, 10, 0.085);
    });
    return (softness) => inRoom(sheet, together(sheet.penumbra(wall, 0.004 * softness, 0.013 * softness, downTheWall(0.66)), lighter(sheet.penumbra(leaves, 0.0035 * softness, 0.0095 * softness, (x) => (room.x + 1 - x) / 0.7), 0.92)));
  },
  water(sheet) {
    const next = numbersFrom(12);
    const waves = Array.from({ length: 11 }, (_, i) => [next() * FULL, 0.42 / (1 + i * 0.22), 0.0062 / (1 + i * 0.38), next() * FULL] as const);
    const [light] = gathered(sheet, waves, [0.19]) as [Cover];
    return (softness) => unlit(sheet.blurred(light, 0.0026 * softness), 0.3, 0.75);
  },
  glass(sheet) {
    // Long waves across and hardly any along, as in the side of a drinking glass. Blue is bent more than red.
    const next = numbersFrom(29);
    const waves = Array.from({ length: 9 }, (_, i) => [0.62 + (next() - 0.5) * 0.9, 0.5 / (1 + i * 0.36), 0.0105 / (1 + i * 0.6), next() * FULL] as const);
    const [red, green, blue] = gathered(sheet, waves, [0.176, 0.185, 0.196]) as unknown as Colors;
    return (softness) => [red, green, blue].map((light) => unlit(sheet.blurred(light, 0.0034 * softness), 0.3, 0.7)) as unknown as Colors;
  },
  prism(sheet) {
    // The spectrum of a beam, thrown on the wall three times.
    const beams = [[0.36, 0.17, 1, 0.52], [0.74, 0.1, 0.8, 0.46], [0.05, 0.075, 0.55, 0.6]] as const;
    const peak = (at: number, middle: number, wide: number) => Math.exp(-(((at - middle) / wide) ** 2));
    const colorAt = (at: number): readonly [number, number, number] => [peak(at, 0.18, 0.2) + 0.55 * peak(at, 0.98, 0.11), 0.95 * peak(at, 0.46, 0.19), 1.1 * peak(at, 0.76, 0.2)];
    return (softness) => [0, 1, 2].map((channel) => {
      const empty: Cover = new Float32Array(sheet.side ** 2);
      const light = sheet.map(empty, (_, x, y) => {
        let sum = 0.3;
        for (const [left, wide, bright, lean] of beams) {
          const [across, down] = [x - room.x, y - room.y], at = (across - left - (0.4 - down) * lean + 0.03 * Math.sin(down * 4 + left * 9)) / wide;
          if (at > -0.6 && at < 1.7) sum += bright * colorAt(at)[channel as 0]! * (0.72 + 0.28 * Math.sin(down * 3.1 + left * 12));
        }
        return 1 - Math.min(1, sum);
      });
      return sheet.blurred(light, 0.006 * softness);
    }) as unknown as Colors;
  },
  disco(sheet) {
    // Each small mirror of the ball throws a spot of its own, farther apart and longer the more it goes to the side.
    const next = numbersFrom(77), ball: Pair = [0.62, -0.12], colors = [[1, 0.92, 0.78], [1, 0.45, 0.72], [0.45, 0.72, 1]] as const;
    const spots = colors.map((_, color) => sheet.shape(room, (context) => {
      const pick = numbersFrom(77);
      for (let j = -6; j <= 9; j++) for (let i = -9; i <= 9; i++) {
        const [turn, up, chance, missing] = [(i + (j % 2 ? 0.5 : 0)) * 0.135, j * 0.135 + 0.12, pick(), pick()];
        if (Math.abs(turn) > 1.2 || Math.abs(up) > 1.2 || missing < 0.08 || (chance < 0.6 ? 0 : chance < 0.8 ? 1 : 2) !== color) continue;
        const [x, y] = [ball[0] + Math.tan(turn) * 0.62, ball[1] + (Math.tan(up) * 0.62) / Math.cos(turn)], far = Math.hypot(x - ball[0], y - ball[1]);
        const size = 0.0165 * (1 + far * 0.45), away = Math.atan2(y - ball[1], x - ball[0]);
        context.save();
        context.translate(x, y);
        context.rotate(away);
        context.globalAlpha = 1 / (1 + far * 0.5);
        context.beginPath();
        context.roundRect(-size * (1 + far * 0.6), -size * 0.85, size * 2 * (1 + far * 0.6), size * 1.7, size * 0.55);
        context.fill();
        context.restore();
      }
    }));
    void next;
    return (softness) => lamps(sheet, 0.3, spots.map((spot, i) => {
      const halo = sheet.blurred(spot, 0.022), core = sheet.blurred(spot, 0.0042 * softness);
      return [core.map((bright, k) => Math.min(1, bright * 0.95 + halo[k]! * 0.4)), colors[i]!] as const;
    }));
  },
  fairy(sheet) {
    const colors = [[1, 0.72, 0.36], [1, 0.5, 0.42], [1, 0.86, 0.6]] as const;
    const strings = [[[-0.25, 0.02], [0.2, 0.26], [0.55, 0.2], [1.25, -0.08]], [[-0.25, 0.22], [0.15, 0.56], [0.7, 0.5], [1.25, 0.2]], [[-0.25, 0.62], [0.25, 0.8], [0.75, 0.86], [1.25, 0.5]]] as const satisfies readonly Curve[];
    const wires = sheet.shape(room, (context) => strings.forEach((curve) => drawStem(context, curve, 0.0032, 0.0032)));
    const bulbs = (color: number, size: number) => sheet.shape(room, (context) => {
      const next = numbersFrom(15);
      for (const curve of strings) for (let i = 0; i < 19; i++) {
        const { x, y } = along(curve, (i + 0.5 + (next() - 0.5) * 0.3) / 19), big = 0.8 + next() * 0.45, [which, drop] = [Math.floor(next() * 3), 0.012 + next() * 0.012];
        if (which === color) fillRound(context, x, y + drop, size * big);
      }
    });
    const lights = colors.map((_, i) => [bulbs(i, 0.015), bulbs(i, 0.036)] as const);
    return (softness) => {
      const lit = lamps(sheet, 0.28, lights.map(([bulb, disc], i) => {
        // The bulb itself, a disc as a lens draws it, and its glow on what is behind.
        const [core, round, near, far] = [sheet.blurred(bulb, 0.0036 * softness), sheet.blurred(disc, 0.003 * softness), sheet.blurred(disc, 0.03), sheet.blurred(disc, 0.075)];
        return [core.map((bright, k) => Math.min(1.15, bright * 0.6 + round[k]! * 0.5 + near[k]! * 0.75 + far[k]! * 0.8)), colors[i]!] as const;
      }));
      const wire = lighter(sheet.blurred(wires, 0.0022 * softness), 0.5);
      return lit.map((cover) => together(cover, wire)) as unknown as Colors;
    };
  },
  spotlight(sheet) {
    const [from, to]: [Pair, Pair] = [[1.02, -0.3], [0.44, 0.38]], [long, high] = [0.34, 0.25];
    const empty: Cover = new Float32Array(sheet.side ** 2);
    const pool = sheet.map(empty, (_, x, y) => {
      const [across, down] = [(x - room.x - to[0]) / long, (y - room.y - to[1]) / high], away = Math.hypot(across, down);
      return Math.max(0, Math.min(1, (1.05 - away) / 0.1)) * (1 - 0.22 * away ** 2);
    });
    const beam = sheet.shape(room, (context) => fillPoints(context, [[from[0] - 0.012, from[1]], [from[0] + 0.012, from[1]], [to[0] + long * 0.98, to[1] + 0.02], [to[0] - long * 0.86, to[1] - high * 0.5]]));
    return (softness) => {
      const [round, haze, halo] = [sheet.blurred(pool, 0.009 * softness), sheet.blurred(beam, 0.018), sheet.blurred(pool, 0.08)];
      return round.map((bright, i) => 1 - Math.min(1, 0.16 + bright * 0.84 + (1 - bright) * (haze[i]! * 0.2 + halo[i]! * 0.22)));
    };
  },
  cat(sheet) {
    const at = slanted(0.2, -0.08, 0.78, 0.7, 0.17, 0.07);
    const wall = lightThrough(sheet, (context) => {
      for (const [left, right] of [[0, 0.485], [0.515, 1]] as const) for (const [top, bottom] of [[0, 0.3], [0.325, 1]] as const) fillPoints(context, [at(left, top), at(right, top), at(right, bottom), at(left, bottom)]);
    });
    const cat = sheet.shape(room, (context) => {
      context.translate(...at(0.68, 0.985));
      context.transform(1, 0.09, -0.24, 1, 0, 0);
      context.scale(0.44, 0.44);
      drawCat(context);
    });
    return (softness) => inRoom(sheet, together(sheet.penumbra(wall, 0.004 * softness, 0.013 * softness, downTheWall(0.6)), sheet.blurred(cat, 0.0052 * softness)));
  },
  birds(sheet) {
    const wires = [[[-0.3, 0.14], [0.2, 0.27], [0.7, 0.26], [1.3, 0.06]], [[-0.3, 0.3], [0.2, 0.42], [0.7, 0.4], [1.3, 0.22]], [[-0.3, 0.45], [0.2, 0.56], [0.7, 0.55], [1.3, 0.38]]] as const satisfies readonly Curve[];
    const birds = [[0, 0.44, 1, 0.105], [0, 0.52, -1, 0.1], [0, 0.72, 1, 0.11], [1, 0.33, 1, 0.105], [1, 0.62, -1, 0.11], [1, 0.69, 1, 0.098], [2, 0.5, -1, 0.108]] as const;
    const near = sheet.shape(room, (context) => {
      for (const wire of wires) drawStem(context, wire, 0.0042, 0.0042);
      for (const [wire, part, looks, size] of birds) {
        const { x, y } = along(wires[wire]!, part);
        drawBird(context, x, y, size, looks, 0.06);
      }
      drawFlyingBird(context, 0.2, 0.06, 0.1, -0.35);
      drawFlyingBird(context, 0.88, 0.5, 0.085, -2.7);
    });
    return (softness) => sheet.penumbra(near, 0.0034 * softness, 0.0062 * softness, (x) => (x - room.x) / 1);
  },
  fence(sheet) {
    const ground = { x: room.x, y: room.y + 2 / 3 };
    const fence = sheet.shape(ground, (context) => {
      context.transform(1, 0, -0.16, 1, 0, 0);
      const [each, wide, high] = [0.118, 0.074, 0.44];
      for (let i = -5; i < 14; i++) {
        const x = i * each;
        context.beginPath();
        context.moveTo(x - wide / 2, 0.4);
        context.lineTo(x - wide / 2, -high + 0.045);
        context.quadraticCurveTo(x - wide * 0.46, -high + 0.02, x, -high - 0.022);
        context.quadraticCurveTo(x + wide * 0.46, -high + 0.02, x + wide / 2, -high + 0.045);
        context.lineTo(x + wide / 2, 0.4);
        context.fill();
      }
      for (const y of [-0.33, -0.1]) context.fillRect(-2, y, 4, 0.036);
    });
    const grass = sheet.shape(ground, (context) => {
      const next = numbersFrom(8);
      for (let i = 0; i < 60; i++) drawLeaf(context, -0.25 + next() * 1.5, 0.06, -Math.PI / 2 - 0.35 + (next() - 0.5) * 0.7, 0.1 + next() * 0.08, 0.004, (next() - 0.5) * 0.3, 0.3);
    });
    const up = (_: number, y: number) => (ground.y - y) / 0.5;
    return (softness) => together(sheet.penumbra(fence, 0.0034 * softness, 0.0095 * softness, up), sheet.blurred(grass, 0.0035 * softness));
  },
  cane(sheet) {
    const each = SHEET_UNITS / 20; // Goes on with its mirror image outside of the sheet, so it has to fit into it.
    const woven = sheet.shape({ x: 0, y: 0 }, (context) => {
      context.lineCap = "butt";
      const strip = each * 0.075;
      for (let i = -1; i <= 21; i++) for (const aside of [-0.09, 0.09]) {
        const at = (i + 0.5 + aside) * each;
        drawLine(context, at, -0.1, at, SHEET_UNITS + 0.1, strip);
        drawLine(context, -0.1, at, SHEET_UNITS + 0.1, at, strip);
      }
      for (let i = -21; i <= 41; i++) {
        drawLine(context, i * each, -0.0, i * each + SHEET_UNITS, SHEET_UNITS, each * 0.13);
        drawLine(context, i * each, 0, i * each - SHEET_UNITS, SHEET_UNITS, each * 0.13);
      }
    });
    return (softness) => lighter(sheet.penumbra(woven, 0.0026 * softness, 0.0055 * softness, (x, y) => 0.5 + 0.5 * Math.sin(x * 4 + y * 3)), 0.62);
  },
};
