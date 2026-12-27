/** Cosine and sine of clockwise degrees. Exact for quarter turns, so tiles that are not turned stay exactly straight. */
export function turnOf(degrees: number | undefined): [cos: number, sin: number] {
  if (!degrees || !Number.isFinite(degrees)) return [1, 0];
  const quarters = degrees / 90;
  const cos = Math.cos(quarters * Math.PI / 2), sin = Math.sin(quarters * Math.PI / 2);
  return Number.isInteger(quarters) ? [Math.round(cos), Math.round(sin)] : [cos, sin];
}
