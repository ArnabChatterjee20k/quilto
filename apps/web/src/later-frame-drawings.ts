import { addRound, cssColor, inset, isDark, mixed } from "./collage-frame.ts";
import type { Context, FrameDrawing, FramePlace, Rectangle } from "./collage-frame.ts";
import type { Color } from "@quilto/engine";

/** Of the frames whose kind says `isLater`, by their names there. The page reads this file only when one of them is needed, and the worker that saves has it. */
export const laterFrameDrawings: Readonly<Record<string, FrameDrawing>> = {
  music: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, write, print }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink, soft, line } = inksOn(frame.color);
      const { x: left, width } = inside, top = bottomOf(inside), height = bottomOf(outside) - top, right = left + width;
      const isRow = height < outside.width * 0.18;
      const size = height * (isRow ? 0.2 : 0.125);
      const wordsRoom = isRow ? width * 0.3 : width - size * 2.4;
      const [first, second] = isRow ? [0.42, 0.68] : [0.21, 0.37];
      write("title", { x: left, y: top + height * first, size, leastSize: size * 0.8, room: wordsRoom, color: ink });
      write("second", { x: left, y: top + height * second, size: size * 0.78, room: wordsRoom, color: soft });
      if (!isRow) {
        context.fillStyle = "#ec4a62";
        shape(context, () => addHeart(context, right - size * 0.7, top + height * 0.27, size * 1.25));
      }
      // The song so far.
      const from = isRow ? left + width * 0.68 : left, at = top + height * (isRow ? 0.5 : 0.53);
      progress(context, from, right, at, Math.max(4 * unit, height * 0.018), 0.38, line, ink, ink);
      const small = size * 0.62;
      print("1:26", "montserrat", { x: from, y: at + small * 1.5, size: small, room: width, color: soft });
      print("3:45", "montserrat", { x: right, y: at + small * 1.5, size: small, room: width, color: soft, align: "right" });
      const middle = left + width * (isRow ? 0.49 : 0.5), y = top + height * (isRow ? 0.54 : 0.81);
      const button = height * (isRow ? 0.25 : 0.135), step = isRow ? button * 2.1 : Math.min(button * 2.7, width * 0.2);
      context.fillStyle = ink;
      dot(context, middle, y, button);
      for (const way of [-1, 1]) skip(context, middle + way * step, y, button * 0.42, way);
      context.fillStyle = cssColor(frame.color);
      for (const side of [-1, 1]) context.fillRect(middle + side * button * 0.24 - button * 0.11, y - button * 0.38, button * 0.22, button * 0.76);
      if (isRow) return;
      // Shuffle and repeat.
      strokes(context, ink, button * 0.12, () => {
        const x = left + button * 0.5, again = right - button * 0.5, wide = button * 0.42, high = button * 0.26;
        for (const way of [-1, 1]) {
          context.moveTo(x - wide, y + way * high);
          context.bezierCurveTo(x, y + way * high, x, y - way * high, x + wide, y - way * high);
          context.moveTo(x + wide * 0.62, y - way * high - high * 0.55);
          context.lineTo(x + wide, y - way * high);
          context.lineTo(x + wide * 0.62, y - way * high + high * 0.55);
        }
        context.roundRect(again - wide, y - high, wide * 2, high * 2, high);
        context.moveTo(again + wide * 0.02, y - high * 1.6);
        context.lineTo(again + wide * 0.36, y - high);
        context.lineTo(again + wide * 0.02, y - high * 0.4);
      });
    },
  },
  video: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, write, print }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink, soft, line } = inksOn(frame.color);
      const above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      const left = outside.x + above * 0.5, right = outside.x + outside.width - above * 0.5;
      write("title", { x: left, y: outside.y + above * 0.52, size: above * 0.42, room: right - left, color: ink });
      progress(context, left, right, top + below * 0.24, Math.max(5 * unit, below * 0.055), 0.42, line, "#f04b3e", "#f04b3e");
      const y = top + below * 0.66, size = below * 0.17, speaker = left + size * 7, full = right - size;
      context.fillStyle = ink;
      triangle(context, left + size, y, size * 1.15, 1);
      skip(context, left + size * 4, y, size * 0.8, 1);
      shape(context, () => {
        for (const [dx, dy] of [[-0.9, -0.35], [-0.4, -0.35], [0.2, -0.9], [0.2, 0.9], [-0.4, 0.35], [-0.9, 0.35]] as const) context.lineTo(speaker + dx * size, y + dy * size);
      });
      strokes(context, ink, size * 0.2, () => {
        for (const radius of [0.5 * size, 0.95 * size]) {
          context.moveTo(speaker + size * 0.35 + radius * Math.cos(0.8), y - radius * Math.sin(0.8));
          context.arc(speaker + size * 0.35, y, radius, -0.8, 0.8);
        }
        for (const [cornerX, cornerY, wayX, wayY] of cornersOf({ x: full - size, y: y - size * 0.85, width: size * 2, height: size * 1.7 })) {
          context.moveTo(cornerX + wayX * size * 0.6, cornerY);
          context.lineTo(cornerX, cornerY);
          context.lineTo(cornerX, cornerY + wayY * size * 0.55);
        }
      });
      print("1:32 / 3:40", "montserrat", { x: speaker + size * 2.3, y, size: size * 1.35, room: outside.width, color: soft });
    },
  },
  viewfinder: {
    draw({ context, frame, inside, outside, unit, fillRing, write, print }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color);
      const above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      const left = inside.x + above * 0.2, right = inside.x + inside.width - above * 0.2, y = outside.y + above * 0.52, size = above * 0.42;
      context.fillStyle = "#ff3b30";
      dot(context, left + size * 0.4, y, size * 0.36);
      print("REC", "montserrat", { x: left + size * 1.15, y, size, room: above * 4, color: ink });
      print("00:03:26", "montserrat", { x: outside.x + outside.width / 2, y, size, room: above * 6, color: ink, align: "center" });
      const battery = { x: right - size * 2.1, y: y - size * 0.42, width: size * 1.85, height: size * 0.84 };
      strokes(context, ink, size * 0.1, () => addRound(context, battery, size * 0.14));
      context.fillStyle = ink;
      context.fillRect(battery.x + battery.width + size * 0.08, y - size * 0.18, size * 0.13, size * 0.36);
      for (const i of [0, 1, 2]) context.fillRect(battery.x + size * (0.2 + i * 0.52), y - size * 0.24, size * 0.4, size * 0.48);
      const low = top + below * 0.48;
      write("title", { x: left, y: low, size, room: (right - left) * 0.4, color: ink });
      print("1/250   F2.8   ISO 200", "montserrat", { x: right, y: low, size: size * 0.9, room: (right - left) * 0.58, color: soft, align: "right" });
      // Only at the corners of the photos.
      const marks = () => {
        for (const [x, y, wayX, wayY] of cornersOf(inset(inside, 26 * unit))) {
          context.moveTo(x + wayX * 62 * unit, y);
          context.lineTo(x, y);
          context.lineTo(x, y + wayY * 62 * unit);
        }
      };
      strokes(context, "rgb(0 0 0 / 0.35)", 7.5 * unit, marks, "butt");
      strokes(context, "#ffffff", 4.5 * unit, marks, "butt");
    },
  },
  post: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, write }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink, soft } = inksOn(frame.color);
      const above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top, end = outside.x + outside.width;
      const pad = above * 0.32, radius = above * 0.31, y = outside.y + above / 2, x = outside.x + pad + radius;
      // Somebody's round picture.
      const back = context.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
      back.addColorStop(0, "#ffb36b");
      back.addColorStop(1, "#e2587e");
      context.save();
      shape(context, () => context.arc(x, y, radius, 0, Math.PI * 2), () => context.clip());
      context.fillStyle = back;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      context.fillStyle = "rgb(255 255 255 / 0.92)";
      dot(context, x, y - radius * 0.2, radius * 0.36);
      dot(context, x, y + radius * 0.88, radius * 0.62);
      context.restore();
      const words = x + radius + pad * 0.75, room = end - pad * 3 - words;
      write("title", { x: words, y: frame.words.second ? y - above * 0.13 : y, size: above * 0.25, room, color: ink });
      write("second", { x: words, y: frame.words.title ? y + above * 0.16 : y, size: above * 0.19, room, color: soft });
      context.fillStyle = ink;
      for (const i of [-1, 0, 1]) dot(context, end - pad * 1.5 + i * above * 0.1, y, above * 0.028);
      const size = above * 0.31, half = size * 0.48, row = top + Math.min(below * 0.5, above * 0.43);
      const at = (i: number) => outside.x + pad + size * 0.5 + i * size * 1.6;
      context.fillStyle = "#ec4a62";
      shape(context, () => addHeart(context, at(0), row, size * 1.08));
      strokes(context, ink, size * 0.115, () => {
        context.moveTo(at(1) + half * 0.98, row + half);
        context.lineTo(at(1) + half * 0.55, row + half * 0.8);
        context.arc(at(1), row, half * 0.97, 0.97, 0.35 + Math.PI * 2);
        context.closePath();
      });
      if (below > above) write("third", { x: outside.x + pad, y: row + (bottomOf(outside) - row) * 0.52, size: above * 0.24, room: outside.width - pad * 2, color: ink });
      else write("third", { x: at(2), y: row, size: above * 0.24, room: outside.width - pad * 2 - size * 5, color: ink });
    },
  },
  code: {
    draw({ context, frame, inside, outside, outsideRadius, unit, fillRing, edge, write, print }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color), accent = "#6f7bf7", yellow = "#f2b84b";
      const side = inside.x - outside.x, above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      context.save();
      shape(context, () => addRound(context, outside, outsideRadius), () => context.clip());
      context.fillStyle = cssColor(mixed(frame.color, 0, isDark(frame.color) ? 0.32 : 0.1));
      context.fillRect(outside.x, outside.y, outside.width, above);
      context.fillStyle = accent;
      context.fillRect(outside.x, top + below * 0.12, outside.width, below);
      context.restore();
      const tab = { x: outside.x + side, y: outside.y + above * 0.2, width: Math.min(inside.width * 0.55, above * 5.4), height: above * 0.8 };
      context.fillStyle = cssColor(frame.color);
      shape(context, () => addRound(context, tab, [above * 0.12, 0]));
      const y = tab.y + tab.height * 0.52, size = above * 0.33;
      context.fillStyle = yellow;
      dot(context, tab.x + size * 0.95, y, size * 0.26);
      write("title", { x: tab.x + size * 1.65, y, size, room: tab.width - size * 3.4, color: ink });
      strokes(context, soft, size * 0.1, () => cross(context, tab.x + tab.width - size * 0.9, y, size * 0.2));
      context.fillStyle = soft;
      for (const i of [0, 1]) shape(context, () => addRound(context, { x: tab.x + tab.width + size * (1 + i * 4.2), y: y - size * 0.16, width: size * 3, height: size * 0.32 }, size));
      // The numbers of the lines on one side, and the whole file, very small, on the other.
      const step = side * 0.62, count = Math.floor(inside.height / step), start = inside.y + (inside.height - (count - 1) * step) / 2;
      for (let i = 0; i < count; i++) print(`${i + 1}`, "courier-prime", { x: inside.x - side * 0.24, y: start + i * step, size: side * 0.33, room: side, align: "right", color: i === 2 ? ink : soft });
      const random = numbers(5), x = inside.x + inside.width + side * 0.2, end = x + side * 0.6, small = side * 0.125;
      let deep = 0;
      for (let at = inside.y + small; at < top - small; at += small) {
        deep = Math.max(0, Math.min(3, deep + Math.round(random() * 2 - 1)));
        if (random() < 0.14) continue;
        let from = x + deep * small * 0.8;
        for (let left = 1 + Math.floor(random() * 3); left > 0 && from < end; left--) {
          const long = Math.min((0.12 + random() * 0.3) * side * 0.6, end - from);
          context.fillStyle = [accent, yellow, "#4fbf94", "#e2708d", soft][Math.floor(random() * 5)]!;
          context.fillRect(from, at, long, small * 0.42);
          from += long + small * 0.4;
        }
      }
      const low = top + below * 0.57, tiny = below * 0.36, begin = outside.x + side * 0.4;
      strokes(context, "#ffffff", tiny * 0.14, () => {
        context.moveTo(begin, low);
        context.lineTo(begin + tiny * 0.3, low + tiny * 0.3);
        context.lineTo(begin + tiny * 0.9, low - tiny * 0.35);
      });
      print("No problems", "courier-prime", { x: begin + tiny * 1.4, y: low, size: tiny, room: outside.width / 2, color: "#ffffff" });
      print("Line 3", "courier-prime", { x: outside.x + outside.width - side * 0.4, y: low, size: tiny, room: outside.width / 3, color: "#ffffff", align: "right" });
      edge(unit, faint(frame.color));
    },
  },
  game: {
    outline: (context, { outside }, unit) => addSteps(context, outside, 9 * unit),
    draw({ context, frame, inside, outside, unit, fillRing, write, print }) {
      fillRing();
      const pixel = 9 * unit, above = inside.y - outside.y, right = inside.x + inside.width;
      const light = cssColor(mixed(frame.color, 1, 0.55)), shade = cssColor(mixed(frame.color, 0, 0.45));
      [shade, light].forEach((style, i) => {
        context.fillStyle = style;
        shape(context, () => {
          addSteps(context, inset(outside, i * pixel), pixel);
          addSteps(context, inset(outside, (i + 1) * pixel), pixel);
        }, () => context.fill("evenodd"));
      });
      context.fillStyle = shade;
      context.fillRect(inside.x - pixel, inside.y - pixel, inside.width + pixel * 2, pixel);
      context.fillRect(inside.x - pixel, inside.y, pixel, inside.height + pixel);
      context.fillStyle = light;
      context.fillRect(inside.x, bottomOf(inside), inside.width + pixel, pixel);
      context.fillRect(right, inside.y, pixel, inside.height);
      const y = outside.y + above * 0.58, size = above * 0.33, end = right - pixel * 1.5, heart = above * 0.055;
      for (const [i, isFull] of [true, true, false].entries()) PIXEL_HEART.forEach((row, line) => [...row].forEach((cell, column) => {
        if (cell === " ") return;
        context.fillStyle = cell === "#" ? "#120b2b" : isFull ? (cell === "o" ? "#ffffff" : "#ff4d6d") : "rgb(255 255 255 / 0.18)";
        context.fillRect(end - heart * (26 - i * 9 - column), y + (line - 3.5) * heart, heart * 1.03, heart * 1.03);
      }));
      const score = end - heart * 29;
      print("012600", "courier-prime", { x: score, y, size, room: inside.width * 0.4, align: "right", color: "#ffd84a" });
      write("title", { x: inside.x + pixel * 1.5, y, size, leastSize: size * 0.7, room: score - size * 4.6 - inside.x - pixel * 1.5, color: isDark(frame.color) ? "#ffffff" : "#1c1533" });
    },
  },
  magazine: {
    draw({ context, frame, inside, outside, fillRing, write }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color), above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      write("title", { x: outside.x + outside.width / 2, y: outside.y + above * 0.52, size: above * 0.82, leastSize: above * 0.36, room: inside.width, align: "center", color: isDark(frame.color) ? "#ffd166" : "#c8351f" });
      const code = { x: inside.x + inside.width - below * 1.2, y: top + below * 0.2, width: below * 1.2, height: below * 0.6 };
      bars(context, code, true, "#1b1b1f");
      const room = code.x - inside.x - below * 0.3, isAlone = !frame.words.second || !frame.words.third;
      write("second", { x: inside.x, y: top + below * (isAlone ? 0.5 : 0.36), size: below * 0.29, leastSize: below * 0.2, room, color: ink });
      write("third", { x: inside.x, y: top + below * (isAlone ? 0.5 : 0.7), size: below * 0.2, leastSize: below * 0.16, room, color: soft });
    },
  },
  newspaper: {
    draw({ context, frame, inside, outside, unit, fillRing, write }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color), above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      const { x: left, width } = inside, middle = left + width / 2, { third } = frame.words;
      write("title", { x: middle, y: outside.y + above * 0.36, size: above * 0.46, leastSize: above * 0.24, room: width, align: "center", color: ink });
      context.fillStyle = ink;
      for (const [part, thick] of [[0.67, 1.6], [0.89, 1.6], [0.915, 3.4]] as const) context.fillRect(left, outside.y + above * part, width, thick * unit);
      write("second", { x: middle, y: outside.y + above * 0.775, size: above * 0.145, room: width * 0.6, align: "center", color: ink });
      const isTall = below > above, headline = third && isTall ? below * 0.22 : 0;
      if (isTall) write("third", { x: left, y: top + below * 0.2, size: below * 0.19, leastSize: below * 0.13, room: width, color: ink });
      else write("third", { x: left, y: top + below * 0.5, size: below * 0.26, room: width * 0.37, mostLines: 2, color: ink });
      // What nobody reads.
      const from = !isTall && third ? left + width * 0.42 : left, columns = from > left ? 2 : 3, gap = 24 * unit;
      const wide = (left + width - from - gap * (columns - 1)) / columns, start = top + below * 0.16 + headline, high = below * 0.68 - headline;
      const rows = Math.max(3, Math.round(high / (15 * unit))), random = numbers(3);
      context.fillStyle = soft;
      context.globalAlpha = 0.5;
      for (let column = 0; column < columns; column++) for (let row = 0; row < rows; row++) {
        const isLast = random() < 0.12 || row === rows - 1;
        context.fillRect(from + column * (wide + gap), start + (row * high) / rows, wide * (isLast ? 0.45 + random() * 0.3 : 0.97 + random() * 0.03), 5.4 * unit);
      }
    },
  },
  ticket: {
    outline: addTicket,
    draw({ context, frame, inside, outside, unit, fillRing, write }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color), { tear, notch } = tearOf({ inside, outside }), stub = bottomOf(outside) - tear;
      context.setLineDash([11 * unit, 11 * unit]);
      strokes(context, soft, 3.2 * unit, () => {
        context.moveTo(outside.x + notch * 1.6, tear);
        context.lineTo(outside.x + outside.width - notch * 1.5, tear);
      }, "butt");
      context.setLineDash([]);
      const start = tear + stub * 0.17, height = stub * 0.64, code = { x: inside.x + inside.width - height * 1.7, y: start, width: height * 1.7, height };
      bars(context, code, false, ink);
      const room = code.x - inside.x - height * 0.4, isAlone = !frame.words.second || !frame.words.title;
      write("title", { x: inside.x, y: start + height * (isAlone ? 0.5 : 0.3), size: height * 0.56, leastSize: height * 0.34, room, color: ink });
      write("second", { x: inside.x, y: start + height * (isAlone ? 0.5 : 0.84), size: height * 0.29, room, color: soft });
    },
  },
  calendar: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, write, print }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink, soft } = inksOn(frame.color), red = isDark(frame.color) ? "#ff8a78" : "#cf3b2b";
      const above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top, { x: left, width } = inside;
      wire(context, outside, 62 * unit, above * 0.42, above * 0.12, above * 0.32);
      const isRow = below < above * 3, head = top + below * (isRow ? 0.21 : 0.13), size = below * (isRow ? 0.2 : 0.12);
      print("July 2026", "fraunces", { x: left, y: head, size, room: width * 0.55, color: red });
      write("title", { x: left + width, y: head, size: size * 0.95, room: width * 0.44, align: "right", color: ink });
      const first = 2, days = 31; // It begins on a Wednesday, and weeks on Monday.
      const columns = isRow ? 16 : 7, rows = isRow ? 2 : 6, start = top + below * (isRow ? 0.36 : 0.22);
      const cell = { width: width / columns, height: (below * (isRow ? 0.54 : 0.73)) / rows }, small = Math.min(cell.height * 0.52, cell.width * 0.5);
      const put = (words: string, place: number, color: string) => print(words, "montserrat", { x: left + ((place % columns) + 0.5) * cell.width, y: start + (Math.floor(place / columns) + 0.5) * cell.height, size: small, room: cell.width, align: "center", color });
      if (!isRow) [..."MTWTFSS"].forEach((letter, i) => put(letter, i, soft));
      for (let day = 1; day <= days; day++) put(`${day}`, day - 1 + (isRow ? 0 : 7 + first), (day + first) % 7 === 0 ? red : ink);
    },
  },
  stamp: {
    outline: addPerforated,
    draw({ context, frame, inside, outside, unit, fillRing, lineAround, write }) {
      fillRing();
      const { ink, soft } = inksOn(frame.color), top = bottomOf(inside), below = bottomOf(outside) - top, side = inside.x - outside.x, right = inside.x + inside.width;
      lineAround(2 * unit, soft);
      const y = top + (below - side * 0.3) * 0.5;
      write("title", { x: inside.x, y, size: below * 0.34, leastSize: below * 0.22, room: inside.width * 0.68, color: ink });
      write("second", { x: right, y, size: below * 0.5, leastSize: below * 0.3, room: inside.width * 0.28, align: "right", color: isDark(frame.color) ? "#ffd166" : "#b5342a" });
      // The postmark comes in over the corner, so it leaves the photos nearly free.
      const x = right + 4 * unit, middle = inside.y - 4 * unit, radius = 88 * unit;
      context.save();
      shape(context, () => addPerforated(context, { outside }, unit), () => context.clip());
      strokes(context, "rgb(24 26 40 / 0.6)", 4 * unit, () => {
        for (const part of [1, 0.7]) {
          context.moveTo(x + radius * part, middle);
          context.arc(x, middle, radius * part, 0, Math.PI * 2);
        }
        for (const i of [-1, 0, 1]) {
          const at = middle + i * radius * 0.28, start = x - radius * 1.06, step = radius * 0.3;
          context.moveTo(start, at);
          for (let wave = 0; wave < 5; wave++) context.quadraticCurveTo(start - (wave + 0.5) * step, at + (wave % 2 ? 1 : -1) * radius * 0.16, start - (wave + 1) * step, at);
        }
      });
      context.restore();
    },
  },
  card: {
    draw({ context, frame, inside, outside, outsideRadius, unit, fillRing, edge, lineAround, write }) {
      const shine = context.createLinearGradient(outside.x, outside.y, outside.x + outside.width, bottomOf(outside));
      for (const [at, to, part] of [[0, 1, 0.45], [0.22, 0, 0], [0.4, 1, 0.55], [0.55, 0, 0.12], [0.75, 1, 0.35], [1, 0, 0.18]] as const) shine.addColorStop(at, cssColor(mixed(frame.color, to, part)));
      context.fillStyle = shine;
      fillRing();
      edge(3 * unit, "rgb(255 255 255 / 0.55)");
      lineAround(5 * unit, "rgb(255 255 255 / 0.85)");
      const side = inside.x - outside.x, top = bottomOf(inside), ink = "#2b2620";
      const plate = (y: number, height: number): Rectangle => {
        const area = { x: inside.x - 5 * unit, y, width: inside.width + 10 * unit, height };
        context.fillStyle = "rgb(255 255 255 / 0.82)";
        shape(context, () => addRound(context, area, Math.min(outsideRadius * 0.4, height / 2)));
        return area;
      };
      const head = plate(outside.y + side * 0.55, inside.y - outside.y - side), foot = plate(top + side * 0.45, bottomOf(outside) - top - side);
      const size = head.height * 0.55, y = head.y + head.height / 2, star = head.height * 0.27, firstStar = head.x + head.width - star * 10.3;
      for (let i = 0; i < 5; i++) {
        context.fillStyle = i < 4 ? "#e8a013" : "rgb(43 38 32 / 0.2)";
        shape(context, () => addStar(context, firstStar + i * star * 2.15, y, star));
      }
      write("title", { x: head.x + size * 0.6, y, size, leastSize: size * 0.7, room: firstStar - star * 2 - head.x - size * 0.6, color: ink });
      write("second", { x: foot.x + size * 0.6, y: foot.y + foot.height / 2, size: foot.height * 0.36, leastSize: foot.height * 0.28, room: foot.width - size * 1.2, mostLines: 2, color: ink });
    },
  },
  notebook: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, write }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink } = inksOn(frame.color), above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top, size = below * 0.29;
      (["title", "second"] as const).forEach((id, i) => {
        const y = top + below * (i ? 0.84 : 0.43);
        context.fillStyle = "rgb(100 145 210 / 0.45)";
        context.fillRect(outside.x, y, outside.width, 2 * unit);
        write(id, { x: inside.x + size * 0.2, y: y - size * 0.36, size, leastSize: size * 0.75, room: inside.width - size * 0.4, color: ink });
      });
      wire(context, outside, 50 * unit, above * 0.5, above * 0.12, above * 0.42);
    },
  },
  slide: {
    draw({ context, frame, inside, outside, outsideRadius, unit, fillRing, edge, lineAround, write, print }) {
      fillRing();
      edge(unit, faint(frame.color));
      const { ink, soft } = inksOn(frame.color), above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      // The fibres of the cardboard.
      const random = numbers(9);
      context.save();
      shape(context, () => {
        addRound(context, outside, outsideRadius);
        addRound(context, inside, 0);
      }, () => context.clip("evenodd"));
      for (let i = 0; i < 260; i++) {
        const x = outside.x + random() * outside.width, y = outside.y + random() * outside.height, turn = random() * 3.2, long = (4 + random() * 9) * unit;
        strokes(context, `rgb(90 70 40 / ${0.05 + random() * 0.09})`, 1.1 * unit, () => {
          context.moveTo(x, y);
          context.lineTo(x + Math.cos(turn) * long, y + Math.sin(turn) * long);
        });
      }
      context.restore();
      lineAround(15 * unit, "rgb(60 45 20 / 0.12)");
      lineAround(5 * unit, "#17171a");
      write("title", { x: outside.x + outside.width / 2, y: outside.y + above * 0.45, size: above * 0.5, leastSize: above * 0.34, room: inside.width, align: "center", color: isDark(frame.color) ? "#ffffff" : "#2b3a78" });
      const y = top + below * 0.58, size = below * 0.2, right = inside.x + inside.width;
      print("24 x 36 mm", "montserrat", { x: inside.x, y, size, room: inside.width / 2, color: soft });
      print("12", "montserrat", { x: right - size * 1.4, y, size: size * 1.2, room: inside.width / 2, align: "right", color: ink });
      context.fillStyle = "#d8452e";
      triangle(context, right - size * 0.5, y, size * 0.55, 1);
    },
  },
  cassette: {
    draw({ context, inside, outside, outsideRadius, unit, fillRing, edge, write, print }) {
      fillRing();
      edge(2 * unit, "rgb(255 255 255 / 0.14)");
      const side = inside.x - outside.x, above = inside.y - outside.y, top = bottomOf(inside), below = bottomOf(outside) - top;
      for (const [x, y] of cornersOf(inset(outside, Math.max(side * 0.5, outsideRadius * 0.55)))) {
        context.fillStyle = "rgb(0 0 0 / 0.4)";
        dot(context, x, y, side * 0.2);
        strokes(context, "rgb(255 255 255 / 0.45)", side * 0.05, () => cross(context, x, y, side * 0.09));
      }
      const label = { x: inside.x, y: outside.y + side * 0.55, width: inside.width, height: above - side * 0.55 }, size = label.height * 0.62, y = label.y + label.height / 2;
      context.fillStyle = "#f6efdf";
      shape(context, () => addRound(context, label, [10 * unit, 0]));
      context.fillStyle = "#d8452e";
      shape(context, () => addRound(context, { x: label.x + size * 0.3, y: y - size * 0.45, width: size * 0.9, height: size * 0.9 }, size * 0.12));
      print("A", "oswald", { x: label.x + size * 0.75, y, size: size * 0.66, room: size, align: "center", color: "#ffffff" });
      context.fillStyle = "rgb(60 80 130 / 0.35)";
      context.fillRect(label.x + size * 1.5, y + size * 0.42, label.width - size * 1.8, 1.8 * unit);
      write("title", { x: label.x + size * 1.55, y, size, leastSize: size * 0.7, room: label.width - size * 1.9, color: "#26305c" });
      // Stripes below the photos, and in them the window with both reels.
      const strip = below * 0.6;
      ["#f0b23c", "#e2703a", "#c9403c"].forEach((style, i) => {
        context.fillStyle = style;
        context.fillRect(inside.x, top + (i * strip) / 3, inside.width, strip / 3 + 0.5 * unit);
      });
      const width = Math.min(inside.width * 0.62, strip * 4), view = { x: outside.x + (outside.width - width) / 2, y: top + strip * 0.12, width, height: strip * 0.76 };
      const radius = view.height * 0.36, middle = view.y + view.height / 2, reels = [view.x + view.height / 2, view.x + width - view.height / 2] as const;
      const [black, white] = ["#1c1d22", "#f3f1ea"];
      context.fillStyle = black;
      shape(context, () => addRound(context, view, view.height / 2));
      context.save();
      shape(context, () => addRound(context, { x: reels[0] + radius * 1.4, y: middle - radius * 0.75, width: reels[1] - reels[0] - radius * 2.8, height: radius * 1.5 }, 4 * unit), () => context.clip());
      context.fillStyle = "#6a7080";
      context.fillRect(view.x, view.y, width, view.height);
      context.fillStyle = "#4a2d22";
      dot(context, reels[0], middle, radius * 2.5);
      dot(context, reels[1], middle, radius * 1.7);
      context.restore();
      for (const x of reels) {
        for (const [style, part] of [[white, 1], [black, 0.62]] as const) {
          context.fillStyle = style;
          dot(context, x, middle, radius * part);
        }
        strokes(context, white, radius * 0.18, () => {
          for (let turn = 0.2; turn < Math.PI * 2; turn += Math.PI / 3) {
            context.moveTo(x + Math.cos(turn) * radius * 0.38, middle + Math.sin(turn) * radius * 0.38);
            context.lineTo(x + Math.cos(turn) * radius * 0.7, middle + Math.sin(turn) * radius * 0.7);
          }
        }, "butt");
      }
      const low = top + strip + below * 0.09, base = bottomOf(outside), half = Math.min(outside.width * 0.31, below * 2.1), x = outside.x + outside.width / 2;
      context.fillStyle = "rgb(255 255 255 / 0.1)";
      shape(context, () => {
        for (const [dx, y] of [[below * 0.1 - half, low], [half - below * 0.1, low], [half, base], [-half, base]] as const) context.lineTo(x + dx, y);
      });
      context.fillStyle = "rgb(0 0 0 / 0.5)";
      for (const part of [-0.72, -0.36, 0.36, 0.72]) dot(context, x + half * part, (low + base) / 2, below * 0.04);
    },
  },
  window: {
    draw({ context, frame, inside, outside, unit, fillRing, edge, lineAround }) {
      const side = inside.x - outside.x, top = bottomOf(inside), below = bottomOf(outside) - top;
      const shade = (opacity: number) => `rgb(30 25 20 / ${opacity})`;
      fillRing();
      edge(1.5 * unit, shade(0.18));
      // The part that opens.
      strokes(context, shade(isDark(frame.color) ? 0.5 : 0.2), 2 * unit, () => context.rect(outside.x + side * 0.42, outside.y + side * 0.42, outside.width - side * 0.84, inside.height + side * 1.16), "butt");
      lineAround(3 * unit, shade(0.3));
      const bar = side * 0.24, x = inside.x + (inside.width - bar) / 2, y = inside.y + inside.height * 0.32;
      for (const [style, off] of [[shade(0.28), bar * 0.45], [cssColor(frame.color), 0]] as const) {
        context.fillStyle = style;
        context.fillRect(x + off, inside.y, bar, inside.height);
        context.fillRect(inside.x, y + off, inside.width, bar);
      }
      const sill = { x: outside.x - side * 0.4, y: bottomOf(outside) - below * 0.42, width: outside.width + side * 0.8, height: below * 0.42 };
      for (const [style, from, height] of [[shade(0.22), -0.17, 0.17], [cssColor(mixed(frame.color, 1, 0.3)), 0, 1], [shade(0.18), 0.7, 0.3]] as const) {
        context.fillStyle = style;
        context.fillRect(sill.x, sill.y + sill.height * from, sill.width, sill.height * height);
      }
    },
  },
};

