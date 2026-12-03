import { alphaName, vectorOperators, type PdfVector } from "./pdf-vector";

export interface PdfPageImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** Rysunki wektorowe nakładane na obraz strony. */
  vectors?: PdfVector[];
}

const A4 = { width: 595, height: 842 };

/** Minimalny PDF: strona A4 to obraz JPEG na całą kartkę plus rysunki wektorowe. */
export function buildPdf(pages: PdfPageImage[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (data: string | Uint8Array) => {
    const bytes = typeof data === "string" ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  // Obiekty: 1 katalog, 2 lista stron, po trzy na stronę, na końcu font.
  const object = (id: number, ...body: Array<string | Uint8Array>) => {
    offsets[id] = length;
    write(`${id} 0 obj\n`);
    body.forEach(write);
    write("\nendobj\n");
  };

  write("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  object(2, `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);

  const font = 3 + pages.length * 3;
  pages.forEach((page, i) => {
    const id = 3 + i * 3;
    const vectors = page.vectors ?? [];
    const alphas = new Set(
      vectors.flatMap((vector) =>
        vector.shapes.flatMap((shape) => (shape.type === "polygon" ? [shape.opacity] : [])),
      ),
    );
    const states = [...alphas]
      .map((alpha) => `/${alphaName(alpha)} << /Type /ExtGState /ca ${alpha} >>`)
      .join(" ");
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] ` +
        `/Resources << /XObject << /Im0 ${id + 1} 0 R >> /Font << /F1 ${font} 0 R >> ` +
        `/ExtGState << ${states} >> >> /Contents ${id + 2} 0 R >>`,
    );
    object(
      id + 1,
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
      "\nendstream",
    );
    const ratio = A4.width / page.width;
    const content = [
      `q ${A4.width} 0 0 ${A4.height} 0 0 cm /Im0 Do Q`,
      ...vectors.map((vector) =>
        vectorOperators(vector, ([x, y]) => [x * ratio, A4.height - y * ratio], ratio),
      ),
    ].join("\n");
    object(id + 2, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  });

  object(
    font,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold " +
      "/Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [129 /lslash] >> >>",
  );

  const xref = length;
  const count = font + 1;
  write(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id += 1) {
    write(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  write(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

  const result = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}
