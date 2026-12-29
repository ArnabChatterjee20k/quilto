/**
 * How the photos on a slide relate to each other. One photo leads and has the place that people see first, and smaller ones step
 * down from it. None of it is by chance. Places are from left, top, right and bottom, as shares of a slide, and on two slides that belong
 * together the second one goes from 1 to 2. A photo that begins or ends at 0 or 1 runs off the slide.
 */
export interface CompositionPlace {
  readonly at: readonly [left: number, top: number, right: number, bottom: number];
  readonly angle?: number;
  /** Over the others. Without it, later places lie over earlier ones. */
  readonly isInFront?: true;
}

export interface Composition {
  /** The first ones are filled first. Of two slides, each has one of the first two, and these lead. At most one goes over the cut. */
  readonly places: readonly CompositionPlace[];
  /** Where small things can lie: where photos meet. Some places want a size of their own, and one certain thing of the design. */
  readonly things: readonly (readonly [x: number, y: number, size?: number, which?: number])[];
}

export interface Taste {
  /** What somebody sees, in a few words. */
  readonly says: string;
  /** How many photos a slide has, about. */
  readonly each: number;
  readonly opening: Composition;
  /** Two slides with room for the title. */
  readonly withTitle: Composition & { readonly title: { readonly y: number; readonly height: number } };
  /** Two slides. Every other time it is upside down. */
  readonly spread: Composition;
  readonly closing: Composition;
}

const at = (left: number, top: number, right: number, bottom: number, angle?: number): CompositionPlace => ({ at: [left, top, right, bottom], ...(angle && { angle }) });
const inFront = (place: CompositionPlace): CompositionPlace => ({ ...place, isInFront: true });

/** A tall photo on one side that runs off the slide, and small ones that climb up beside it. */
export const beside: Taste = {
  says: "A tall photo leads, small ones climb beside it", each: 4,
  opening: { places: [at(0.46, 0.12, 1, 1), at(0.06, 0.5, 0.52, 0.87), at(0.17, 0.3, 0.48, 0.51), at(0.06, 0.07, 0.36, 0.27)], things: [[0.46, 0.2], [0.51, 0.91]] },
  withTitle: {
    places: [at(0, 0.67, 1, 1), at(1, 0.67, 2, 1), at(0.4, 0.07, 1.6, 0.36), at(0.07, 0.1, 0.39, 0.34), at(1.61, 0.1, 1.93, 0.34), at(0.09, 0.61, 0.36, 0.8), at(1.64, 0.61, 1.91, 0.8)],
    title: { y: 0.51, height: 0.24 }, things: [[1.87, 0.37], [0.12, 0.38]],
  },
  spread: {
    places: [at(0.3, 0.3, 0.76, 0.8), at(1.28, 0.24, 1.76, 0.68), at(0.7, 0.6, 1.28, 0.88), at(0.06, 0.16, 0.36, 0.41), at(1.7, 0.1, 1.95, 0.36), at(0.62, 0.1, 0.92, 0.38), at(1.5, 0.64, 1.82, 0.92), at(0.08, 0.72, 0.35, 0.92), at(1.06, 0.1, 1.33, 0.3)],
    things: [[0.31, 0.44], [1, 0.58], [1.78, 0.62]],
  },
  closing: { places: [at(0.1, 0.28, 0.67, 0.75), at(0.42, 0.07, 0.8, 0.34), at(0.62, 0.5, 0.94, 0.77), at(0.5, 0.72, 0.78, 0.93)], things: [[0.8, 0.18], [0.3, 0.79]] },
};

