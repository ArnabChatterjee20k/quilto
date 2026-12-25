/** By how people write a unit, how many of the field's own one of it is. */
export type Units = Readonly<Record<string, number>>;

const FRACTIONS: Readonly<Record<string, number>> = { "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
const SIGNS = Object.keys(FRACTIONS).join("");

/** "8.5" or "10 000", then "8 1/2", "8-1/2" or "1/2", then "8½" or "½". */
const PLAIN = /^(?:\d+\.?\d*|\.\d+|\d{1,3}(?:\s\d{3})+(?:\.\d*)?)$/;
/** At the start: "1,080" or "1.080.000". */
const THOUSANDS = /^[-+−]?[1-9]\d{0,2}([,.])\d{3}(?:\1\d{3})*(?![\d,])/;
const WITH_SLASH = /^(?:(\d+)(?:\s+|\s*-\s*))?(\d+)\s*[/⁄]\s*(\d+)$/;
const WITH_SIGN = new RegExp(`^(?:(\\d+)\\s*-?\\s*)?([${SIGNS}])$`);
const FEET_AND_INCHES = /^(.+?)\s*(?:'|ft\.(?=\s)|ft|foot|feet)\s*-?\s*(\S.*?)\s*(?:"|in|inch|inches)?$/;
const WITH_UNIT = new RegExp(`^(.*[\\d.${SIGNS}])\\s*([^\\d.${SIGNS}]*)$`);

/**
 * What the text says, in the field's own unit: "10 cm", "8 1/2 in", 4'6". Undefined when any part of it isn't understood,
 * so that no other number comes out than the one that is written.
 */
export function writtenNumber(text: string, units: Units): number | undefined {
  if (/[\t\r\n]/.test(text.trim())) return undefined; // Cells of a table.
  const written = text.trim().toLowerCase()
    .replace(/[０-９．]/g, (sign) => String.fromCharCode(sign.charCodeAt(0) - 0xfee0)) // As Japanese keyboards write them.
    .replace(THOUSANDS, (digits) => (isInPixels(units) ? digits.replace(/[,.]/g, "") : digits))
    .replaceAll(",", ".") // As the field shows it.
    .replace(/[‘’′]/g, "'").replace(/''|[“”″]/g, '"')
    .replace(/(\p{L})\.$/u, "$1");
  const [, sign, size] = /^([-+−]?)\s*(.*)$/s.exec(written)!;
  const value = lengthOf(size!, units);
  return value === undefined || !Number.isFinite(value) ? undefined : sign && sign !== "+" ? -value : value;
}

/** A pixel has no parts, so there "1,080" and "1.080" can only be a thousand and more. */
const isInPixels = (units: Units) => Object.keys(units).every((unit) => unit === "px");

function lengthOf(size: string, units: Units): number | undefined {
  const [, feet, inches] = (Object.hasOwn(units, "'") && FEET_AND_INCHES.exec(size)) || [];
  if (feet !== undefined && inches !== undefined) {
    const [foot, inch] = [amountOf(feet), amountOf(inches)];
    return foot === undefined || inch === undefined ? undefined : foot * units["'"]! + inch * units['"']!;
  }
  const [, amount, unit] = WITH_UNIT.exec(size) ?? [];
  const number = amount === undefined ? undefined : amountOf(amount);
  if (number === undefined || !unit) return number;
  return Object.hasOwn(units, unit) ? number * units[unit]! : undefined;
}

function amountOf(text: string): number | undefined {
  if (PLAIN.test(text)) return Number(text.replace(/\s/g, ""));
  const [, whole, over, under] = WITH_SLASH.exec(text) ?? [];
  if (under !== undefined) {
    const part = Number(over) / Number(under);
    return whole === undefined ? part : part < 1 ? Number(whole) + part : undefined;
  }
  const [, before, fraction] = WITH_SIGN.exec(text) ?? [];
  return fraction === undefined ? undefined : Number(before ?? 0) + FRACTIONS[fraction]!;
}
