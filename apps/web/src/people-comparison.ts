import type { FaceBox } from "@quilto/engine";
import { comparedPicture, isSamePicture } from "./same-picture.ts";
import type { ComparedPicture } from "./same-picture.ts";
import { peopleIn, showSamePeople } from "./same-people.ts";
import type { PeopleInPhoto } from "./same-people.ts";

/** Whether photos that are nearly the same show the same people. Only the answers are kept, and only until the page closes. */
export interface PeopleComparison {
  /** "to come" while the two are compared. */
  showSame(photoId: string, otherId: string): boolean | "to come";
  /** Whether one of these is still to be compared. */
  isUnderway(photoIds: readonly string[]): boolean;
}

/** Each step takes a few milliseconds, and there can be hundreds of pairs. */
const pause = () => new Promise<void>((resolve) => setTimeout(resolve));

interface Seen {
  readonly people: PeopleInPhoto;
  readonly whole: ComparedPicture;
}

/** `pictureOf` gives a small picture of the whole photo. The faces of all photos that are asked for must be known. `onDone` runs once there is nothing more to compare. */
export function createPeopleComparison(facesOf: (photoId: string) => readonly FaceBox[], pictureOf: (photoId: string) => Promise<Pick<ImageData, "data" | "width" | "height"> | undefined>, onDone: () => void): PeopleComparison {
  const answers = new Map<string, boolean>();
  const toCompare = new Map<string, readonly [one: string, other: string]>();

  /** Undefined when it can't be seen now. */
  async function seen(photoId: string): Promise<Seen | undefined> {
    const picture = await pictureOf(photoId).catch(() => undefined);
    if (!picture) return undefined;
    const people = peopleIn(picture, facesOf(photoId));
    await pause();
    const whole = comparedPicture(picture);
    await pause();
    return { people, whole };
  }

  async function compareAll(): Promise<void> {
    let last: { readonly photoId: string; readonly seen: Seen | undefined } | undefined; // All of a group are compared with the best one.
    for (const [key, [one, other]] of toCompare) { // Also those that come while it goes on.
      if (last?.photoId !== one) last = { photoId: one, seen: await seen(one) };
      const [first, second] = [last.seen, await seen(other)];
      // Not every face is found, such as of somebody far away or from behind.
      answers.set(key, first !== undefined && second !== undefined && showSamePeople(first.people, second.people) && await isSamePicture(first.whole, second.whole, facesOf(one), pause));
      toCompare.delete(key);
    }
    onDone();
  }

  return {
    showSame(photoId, otherId) {
      if (photoId === otherId) return true;
      if (facesOf(photoId).length !== facesOf(otherId).length) return false;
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