/** The photo that matters is in the middle, and the others hold on to its corners. */
export const centered: Taste = {
  says: "One photo in the middle, small ones at its corners", each: 3.6,
  opening: { places: [at(0.18, 0.16, 0.82, 0.82), at(0.05, 0.64, 0.4, 0.89), at(0.63, 0.07, 0.94, 0.31), at(0.68, 0.72, 0.93, 0.9)], things: [[0.19, 0.2], [0.63, 0.86]] },
  withTitle: {
    places: [at(0.22, 0.06, 0.78, 0.38), at(1.22, 0.06, 1.78, 0.38), at(0.6, 0.64, 1.4, 0.95), at(0.1, 0.69, 0.5, 0.91), at(1.5, 0.69, 1.9, 0.91)],
    title: { y: 0.51, height: 0.24 }, things: [[1.79, 0.37], [0.55, 0.68]],
  },
  spread: {
    places: [at(0.12, 0.14, 0.7, 0.66), at(1.3, 0.34, 1.88, 0.86), at(0.74, 0.16, 1.26, 0.42), at(0.26, 0.62, 0.6, 0.88), at(1.4, 0.12, 1.74, 0.38), at(0.66, 0.5, 0.93, 0.7), at(1.07, 0.56, 1.34, 0.76)],
    things: [[0.14, 0.64], [1, 0.43], [1.86, 0.36]],
  },
  closing: { places: [at(0.18, 0.12, 0.82, 0.74), at(0.06, 0.62, 0.42, 0.88), at(0.58, 0.68, 0.92, 0.92)], things: [[0.8, 0.15], [0.44, 0.86]] },
};

/** A wide photo from edge to edge, and small ones below it as if they told the rest. */
export const wide: Taste = {
  says: "A wide photo from edge to edge, the story below", each: 3.6,
  opening: { places: [at(0, 0, 1, 0.62), at(0.08, 0.54, 0.46, 0.88), at(0.5, 0.67, 0.92, 0.88)], things: [[0.46, 0.57], [0.92, 0.86]] },
  withTitle: {
    places: [at(0, 0, 1, 0.43), at(1, 0, 2, 0.43), at(0.72, 0.69, 1.28, 0.93), at(0.08, 0.69, 0.44, 0.93), at(1.56, 0.69, 1.92, 0.93), at(0.47, 0.69, 0.69, 0.93), at(1.31, 0.69, 1.53, 0.93)],
    title: { y: 0.56, height: 0.23 }, things: [[1.86, 0.44], [0.12, 0.44]],
  },
  spread: {
    places: [at(0, 0, 1, 0.58), at(1, 0.42, 2, 1), at(0.62, 0.46, 1.26, 0.74), at(0.08, 0.64, 0.44, 0.92), at(1.3, 0.08, 1.66, 0.36), at(1.7, 0.16, 1.92, 0.36), at(0.48, 0.77, 0.78, 0.92), at(1.06, 0.14, 1.27, 0.36)],
    things: [[0.62, 0.72], [1.28, 0.44]],
  },
  closing: { places: [at(0, 0.38, 1, 1), at(0.1, 0.09, 0.46, 0.43), at(0.51, 0.15, 0.9, 0.34)], things: [[0.46, 0.4]] },
};

/** Few photos and much room around them, so that people stay with each. */
export const quiet: Taste = {
  says: "Few photos, with room to feel each one", each: 2.4,
  opening: { places: [at(0.16, 0.12, 0.8, 0.72), at(0.56, 0.65, 0.88, 0.87)], things: [[0.17, 0.72]] },
  withTitle: { places: [at(0.12, 0.1, 0.64, 0.4), at(1.38, 0.62, 1.88, 0.91), at(1.5, 0.15, 1.82, 0.37), at(0.18, 0.65, 0.5, 0.86)], title: { y: 0.515, height: 0.21 }, things: [[1.36, 0.64]] },
  spread: { places: [at(0.12, 0.1, 0.66, 0.6), at(1.36, 0.36, 1.88, 0.86), at(0.72, 0.62, 1.28, 0.88), at(1.18, 0.12, 1.54, 0.32), at(0.16, 0.68, 0.46, 0.88)], things: [[0.66, 0.14], [1.86, 0.38]] },
  closing: { places: [at(0.2, 0.18, 0.84, 0.72), at(0.1, 0.64, 0.42, 0.86)], things: [[0.83, 0.72]] },
};

