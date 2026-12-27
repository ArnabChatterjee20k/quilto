import type { CanvasSize, Placements, Point } from "@quilto/engine";
import { isOfLeaves } from "./light-and-shadow.ts";
import type { ShadeKind, Swayed } from "./light-and-shadow.ts";
import type { PictureSize } from "./picture.ts";
import type { Area } from "./text-place.ts";

/** Each video begins with the finished collage, because galleries and chats show the first picture. In a loop, the end goes on into it. */
export const WHOLE_SECONDS = 0.4;
/** Then that fades softly, and the photos begin to move. */
export const CHANGE_SECONDS = 0.3;
/** Slow zoom goes close instead: faded, each photo would be seen twice, in two sizes. */
export const GO_CLOSE_SECONDS = 0.95;
/** In this time the stickers go, and only then does it get closer. They stand still, and would lie elsewhere on the photos. */
const STICKERS_GO_SECONDS = 0.2;
/** When the camera is closest, or nearly. */
export const CLOSEST_AT = WHOLE_SECONDS + GO_CLOSE_SECONDS;

/** At the end nothing moves for so long, so that people can look at the finished collage. */
export const STILL_SECONDS = 1;
const FADE_SECONDS = 0.6;
/** When the first photo begins to come. It is on its way in the first picture and lands within half a second, so that the collage is never empty for long. */
const START_SECONDS = -0.2;
/** Before Slow zoom begins to move. */
const HOLD_SECONDS = 0.25;
const CAPTIONS_COME_SECONDS = 0.3;
const FLIGHT_SECONDS = 0.7;
/** How much larger the photos are halfway. */
const ZOOM = 0.05;
/** Between two photos that come, at most. With few photos all are soon there. */
export const MOST_WAIT_SECONDS = 0.9;
/** The rest shows the finished collage. */
const ARRIVE_SHARE = 2 / 3;
/** With so few photos that rest is long. So the camera comes a little closer and goes back, very slowly. */
const FEW_PHOTOS = 3;
const REST_ZOOM = 0.03;
const LEAST_REST_ZOOM_SECONDS = 1.5;
const MOST_TURN = 28;
/** Of its full size. Less than that would not be seen. */
const SMALLEST = 0.02;
/** How close Slow zoom begins, at most and at least, and how much of the video what it begins with takes. */
const MOST_ZOOM = 2.4;
const LEAST_ZOOM = 1.3;
const FOCUS_SHARE = 0.8;
/** Of these the first are used, as many as there is time for. */
export const MOST_STOPS = 6;
/** How much of the video goes to the photos shown large, how much of the canvas each takes, and how long it stays. */
const CLOSE_UP_SHARE = 0.68;
const CLOSE_UP_SIZE = 0.8;
const LEAST_CLOSE_UP_SECONDS = 0.8;
const MOST_CLOSE_UP_SECONDS = 1.7;
const LEAVE_SECONDS = 0.55;
/** Of the shorter side of the canvas, for a photo in the pile. */
const PILE_SIZE = 0.45;
/** Those below hardly show, and drawing many large ones on one another takes long. */
const MOST_IN_PILE = 12;
const FALL_SECONDS = 0.45;
const SETTLE_SECONDS = 0.3;
/** The camera of the tour: how long it stays, moves and goes back at the end, how much of the picture a photo takes, and how close it goes. */
const TOUR_STAYS_SECONDS = 0.6;
const TOUR_MOVES_SECONDS = 0.8;
const TOUR_ENDS_SECONDS = 1.4;
/** When there is time for one photo only, two need less time, and the stickers begin to come while it still goes back. */
const HURRIED_TOUR = { moves: 0.7, ends: 1.15, intoStickers: 0.3 };
const TOUR_SHARE = 0.86;
const MOST_TOUR_ZOOM = 7;
/** 120 a minute. */
const BEAT_SECONDS = 0.5;
/** Of its width, for one that is seen from the side. */
const THINNEST_CARD = 0.02;
/** That trade places at the same time, and how long that takes at least. */
const MOST_PAIRS = 3;
/** Fewer photos have fewer pairs, so that most of the collage stays calm. */
const PHOTOS_PER_PAIR = 20;
const LEAST_TRADE_SECONDS = 0.95;
/** How far a photo floats, of the shorter side of the canvas. */
const FLOAT_SHARE = 0.008;
/** How long the wind takes to come and to rest again, and one sway of the leaves. */
const WIND_COMES_SECONDS = 0.9;
const WIND_RESTS_SECONDS = 1.4;
const SWAY_SECONDS = 3.2;

/** What H.264 at level 4 allows, which every phone can show: 1080 x 1920 at 30 pictures per second. */
const MOST_ACROSS = 1080;
const MOST_BLOCKS = 8160;
const LONGEST = 3840;
const BLOCK = 16;

export interface VideoStill {
  readonly placements: Float32Array;
  readonly angles: Float32Array;
  /** Of the photos and the background. */
  zoom: number;
  /** In canvas pixels: the zoom moves everything but this. */
  fixed: Point;
  /** How large each photo is, from 0 to a little above 1. Without it all are in full size. */
  sizes?: Float32Array;
  /** A photo is so much larger than in the collage that it needs more of its pixels. */
  isCloseUp?: boolean;
  /** From 0 to 1. Texts are always there, so that they can be read, and a caption when its photo is in its place. */
  stickerOpacity: number;
  /** Where light and shadow have moved to. Then the photos and texts are as in the finished collage. */
  light?: Swayed;
  /** How much of the finished collage lies above all that, from 0 to 1. */
  whole: number;
  /** When all is where it belongs: the whole picture so much larger, around its middle. */
  wholeZoom?: number;
  /** Of all captions, where other photos lie over the places for a while. */
  captionOpacity?: number;
  /** How much of a soft shadow the texts have that have nothing behind them, from 0 to 1. Photos come under them then. */
  textShadow?: number;
  /** The photos from the lowest to the topmost. Without it they lie as in the collage. */
  order?: readonly number[];
  /** Cards that still show their plain side, with their middle. */
  backs?: readonly Back[];
}

export interface Back {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Clockwise degrees. */
  readonly angle: number;
}

