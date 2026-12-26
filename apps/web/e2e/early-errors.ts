import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

/** Says at once why a test failed. The list does so only at the end, which a run that takes too long never reaches. */
export default class EarlyErrors implements Reporter {
  onTestEnd(test: TestCase, { status, errors }: TestResult): void {
    if (status === test.expectedStatus) return;
    const { file, line } = test.location;
    console.log(`WHY ${file.split("/").at(-1)}:${line} ${test.title}`);
    // Without colors, and without what follows the first lines: the end of the run has it all.
    for (const { message = "", location } of errors)
      console.log([...message.replace(/\x1b\[[\d;]*m/g, "").split("\n").filter((text) => text.trim()).slice(0, 12), location && `at line ${location.line}`].filter(Boolean).map((text) => `    | ${text}`).join("\n"));
  }
}