const bottomOf = ({ y, height }: Rectangle) => y + height;
const faint = (color: Color) => (isDark(color) ? "rgb(255 255 255 / 0.16)" : "rgb(0 0 0 / 0.12)");
const inksOn = (color: Color) => (isDark(color)
  ? { ink: "#f3f3f5", soft: "rgb(255 255 255 / 0.66)", line: "rgb(255 255 255 / 0.24)" }
  : { ink: "#26262b", soft: "rgb(30 30 40 / 0.68)", line: "rgb(30 30 40 / 0.18)" });

/** The same ones every time, between 0 and 1. */
function numbers(seed: number): () => number {
  let last = seed;
  return () => (last = (last * 16807) % 2147483647) / 2147483647;
}

function shape(context: Context, add: () => void, use = () => context.fill()): void {
  context.beginPath();
  add();
  use();
}

function strokes(context: Context, style: string, width: number, add: () => void, end: "round" | "butt" = "round"): void {
  context.strokeStyle = style;
  context.lineWidth = width;
  context.lineCap = end;
  context.lineJoin = end === "round" ? "round" : "miter";
  shape(context, add, () => context.stroke());
}

const dot = (context: Context, x: number, y: number, radius: number) => shape(context, () => context.arc(x, y, radius, 0, Math.PI * 2));