/** A photo worth a look of its own, and the part of the canvas that has to be seen of it. */
export interface Stop {
  readonly photo: number;
  readonly area: Area;
  /** Around its faces. */
  readonly faces?: Area;
}

export interface MovingCollage {
  readonly canvas: CanvasSize;
  readonly placements: Placements;
  readonly angles: Float32Array | undefined;
  readonly seconds: number;
  /** What matters most, such as a face, in canvas pixels. */
  readonly focus: Area;
  /** Light and shadow over it. */
  readonly light?: ShadeKind;
  /** Texts or captions, which stand still. */
  readonly hasTexts: boolean;
  /** They belong to places on the photos, so they come last. */
  readonly hasStickers: boolean;
  /** Locked photos, those with faces and the largest come first. None in a photomosaic. */
  readonly stops?: readonly Stop[];
  /** Those with a caption, which stands still. */
  readonly captioned?: ReadonlySet<number>;
  /** Photos in letters or a heart show only inside of it, so they can't be anywhere else for long. */
  readonly isCut?: boolean;
}

type Look = (collage: MovingCollage) => (second: number) => VideoStill;

/** What each does at a second of its movement. All end as the collage is. */
const videoLooks = {
  /** The photos come in from below, one after the other in reading order. */
  "fly-in": (collage) => {
    const { canvas, placements, angles } = collage;
    const { still, setRest, arriveBy, arrive } = start(collage);
    const order = readingOrder(placements), comes = arrive(evenlyBetween(START_SECONDS, arriveBy - FLIGHT_SECONDS, order.length), FLIGHT_SECONDS);
    const most = collage.hasTexts || collage.hasStickers || order.length <= FEW_PHOTOS ? 0 : ZOOM; // The photos would slide away under texts and stickers, and few have a zoom of their own.
    return (second) => {
      setRest(second);
      still.zoom = 1 + most * Math.sin(Math.PI * between(second / (collage.seconds - STILL_SECONDS))) ** 2; // None at either end, so nothing jumps.
      order.forEach((photo, i) => {
        const left = 1 - settled((second - comes[i]!) / FLIGHT_SECONDS), side = i % 2 ? 1 : -1;
        still.placements[photo * 4] = placements[photo * 4]! + left * side * 0.25 * canvas.width;
        still.placements[photo * 4 + 1] = placements[photo * 4 + 1]! + left * 1.1 * canvas.height;
        still.angles[photo] = (angles?.[photo] ?? 0) + left * side * MOST_TURN;
      });
      return still;
    };
  },
  /** Each grows out of its place, in the same order. */
  "one-by-one": (collage) => {
    const { canvas, placements } = collage;
    const { still, setRest, arriveBy, arrive } = start(collage);
    const order = readingOrder(placements), comes = arrive(evenlyBetween(START_SECONDS, arriveBy - FLIGHT_SECONDS, order.length), FLIGHT_SECONDS);
    const sizes = (still.sizes = new Float32Array(placements.length / 4).fill(1));
    return (second) => {
      setRest(second);
      order.forEach((photo, i) => {
        const size = settled((second - comes[i]!) / FLIGHT_SECONDS);
        const isThere = size > SMALLEST;
        sizes[photo] = Math.max(SMALLEST, size);
        const [x, y, width, height] = [0, 1, 2, 3].map((side) => placements[photo * 4 + side]!) as [number, number, number, number];
        still.placements[photo * 4] = isThere ? x + (width * (1 - size)) / 2 : canvas.width * 9; // Not there yet: far outside.
        still.placements[photo * 4 + 1] = y + (height * (1 - size)) / 2;
        still.placements[photo * 4 + 2] = width * sizes[photo]!;
        still.placements[photo * 4 + 3] = height * sizes[photo]!;
      });
      return still;
    };
  },
  /** From what matters most in the collage to all of it. */
  "slow-zoom": (collage) => {
    const { canvas, focus } = collage;
    const { still, lastAt, setRest } = start(collage);
    const longest = Math.max((focus.right - focus.left) / canvas.width, (focus.bottom - focus.top) / canvas.height);
    const zoom = Math.min(MOST_ZOOM, Math.max(LEAST_ZOOM, FOCUS_SHARE / longest));
    // The point that stays where it is, so that the focus is in the middle at the start, or as near to it as the edges allow.
    const fixed = (from: number, to: number, side: number) => Math.min(1, Math.max(0, ((from + to) / 2 / side - 0.5 / zoom) / (1 - 1 / zoom))) * side;
    still.fixed = { x: fixed(focus.left, focus.right, canvas.width), y: fixed(focus.top, focus.bottom, canvas.height) };
    return (second) => {
      setRest(second);
      still.zoom = zoom ** (1 - smooth((second - HOLD_SECONDS) / (lastAt - HOLD_SECONDS)));
      return still;
    };
  },
  /** Only light and shadow move, from where they are and back. */
  light: (collage) => {
    const { still } = start(collage);
    const lasts = collage.seconds - STILL_SECONDS;
    const move = movements[collage.light!] ?? (isOfLeaves(collage.light!) ? inTheWind : (second: number) => wandered(second / lasts));
    return (second) => {
      still.light = second > 0 && second < lasts ? move(second, lasts) : undefined;
      return still;
    };
  },
  /** Some are large in the middle for a moment, one after the other. Then each goes to its place, and the rest follow. */
  "close-ups": (collage) => {
    const { canvas, placements } = collage;
    const { still, put, stack, setRest, lastAt, arrive } = start(collage);
    const count = placements.length / 4, stops = stopsIn(collage);
    const shown = stops.slice(0, Math.max(1, Math.floor((CLOSE_UP_SHARE * lastAt) / LEAST_CLOSE_UP_SECONDS))).map(({ photo }) => photo);
    const captionsCome = collage.hasTexts ? CAPTIONS_COME_SECONDS : 0;
    const isAll = shown.length === count, each = Math.min(MOST_CLOSE_UP_SECONDS, ((isAll ? 1 : CLOSE_UP_SHARE) * lastAt - (isAll ? LEAVE_SECONDS + captionsCome : 0)) / shown.length);
    const rest = readingOrder(placements).filter((photo) => !shown.includes(photo));
    const restFrom = shown.length * each, restComes = arrive(evenlyBetween(restFrom, Math.max(restFrom, lastAt - FLIGHT_SECONDS), rest.length), FLIGHT_SECONDS, restFrom + LEAVE_SECONDS + captionsCome);
    const middle = { x: canvas.width / 2, y: canvas.height / 2 };
    return (second) => {
      setRest(second);
      const top: number[] = [];
      shown.forEach((photo, i) => {
        const [width, height] = [placements[photo * 4 + 2]!, placements[photo * 4 + 3]!];
        const large = Math.max(1, Math.min((CLOSE_UP_SIZE * canvas.width) / width, (CLOSE_UP_SIZE * canvas.height) / height));
        const comes = i === 0 ? 1 : settled((second - i * each + 0.1) / 0.45);
        const goes = smooth((second - (i + 1) * each + 0.1) / LEAVE_SECONDS);
        if (goes < 1) top.push(photo);
        // From below: out of the middle, it would begin on the face of the one before.
        put(photo, { from: { x: middle.x, y: middle.y + (1 - comes) * canvas.height }, away: 1 - goes, size: comes > 0 ? 1 + (large - 1) * (1 - goes) : 0, straight: 1 - goes });
      });
      rest.forEach((photo, i) => put(photo, { size: settled((second - restComes[i]!) / FLIGHT_SECONDS) }));
      still.isCloseUp = top.length > 0;
      still.captionOpacity = smooth((second - restFrom - LEAVE_SECONDS) / CAPTIONS_COME_SECONDS); // Once no large photo can lie over one.
      still.textShadow = shown.reduce((most, _, i) => Math.max(most, smooth(((i + 1) * each - 0.1 + LEAVE_SECONDS - second) / LEAVE_SECONDS)), 0);
      stack(top);
      return still;
    };
  },
  /** From a pile in the middle to their places, like cards. */
  "dealt-out": (collage) => {
    const { canvas, placements } = collage;
    const { still, put, stack, setRest, arriveBy, arrive } = start(collage);
    const count = placements.length / 4, order = arrivalOrder(collage), random = randomFrom(count);
    const longest = order.map((photo) => Math.max(placements[photo * 4 + 2]!, placements[photo * 4 + 3]!)).sort((a, b) => a - b)[count >> 1] ?? 1;
    const inPile = Math.min(8, (PILE_SIZE * Math.min(canvas.width, canvas.height)) / longest);
    const lies = order.map(() => ({ x: canvas.width / 2 + (random() - 0.5) * 0.03 * canvas.width, y: canvas.height / 2 + (random() - 0.5) * 0.03 * canvas.height, turn: (random() - 0.5) * 22 }));
    const comes = arrive(evenlyBetween(0.15, arriveBy - FLIGHT_SECONDS, count), FLIGHT_SECONDS);
    return (second) => {
      setRest(second);
      const [pile, flying]: [number[], number[]] = [[], []];
      order.forEach((photo, i) => {
        const part = between((second - comes[i]!) / FLIGHT_SECONDS), there = 1 - (1 - part) ** 3;
        if (part <= 0) pile.push(photo);
        else if (part < 1) flying.push(photo);
        const isDeep = pile.length > MOST_IN_PILE;
        put(photo, { from: lies[i]!, away: 1 - there, size: isDeep ? 0 : 1 + (inPile - 1) * (1 - there) ** 2, turn: lies[i]!.turn * (1 - there) + (i % 2 ? 1 : -1) * 24 * Math.sin(Math.PI * there) });
      });
      stack([...pile.reverse(), ...flying]);
      return still;
    };
  },
  /** From above, larger because they are closer, a little turned until they lie. */
  dropped: (collage) => {
    const { placements, canvas } = collage;
    const { still, put, stack, setRest, arriveBy, arrive } = start(collage);
    const count = placements.length / 4, order = arrivalOrder(collage), random = randomFrom(count + 7);
    const lasts = FALL_SECONDS + SETTLE_SECONDS, comes = arrive(evenlyBetween(START_SECONDS, arriveBy - lasts, count), lasts);
    const turns = order.map((_, i) => (i % 2 ? 1 : -1) * (6 + 8 * random()));
    return (second) => {
      setRest(second);
      const falling: number[] = [];
      order.forEach((photo, i) => {
        const since = second - comes[i]!;
        const fallen = between(since / FALL_SECONDS), lies = smooth((since - FALL_SECONDS) / SETTLE_SECONDS);
        if (since < lasts) falling.push(photo);
        const [y, height] = [placements[photo * 4 + 1]!, placements[photo * 4 + 3]!];
        const from = { x: placements[photo * 4]! + placements[photo * 4 + 2]! / 2 + turns[i]! * 0.004 * canvas.width, y: -height * 1.1 };
        put(photo, { from, away: since <= 0 ? 1 + (y + height) / canvas.height : 1 - fallen ** 2, size: 1 + 0.75 * (1 - fallen ** 2) - 0.035 * Math.sin(Math.PI * between((since - FALL_SECONDS) / SETTLE_SECONDS)), turn: turns[i]! * (1 - lies) * (0.55 + 0.45 * (1 - fallen)) });
      });
      stack(falling);
      return still;
    };
  },
  /** From photo to photo, close, and then all of the collage. */
  tour: (collage) => {
    const { canvas, hasStickers } = collage;
    const { still, lastAt, setRest } = start(collage);
    const unhurriedCount = Math.floor((lastAt - TOUR_ENDS_SECONDS + TOUR_MOVES_SECONDS) / (TOUR_STAYS_SECONDS + TOUR_MOVES_SECONDS));
    const stops = stopsIn(collage), isHurried = unhurriedCount < 2 && stops.length > 1;
    const last = lastAt + (isHurried && hasStickers ? HURRIED_TOUR.intoStickers : 0);
    const [count, moves, ends] = isHurried ? [2, HURRIED_TOUR.moves, HURRIED_TOUR.ends] : [Math.max(1, unhurriedCount), TOUR_MOVES_SECONDS, TOUR_ENDS_SECONDS];
    const views = nextToEachOther(stops.slice(0, count)).map(({ area, faces }) => {
      const partOf = (area: Area) => Math.max((area.right - area.left) / canvas.width, (area.bottom - area.top) / canvas.height);
      // A photo that nearly fills the collage loses a little at its edges, but never a part of a face.
      const least = faces ? Math.max(1, Math.min(LEAST_ZOOM, TOUR_SHARE / partOf(faces))) : LEAST_ZOOM;
      const zoom = Math.max(least, Math.min(MOST_TOUR_ZOOM, TOUR_SHARE / partOf(area)));
      const middle = (from: number, to: number, side: number, face: readonly [number, number] | undefined) => {
        const at = insideAt(from, to, side, zoom), half = side / 2 / zoom;
        return face ? Math.max(face[1] - half, Math.min(face[0] + half, at)) : at;
      };
      return { zoom, x: middle(area.left, area.right, canvas.width, faces && [faces.left, faces.right]), y: middle(area.top, area.bottom, canvas.height, faces && [faces.top, faces.bottom]) };
    });
    const stays = (last - ends - (views.length - 1) * moves) / views.length;
    const whole = { zoom: 1, x: canvas.width / 2, y: canvas.height / 2 };
    return (second) => {
      setRest(second);
      const at = Math.min(views.length - 1, Math.floor(Math.max(0, second) / (stays + moves)));
      const since = second - at * (stays + moves), isLast = at === views.length - 1;
      const [from, to] = [views[at]!, views[at + 1] ?? whole];
      const part = smooth((since - stays) / (isLast ? ends : moves));
      // On the way it goes back a little, as an eye does. What is in the middle of the picture moves evenly.
      const far = Math.hypot((to.x - from.x) / canvas.width, (to.y - from.y) / canvas.height);
      const zoom = Math.max(1, from.zoom ** (1 - part) * to.zoom ** part * (isLast ? 1 : 1 - Math.min(0.3, 0.4 * far) * Math.sin(Math.PI * part)));
      const along = from.zoom === to.zoom ? part : (1 / zoomBetween(from.zoom, to.zoom, part) - 1 / from.zoom) / (1 / to.zoom - 1 / from.zoom);
      still.zoom = zoom;
      still.fixed = { x: fixedFor(from.x + (to.x - from.x) * along, canvas.width, zoom), y: fixedFor(from.y + (to.y - from.y) * along, canvas.height, zoom) };
      return still;
    };
  },
  /** Two beats a second, so that music with 120 beats a minute fits. */
  "on-the-beat": (collage) => {
    const { placements } = collage;
    const { still, put, setRest, lastAt, arriveBy, arrive } = start(collage);
    const count = placements.length / 4, order = canOverlap(collage) ? arrivalOrder(collage) : mixed(readingOrder(placements), randomFrom(count + 3));
    const first = BEAT_SECONDS - ((WHOLE_SECONDS + CHANGE_SECONDS) % BEAT_SECONDS);
    const beatsUntil = (end: number) => Math.max(1, Math.floor((end - first - BEAT_SECONDS * 0.8) / BEAT_SECONDS) + 1), beats = beatsUntil(lastAt);
    // The first comes on the beat before the movement begins, or the collage would be empty until the next one.
    const used = Math.min(count, beatsUntil(arriveBy) + 1), comes = arrive(order.map((_, i) => first + (Math.floor((i * used) / count) - 1) * BEAT_SECONDS), 0.38);
    return (second) => {
      setRest(second);
      delete still.wholeZoom; // The beat goes on.
      const beat = Math.min(beats - 1, Math.floor((second - first) / BEAT_SECONDS));
      const pulse = beat < 0 ? 0 : 0.045 * (1 - between((second - first - beat * BEAT_SECONDS) / 0.38)) ** 2;
      order.forEach((photo, i) => {
        const since = second - comes[i]!;
        put(photo, { size: since < 0 ? 0 : since > 0.38 ? 1 + pulse : popped(since / 0.38) });
      });
      return still;
    };
  },
  /** They grow in a wave. */
  "from-the-middle": (collage) => {
    const { canvas, placements } = collage;
    const { still, put, setRest, arriveBy, arrive } = start(collage);
    const away = Array.from({ length: placements.length / 4 }, (_, i) => Math.hypot((placements[i * 4]! + placements[i * 4 + 2]! / 2) / canvas.width - 0.5, (placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2) / canvas.height - 0.5));
    const nearestFirst = [...away.keys()].sort((a, b) => away[a]! - away[b]!), [nearest, farthest] = [away[nearestFirst[0]!]!, away[nearestFirst.at(-1)!]!];
    // Half by how far away it is and half by its turn, so that nothing waits where a ring of photos is far from the next one.
    const turns = new Map(nearestFirst.map((photo, i) => [photo, i / Math.max(1, away.length - 1)]));
    const lasts = 0.9;
    const comes = arrive(away.map((distance, photo) => {
      const turn = turns.get(photo)!, part = farthest - nearest < 1e-6 ? turn : (distance - nearest) / (farthest - nearest);
      return START_SECONDS + ((turn + part) / 2) * (arriveBy - lasts - START_SECONDS);
    }), lasts);
    return (second) => {
      setRest(second);
      comes.forEach((from, photo) => put(photo, { size: settled((second - from) / lasts) }));
      return still;
    };
  },
  /** Row after row, in turn from the left and the right. */
  "from-both-sides": (collage) => {
    const { canvas, placements } = collage;
    const { still, put, setRest, arriveBy, arrive } = start(collage);
    const found = rowsOf(placements), rows = found.length > 1 ? found : found[0]!.map((photo) => [photo]);
    const lasts = 1.1, rowSeconds = (arriveBy - lasts - START_SECONDS) / rows.length;
    // With few rows, their photos come one after the other. The one with the longest way is first, so that none passes another.
    const step = (photos: readonly number[]) => Math.max(0, rowSeconds - 0.35) / photos.length;
    const all = rows.flatMap((photos, row) => {
      const side = row % 2 ? -1 : 1;
      return (side > 0 ? photos : [...photos].reverse()).map((photo, i) => ({ photo, side, from: START_SECONDS + row * rowSeconds + i * step(photos) }));
    });
    const comes = arrive(all.map(({ from }) => from), lasts);
    return (second) => {
      setRest(second);
      all.forEach(({ photo, side }, i) => put(photo, { by: { x: (1 - between((second - comes[i]!) / lasts)) ** 3 * side * 1.1 * canvas.width, y: 0 } }));
      return still;
    };
  },
  /** Pairs swap a few times, and at the end all are where they belong. */
  "trading-places": (collage) => {
    const { placements, hasStickers } = collage;
    const { still, put, stack, setRest, lastAt } = start(collage);
    const count = placements.length / 4, own = Array.from({ length: count }, (_, i) => i);
    const lasts = lastAt - STICKERS_GO_SECONDS;
    const atOnce = Math.min(MOST_PAIRS, Math.max(1, Math.round(count / PHOTOS_PER_PAIR)));
    const pairs = pairsIn(placements, atOnce * Math.max(1, Math.floor(lasts / LEAST_TRADE_SECONDS / 2)));
    // Nobody is in two pairs. So the first ones can go back first, and nobody notices that it is all undone.
    const groups = Array.from({ length: Math.ceil(pairs.length / atOnce) }, (_, i) => pairs.slice(i * atOnce, (i + 1) * atOnce));
    const times = Math.max(1, Math.floor(lasts / LEAST_TRADE_SECONDS / 2 / groups.length)), rounds = groups.length * 2 * times;
    return (second) => {
      setRest(second);
      if (hasStickers) still.stickerOpacity = Math.max(still.stickerOpacity, 1 - smooth(second / STICKERS_GO_SECONDS));
      const at = (second - STICKERS_GO_SECONDS) / (lasts / rounds), round = Math.floor(at);
      for (const photo of own) put(photo, {});
      const moving: number[] = [];
      groups.forEach((group, i) => {
        const since = Math.min(2 * times, Math.max(0, Math.floor((round - i) / groups.length) + 1)); // How often it has begun to trade.
        const isMoving = round >= 0 && round < rounds && round % groups.length === i;
        const part = isMoving ? smooth((at - round) / 0.8) : 1, isAway = since % 2 === 1;
        const away = since === 0 ? 0 : isAway ? part : 1 - part;
        for (const [one, other] of group) for (const [photo, place] of [[one, other], [other, one]] as const) {
          put(photo, { inPlaceOf: [photo, place, away], size: 1 + 0.08 * Math.sin(Math.PI * away), by: besides(placements, photo, place, 0.16 * Math.sin(Math.PI * away)) });
          if (away > 0 && away < 1) moving.push(photo);
        }
      });
      stack(moving);
      return still;
    };
  },
  /** Like cards, plain at first, row by row. */
  "turn-over": (collage) => {
    const { canvas, placements } = collage;
    const { still, put, setRest, arriveBy, arrive } = start(collage);
    const rows = rowsOf(placements), photos = rows.flat(), lasts = 0.9, rowSeconds = (arriveBy - lasts - 0.1) / rows.length;
    const turns = rows.flatMap((photos, row) => photos.map((photo) => row + between(placements[photo * 4]! / canvas.width)));
    const comes = arrive(turns.map((turn) => 0.1 + (turn - turns[0]!) * rowSeconds), lasts); // The first one at once, wherever it is.
    return (second) => {
      setRest(second);
      const backs: Back[] = [];
      photos.forEach((photo, i) => {
        const [x, y, width, height] = [0, 1, 2, 3].map((side) => placements[photo * 4 + side]!) as [number, number, number, number];
        const part = smooth((second - comes[i]!) / lasts);
        const turned = Math.cos(Math.PI * (1 - part)), lift = 1 + 0.06 * Math.sin(Math.PI * part); // From -1, its back, to 1.
        const isBack = turned <= 0, across = Math.max(THINNEST_CARD, Math.abs(turned));
        put(photo, { size: turned > 0 ? lift : 0, across });
        if (isBack) backs.push({ x: x + width / 2, y: y + height / 2, width: across * width * lift, height: height * lift, angle: collage.angles?.[photo] ?? 0 });
      });
      still.backs = backs;
      return still;
    };
  },
  /** Each a little and at its own pace. It starts and ends at rest, so nothing jumps when the video begins again. */
  "gentle-float": (collage) => {
    const { canvas, placements, captioned } = collage;
    const { still, put } = start(collage);
    const count = placements.length / 4, random = randomFrom(count + 5), lasts = collage.seconds - STILL_SECONDS;
    const ways = Array.from({ length: count }, (_, i) => {
      const far = captioned?.has(i) ? 0 : Math.min(FLOAT_SHARE * Math.min(canvas.width, canvas.height), 0.06 * Math.min(placements[i * 4 + 2]!, placements[i * 4 + 3]!));
      return { far, turn: far > 0 ? 1.1 : 0, across: 3 + 1.5 * random(), down: 2.6 + 1.5 * random(), around: 3.4 + 1.5 * random(), at: 2 * Math.PI * random() };
    });
    return (second) => {
      const much = smooth(second / 1.1) * smooth((lasts - second) / 1.4);
      const wave = (seconds: number, at: number) => much * Math.sin((2 * Math.PI * second) / seconds + at);
      ways.forEach(({ far, turn, across, down, around, at }, photo) => put(photo, { by: { x: far * wave(across, at), y: far * wave(down, at * 2) }, turn: turn * wave(around, at * 3) }));
      return still;
    };
  },
} satisfies Record<string, Look>;

