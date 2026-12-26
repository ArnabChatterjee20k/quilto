export const stage = (what: string) => console.log(`STAGE ${(performance.timeOrigin + performance.now()).toFixed(0)} ${what}`);
