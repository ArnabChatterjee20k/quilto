import { expect, test, vi } from "vitest";
import type { KeepingState } from "../src/keeping-worker.ts";

test("a collage is only said to be kept when the next visit has all of it", async () => {
  const element = () => ({ addEventListener() {} });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("matchMedia", element);
  vi.stubGlobal("document", { ...element(), querySelector: element });
  const { isAllKept } = await import("../src/keeping-notes.ts");
  const kept = { kind: "kept", partlyKept: 0, stillComing: 0, hasNoRoom: false, hasRoomLater: false, smallPhotoCount: 0, hasSmallImage: false } as const;
  expect(isAllKept(kept)).toBe(true);
  const others: KeepingState[] = [
    { ...kept, partlyKept: 1 }, { ...kept, partlyKept: 1, stillComing: 1 }, { ...kept, smallPhotoCount: 1 }, { ...kept, hasSmallImage: true },
    { kind: "empty" }, { kind: "keeping", hasNewPictures: false, canBeOpened: true }, { kind: "not kept" },
  ];
  expect(others.filter(isAllKept)).toEqual([]);
});