const stopsIn = ({ stops, placements }: MovingCollage): readonly Stop[] => stops?.length ? stops : readingOrder(placements).slice(0, MOST_STOPS).map((photo) => ({ photo, area: tileOf(placements, photo) }));

function tileOf(placements: Placements, photo: number): Area {
  const [x, y, width, height] = [0, 1, 2, 3].map((side) => placements[photo * 4 + side]!) as [number, number, number, number];
  return { left: x, right: x + width, top: y, bottom: y + height };
}

/** Which photos to show by themselves: locked ones, those with faces, and the largest, in this order. */
export function chooseStops(placements: Placements, isLocked: (photo: number) => boolean, facesOf: (photo: number) => readonly Area[]): Stop[] {
  const all = Array.from({ length: placements.length / 4 }, (_, photo) => {
    const area = tileOf(placements, photo), faces = facesOf(photo);
    // What the photo's place cuts off can't be seen anyway.
    const around = faces.length === 0 ? undefined : {
      left: Math.max(area.left, Math.min(...faces.map(({ left }) => left))), top: Math.max(area.top, Math.min(...faces.map(({ top }) => top))),
      right: Math.min(area.right, Math.max(...faces.map(({ right }) => right))), bottom: Math.min(area.bottom, Math.max(...faces.map(({ bottom }) => bottom))),
    };
    return { photo, area, around, rank: (isLocked(photo) ? 2 : 0) + (faces.length > 0 ? 1 : 0), size: (area.right - area.left) * (area.bottom - area.top) };
  });
  return all.sort((a, b) => b.rank - a.rank || Math.round(b.size - a.size) || a.photo - b.photo).slice(0, MOST_STOPS).map(({ photo, area, around }) => ({ photo, area, ...(around && { faces: around }) }));
}

