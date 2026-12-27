const lines: string[] = Object.assign(window, { hintLog: [] as string[] }).hintLog;
export const logHint = (what: string, ...more: unknown[]) => {
  const by = new Error().stack?.split("\n").slice(3, 7).map((line) => /:(\d+:\d+)/.exec(line)?.[1]).join("<");
  lines.push(`${Math.round(performance.now())} ${what} ${JSON.stringify(more)} ${by}`);
};
