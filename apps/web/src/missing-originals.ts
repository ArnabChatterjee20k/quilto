const standIns = new WeakSet<File>();

/** An empty file in place of an original that was not kept in time. */
export function standInFor(name: string): File {
  const file = new File([], name);
  standIns.add(file);
  return file;
}

export function isStandIn(file: File): boolean {
  return standIns.has(file);
}

/** What is known of a file without reading it. */
export type FileTraits = Pick<File, "name" | "size" | "lastModified">;

/** The same for two files that are most likely one. Browsers don't say where a file is. */
export function likenessOf({ name, size, lastModified }: FileTraits): string {
  return `${size} ${lastModified} ${name}`;
}

/** It may have been cut off, because WebKit gives no finer dates. */
export const isWholeSecond = ({ lastModified }: FileTraits) => lastModified % 1000 === 0;

/** For a photo whose date was lost in an earlier visit and is stored as 0. Its name and size have to do then. */
export const undated = ({ name, size }: FileTraits) => ({ name, size, lastModified: 0 });

/**
 * For files that have no exact match: WebKit gives the date of a file in whole seconds, other browsers exactly. Two are taken for
 * one only if one of the dates is a whole second and nothing else fits either of them.
 */
export function pairedBySecond<One, Other>(ones: Iterable<readonly [One, FileTraits]>, others: Iterable<readonly [Other, FileTraits]>): ReadonlyMap<One, Other> {
  const groups = new Map<string, { ones: { of: One; isWhole: boolean }[]; others: { of: Other; isWhole: boolean }[] }>();
  const groupOf = (traits: FileTraits) => {
    const key = likenessOf({ name: traits.name, size: traits.size, lastModified: Math.floor(traits.lastModified / 1000) });
    const group = groups.get(key) ?? { ones: [], others: [] };
    groups.set(key, group);
    return group;
  };
  for (const [of, traits] of ones) groupOf(traits).ones.push({ of, isWhole: isWholeSecond(traits) });
  for (const [of, traits] of others) groupOf(traits).others.push({ of, isWhole: isWholeSecond(traits) });
  const pairs = new Map<One, Other>();
  for (const group of groups.values()) {
    const whole = { ones: group.ones.filter(({ isWhole }) => isWhole), others: group.others.filter(({ isWhole }) => isWhole) };
    for (const one of group.ones) {
      const fitting = one.isWhole ? group.others : whole.others;
      const other = fitting[0];
      if (fitting.length === 1 && (other!.isWhole ? group.ones : whole.ones).length === 1) pairs.set(one.of, other!.of);
    }
  }
  return pairs;
}

/** What `anime.ts` calls a photo that it drew. */
export const isPaintedName = (name: string) => /^anime-[a-z0-9]+-\d+\.jpg$/.test(name);

/**
 * The photos that lost ones were drawn from. Name and size are others, but a drawn photo has the date of its original. Only where that date fits
 * one file and one photo, because nothing else tells them apart.
 */
export function sourcesOfPainted(files: readonly File[], lost: ReadonlyMap<string, FileTraits>): ReadonlyMap<string, File> {
  const painted = [...lost].filter(([, { name, lastModified }]) => isPaintedName(name) && lastModified !== 0);
  const countOf = (dates: readonly number[]) => dates.reduce((counts, date) => counts.set(date, (counts.get(date) ?? 0) + 1), new Map<number, number>());
  const [inFiles, inPainted] = [countOf(files.map(({ lastModified }) => lastModified)), countOf(painted.map(([, { lastModified }]) => lastModified))];
  const fileAt = new Map(files.filter(({ name }) => !isPaintedName(name)).map((file) => [file.lastModified, file]));
  return new Map(painted.flatMap(([id, { lastModified: date }]) => (fileAt.has(date) && inFiles.get(date) === 1 && inPainted.get(date) === 1 ? [[id, fileAt.get(date)!] as const] : [])));
}