/** A line, of which the first part is done. */
function progress(context: Context, from: number, to: number, y: number, thick: number, part: number, rest: string, done: string, knob: string): void {
  for (const [style, width] of [[rest, to - from], [done, (to - from) * part]] as const) {
    context.fillStyle = style;
    shape(context, () => addRound(context, { x: from, y: y - thick / 2, width, height: thick }, thick));
  }
  context.fillStyle = knob;
  dot(context, from + (to - from) * part, y, thick * 1.6);
}

function cross(context: Context, x: number, y: number, half: number): void {
  context.moveTo(x - half, y - half);
  context.lineTo(x + half, y + half);
  context.moveTo(x + half, y - half);
  context.lineTo(x - half, y + half);
}

/** Points to the right, or to the left when `way` is -1. */
const triangle = (context: Context, x: number, y: number, half: number, way: number) => shape(context, () => {
  for (const [dx, dy] of [[-0.7, -1], [0.95, 0], [-0.7, 1]] as const) context.lineTo(x + way * dx * half, y + dy * half);
});

/** To the next one, or back. */
function skip(context: Context, x: number, y: number, half: number, way: number): void {
  triangle(context, x - way * half * 0.35, y, half * 0.95, way);
  context.fillRect(x + way * half * 0.75 - half * 0.13, y - half * 0.95, half * 0.26, half * 1.9);
}

