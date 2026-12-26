import { createLaterCode } from "./later-code.ts";

type Sections = typeof import("./sections.ts");
/** What a section's stand-in needs to know: everything but the calls that give nothing back. */
type Meanwhile<Section> = { readonly [Name in keyof Section as Section[Name] extends (...values: never[]) => infer Result ? (void extends Result ? never : Name) : Name]: Section[Name] };

/** The page works without them for a while, so a lost connection is asked again after so long. */
const NEXT_TRY_AFTER_MS = 5000;

const importSections = createLaterCode(() => import("./sections.ts"));
const waiting: ((sections: Sections) => void)[] = [];
let loading: Promise<void> | undefined;
let arrived: Sections | undefined;

export const areSectionsHere = (): boolean => arrived !== undefined;
/** For what only they call. */
export const sections = (): Sections => arrived!;

let onTrouble: (isMissing: boolean) => void = () => {};
/** `run` is called with true each time that they couldn't be loaded, and with false once they are there after all. */
export function listenForTrouble(run: typeof onTrouble): void {
  onTrouble = run;
}

let tryNow = (): void => {};
/** For after they couldn't be loaded. */
export const trySectionsNow = (): void => tryNow();

/** Asks until they are there. Later calls wait for the same. */
export function loadSections(): Promise<void> {
  return loading ??= (async () => {
    while (!arrived) arrived = await importSections().catch(async () => {
      onTrouble(true);
      await untilNextTry();
      return undefined;
    });
    for (const make of waiting.splice(0)) make(arrived);
    document.querySelector("aside")!.inert = false; // Until now, nobody would have answered a press.
    onTrouble(false);
    tellOpened();
  })();
}

function untilNextTry(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(goOn, NEXT_TRY_AFTER_MS);
    addEventListener("online", goOn);
    tryNow = goOn;
    function goOn(): void {
      clearTimeout(timer);
      removeEventListener("online", goOn);
      tryNow = () => {};
      resolve();
    }
  });
}

/**
 * Stands in for a section until its code is there, so that what the page starts with is small. Until then `meanwhile` answers. Of every other
 * call, and of those named in `repeated`, the last one is made again later. The sections are made in one turn, in the order of the calls to this.
 */
export function later<Section extends object>(make: (sections: Sections) => Section, meanwhile: Meanwhile<NoInfer<Section>>, repeated: readonly string[] = []): Section {
  type Call = (...values: unknown[]) => unknown;
  let section: Section | undefined;
  const calls = new Map<PropertyKey, readonly unknown[]>();
  waiting.push((sections) => {
    section = make(sections);
    for (const [name, values] of calls) (Reflect.get(section, name) as Call)(...values);
    calls.clear();
  });
  return new Proxy({} as Section, {
    get(_, name) {
      if (section) return Reflect.get(section, name);
      const answer: unknown = Reflect.get(meanwhile, name);
      if (name in meanwhile && typeof answer !== "function") return answer;
      // Somebody can keep this and call it when the section is there.
      return (...values: unknown[]) => {
        if (section) return (Reflect.get(section, name) as Call)(...values);
        if (!answer || repeated.includes(String(name))) {
          calls.delete(name);
          calls.set(name, values);
        }
        return (answer as Call | undefined)?.(...values);
      };
    },
  });
}

/** Their code listens for this, and they can have been opened before. */
function tellOpened(): void {
  for (const section of document.querySelectorAll("details[open]")) section.dispatchEvent(new Event("toggle"));
}