/** Prints that somebody has put down by hand, with the best one on top. */
export const pile: Taste = {
  says: "Prints on a pile, the best one on top", each: 4.4,
  opening: { places: [inFront(at(0.19, 0.25, 0.81, 0.76, -3)), at(0.05, 0.05, 0.5, 0.35, 5), at(0.57, 0.67, 0.96, 0.95, 6), at(0.55, 0.06, 0.95, 0.33, -6), at(0.05, 0.68, 0.45, 0.95, -7)], things: [[0.5, 0.25], [0.2, 0.74]] },
  withTitle: {
    places: [at(0.06, 0.06, 0.54, 0.37, -5), at(1.46, 0.66, 1.93, 0.95, -4), at(0.64, 0.06, 1.36, 0.37, 2), at(0.08, 0.66, 0.52, 0.95, 4), at(1.47, 0.07, 1.93, 0.36, 5), at(0.57, 0.68, 0.94, 0.94, -3), at(1.06, 0.68, 1.42, 0.94, 5)],
    title: { y: 0.515, height: 0.22 }, things: [[1.4, 0.36], [0.54, 0.66]],
  },
  spread: {
    places: [inFront(at(0.1, 0.16, 0.72, 0.66, -4)), inFront(at(1.28, 0.36, 1.9, 0.86, 4)), at(0.7, 0.62, 1.26, 0.91, -2), at(0.1, 0.65, 0.5, 0.93, 5), at(1.52, 0.08, 1.94, 0.37, 6), at(0.64, 0.07, 0.95, 0.35, 6), at(1.07, 0.09, 1.48, 0.37, -5)],
    things: [[0.4, 0.15], [1.28, 0.6], [1.66, 0.88]],
  },
  closing: { places: [inFront(at(0.17, 0.2, 0.83, 0.74, 2)), at(0.06, 0.66, 0.48, 0.94, -6), at(0.54, 0.68, 0.95, 0.95, 5)], things: [[0.5, 0.19]] },
};

/** As on a wall at home: nothing touches, everything is in line, and one is the largest. */
export const wall: Taste = {
  says: "Hung in line, as on a wall at home", each: 4.4,
  opening: { places: [at(0.09, 0.16, 0.58, 0.63), at(0.63, 0.16, 0.91, 0.38), at(0.45, 0.67, 0.91, 0.86), at(0.63, 0.42, 0.91, 0.63), at(0.09, 0.67, 0.4, 0.86)], things: [] },
  withTitle: {
    places: [at(0.09, 0.08, 0.5, 0.37), at(1.5, 0.08, 1.91, 0.37), at(0.55, 0.08, 1.45, 0.37), at(0.09, 0.66, 0.5, 0.92), at(1.5, 0.66, 1.91, 0.92), at(0.55, 0.66, 0.95, 0.92), at(1.05, 0.66, 1.45, 0.92)],
    title: { y: 0.515, height: 0.22 }, things: [],
  },
  spread: {
    places: [at(0.09, 0.14, 0.52, 0.5), at(1.48, 0.14, 1.91, 0.62), at(0.57, 0.54, 1.43, 0.86), at(0.57, 0.14, 0.94, 0.5), at(1.06, 0.14, 1.43, 0.5), at(0.09, 0.54, 0.52, 0.86), at(1.48, 0.66, 1.91, 0.86)], things: [],
  },
  closing: { places: [at(0.09, 0.15, 0.91, 0.6), at(0.09, 0.64, 0.47, 0.86), at(0.53, 0.64, 0.91, 0.86)], things: [] },
};

