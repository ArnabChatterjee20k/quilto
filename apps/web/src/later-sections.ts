import { createLaterCode } from "./later-code.ts";

type Sections = typeof import("./sections.ts");

/** So long nothing is said, because hardly anybody needs them sooner. */
const SAY_SO_AFTER_MS = 10_000;
/** Without an answer, another request is sent beside the first. Whichever answers first counts. */
const STALLED_AFTER_MS = 15_000;
const NEXT_TRY_AFTER_MS = 5000;

/** `failed` with one that can't be made, too: then trying again can't help, only loading the page again. */
export type SectionsState = "slow" | "missing" | "failed" | "ready";

const importSections = createLaterCode(() => import("./sections.ts"));
const waiting: ((sections: Sections) => void)[] = [];
let arrived: Sections | undefined;
let tellMade: (sections: Sections) => void;

/** For what only they call. */
export const sections = (): Sections => arrived!;
/** Resolves once they can be used. */
export const sectionsReady = new Promise<Sections>((resolve) => (tellMade = resolve));

let goOn = (): void => {};
/** For after they couldn't be loaded, or while they take long. */
export const trySectionsNow = (): void => goOn();

/** Asks for them at once and until they are there, but makes them only after `isStarted`, each in a turn of its own. */
export function loadSections(isStarted: Promise<unknown>, tell: (state: SectionsState) => void): void {
  const saySo = setTimeout(() => tell("slow"), SAY_SO_AFTER_MS);
  void (async () => {
    await askUntilThere(() => tell("missing"));
    clearTimeout(saySo);
    await isStarted.catch(() => {});
    let isWhole = true;
    for (const make of waiting.splice(0)) {
      await new Promise((resolve) => setTimeout(resolve));
      try {
        make(arrived!);
      } catch (error) {
        console.error(error);
        isWhole = false;
      }
    }
    tell(isWhole ? "ready" : "failed");
    if (isWhole) tellMade(arrived!);
  })();
}

async function askUntilThere(tellMissing: () => void): Promise<void> {
  while (!arrived) {
    const isMissing = importSections().then((code) => {
      arrived ??= code;
      goOn(); // Also when another try is waiting by now.
    }, () => true);
    if (!(await Promise.race([isMissing, pause(STALLED_AFTER_MS)])) || arrived) continue;
    tellMissing();
    await pause(NEXT_TRY_AFTER_MS);
  }
}

/** Ends early when the connection is back, or with `trySectionsNow`. */
function pause(ms: number): Promise<void> {
  goOn();
  return new Promise((resolve) => {
    const timer = setTimeout(end, ms);
    addEventListener("online", end);
    goOn = end;
    function end(): void {
      clearTimeout(timer);
      removeEventListener("online", end);
      resolve();
    }
  });
}

/**
 * Stands in for a section until its code is there, so that what the page starts with is small. Until then `meanwhile` answers, and of each call
 * named in `repeated` the last one is made again later, and of those in `collected` each. Only for what can't be opened before: its buttons are disabled so long.
 */
export function later<Section extends object>(make: (sections: Sections) => Section, meanwhile: NoInfer<Section>, repeated: readonly (keyof NoInfer<Section>)[] = [], collected: readonly (keyof NoInfer<Section>)[] = []): Section {
  type Call = (...values: unknown[]) => unknown;
  let section: Section | undefined;
  let calls: { readonly name: PropertyKey; readonly values: readonly unknown[] }[] = [];
  waiting.push((sections) => {
    section = make(sections);
    for (const { name, values } of calls) (Reflect.get(section, name) as Call)(...values);
    calls = [];
  });
  return new Proxy({} as Section, {
    get(_, name) {
      if (section) return Reflect.get(section, name);
      const answer: unknown = Reflect.get(meanwhile, name);
      if (typeof answer !== "function") return answer;
      // Somebody can keep this and call it when the section is there.
      return (...values: unknown[]) => {
        if (section) return (Reflect.get(section, name) as Call)(...values);
        if ((repeated as readonly PropertyKey[]).includes(name)) calls = [...calls.filter((call) => call.name !== name), { name, values }];
        else if ((collected as readonly PropertyKey[]).includes(name)) calls.push({ name, values });
        return (answer as Call)(...values);
      };
    },
  });
}
