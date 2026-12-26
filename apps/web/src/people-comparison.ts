import type { FaceBox } from "@quilto/engine";
import { peopleIn, showSamePeople } from "./same-people.ts";
import type { PeopleInPhoto } from "./same-people.ts";

/** Whether photos that are nearly the same show the same people. Only the answers are kept, and only until the page closes. */
export interface PeopleComparison {
  /** "to come" while the two are compared. */
  showSame(photoId: string, otherId: string): boolean | "to come";
  /** Whether one of these is still to be compared. */
  isUnderway(photoIds: readonly string[]): boolean;
}

/** `pictureOf` gives a small picture of the whole photo. The faces of all photos that are asked for must be known. `onDone` runs once there is nothing more to compare. */
export function createPeopleComparison(facesOf: (photoId: string) => readonly FaceBox[], pictureOf: (photoId: string) => Promise<Pick<ImageData, "data" | "width" | "height"> | undefined>, onDone: () => void): PeopleComparison {
  const answers = new Map<string, boolean>();
  const toCompare = new Map<string, readonly [one: string, other: string]>();

  async function peopleOf(photoId: string): Promise<PeopleInPhoto> {
    const faces = facesOf(photoId), picture = await pictureOf(photoId).catch(() => undefined);
    return picture ? peopleIn(picture, faces) : { views: undefined, count: faces.length };
  }

  async function compareAll(): Promise<void> {
    let last: { readonly photoId: string; readonly people: PeopleInPhoto } | undefined; // All of a group are compared with the best one.
    for (const [key, [one, other]] of toCompare) { // Also those that come while it goes on.
      if (last?.photoId !== one) last = { photoId: one, people: await peopleOf(one) };
      answers.set(key, showSamePeople(last.people, await peopleOf(other)));
      toCompare.delete(key);
    }
    onDone();
  }

  return {
    showSame(photoId, otherId) {
      const counts = [facesOf(photoId).length, facesOf(otherId).length];
      if (photoId === otherId || counts[0] !== counts[1] || counts[0] === 0) return counts[0] === counts[1];
      const key = `${photoId} ${otherId}`, answer = answers.get(key);
      if (answer !== undefined) return answer;
      const isIdle = toCompare.size === 0;
      if (!toCompare.has(key)) toCompare.set(key, [photoId, otherId]);
      if (isIdle) queueMicrotask(() => void compareAll());
      return "to come";
    },
    isUnderway: (photoIds) => [...toCompare.values()].some((pair) => pair.some((id) => photoIds.includes(id))),
  };
}
