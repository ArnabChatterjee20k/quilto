/** In `localStorage`, what the person last chose in Export. */
const EXPORT_CHOICES = "export-choices";

/** Reads it into `choices`, each only if it is one of `allowed`. */
export function readExportChoices<T extends Record<string, string | undefined>>(choices: T, allowed: { readonly [K in keyof T]: readonly string[] }): void {
  try {
    const kept = JSON.parse(localStorage.getItem(EXPORT_CHOICES) ?? "{}") as Record<string, string>;
    for (const name of Object.keys(allowed) as (keyof T & string)[]) if (allowed[name].includes(kept[name]!)) choices[name] = kept[name] as T[typeof name];
  } catch {
    // Without storage, or with something else in it, it starts as usual.
  }
}

export function keepExportChoices(choices: Readonly<Record<string, string | undefined>>): void {
  try {
    localStorage.setItem(EXPORT_CHOICES, JSON.stringify(choices));
  } catch {
    // They hold until the page goes.
  }
}