/** One photo has the whole slide, and a small one tells a detail of it. */
export const whole: Taste = {
  says: "One photo fills the slide, a small one adds a detail", each: 2.3,
  opening: { places: [at(0, 0, 1, 1), at(0.6, 0.67, 0.92, 0.91)], things: [[0.6, 0.68]] },
  withTitle: { places: [at(0, 0, 1, 0.37), at(1, 0.66, 2, 1), at(1.56, 0.09, 1.9, 0.33), at(0.1, 0.7, 0.44, 0.93)], title: { y: 0.515, height: 0.24 }, things: [[1.89, 0.34]] },
  spread: { places: [at(0, 0, 1, 1), at(1.14, 0.1, 1.9, 0.64), at(0.74, 0.68, 1.26, 0.92), at(1.5, 0.7, 1.84, 0.92)], things: [[1.88, 0.62]] },
  closing: { places: [at(0, 0, 1, 1), at(0.08, 0.09, 0.4, 0.33)], things: [[0.4, 0.32]] },
};

/** Two photos of the same size look at each other: two people, or the same place years later. */
export const facing: Taste = {
  says: "Two photos of equal weight, face to face", each: 3,
  opening: { places: [at(0.1, 0.09, 0.9, 0.49), at(0.1, 0.51, 0.9, 0.91)], things: [[0.5, 0.5]] },
  withTitle: {
    places: [at(0.1, 0.07, 0.94, 0.39), at(1.06, 0.07, 1.9, 0.39), at(0.1, 0.65, 0.5, 0.93), at(1.5, 0.65, 1.9, 0.93), at(0.53, 0.65, 0.94, 0.93), at(1.06, 0.65, 1.47, 0.93)],
    title: { y: 0.52, height: 0.23 }, things: [[1, 0.39]],
  },
  spread: { places: [at(0.1, 0.1, 0.96, 0.64), at(1.04, 0.1, 1.9, 0.64), at(0.7, 0.68, 1.3, 0.91), at(0.1, 0.68, 0.64, 0.91), at(1.36, 0.68, 1.9, 0.91)], things: [[1, 0.37]] },
  closing: { places: [at(0.1, 0.1, 0.9, 0.62), at(0.1, 0.645, 0.485, 0.9), at(0.515, 0.645, 0.9, 0.9)], things: [[0.5, 0.63]] },
};

/** The same moment three times, as from a photo booth, beside the one that was best. */
export const moments: Taste = {
  says: "Three small moments beside the best one", each: 4,
  opening: { places: [at(0.36, 0.1, 0.92, 0.9), at(0.08, 0.1, 0.33, 0.355), at(0.08, 0.3725, 0.33, 0.6275), at(0.08, 0.645, 0.33, 0.9)], things: [[0.36, 0.88]] },
  withTitle: {
    places: [at(0.08, 0.06, 0.94, 0.38), at(1.06, 0.65, 1.92, 0.95), at(0.08, 0.65, 0.35, 0.87), at(1.06, 0.13, 1.33, 0.38), at(0.375, 0.65, 0.645, 0.87), at(1.355, 0.13, 1.625, 0.38), at(0.67, 0.65, 0.94, 0.87), at(1.65, 0.13, 1.92, 0.38)],
    title: { y: 0.515, height: 0.23 }, things: [[1.92, 0.65], [0.08, 0.38]],
  },
  spread: {
    places: [at(0.08, 0.1, 0.66, 0.9), at(1.06, 0.1, 1.92, 0.6), at(0.69, 0.1, 0.94, 0.355), at(1.06, 0.63, 1.33, 0.9), at(0.69, 0.3725, 0.94, 0.6275), at(1.355, 0.63, 1.625, 0.9), at(0.69, 0.645, 0.94, 0.9), at(1.65, 0.63, 1.92, 0.9)],
    things: [[0.66, 0.12], [1.9, 0.6]],
  },
  closing: { places: [at(0.08, 0.1, 0.64, 0.9), at(0.67, 0.1, 0.92, 0.355), at(0.67, 0.3725, 0.92, 0.6275), at(0.67, 0.645, 0.92, 0.9)], things: [[0.64, 0.12]] },
};

