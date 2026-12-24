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

/** The same for two files that are most likely one. Browsers don't say where a file is. */
export function likenessOf({ name, size, lastModified }: Pick<File, "name" | "size" | "lastModified">): string {
  return `${size} ${lastModified} ${name}`;
}

/** For a photo whose date was lost in an earlier visit and is stored as 0. Its name and size have to do then. */
export const undated = ({ name, size }: Pick<File, "name" | "size">) => ({ name, size, lastModified: 0 });