/** The most important one first, then always the nearest of the others. */
function nextToEachOther(stops: readonly Stop[]): Stop[] {
  const left = [...stops], path = left.splice(0, 1);
  const middle = ({ area }: Stop) => [(area.left + area.right) / 2, (area.top + area.bottom) / 2] as const;
  while (left.length > 0) {
    const [x, y] = middle(path[path.length - 1]!);
    const far = left.map((stop) => Math.hypot(middle(stop)[0] - x, middle(stop)[1] - y));
    path.push(...left.splice(far.indexOf(Math.min(...far)), 1));
  }
  return path;
}

const zoomBetween = (from: number, to: number, part: number) => from ** (1 - part) * to ** part;
/** What is in the middle of the picture then, so that nothing outside of the canvas shows. */
const insideAt = (from: number, to: number, side: number, zoom: number) => Math.min(side - side / 2 / zoom, Math.max(side / 2 / zoom, (from + to) / 2));
/** The point that stays where it is when the zoom brings `middle` into the middle, or as near to it as the edges allow. */
const fixedFor = (middle: number, side: number, zoom: number) => (zoom <= 1.0001 ? side / 2 : Math.min(1, Math.max(0, (middle / side - 0.5 / zoom) / (1 - 1 / zoom))) * side);

/** The photos of each row, from the top, and each row from the left. */
function rowsOf(placements: Placements): number[][] {
  const rows: number[][] = [];
  let edge = -Infinity;
  for (const photo of readingOrder(placements)) {
    const { top, bottom } = tileOf(placements, photo), middle = (top + bottom) / 2;
    if (middle > edge) {
      rows.push([]);
      edge = middle + 0.45 * (bottom - top);
    }
    rows[rows.length - 1]!.push(photo);
  }
  return rows.map((row) => row.sort((a, b) => placements[a * 4]! - placements[b * 4]!));
}