function addHeart(context: Context, x: number, y: number, size: number): void {
  context.moveTo(x, y + 0.45 * size);
  context.bezierCurveTo(x - 0.75 * size, y - 0.05 * size, x - 0.5 * size, y - 0.62 * size, x, y - 0.24 * size);
  context.bezierCurveTo(x + 0.5 * size, y - 0.62 * size, x + 0.75 * size, y - 0.05 * size, x, y + 0.45 * size);
}

function addStar(context: Context, x: number, y: number, radius: number): void {
  for (let i = 0; i < 10; i++) {
    const turn = (i * Math.PI) / 5 - Math.PI / 2, far = i % 2 ? radius * 0.45 : radius;
    context.lineTo(x + Math.cos(turn) * far, y + Math.sin(turn) * far);
  }
}

/** Each corner, and the ways from it into the area. */
const cornersOf = ({ x, y, width, height }: Rectangle) => [[x, y, 1, 1], [x + width, y, -1, 1], [x + width, y + height, -1, -1], [x, y + height, 1, -1]] as const;

const PIXEL_HEART = [" ##  ## ", "#oo##oo#", "#oxxxxx#", "#xxxxxx#", " #xxxx# ", "  #xx#  ", "   ##   "];

/** A rectangle whose corners are three steps of large pixels. */
function addSteps(context: Context, area: Rectangle, pixel: number): void {
  const steps = [[0, 3], [1, 3], [1, 2], [2, 2], [2, 1], [3, 1], [3, 0]] as const;
  const points = cornersOf(area).flatMap(([x, y, wayX, wayY], corner) => {
    const own = steps.map(([across, down]) => [x + wayX * across * pixel, y + wayY * down * pixel] as const);
    return corner % 2 ? own.reverse() : own;
  });
  points.forEach(([x, y], i) => context[i ? "lineTo" : "moveTo"](x, y));
  context.closePath();
}

