import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ACCESS_DENIED, ACCESS_NOT_CONFIGURED, sameCode } from "./access-code";
import { normalizeLayout } from "./layout";
import type { LayoutPatch } from "./layout-voice";
import { normalizeMeasurements, type MeasurementItem } from "./measurements";
import { isSketchDataUrl, type SketchReading } from "./sketch";
import {
  layoutWithGpt,
  readSketchWithGpt,
  parseWithGpt,
  transcribeWithWhisper,
  updateWithGpt,
  VoiceServiceError,
} from "./openai.server";

const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

// Błędy wracają jako dane, żeby komunikat dotarł do interfejsu w czytelnej formie.
export type VoiceResult<T> = { ok: true; data: T } | { ok: false; error: string };

/**
 * Kod dostępu: bez zgodnego z sekretem ACCESS_CODE serwer nie wywołuje OpenAI (nikt obcy nie
 * zużyje środków). Bez sekretu: wersja opublikowana nie wpuszcza nikogo, lokalna — wszystkich.
 */
export function accessProblem(code: string | undefined): string | null {
  // Czytane przy każdym wywołaniu: w Workerze sekrety nie muszą istnieć przy imporcie modułu.
  const expected = process.env["ACCESS_CODE"]?.trim();
  if (!expected) return import.meta.env.PROD ? ACCESS_NOT_CONFIGURED : null;
  return sameCode(code ?? "", expected) ? null : ACCESS_DENIED;
}

async function toResult<T>(
  access: string | undefined,
  work: () => Promise<T>,
): Promise<VoiceResult<T>> {
  const denied = accessProblem(access);
  if (denied) return { ok: false, error: denied };
  try {
    return { ok: true, data: await work() };
  } catch (error) {
    if (error instanceof VoiceServiceError) return { ok: false, error: error.message };
    console.error(error);
    return { ok: false, error: "Nie udało się połączyć z usługą rozpoznawania mowy." };
  }
}

const access = z.string().max(200).optional();

/** Ekran kodu: czy kod jest potrzebny i czy podany pasuje (bez wywołania OpenAI). */
export const verifyAccess = createServerFn({ method: "POST" })
  .validator(z.object({ access }))
  .handler(({ data }): { ok: boolean; error: string | null } => {
    const error = accessProblem(data.access);
    return { ok: error === null, error };
  });

export const transcribeAudio = createServerFn({ method: "POST" })
  .validator((data: unknown) => {
    if (!(data instanceof FormData)) throw new Error("Oczekiwano danych formularza.");
    const audio = data.get("audio");
    if (!(audio instanceof File) || !audio.type.startsWith("audio/")) {
      throw new Error("Brak pliku audio.");
    }
    if (audio.size > MAX_AUDIO_BYTES) throw new Error("Nagranie jest zbyt duże.");
    const code = data.get("access");
    return { audio, access: typeof code === "string" ? code.slice(0, 200) : undefined };
  })
  .handler(({ data }): Promise<VoiceResult<string>> =>
    toResult(data.access, () => transcribeWithWhisper(data.audio, data.audio.name)),
  );

export const parseTranscript = createServerFn({ method: "POST" })
  .validator(
    z.object({
      transcript: z.string().trim().min(1).max(5000),
      mode: z.enum(["room", "furniture"]),
      /** Zapisany stan projektu: jeśli podany, nagranie jest z nim scalane. */
      current: z.array(z.unknown()).max(200).optional(),
      access,
    }),
  )
  .handler(({ data }): Promise<VoiceResult<MeasurementItem[]>> =>
    toResult(data.access, () => {
      const current = normalizeMeasurements(data.current);
      return current.length
        ? updateWithGpt(data.transcript, data.mode, current)
        : parseWithGpt(data.transcript, data.mode);
    }),
  );

/** Układ pomieszczenia z nagrania (tylko gdy w tekście padają ściany, otwory, instalacje, wyspa…). */
export const parseLayoutTranscript = createServerFn({ method: "POST" })
  .validator(
    z.object({
      transcript: z.string().trim().min(1).max(5000),
      current: z.unknown().optional(),
      labels: z.array(z.string().max(120)).max(200),
      access,
    }),
  )
  .handler(({ data }): Promise<VoiceResult<LayoutPatch>> =>
    toResult(data.access, () =>
      layoutWithGpt(data.transcript, normalizeLayout(data.current), data.labels),
    ),
  );

/** Wymiary ze zdjęcia szkicu lub rzutu (zmiany do zatwierdzenia, jak przy dyktowaniu). */
export const readSketch = createServerFn({ method: "POST" })
  .validator(
    z.object({
      image: z.string().refine(isSketchDataUrl, "Nieprawidłowe zdjęcie."),
      mode: z.enum(["room", "furniture"]),
      current: z.array(z.unknown()).max(200).optional(),
      layout: z.unknown().optional(),
      access,
    }),
  )
  .handler(({ data }): Promise<VoiceResult<SketchReading>> =>
    toResult(data.access, () =>
      readSketchWithGpt(
        data.image,
        data.mode,
        normalizeMeasurements(data.current),
        normalizeLayout(data.layout),
      ),
    ),
  );
