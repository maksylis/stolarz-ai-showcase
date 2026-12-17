import {
  MEASUREMENTS_JSON_SCHEMA,
  mergeMeasurements,
  parserSystemPrompt,
  toMeasurementItems,
  UPDATE_JSON_SCHEMA,
  updateSystemPrompt,
} from "./ai-measurements";
import type { MeasurementItem, MeasurementMode } from "./measurements";
import type { RoomLayout } from "./layout";
import {
  guardLayoutPatch,
  LAYOUT_JSON_SCHEMA,
  LAYOUT_PROMPT,
  toLayoutPatch,
  type LayoutPatch,
} from "./layout-voice";
import { fixCabinetCentimetres } from "./centimetres";
import { SKETCH_NOTE, toSketchReading, type SketchReading } from "./sketch";
import { sectionName } from "./furniture";
import { dropUnspoken, spokenSide } from "./spoken-guard";
import { withDigits } from "./number-words";

const OPENAI_URL = "https://api.openai.com/v1";
// Whisper naśladuje styl podpowiedzi: gołe liczby, bez skrótów jednostek.
const WHISPER_PROMPT =
  "Pomiary stolarskie w milimetrach. Szafa: wysokość 2400, szerokość 1800, głębokość 600, cokół 100. Korpus, front, płyta 18, cokoły, półki, drążek, szuflady.";

/** Błąd z komunikatem, który można bezpiecznie pokazać użytkownikowi. */
export class VoiceServiceError extends Error {}