/** Where photos can lie over each other, the lower ones come first. */
const arrivalOrder = (collage: MovingCollage): number[] => (canOverlap(collage) ? Array.from({ length: collage.placements.length / 4 }, (_, i) => i) : readingOrder(collage.placements));
const canOverlap = ({ angles }: MovingCollage) => angles?.some((angle) => angle !== 0) ?? false;

/** Photos that can trade places: each with one near it that has about the same shape and size. None is in two pairs. */
function pairsIn(placements: Placements, most: number): (readonly [number, number])[] {
  const count = placements.length / 4, free = new Set(mixed(Array.from({ length: count }, (_, i) => i), randomFrom(count + 11)));
  const of = (photo: number) => [0, 1, 2, 3].map((side) => placements[photo * 4 + side]!) as [number, number, number, number];
  const pairs: (readonly [number, number])[] = [];
  for (const one of free) {
    if (pairs.length === most || free.size < 2) break;
    free.delete(one);
    const [x, y, width, height] = of(one);
    let [best, least] = [-1, Infinity];
    for (const other of free) {
      const [otherX, otherY, otherWidth, otherHeight] = of(other);
      const apart = Math.hypot(otherX - x, otherY - y) / Math.sqrt(width * height + otherWidth * otherHeight);
      const differ = 3 * Math.abs(Math.log((width / height) * (otherHeight / otherWidth))) + Math.abs(Math.log((width * height) / (otherWidth * otherHeight))) + Math.abs(apart - 1.6) * 0.3;
      if (differ < least) [best, least] = [other, differ];
    }
    free.delete(best);
    pairs.push([one, best]);
  }
  return pairs;
}

