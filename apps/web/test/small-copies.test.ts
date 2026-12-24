import { expect, test } from "vitest";
import { packCopy, unpackCopy } from "../src/small-copies.ts";

test("a small copy comes back as it was, and an empty or broken one doesn't", () => {
  const copy = { small: Uint8Array.of(0x89, 1, 2), width: 4000, height: 3000 };
  expect(unpackCopy(packCopy(copy).buffer)).toEqual(copy);
  expect(unpackCopy(new ArrayBuffer(0))).toBeUndefined();
  expect(unpackCopy(new ArrayBuffer(8))).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, width: 0 }).buffer)).toBeUndefined();
  expect(unpackCopy(packCopy({ ...copy, height: 4e9 }).buffer)).toBeUndefined();
});