/** Photos go up and down like steps on a way, from slide to slide. */
export const path: Taste = {
  says: "Photos like steps on a way, from slide to slide", each: 3.4,
  opening: { places: [at(0.12, 0.38, 0.66, 0.8), at(0.6, 0.18, 0.92, 0.43), at(0.12, 0.1, 0.4, 0.33)], things: [[0.68, 0.74]] },
  withTitle: {
    places: [at(0.06, 0.07, 0.46, 0.37), at(1.5, 0.65, 1.94, 0.95), at(0.72, 0.67, 1.24, 0.91), at(0.52, 0.13, 0.82, 0.35), at(1.56, 0.15, 1.88, 0.37), at(0.22, 0.65, 0.58, 0.88), at(1.12, 0.09, 1.44, 0.31)],
    title: { y: 0.51, height: 0.24 }, things: [[0.96, 0.24], [1.4, 0.68]],
  },
  spread: {
    places: [at(0.06, 0.1, 0.52, 0.46), at(1.32, 0.44, 1.82, 0.84), at(0.7, 0.54, 1.24, 0.82), at(0.42, 0.42, 0.76, 0.68), at(1.12, 0.22, 1.42, 0.46), at(1.62, 0.14, 1.94, 0.38), at(0.1, 0.62, 0.4, 0.86)],
    things: [[0.62, 0.3], [1.9, 0.6]],
  },
  closing: { places: [at(0.16, 0.18, 0.78, 0.64), at(0.08, 0.6, 0.42, 0.86), at(0.58, 0.67, 0.92, 0.91)], things: [[0.84, 0.3]] },
};

/** Told like a song: a portrait first, then the title between a strip of photos and a wide view, then many moments around one. Flowers hold it together. */
export const song: Taste = {
  says: "A portrait, a big title over a wide view, then the moments", each: 4.2,
  opening: { places: [at(0.45, 0.13, 1, 1), at(0.02, 0.54, 0.55, 0.88), at(0.12, 0.35, 0.44, 0.535)], things: [[0.42, 0.3, 0.19, 0], [0.49, 0.92, 0.27, 1]] },
  withTitle: {
    places: [at(0.04, 0.1, 0.55, 0.34), at(1.45, 0.1, 1.94, 0.34), at(0, 0.74, 2, 1), at(1, 0.1, 1.45, 0.34), at(0.55, 0.1, 1, 0.34)],
    title: { y: 0.54, height: 0.38 }, things: [[0, 0.73, 0.27, 2], [0.47, 0.76, 0.1, 3], [1.97, 0.42, 0.2, 0]],
  },
  spread: {
    places: [at(0.31, 0.27, 0.73, 0.96), at(1.14, 0.36, 1.61, 0.8), at(0, 0.5, 0.36, 0.83), at(1.42, 0.06, 1.78, 0.37), at(0.68, 0.15, 0.95, 0.55), at(1.64, 0.47, 1.91, 0.73), at(0.09, 0.26, 0.39, 0.51), at(1.19, 0.19, 1.43, 0.41), at(0.7, 0.57, 0.97, 0.77), at(1.6, 0.77, 1.86, 0.94)],
    things: [[0.22, 0.05, 0.27, 0], [0.7, 0.93, 0.2, 1], [0.6, 0.12, 0.08, 3], [1.93, 0.23, 0.25, 2], [1.47, 0.88, 0.27, 1], [1.88, 0.74, 0.1, 3]],
  },
  closing: {
    places: [at(0.14, 0.36, 0.61, 0.8), at(0.42, 0.06, 0.78, 0.37), at(0.64, 0.47, 0.91, 0.73), at(0.19, 0.19, 0.43, 0.41), at(0.6, 0.77, 0.86, 0.94)],
    things: [[0.93, 0.23, 0.25, 2], [0.47, 0.88, 0.27, 1], [0.88, 0.74, 0.1, 3]],
  },
};

export function upsideDown(composition: Composition): Composition {
  return {
    places: composition.places.map(({ at: [left, top, right, bottom], angle, ...place }) => ({ ...place, at: [left, 1 - bottom, right, 1 - top], ...(angle && { angle: -angle }) })),
    things: composition.things.map(([x, y, ...rest]) => [x, 1 - y, ...rest]),
  };
}
