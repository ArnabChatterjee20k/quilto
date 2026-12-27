type LyingCode = typeof import("./lying.ts");

let code: LyingCode | undefined;

/** `given` is all of `@quilto/engine/lying`. Until then, a layout with `prints` is placed as a scatter without them, so don't show one. */
export function takeLyingCode(given: LyingCode): void {
  code = given;
}

export const lyingCode = (): LyingCode | undefined => code;