/** So far beside the straight way to another place that two that trade pass each other. */
function besides(placements: Placements, photo: number, place: number, share: number): Point {
  const [from, to] = [tileOf(placements, photo), tileOf(placements, place)];
  const [right, down] = [(to.left + to.right - from.left - from.right) / 2, (to.top + to.bottom - from.top - from.bottom) / 2];
  return { x: -down * share, y: right * share };
}

/** The same numbers each time, so that the preview and the video show the same. */
function randomFrom(seed: number): () => number {
  let state = (seed + 1) * 0x9e3779b1;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
}

function mixed(photos: readonly number[], random: () => number): number[] {
  const all = [...photos];
  for (let i = all.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [all[i], all[other]] = [all[other]!, all[i]!];
  }
  return all;
}

/** One slow sway, with a quicker and smaller one in it. */
function inTheWind(second: number, lasts: number): Swayed {
  const wind = smooth(second / WIND_COMES_SECONDS) * smooth((lasts - second) / WIND_RESTS_SECONDS);
  const wave = (seconds: number, at = 0) => wind * Math.sin((2 * Math.PI * second) / seconds + at);
  return { x: 0.016 * wave(SWAY_SECONDS, 0.7), y: 0.01 * wave(SWAY_SECONDS * 0.7), turn: 4.6 * wave(SWAY_SECONDS) + 0.8 * wave(SWAY_SECONDS * 0.43, 1) };
}

