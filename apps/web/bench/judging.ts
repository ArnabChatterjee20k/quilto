export type Verdict = "met" | "not met" | "not provable here";

const fromBest: readonly Verdict[] = ["met", "not provable here", "not met"];

/**
 * Measures once, and twice more if a target is missed. The longest task of a single run also depends on the machine, while
 * one that is really too long is so every time. So the middle verdict of the three counts, for each target by itself.
 */
export async function measureUntilSure<Measured, Target extends string>(
  measure: () => Promise<Measured>, judge: (measured: Measured) => Record<Target, Verdict>,
): Promise<{ readonly runs: readonly Measured[]; readonly verdicts: Record<Target, Verdict> }> {
  const runs = [await measure()];
  if (Object.values(judge(runs[0]!)).includes("not met")) runs.push(await measure(), await measure());
  const judged = runs.map(judge);
  const verdicts = Object.fromEntries((Object.keys(judged[0]!) as Target[]).map((target) => {
    const inOrder = judged.map((verdicts) => verdicts[target]).sort((one, other) => fromBest.indexOf(one) - fromBest.indexOf(other));
    return [target, inOrder[Math.floor(inOrder.length / 2)]!];
  })) as Record<Target, Verdict>;
  return { runs, verdicts };
}