/** Bars like the ones that stand for a number on a thing in a shop. */
function bars(context: Context, { x, y, width, height }: Rectangle, isOnWhite: boolean, style: string): void {
  if (isOnWhite) {
    context.fillStyle = "#ffffff";
    context.fillRect(x, y, width, height);
  }
  const random = numbers(11), pad = isOnWhite ? width * 0.07 : 0, count = 58, step = (width - pad * 2) / count;
  context.fillStyle = style;
  for (let i = 0; i < count;) {
    const wide = Math.min(count - i, 1 + Math.floor(random() * 3));
    context.fillRect(x + pad + i * step, y + pad, wide * step, height - pad * 2);
    i += wide + 1 + Math.floor(random() * 2);
  }
}

/** A wire through holes along the upper edge. Its loops go up over the edge. */
function wire(context: Context, { x: left, y: top, width }: Rectangle, wanted: number, down: number, hole: number, up: number): void {
  const count = Math.max(7, Math.round(width / wanted));
  for (let i = 0; i < count; i++) {
    const x = left + ((i + 0.5) * width) / count, y = top + down;
    context.fillStyle = "rgb(35 35 40 / 0.75)";
    dot(context, x, y, hole);
    for (const [style, thick] of [["#6c7078", hole * 0.62], ["#d9dce1", hole * 0.28]] as const) strokes(context, style, thick, () => {
      context.moveTo(x, y);
      context.bezierCurveTo(x - hole * 1.5, y - down * 0.3, x - hole * 1.3, top - up, x + hole * 0.2, top - up);
      context.bezierCurveTo(x + hole * 1.3, top - up, x + hole * 1.2, top - up * 0.3, x + hole * 0.9, top + down * 0.05);
    });
  }
}

