import type { MeasurementProject, ProjectPhoto } from "./measurements";

/** Dłuższy bok zdjęcia po skalowaniu. */
export const PHOTO_MAX_SIDE = 1600;
/** Jakość JPEG na start i najniższa, do której schodzimy, gdy plik jest za duży. */
export const PHOTO_QUALITY = 0.8;
const MIN_QUALITY = 0.5;
/** Docelowo zdjęcie zajmuje do ok. 300 KB (ile zmieści się w pamięci przeglądarki). */
export const PHOTO_TARGET_BYTES = 300 * 1024;
/** Plik źródłowy większy niż to nie jest zdjęciem z telefonu. */
const MAX_SOURCE_BYTES = 40 * 1024 * 1024;

/** Stałe etykiety zdjęcia; do nich dochodzą ściany układu. */
export const PHOTO_TAGS = ["Instalacje", "Skos", "Okno", "Szkic / rzut", "Inne"] as const;
export const SKETCH_TAG = "Szkic / rzut";

/** Wymiary po zmniejszeniu tak, by dłuższy bok miał najwyżej `max` px (bez powiększania). */
export function fitSize(width: number, height: number, max = PHOTO_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Rozmiar danych w bajtach zapisanych w adresie data: (base64). */
export function dataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * Kodowanie z obniżaniem jakości, aż plik zmieści się w docelowym rozmiarze (najniżej 0,5).
 * `encode` dostaje jakość i zwraca adres data: — dzięki temu logika działa bez przeglądarki.
 */
export function encodeWithinTarget(
  encode: (quality: number) => string,
  target = PHOTO_TARGET_BYTES,
): { dataUrl: string; quality: number } {
  let quality = PHOTO_QUALITY;
  let dataUrl = encode(quality);
  while (dataUrlBytes(dataUrl) > target && quality > MIN_QUALITY + 1e-9) {
    quality = Math.round((quality - 0.1) * 10) / 10;
    dataUrl = encode(quality);
  }
  return { dataUrl, quality };
}

/** Komunikat, gdy pliku nie da się użyć jako zdjęcia; null, gdy w porządku. */
export function validateImageFile(file: {
  type: string;
  size: number;
  name: string;
}): string | null {
  const heic = /\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type);
  if (!file.type.startsWith("image/") && !heic) return "To nie jest plik graficzny.";
  if (file.size === 0) return "Plik zdjęcia jest pusty.";
  if (file.size > MAX_SOURCE_BYTES) return "Plik jest zbyt duży (ponad 40 MB).";
  return null;
}

/** Zmniejsza zdjęcie z aparatu lub galerii do JPEG (1600 px, ok. 150–300 KB). */
export async function compressImage(file: File): Promise<string> {
  const error = validateImageFile(file);
  if (error) throw new Error(error);
  let bitmap: ImageBitmap | HTMLImageElement;
  try {
    // imageOrientation: zdjęcia z telefonu bez obracania na bok.
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bitmap = await loadImage(file);
  }
  const { width, height } = fitSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Przeglądarka nie obsługuje obróbki zdjęć.");
  // Białe tło: przezroczyste PNG nie robią się czarne w JPEG.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  if ("close" in bitmap) bitmap.close();
  return encodeWithinTarget((quality) => canvas.toDataURL("image/jpeg", quality)).dataUrl;
}

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      // Najczęściej HEIC w przeglądarce, która go nie odczyta.
      reject(new Error("Nie udało się odczytać zdjęcia. Zapisz je jako JPG i spróbuj ponownie."));
    };
    image.src = url;
  });
}

const edited = (project: MeasurementProject, photos: ProjectPhoto[]): MeasurementProject => ({
  ...project,
  photos,
  lastEdited: "Ostatnia edycja: przed chwilą",
});

/** Dodaje zdjęcia na koniec listy. */
export function addPhotos(
  project: MeasurementProject,
  photos: Array<Omit<ProjectPhoto, "id"> & { id?: string }>,
): MeasurementProject {
  return edited(project, [
    ...project.photos,
    ...photos.map((photo) => ({ ...photo, id: photo.id ?? `photo-${crypto.randomUUID()}` })),
  ]);
}

/** Zmienia podpis lub etykietę; pusty tekst usuwa pole. */
export function updatePhoto(
  project: MeasurementProject,
  id: string,
  changes: { caption?: string; tag?: string },
): MeasurementProject {
  return edited(
    project,
    project.photos.map((photo) => {
      if (photo.id !== id) return photo;
      const next: ProjectPhoto = { ...photo };
      for (const key of ["caption", "tag"] as const) {
        const value = changes[key];
        if (value === undefined) continue;
        const clean = value.trim().slice(0, key === "caption" ? 200 : 40);
        if (clean) next[key] = clean;
        else delete next[key];
      }
      return next;
    }),
  );
}

export const removePhoto = (project: MeasurementProject, id: string) =>
  edited(
    project,
    project.photos.filter((photo) => photo.id !== id),
  );

/** Opis pod zdjęciem w raporcie: etykieta i podpis. */
export const photoCaption = (photo: ProjectPhoto) =>
  [photo.tag, photo.caption].filter(Boolean).join(" — ");

/** Etykiety do wyboru: ściany układu i stałe. */
export function photoTags(wallIds: string[]): string[] {
  return [...wallIds.map((id) => `Ściana ${id}`), ...PHOTO_TAGS];
}