async function callOpenAi(path: string, init: RequestInit): Promise<unknown> {
  // Czytane przy każdym wywołaniu: w Workerze sekrety nie muszą istnieć przy imporcie modułu.
  const apiKey = process.env["OPENAI_API_KEY"]?.trim();
  if (!apiKey) throw new VoiceServiceError("Brak klucza OPENAI_API_KEY po stronie serwera.");

  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${apiKey}`);
  const response = await fetch(`${OPENAI_URL}${path}`, {
    ...init,
    headers,
    signal: AbortSignal.timeout(60_000),
  });

  if (!response.ok) {
    console.error(`OpenAI ${path} zwróciło status ${response.status}`);
    if (response.status === 401) throw new VoiceServiceError("OpenAI odrzuciło klucz API.");
    if (response.status === 429) {
      throw new VoiceServiceError("Przekroczony limit lub brak środków na koncie OpenAI.");
    }
    throw new VoiceServiceError(`Błąd usługi OpenAI (${response.status}).`);
  }
  return response.json();
}

/** "2400 m" to dopisek transkrypcji, nie 2,4 km — usuwamy "m" po liczbach od 100. */
function stripBogusMeters(text: string): string {
  return text.replace(/(?<![\d.,])(\d{3,})\s?m(?![\p{L}\d²³])/gu, "$1");
}

export async function transcribeWithWhisper(audio: Blob, filename: string): Promise<string> {
  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", "whisper-1");
  form.append("language", "pl");
  form.append("prompt", WHISPER_PROMPT);

  const result = (await callOpenAi("/audio/transcriptions", { method: "POST", body: form })) as {
    text?: unknown;
  };
  return typeof result.text === "string" ? withDigits(stripBogusMeters(result.text.trim())) : "";
}

type UserContent =
  | string
  | Array<
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string; detail: "high" | "low" } }
    >;

/** Odczyt szkiców: odręczne cyfry wymagają mocniejszego modelu niż dyktowanie. */
const VISION_MODEL = "gpt-4o";

async function askGpt(
  system: string,
  user: UserContent,
  schema: object,
  model = "gpt-4o-mini",
): Promise<unknown> {
  const result = (await callOpenAi("/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: "pomiary", strict: true, schema },
      },
    }),
  })) as {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | null; refusal?: string | null };
    }>;
  };

  const choice = result.choices?.[0];
  const content = choice?.message?.content;
  // "length" = ucięty JSON; refusal = model odmówił i nie ma danych.
  if (!content || choice?.finish_reason !== "stop" || choice.message?.refusal) {
    throw new VoiceServiceError("Model nie zwrócił kompletnych danych. Spróbuj ponownie.");
  }
  return JSON.parse(content);
}

export async function parseWithGpt(
  transcript: string,
  mode: MeasurementMode,
): Promise<MeasurementItem[]> {
  // Wpisany tekst lub transkrypcja z liczebnikami: zabezpieczenia porównują cyfry.
  transcript = withDigits(transcript);
  const payload = await askGpt(parserSystemPrompt(mode), transcript, MEASUREMENTS_JSON_SCHEMA);
  const items = fixCabinetCentimetres([], toMeasurementItems(payload, mode), transcript);
  return dropUnspoken([], items, transcript);
}

/** Nazywa sekcje w danych dla modelu — sama kolejność na liście go myliła. */
function labelSections(items: MeasurementItem[]) {
  return items.map((item) => {
    const columns = item.interior?.columns ?? [];
    if (columns.length < 2) return item;
    return {
      ...item,
      interior: {
        ...item.interior,
        columns: columns.map((column, i) => ({
          sekcja: sectionName(i, columns.length),
          ...column,
        })),
      },
    };
  });
}

/** Wprost wskazuje wpis listy odpowiadający wymienionej stronie. */
function sectionHint(items: MeasurementItem[], transcript: string): string {
  const side = spokenSide(transcript);
  if (!side) return "";
  return items
    .flatMap((item) => {
      const count = item.interior?.columns.length ?? 0;
      if (count < 2) return [];
      const position = side === "lewa" ? 1 : count;
      return [
        `\nWSKAZÓWKA: w meblu "${item.id}" ${side} sekcja to wpis nr ${position} z ${count} w columns.`,
      ];
    })
    .join("");
}

/** Zwraca pełną listę po scaleniu nowego nagrania z zapisanym stanem. */
export async function updateWithGpt(
  transcript: string,
  mode: MeasurementMode,
  current: MeasurementItem[],
): Promise<MeasurementItem[]> {
  transcript = withDigits(transcript);
  const payload = await askGpt(
    updateSystemPrompt(mode),
    `AKTUALNY STAN:\n${JSON.stringify(labelSections(current))}\n\nNOWE NAGRANIE:\n${transcript}${sectionHint(current, transcript)}`,
    UPDATE_JSON_SCHEMA,
  );
  const merged = mergeMeasurements(current, payload, mode);
  return dropUnspoken(current, fixCabinetCentimetres(current, merged, transcript), transcript);
}

/**
 * Odczyt wymiarów ze zdjęcia szkicu lub rzutu: te same prompty i schematy co dyktowanie
 * (meble i układ), tylko z obrazem zamiast nagrania. Wynik trafia do tego samego podglądu zmian.
 */
export async function readSketchWithGpt(
  imageDataUrl: string,
  mode: MeasurementMode,
  current: MeasurementItem[],
  layout: RoomLayout | null,
): Promise<SketchReading> {
  const image = {
    type: "image_url" as const,
    image_url: { url: imageDataUrl, detail: "high" as const },
  };
  const state = `AKTUALNY STAN:\n${JSON.stringify(labelSections(current))}\n\nZDJĘCIE SZKICU w załączniku.`;
  const context = [
    "AKTUALNY UKŁAD:",
    layout
      ? JSON.stringify({
          walls: layout.walls.map((w) => ({ id: w.id, lengthMm: w.lengthMm })),
          heightMm: layout.heightMm,
        })
      : "brak",
    "MEBLE: " +
      (current
        .filter((i) => i.dimensions)
        .map((i) => i.label)
        .join("; ") || "brak"),
    "ZDJĘCIE SZKICU w załączniku.",
  ].join("\n");
  const [measurements, layoutPayload] = await Promise.all([
    askGpt(
      updateSystemPrompt(mode) + SKETCH_NOTE,
      [{ type: "text", text: state }, image],
      UPDATE_JSON_SCHEMA,
      VISION_MODEL,
    ),
    askGpt(
      LAYOUT_PROMPT + SKETCH_NOTE,
      [{ type: "text", text: context }, image],
      LAYOUT_JSON_SCHEMA,
      VISION_MODEL,
    ),
  ]);
  return toSketchReading(current, measurements, layoutPayload, mode);
}

/** Dyktowanie układu: zwraca zmiany ścian, otworów, instalacji, wyspy, krzywizn i ustawienia mebli. */
export async function layoutWithGpt(
  transcript: string,
  current: RoomLayout | null,
  labels: string[],
): Promise<LayoutPatch> {
  transcript = withDigits(transcript);
  const context = [
    "AKTUALNY UKŁAD:",
    current
      ? JSON.stringify({
          walls: current.walls.map((w) => ({ id: w.id, lengthMm: w.lengthMm })),
          heightMm: current.heightMm,
          island: current.island ? { wallId: current.island.wallId } : null,
        })
      : "brak",
    "MEBLE: " + (labels.length ? labels.join("; ") : "brak"),
    "NAGRANIE:",
    transcript,
  ].join("\n");
  const payload = await askGpt(LAYOUT_PROMPT, context, LAYOUT_JSON_SCHEMA);
  return guardLayoutPatch(toLayoutPatch(payload), transcript);
}
