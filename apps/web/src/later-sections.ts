import { createLaterCode } from "./later-code.ts";

type Sections = typeof import("./sections.ts");
/** What a section's stand-in needs to know: everything but the calls that give nothing back. */
type Meanwhile<Section> = { readonly [Name in keyof Section as Section[Name] extends (...values: never[]) => infer Result ? (void extends Result ? never : Name) : Name]: Section[Name] };

/** The page works without them for a while, so a lost connection is asked again after so long. */
const NEXT_TRY_AFTER_MS = 5000;

const importSections = createLaterCode(() => import("./sections.ts"));
const waiting: ((sections: Sections) => void)[] = [];
let loading: Promise<void> | undefined;
let areHere = false;

export const areSectionsHere = () => areHere;

/** Asks until they are there. They come at once when they came before. */
export function loadSections(): Promise<void> {
  return loading ??= (async () => {
    let sections: Sections | undefined;
    while (!sections) sections = await importSections().catch(() => new Promise<undefined>((resolve) => {
      const timer = setTimeout(goOn, NEXT_TRY_AFTER_MS);
      function goOn(): void {
        clearTimeout(timer);
        removeEventListener("online", goOn);
        resolve(undefined);
      }
      addEventListener("online", goOn);
    }));
    for (const make of waiting.splice(0)) make(sections);
    areHere = true;
    repeatPress();
  })();
}

/**
 * Stands in for a section until its code is there, so that what the page starts with is small. Until then, `meanwhile` answers, and of every
 * other call the last one is repeated later. The section is made in the same turn as all others, in the order of the calls to this.
 */
export function later<Section extends object>(make: (sections: Sections) => Section, meanwhile: Meanwhile<Section>): Section {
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
      const known = section ?? (name in meanwhile ? meanwhile : undefined);
      const value: unknown = known && Reflect.get(known, name);
      if (known && (section || typeof value !== "function")) return value;
      // Somebody can keep this and call it when the section is there.
      return (...values: unknown[]) => {
        if (section) return (Reflect.get(section, name) as Call)(...values);
        if (value) return (value as Call)(...values);
        calls.delete(name);
        calls.set(name, values);
      };
    },
  });
}

/** A press on something that isn't ready yet isn't lost. */
let pressed: HTMLElement | undefined;
export function keepPress({ target }: Event): void {
  if (!areHere) pressed = target as HTMLElement;
}
function repeatPress(): void {
  // Their code listens for this, and they can have been opened before.
  for (const section of document.querySelectorAll("details[open]")) section.dispatchEvent(new Event("toggle"));
  pressed?.click();
  pressed = undefined;
}
