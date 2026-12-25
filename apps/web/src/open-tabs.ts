/** Where a start asks which collages are open, and the pages answer. */
const NAME = "open-tabs";

type Message = "who is here" | { readonly hasCollage: string };

/** Answers for this page until it goes. */
export function answerStarts(collageId: () => string): void {
  let channel: BroadcastChannel | undefined;
  const listen = () => {
    channel ??= new BroadcastChannel(NAME);
    channel.onmessage = ({ data }: MessageEvent<Message>) => data === "who is here" && channel?.postMessage({ hasCollage: collageId() } satisfies Message);
  };
  listen();
  // A page that Back could show has let go of its collage as well, or does so soon.
  addEventListener("pagehide", () => {
    channel?.close();
    channel = undefined;
  });
  addEventListener("pageshow", listen);
}

/**
 * A tab that was just closed can still have its collage. A page that is there says so at once, so only closed ones are waited
 * for, also when the device ended them without a word. `openIds` are the collages that some tab has.
 */
export async function untilClosedTabsAreGone(openIds: () => Promise<ReadonlySet<string>>, longestMs: number): Promise<void> {
  const channel = new BroadcastChannel(NAME);
  const here = new Set<string>();
  channel.onmessage = ({ data }: MessageEvent<Message>) => data !== "who is here" && here.add(data.hasCollage);
  const until = performance.now() + longestMs;
  while (performance.now() < until) {
    const ids = await openIds();
    if (ids.size === 0 || [...ids].some((id) => here.has(id))) break;
    channel.postMessage("who is here" satisfies Message); // Each time, because a page that is just starting doesn't know its collage yet.
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  channel.close();
}