/** Where a ticket is torn, and how large the notches at the ends of that line are. */
function tearOf({ inside, outside }: Pick<FramePlace, "inside" | "outside">) {
  const top = bottomOf(inside), below = bottomOf(outside) - top;
  return { tear: top + below * 0.24, notch: below * 0.14 };
}

function addTicket(context: Context, { inside, outside, outsideRadius }: FramePlace): void {
  const { x, y, width, height } = outside, { tear, notch } = tearOf({ inside, outside });
  context.moveTo(x + outsideRadius, y);
  context.arcTo(x + width, y, x + width, y + height, outsideRadius);
  context.arc(x + width, tear, notch, -Math.PI / 2, Math.PI / 2, true);
  context.arcTo(x + width, y + height, x, y + height, outsideRadius);
  context.arcTo(x, y + height, x, y, outsideRadius);
  context.arc(x, tear, notch, Math.PI / 2, -Math.PI / 2, true);
  context.arcTo(x, y, x + width, y, outsideRadius);
  context.closePath();
}

/** Half round holes all around, as many as fit, with a whole tooth at each corner. */
function addPerforated(context: Context, { outside: { x, y, width, height } }: Pick<FramePlace, "outside">, unit: number): void {
  context.moveTo(x, y);
  for (const [startX, startY, turn, length] of [[x, y, 0, width], [x + width, y, 0.5, height], [x + width, y + height, 1, width], [x, y + height, 1.5, height]] as const) {
    const count = Math.max(4, Math.round(length / (34 * unit))), step = length / count, angle = turn * Math.PI;
    for (let i = 0; i < count; i++) context.arc(startX + Math.cos(angle) * (i + 0.5) * step, startY + Math.sin(angle) * (i + 0.5) * step, step * 0.32, angle + Math.PI, angle, true);
    context.lineTo(startX + Math.cos(angle) * length, startY + Math.sin(angle) * length);
  }
  context.closePath();
}
