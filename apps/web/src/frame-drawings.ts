import { addRound, cssColor, inset, isDark, keepCorners, mixed } from "./collage-frame.ts";
import type { Context, FrameDrawing, FramePlace, FrameTools, Rectangle } from "./collage-frame.ts";
import type { Color } from "@quilto/engine";

/** On this color. */
const inkOn = (color: Color) => (isDark(color) ? "#f1f1f3" : "#33343a");

/** Of the frames that everybody has at once. The others are in `later-frame-drawings.ts`. */
export const frameDrawings = {
  line: { draw: ({ fillRing }) => fillRing() },
  border: { draw: ({ fillRing }) => fillRing() },
  print: {
    draw({ frame, inside, outside, unit, fillRing, lineAround, write }) {
      fillRing();
      lineAround(1.2 * unit, "rgb(0 0 0 / 0.1)");
      const top = inside.y + inside.height, height = outside.y + outside.height - top;
      write("title", { x: inside.x + inside.width / 2, y: top + height * 0.48, size: height * 0.42, room: inside.width * 0.94, align: "center", color: isDark(frame.color) ? "#fbf8f2" : "#33302d", leastSize: Math.min(height * 0.2, 22 * unit), twoLinesIn: height * 0.9 });
    },
  },
  glass: {
    draw({ context, frame, outside, unit, fillRing, edge, lineAround }) {
      const sheen = context.createLinearGradient(outside.x, outside.y, outside.x + outside.width, outside.y + outside.height);
      for (const [at, opacity] of [[0, 0.5], [0.35, 0.24], [0.65, 0.2], [1, 0.4]] as const) sheen.addColorStop(at, cssColor(frame.color, opacity));
      context.fillStyle = sheen;
      fillRing();
      edge(2 * unit, cssColor(frame.color, 0.7));
      lineAround(1.5 * unit, cssColor(frame.color, 0.45));
    },
  },
  double: {
    draw({ frame, inside, outside, edge, lineAround }) {
      const side = inside.x - outside.x, plain = cssColor(frame.color);
      edge(side * 0.32, plain);
      lineAround(side * 0.14, plain);
    },
  },
  wood: {
    draw({ context, frame, inside, insideRadius, outside, outsideRadius, unit }) {
      const finish = [keepCorners(context, outside, outsideRadius, "inside"), keepCorners(context, inside, insideRadius, "outside")];
      // Up to where the inner corners start. The rest of them comes from the corners that are kept.
      const { x, y, width, height } = inside, [upper, lower] = insideRadius;
      const most = Math.min(width, height) / 2, [above, below] = [Math.min(upper, most), Math.min(lower, most)];
      context.save();
      context.beginPath();
      context.rect(outside.x, outside.y, outside.width, outside.height);
      context.moveTo(x + above, y);
      for (const [cornerX, cornerY] of [
        [x + width - above, y], [x + width - above, y + above], [x + width, y + above], [x + width, y + height - below], [x + width - below, y + height - below], [x + width - below, y + height],
        [x + below, y + height], [x + below, y + height - below], [x, y + height - below], [x, y + above], [x + above, y + above],
      ] as const) context.lineTo(cornerX, cornerY);
      context.closePath();
      context.clip("evenodd");
      drawWood(context, frame.color, { inside, outside }, unit);
      context.restore();
      for (const done of finish.reverse()) done();
    },
  },
  mac: {
    draw(tools) {
      const { context, frame, outside, outsideRadius, unit, write } = tools;
      const bar = drawWindow(tools);
      const radius = bar.height * 0.125, first = outside.x + Math.max(bar.height * 0.42, outsideRadius * 0.75);
      ["#f0655b", "#f3bd45", "#58c14f"].forEach((color, i) => {
        context.fillStyle = color;
        context.beginPath();
        context.arc(first + i * radius * 3.4, bar.y + bar.height / 2, radius, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = "rgb(0 0 0 / 0.14)";
        context.lineWidth = 0.7 * unit;
        context.stroke();
      });
      const beside = first + radius * 9 - outside.x; // In the middle of all of it, as long as it stays beside the dots.
      write("title", { x: outside.x + outside.width / 2, y: bar.y + bar.height / 2, size: bar.height * 0.44, room: outside.width - beside * 2, align: "center", color: inkOn(frame.color) });
    },
  },
  windows: {
    draw(tools) {
      const { context, frame, outside, unit, write } = tools;
      const bar = drawWindow(tools);
      const ink = inkOn(frame.color), step = bar.height * 0.95, half = bar.height * 0.12, y = bar.y + bar.height / 2;
      const right = outside.x + outside.width - step * 0.58;
      context.strokeStyle = ink;
      context.lineWidth = Math.max(1.3 * unit, bar.height * 0.024);
      context.beginPath();
      context.moveTo(right - half, y - half);
      context.lineTo(right + half, y + half);
      context.moveTo(right + half, y - half);
      context.lineTo(right - half, y + half);
      context.rect(right - step - half, y - half, half * 2, half * 2);
      context.moveTo(right - step * 2 - half, y);
      context.lineTo(right - step * 2 + half, y);
      context.stroke();
      const left = outside.x + bar.height * 0.42;
      write("title", { x: left, y, size: bar.height * 0.43, room: right - step * 2.5 - left, color: ink });
    },
  },
  browser: {
    draw(tools) {
      const { context, frame, outside, unit, write } = tools;
      const all = drawWindow(tools);
      const dark = isDark(frame.color), ink = inkOn(frame.color), soft = cssColor(dark ? [1, 1, 1, 1] : [0.15, 0.16, 0.2, 1], 0.72);
      const row = all.height * 0.5, bottom = all.y + all.height;
      // The row below the tab has the tab's color.
      const page = cssColor(mixed(frame.color, 1, dark ? 0.1 : 0.72));
      const tab: Rectangle = { x: outside.x + row * 0.5, y: all.y + row * 0.2, width: Math.min(row * 6.2, outside.width * 0.6), height: row * 0.8 + 0.5 * unit };
      context.fillStyle = page;
      context.fillRect(outside.x + 2.5 * unit, all.y + row, outside.width - 5 * unit, all.height - row);
      const round = row * 0.2;
      context.beginPath();
      context.moveTo(tab.x - round, tab.y + tab.height);
      context.quadraticCurveTo(tab.x, tab.y + tab.height, tab.x, tab.y + tab.height - round);
      context.arcTo(tab.x, tab.y, tab.x + round, tab.y, round);
      context.arcTo(tab.x + tab.width, tab.y, tab.x + tab.width, tab.y + round, round);
      context.lineTo(tab.x + tab.width, tab.y + tab.height - round);
      context.quadraticCurveTo(tab.x + tab.width, tab.y + tab.height, tab.x + tab.width + round, tab.y + tab.height);
      context.fill();
      const line = Math.max(1.4 * unit, row * 0.045);
      const strokes = (draw: () => void) => {
        context.strokeStyle = soft;
        context.lineWidth = line;
        context.lineCap = context.lineJoin = "round";
        context.beginPath();
        draw();
        context.stroke();
      };
      const middle = tab.y + tab.height / 2, small = row * 0.1, close = tab.x + tab.width - row * 0.36, add = tab.x + tab.width + row * 0.55;
      strokes(() => {
        context.moveTo(close - small, middle - small);
        context.lineTo(close + small, middle + small);
        context.moveTo(close + small, middle - small);
        context.lineTo(close - small, middle + small);
        context.moveTo(add - small * 1.3, middle);
        context.lineTo(add + small * 1.3, middle);
        context.moveTo(add, middle - small * 1.3);
        context.lineTo(add, middle + small * 1.3);
      });
      write("title", { x: tab.x + row * 0.34, y: middle, size: row * 0.47, room: close - small - tab.x - row * 0.55, color: ink });
      const y = bottom - row / 2, arrow = row * 0.15, start = outside.x + row * 0.6;
      strokes(() => {
        for (const [x, way] of [[start, -1], [start + row * 0.75, 1]] as const) {
          context.moveTo(x - arrow, y);
          context.lineTo(x + arrow, y);
          context.moveTo(x + way * arrow * 0.1, y - arrow * 0.9);
          context.lineTo(x + way * arrow, y);
          context.lineTo(x + way * arrow * 0.1, y + arrow * 0.9);
        }
        const again = start + row * 1.5;
        context.moveTo(again + arrow * Math.cos(0.5), y + arrow * Math.sin(0.5));
        context.arc(again, y, arrow, 0.5, Math.PI * 1.78);
        context.lineTo(again + arrow * 0.8, y - arrow * 1.25);
      });
      const field: Rectangle = { x: start + row * 2.05, y: y - row * 0.33, width: outside.x + outside.width - row * 0.5 - start - row * 2.05, height: row * 0.66 };
      context.fillStyle = cssColor(mixed(frame.color, dark ? 0 : 0.5, dark ? 0.35 : 0.06));
      context.beginPath();
      addRound(context, field, field.height / 2);
      context.fill();
      write("address", { x: field.x + field.height * 0.55, y, size: row * 0.42, room: field.width - field.height * 1.1, color: soft });
    },
  },
  "old-computer": {
    draw({ context, frame, inside, outside, unit, write }) {
      const GREY = "#c3c3c3", line = 2.4 * unit;
      const box = (area: Rectangle, light: string, dark: string) => {
        context.fillStyle = dark;
        context.fillRect(area.x, area.y, area.width, area.height);
        context.fillStyle = light;
        context.fillRect(area.x, area.y, area.width - line, area.height - line);
        context.fillStyle = GREY;
        context.fillRect(area.x + line, area.y + line, area.width - line * 2, area.height - line * 2);
      };
      context.save();
      context.beginPath();
      context.rect(outside.x, outside.y, outside.width, outside.height);
      context.rect(inside.x, inside.y, inside.width, inside.height);
      context.clip("evenodd");
      box(outside, "#dfdfdf", "#0a0a0a");
      box(inset(outside, line), "#ffffff", "#808080");
      box(inset(inside, -line * 2), "#808080", "#ffffff");
      context.fillStyle = "#0a0a0a";
      const inner = inset(inside, -line);
      context.fillRect(inner.x, inner.y, inner.width, inner.height);
      const from = inset(outside, line * 2.6);
      const bar: Rectangle = { ...from, height: inside.y - line * 3 - from.y };
      const blue = context.createLinearGradient(bar.x, 0, bar.x + bar.width, 0);
      blue.addColorStop(0, cssColor(frame.color));
      blue.addColorStop(1, cssColor(mixed(frame.color, 1, 0.42)));
      context.fillStyle = blue;
      context.fillRect(bar.x, bar.y, bar.width, bar.height);
      const side = bar.height * 0.7, y = bar.y + (bar.height - side) / 2, right = bar.x + bar.width - (bar.height - side) / 2;
      const buttons = [right - side * 3.1, right - side * 2.1, right - side].map((x): Rectangle => ({ x, y, width: side, height: side }));
      for (const button of buttons) {
        box(button, "#ffffff", "#0a0a0a");
      }
      const [least, most, close] = buttons.map((button) => inset(button, side * 0.27)) as [Rectangle, Rectangle, Rectangle];
      const thick = side * 0.12;
      context.fillStyle = context.strokeStyle = "#0a0a0a";
      context.lineWidth = thick;
      context.fillRect(least.x, least.y + least.height - thick, least.width * 0.8, thick);
      context.strokeRect(most.x, most.y, most.width, most.height);
      context.fillRect(most.x - thick / 2, most.y - thick / 2, most.width + thick, thick * 2);
      context.lineWidth = thick * 1.2;
      context.beginPath();
      context.moveTo(close.x, close.y);
      context.lineTo(close.x + close.width, close.y + close.height);
      context.moveTo(close.x + close.width, close.y);
      context.lineTo(close.x, close.y + close.height);
      context.stroke();
      const left = bar.x + bar.height * 0.26;
      write("title", { x: left, y: bar.y + bar.height / 2, size: bar.height * 0.54, room: buttons[0]!.x - bar.height * 0.3 - left, color: isDark(frame.color) ? "#ffffff" : "#0a0a0a" });
      context.restore();
    },
  },
} satisfies Record<string, FrameDrawing>;

/** The window with its thin edge. Gives its bar. */
function drawWindow({ context, frame, inside, outside, unit, fillRing, edge }: FrameTools): Rectangle {
  fillRing();
  const dark = isDark(frame.color);
  edge(unit, dark ? "rgb(255 255 255 / 0.16)" : "rgb(0 0 0 / 0.12)");
  context.fillStyle = dark ? "rgb(0 0 0 / 0.35)" : "rgb(0 0 0 / 0.1)";
  context.fillRect(inside.x, inside.y - unit, inside.width, unit);
  return { x: outside.x, y: outside.y, width: outside.width, height: inside.y - outside.y };
}

/** Four boards that meet in the corners, each with its grain along it. */
function drawWood(context: Context, wood: Color, { inside, outside }: Pick<FramePlace, "inside" | "outside">, unit: number): void {
  const [left, top, right, bottom] = [outside.x, outside.y, outside.x + outside.width, outside.y + outside.height];
  const [innerLeft, innerTop, innerRight, innerBottom] = [inside.x, inside.y, inside.x + inside.width, inside.y + inside.height];
  const boards = [
    { corners: [[left, top], [right, top], [innerRight, innerTop], [innerLeft, innerTop]], light: 0.1 },
    { corners: [[right, top], [right, bottom], [innerRight, innerBottom], [innerRight, innerTop]], light: -0.06 },
    { corners: [[right, bottom], [left, bottom], [innerLeft, innerBottom], [innerRight, innerBottom]], light: -0.14 },
    { corners: [[left, bottom], [left, top], [innerLeft, innerTop], [innerLeft, innerBottom]], light: 0.03 },
  ] as const;
  // Smoothed boards that touch would let what is behind the frame through where they meet.
  context.fillStyle = cssColor(wood);
  context.fillRect(left, top, right - left, bottom - top);
  let seed = 7; // The same grain every time.
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const { corners, light } of boards) {
    const [[startX, startY], [endX, endY], , [innerX, innerY]] = corners;
    const length = Math.hypot(endX - startX, endY - startY);
    const [alongX, alongY] = [(endX - startX) / length, (endY - startY) / length];
    const [acrossX, acrossY] = [-alongY, alongX];
    const depth = Math.abs((innerX - startX) * acrossX + (innerY - startY) * acrossY);
    context.save();
    context.beginPath();
    for (const [x, y] of corners) context.lineTo(x, y);
    context.clip();
    context.fillStyle = cssColor(mixed(wood, light > 0 ? 1 : 0, Math.abs(light)));
    context.fillRect(left, top, right - left, bottom - top);
    context.transform(alongX, alongY, acrossX, acrossY, startX, startY);
    const grains = Math.max(6, Math.min(40, Math.round(depth / unit / 2)));
    for (let i = 0; i < grains; i++) {
      const y = ((i + random()) / grains) * depth;
      context.strokeStyle = random() < 0.7 ? `rgb(40 18 4 / ${0.1 + random() * 0.2})` : `rgb(255 226 180 / ${0.06 + random() * 0.12})`;
      context.lineWidth = (0.4 + random() * 1.3) * unit;
      context.beginPath();
      const steps = 6, step = length / steps, wave = () => y + (random() - 0.5) * 4 * unit;
      context.moveTo(0, y);
      for (let x = step; x < length + 1; x += step) context.bezierCurveTo(x - step * 0.7, wave(), x - step * 0.3, wave(), x, wave());
      context.stroke();
    }
    // Rounded a little: light at the outer edge, dark at the inner one.
    const round = context.createLinearGradient(0, 0, 0, depth);
    for (const [at, style] of [[0, "rgb(255 240 215 / 0.28)"], [0.18, "rgb(255 240 215 / 0)"], [0.75, "rgb(20 8 0 / 0)"], [1, "rgb(20 8 0 / 0.38)"]] as const) round.addColorStop(at, style);
    context.fillStyle = round;
    context.fillRect(0, 0, length, depth);
    context.restore();
  }
  // Where the boards meet.
  context.strokeStyle = "rgb(30 12 2 / 0.45)";
  context.lineWidth = unit;
  context.beginPath();
  for (const { corners: [[x, y], , , [innerX, innerY]] } of boards) {
    context.moveTo(x, y);
    context.lineTo(innerX, innerY);
  }
  context.stroke();
}