/** As when the sun moves on, and back. `part` goes from 0 to 1. */
function wandered(part: number): Swayed {
  const away = Math.sin(Math.PI * part) ** 2;
  return { x: -0.1 * away, y: 0.035 * away, turn: 0 };
}

type Movement = (second: number, lasts: number) => Swayed;
/** From 0 to 1 and back to 0, without a jump at either end. */
const inAndOut = (second: number, lasts: number) => smooth(second / 1.2) * smooth((lasts - second) / 1.2);
const wave = (second: number, seconds: number, at = 0) => Math.sin((2 * Math.PI * second) / seconds + at);
const HOP_SECONDS = 0.45;
/** What moves in a way of its own. All begin and end where they are in the collage. */
const movements: Readonly<Partial<Record<ShadeKind, Movement>>> = {
  /** The surface rocks, and its lines part and meet. */
  water(second, lasts) {
    const most = inAndOut(second, lasts);
    return { x: 0.022 * most * wave(second, 4.1), y: 0.016 * most * wave(second, 3.3, 1), turn: 1.2 * most * wave(second, 5.3), parted: { x: 0.026 * most * wave(second, 2.9, 0.6), y: 0.022 * most * wave(second, 2.3) } };
  },
  /** The ball turns, and its spots cross the collage. */
  disco: (second, lasts) => ({ x: -0.24 * Math.sin(Math.PI * between(second / lasts)) ** 2, y: 0.03 * inAndOut(second, lasts) * wave(second, 3), turn: 7 * Math.sin(Math.PI * between(second / lasts)) ** 2 }),
  /** The glass is turned a little in the hand. */
  glass: (second, lasts) => ({ x: 0.05 * inAndOut(second, lasts) * wave(second, 5), y: 0, turn: 5 * inAndOut(second, lasts) * wave(second, 4.2) }),
  prism: (second, lasts) => ({ x: -0.13 * Math.sin(Math.PI * between(second / lasts)) ** 2, y: 0, turn: 4 * inAndOut(second, lasts) * wave(second, 5) }),
  /** The strings swing slowly, and the lights shimmer. */
  fairy(second, lasts) {
    const most = inAndOut(second, lasts);
    return { x: 0.005 * most * wave(second, 3.4), y: 0.004 * most * wave(second, 2.6, 1), turn: 0.7 * most * wave(second, 3.8), glow: 1 - most * (0.16 + 0.1 * wave(second, 1.7) + 0.06 * wave(second, 0.9, 2)) };
  },
  /** It searches the collage, and comes back. */
  spotlight: (second, lasts) => ({ x: 0.2 * inAndOut(second, lasts) * wave(second, Math.max(4, lasts * 0.7)), y: 0.09 * inAndOut(second, lasts) * wave(second, Math.max(3, lasts * 0.45)), turn: 0 }),
  /** Two hops, and quiet in between. */
  birds(second, lasts) {
    const since = [0.2, 0.32, 0.68].map((part) => (second - lasts * part) / HOP_SECONDS).find((part) => part > 0 && part < 1);
    return { x: 0, y: since === undefined ? 0 : 0.016 * Math.sin(Math.PI * since), turn: since === undefined ? 0 : 0.5 * Math.sin(2 * Math.PI * since) };
  },
};

export type VideoLook = keyof typeof videoLooks;

/** These would cut faces, or show nothing in the gaps between letters. */
export const notInShapes: ReadonlySet<VideoLook> = new Set(["close-ups", "dealt-out", "turn-over"]);
/** Thousands of small photos have no one to show by itself. */
export const notInPhotomosaics: ReadonlySet<VideoLook> = new Set(["close-ups", "tour"]);

/** What a video shows at each second. It gives the same object each time. */
export function movement(look: VideoLook, collage: MovingCollage): (second: number) => VideoStill {
  if (look === "light" && !collage.light) look = "fly-in"; // It was taken away since.
  if (collage.isCut && notInShapes.has(look)) look = "fly-in";
  if (look === "trading-places" && collage.placements.length < 8) look = "gentle-float"; // Nobody to trade with.
  const goesClose = look === "slow-zoom" || look === "tour", beginsWhole = look === "light" || look === "trading-places" || look === "gentle-float";
  // These begin as the collage is, so nothing has to fade.
  const begins = WHOLE_SECONDS + (goesClose ? GO_CLOSE_SECONDS : beginsWhole ? 0 : CHANGE_SECONDS);
  const at = videoLooks[look]({ ...collage, seconds: collage.seconds - begins });
  return (second) => {
    const still = at(Math.max(0, second - begins));
    if (goesClose) {
      const since = second - WHOLE_SECONDS;
      still.zoom **= smooth((since - STICKERS_GO_SECONDS) / (GO_CLOSE_SECONDS - STICKERS_GO_SECONDS));
      if (since < STICKERS_GO_SECONDS) still.stickerOpacity = 1 - smooth(since / STICKERS_GO_SECONDS);
      still.textShadow = smooth((still.zoom - 1) / 0.15);
      still.whole = second <= WHOLE_SECONDS ? 1 : 0;
      return still;
    }
    still.whole = beginsWhole ? Number(second <= WHOLE_SECONDS) : 1 - smooth((second - WHOLE_SECONDS) / CHANGE_SECONDS);
    return still;
  };
}

const evenlyBetween = (first: number, last: number, count: number): number[] => Array.from({ length: count }, (_, i) => first + (i / Math.max(1, count - 1)) * (last - first));

