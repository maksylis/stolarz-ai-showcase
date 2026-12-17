import { ISO_VIEW, type IsoShape } from "./isometric";
import { buildPdf, type PdfPageImage } from "./pdf";
import type { PdfVector } from "./pdf-vector";
import type { Report } from "./report";

// A4 przy ok. 150 dpi.
const PAGE = { width: 1240, height: 1754, margin: 80 };
const SVG_STYLES = ["fill", "stroke", "color", "font-family", "stroke-width", "fill-opacity"];

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Nie udało się wczytać obrazu raportu"));
    image.src = src;
  });
}

/** Rysunek z ekranu jako samodzielny obraz (zmienne CSS zamienione na wartości). */
function svgToImage(svg: SVGSVGElement): Promise<HTMLImageElement> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const sources = [svg, ...svg.querySelectorAll("*")];
  const targets = [clone, ...clone.querySelectorAll<SVGElement>("*")];
  sources.forEach((source, i) => {
    const computed = getComputedStyle(source);
    for (const property of SVG_STYLES) {
      targets[i]?.style.setProperty(property, computed.getPropertyValue(property));
    }
  });
  const [, , width = 380, height = 310] = (svg.getAttribute("viewBox") ?? "")
    .split(" ")
    .map(Number);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width * 3));
  clone.setAttribute("height", String(height * 3));
  const markup = new XMLSerializer().serializeToString(clone);
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (current && context.measureText(next).width > width) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  return current ? [...lines, current] : lines;
}

/** Rysunek z ekranu (rasteryzowany) albo kształty zapisywane wektorowo. */
export type ReportDrawing = SVGSVGElement | { shapes: IsoShape[]; main: boolean; title?: string };

/** Składa raport (tekst, rysunki, zdjęcia) w plik PDF na urządzeniu. */
export async function createReportPdf(
  report: Report,
  drawings: ReportDrawing[],
  photos: Array<{ dataUrl: string; caption: string }>,
): Promise<File> {
  const images = await Promise.all(
    drawings.map((drawing) => ("shapes" in drawing ? drawing : svgToImage(drawing))),
  );
  const pictures = await Promise.all(photos.map((photo) => loadImage(photo.dataUrl)));
  const canvas = document.createElement("canvas");
  canvas.width = PAGE.width;
  canvas.height = PAGE.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Brak obsługi canvas");

  const pages: PdfPageImage[] = [];
  const inner = PAGE.width - 2 * PAGE.margin;
  let y = 0;
  let vectors: PdfVector[] = [];
  const startPage = () => {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, PAGE.width, PAGE.height);
    context.textBaseline = "top";
    y = PAGE.margin;
  };
  const finishPage = () => {
    const data = atob(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]!);
    pages.push({
      jpeg: Uint8Array.from(data, (char) => char.charCodeAt(0)),
      width: PAGE.width,
      height: PAGE.height,
      ...(vectors.length ? { vectors } : {}),
    });
    vectors = [];
  };
  const reserve = (height: number) => {
    if (y + height <= PAGE.height - PAGE.margin) return;
    finishPage();
    startPage();
  };
  const text = (value: string, size: number, bold: boolean, indent = 0) => {
    const font = `${bold ? 700 : 400} ${size}px system-ui, sans-serif`;
    context.font = font;
    for (const part of wrap(context, value, inner - indent)) {
      reserve(size * 1.45);
      context.font = font;
      context.fillStyle = "#111827";
      context.fillText(part, PAGE.margin + indent, y);
      y += size * 1.45;
    }
  };

  startPage();
  text(report.title, 44, true);
  text(report.subtitle, 24, false);
  y += 20;
  // Przy rysunku głównym pozostałe są mniejsze, żeby opis zmieścił się na tej samej stronie.
  const hasMain = images.some((image) => "shapes" in image && image.main);
  for (const [index, image] of images.entries()) {
    const vector = "shapes" in image;
    const source = drawings[index]!;
    const small = !("shapes" in source) && Boolean(source.closest("[data-report-small]"));
    const full = vector && image.main ? 900 : Math.min(inner, hasMain ? 580 : 700);
    const width = small ? 420 : full;
    const ratio = vector ? ISO_VIEW.height / ISO_VIEW.width : image.height / image.width;
    const height = width * ratio;
    // Tytuł i rysunek rezerwują miejsce razem — nie rozdzieli ich koniec strony.
    const title = vector ? image.title : undefined;
    // Podpis pod rysunkiem (legenda skrótów rzutu) trzyma się rysunku.
    const caption =
      "shapes" in source
        ? undefined
        : source.closest<HTMLElement>("[data-report-drawing]")?.dataset["reportCaption"];
    reserve(height + (title ? 40 : 0) + (caption ? 40 : 0));
    if (title) text(title, 26, true);
    const x = (PAGE.width - width) / 2;
    if (vector) {
      vectors.push({ shapes: image.shapes, x, y, scale: width / ISO_VIEW.width });
    } else context.drawImage(image, x, y, width, height);
    y += height + 20;
    if (caption) {
      text(caption, 22, false);
      y += 10;
    }
  }
  for (const block of report.blocks) {
    y += 20;
    reserve(120);
    text(block.heading, 30, true);
    y += 6;
    for (const entry of block.lines) text(entry.text, 24, Boolean(entry.bold), entry.indent * 32);
  }
  // Dokumentacja zdjęciowa: dwa zdjęcia w rzędzie, podpis pod każdym.
  const side = (inner - 40) / 2;
  const captionHeight = 64;
  if (pictures.length) {
    y += 30;
    reserve(120 + side);
    text(`Dokumentacja zdjęciowa (${pictures.length})`, 30, true);
    y += 6;
  }
  pictures.forEach((picture, i) => {
    if (i % 2 === 0) {
      if (i) y += side + captionHeight;
      reserve(side + captionHeight);
    }
    const caption = photos[i]!.caption || `Zdjęcie ${i + 1}`;
    context.font = "400 22px system-ui, sans-serif";
    context.fillStyle = "#111827";
    wrap(context, caption, side)
      .slice(0, 2)
      .forEach((line, row) =>
        context.fillText(line, PAGE.margin + (i % 2) * (side + 40), y + side + 8 + row * 28),
      );
    const crop = Math.min(picture.width, picture.height);
    context.drawImage(
      picture,
      (picture.width - crop) / 2,
      (picture.height - crop) / 2,
      crop,
      crop,
      PAGE.margin + (i % 2) * (side + 40),
      y,
      side,
      side,
    );
  });
  finishPage();

  const name = report.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "raport";
  return new File([buildPdf(pages)], `${name}.pdf`, { type: "application/pdf" });
}

/** Natywne udostępnianie pliku; gdy niedostępne lub nieudane — pobranie. */
export async function shareOrDownload(file: File): Promise<"shared" | "downloaded" | "cancelled"> {
  const data = { files: [file], title: file.name };
  // iOS Safari i Android Chrome: arkusz udostępniania; gdzie indziej pobranie.
  if (typeof navigator.share === "function" && navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      console.error(error);
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
