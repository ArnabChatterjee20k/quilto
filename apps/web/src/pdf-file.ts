// A PDF with one JPEG on each page. The pictures are in it as they are, so nothing gets less sharp, and none is read here.

export interface PdfPage {
  readonly jpeg: Blob;
  /** In pixels. */
  readonly width: number;
  readonly height: number;
  /** How wide the page is, in points: 72 are an inch. The height follows. */
  readonly points: number;
}

/** More than one page can have. Viewers refuse larger ones. */
const MOST_POINTS = 14_400;

/** `title` is shown by viewers as the name of the window. */
export function pdfFile(pages: readonly PdfPage[], name: string, title: string): File {
  const parts: BlobPart[] = [];
  const starts: number[] = [];
  let size = 0;
  const add = (part: string | Blob) => {
    parts.push(part);
    size += typeof part === "string" ? part.length : part.size; // The text is ASCII only.
  };
  const object = (number: number, ...content: readonly (string | Blob)[]) => {
    starts[number] = size;
    for (const part of [`${number} 0 obj\n`, ...content, "\nendobj\n"]) add(part);
  };
  const [CATALOG, LIST, ABOUT, FIRST] = [1, 2, 3, 4];
  add("%PDF-1.4\n");
  object(CATALOG, `<< /Type /Catalog /Pages ${LIST} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`);
  object(LIST, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${FIRST + i * 3} 0 R`).join(" ")}] >>`);
  object(ABOUT, `<< /Title <FEFF${Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, "0")).join("").toUpperCase()}> /Producer (Quilto) >>`);
  pages.forEach(({ jpeg, width, height, points }, i) => {
    const [page, drawing, picture] = [0, 1, 2].map((place) => FIRST + i * 3 + place);
    const scale = Math.min(points / width, MOST_POINTS / Math.max(width, height));
    const [across, down] = [width * scale, height * scale].map((length) => length.toFixed(2));
    const draws = `q ${across} 0 0 ${down} 0 0 cm /Picture Do Q`;
    object(page!, `<< /Type /Page /Parent ${LIST} 0 R /MediaBox [0 0 ${across} ${down}] /Resources << /XObject << /Picture ${picture} 0 R >> >> /Contents ${drawing} 0 R >>`);
    object(drawing!, `<< /Length ${draws.length} >>\nstream\n${draws}\nendstream`);
    object(picture!, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`, jpeg, "\nendstream");
  });
  const list = size;
  add(`xref\n0 ${starts.length}\n0000000000 65535 f \n${starts.slice(1).map((start) => `${`${start}`.padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${starts.length} /Root ${CATALOG} 0 R /Info ${ABOUT} 0 R >>\nstartxref\n${list}\n%%EOF\n`);
  return new File(parts, name, { type: "application/pdf" });
}