function start({ canvas, placements, angles, seconds, hasStickers }: MovingCollage) {
  const count = placements.length / 4;
  const still: VideoStill = {
    placements: placements.slice(), angles: angles?.slice() ?? new Float32Array(count), zoom: 1, fixed: { x: canvas.width / 2, y: canvas.height / 2 }, stickerOpacity: 1, whole: 0,
  };
  /** When all has to be in its place, but for the stickers. */
  const lastAt = seconds - STILL_SECONDS - (hasStickers ? FADE_SECONDS : 0);
  /** The same for photos that arrive. */
  const begins = WHOLE_SECONDS + CHANGE_SECONDS, arriveBy = Math.min(lastAt, (seconds + begins) * ARRIVE_SHARE - begins);
  let [stickersFrom, restFrom] = [lastAt, Infinity];
  /** When each photo begins to come, from when it would at the latest, without long waits. Each then takes `lasts`, and stickers come after them. */
  function arrive(latest: readonly number[], lasts: number, atLeast = 0): readonly number[] {
    const comes = [...latest], inTurn = [...latest.keys()].sort((a, b) => latest[a]! - latest[b]!);
    inTurn.forEach((photo, i) => {
      const before = inTurn[i - 1];
      if (before !== undefined) comes[photo] = comes[before]! + Math.min(MOST_WAIT_SECONDS, latest[photo]! - latest[before]!);
    });
    stickersFrom = Math.min(lastAt, Math.max(atLeast, comes[inTurn.at(-1) ?? 0]! + lasts || 0));
    if (count <= FEW_PHOTOS) restFrom = stickersFrom + (hasStickers ? FADE_SECONDS : 0);
    return comes;
  }
  const sizes = new Float32Array(count).fill(1);
  /** Moves a photo out of its place: towards `from`, or by so much, turned, larger, and narrower as when a card turns. */
  function put(photo: number, { from, away = 0, by, turn = 0, straight = 0, size = 1, across = 1, inPlaceOf }: {
    readonly from?: Point; readonly away?: number; readonly by?: Point; readonly turn?: number; /** How much of its own turn is gone. */ readonly straight?: number; readonly size?: number; readonly across?: number;
    readonly inPlaceOf?: readonly [number, number, number];
  }): void {
    still.sizes = sizes;
    const place = (side: number) => (inPlaceOf ? placements[inPlaceOf[0] * 4 + side]! * (1 - inPlaceOf[2]) + placements[inPlaceOf[1] * 4 + side]! * inPlaceOf[2] : placements[photo * 4 + side]!);
    const angle = inPlaceOf ? (angles?.[inPlaceOf[0]] ?? 0) * (1 - inPlaceOf[2]) + (angles?.[inPlaceOf[1]] ?? 0) * inPlaceOf[2] : angles?.[photo] ?? 0;
    const width = place(2), height = place(3);
    const isThere = size > SMALLEST, shown = Math.max(SMALLEST, size);
    const x = place(0) + width / 2, y = place(1) + height / 2;
    const wide = width * shown * across, high = height * shown;
    // On its way to another place it stays on the canvas, but a place itself can reach over the edge.
    const inside = (at: number, side: number, all: number, from: 0 | 1) => {
      if (!inPlaceOf) return at;
      const [one, other] = [inPlaceOf[0] * 4, inPlaceOf[1] * 4];
      const least = Math.min(0, placements[one + from]!, placements[other + from]!);
      const most = Math.max(all, placements[one + from]! + placements[one + from + 2]!, placements[other + from]! + placements[other + from + 2]!);
      return side < most - least ? Math.min(most - side, Math.max(least, at)) : at;
    };
    still.placements[photo * 4] = isThere ? inside(x + (from ? (from.x - x) * away : 0) + (by?.x ?? 0) - wide / 2, wide, canvas.width, 0) : canvas.width * 9; // Not there yet: far outside.
    still.placements[photo * 4 + 1] = inside(y + (from ? (from.y - y) * away : 0) + (by?.y ?? 0) - high / 2, high, canvas.height, 1);
    still.placements[photo * 4 + 2] = isThere ? wide : width * SMALLEST;
    still.placements[photo * 4 + 3] = high;
    still.angles[photo] = angle * (1 - straight) + turn;
    sizes[photo] = shown;
  }
  /** These above all others, the last one topmost. */
  function stack(top: readonly number[]): void {
    if (top.length === 0) {
      delete still.order;
      return;
    }
    const isOnTop = new Set(top);
    still.order = [...still.angles.keys()].filter((photo) => !isOnTop.has(photo)).concat(top);
  }
  function setRest(second: number): void {
    still.stickerOpacity = hasStickers ? smooth((second - stickersFrom) / FADE_SECONDS) : 1;
    const lasts = seconds - STILL_SECONDS - restFrom, part = (second - restFrom) / lasts;
    if (lasts >= LEAST_REST_ZOOM_SECONDS && part > 0 && part < 1) still.wholeZoom = 1 + REST_ZOOM * Math.sin(Math.PI * part) ** 2;
    else delete still.wholeZoom;
  }
  return { still, lastAt, arriveBy, arrive, setRest, put, stack };
}

/** The same shape as the collage, with even sides, as videos need them. `share` is for a smaller one. */
export function videoSize({ width, height }: CanvasSize, share = 1): PictureSize {
  const mostPixels = MOST_BLOCKS * BLOCK * BLOCK;
  let scale = Math.min(MOST_ACROSS / width, LONGEST / height, Math.sqrt(mostPixels / (width * height)));
  const sized = (scale: number) => ({ width: evenly(width * scale), height: evenly(height * scale) });
  const blocks = (size: PictureSize) => Math.ceil(size.width / BLOCK) * Math.ceil(size.height / BLOCK);
  while (blocks(sized(scale)) > MOST_BLOCKS) scale *= 0.995;
  return sized(scale * share);
}

const evenly = (side: number) => Math.max(2, Math.round(side / 2) * 2);
const between = (part: number) => Math.min(1, Math.max(0, part));

/** From 0 to 1, a little beyond and back. */
function settled(part: number): number {
  const left = 1 - between(part);
  return 1 - left ** 3 * (1 - 1.1 * (1 - left));
}

/** From more than half to 1, quickly beyond and back. */
const popped = (part: number) => 1 + 0.12 * Math.sin(Math.PI * between(part)) - 0.4 * (1 - between(part)) ** 4;

function smooth(part: number): number {
  const at = between(part);
  return at * at * (3 - 2 * at);
}

function readingOrder(placements: Placements): number[] {
  const middle = (i: number) => placements[i * 4 + 1]! + placements[i * 4 + 3]! / 2;
  return Array.from({ length: placements.length / 4 }, (_, i) => i).sort((a, b) => middle(a) - middle(b) || placements[a * 4]! - placements[b * 4]!);
}
