/**
 * Code that a file of its own brings later. A browser can remember that it couldn't import a file, and then never asks for it again until the
 * page is loaded anew. So every further try has an address of its own. What the file is called on the website only stands in the built function.
 */
export function createLaterCode<Code>(importCode: () => Promise<Code>): () => Promise<Code> {
  let tries = 0;
  return async () => {
    const file = tries++ > 0 && /import\(\s*["'`]([^"'`]+)/.exec(String(importCode))?.[1];
    if (!file) return importCode();
    const address = new URL(file, import.meta.url);
    address.searchParams.set("again", `${tries}`);
    return (await import(/* @vite-ignore */ address.href)) as Code;
  };
}
