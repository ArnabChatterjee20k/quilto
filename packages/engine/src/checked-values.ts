import type { Color } from "./background.ts";

/** Something read from outside is not what it should be. The message is a plain sentence that never repeats the input. */
export class InvalidValue extends Error {}

export type Fields = Readonly<Record<string, unknown>>;

export function fields(value: unknown, name: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new InvalidValue(`${name} must be an object.`);
  }
  return value as Fields;
}

export function number(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== "number" || !(value >= min && value <= max)) {
    throw new InvalidValue(`${name} must be a number from ${min} to ${max}.`);
  }
  return value;
}

export function oneOf<const T extends string>(value: unknown, name: string, choices: readonly T[]): T {
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) throw new InvalidValue(`${name} must be one of: ${choices.join(", ")}.`);
  return choice;
}

export function id(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new InvalidValue(`${name} must be text of 1 to ${maxLength} characters.`);
  }
  return value;
}

/** Checks the length before reading any item. */
export function list<T>(value: unknown, name: string, min: number, max: number, item: (value: unknown, name: string) => T): T[] {
  const length = Array.isArray(value) ? value.length : -1;
  if (length < min || length > max) throw new InvalidValue(`${name} must be a list of ${min} to ${max} items.`);
  return Array.from({ length }, (_, i) => item((value as unknown[])[i], `${name}[${i}]`));
}

export function color(value: unknown, name: string): Color {
  if (!Array.isArray(value) || value.length !== 4) {
    throw new InvalidValue(`${name} must be a list of 4 numbers: red, green, blue and alpha.`);
  }
  const part = (i: number) => number(value[i], `${name}[${i}]`, 0, 1);
  return [part(0), part(1), part(2), part(3)];
}
