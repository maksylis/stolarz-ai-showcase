import { useEffect, useRef, useState } from "react";

const MIME_TYPES = [
  { mimeType: "audio/webm;codecs=opus", extension: "webm" },
  { mimeType: "audio/webm", extension: "webm" },
  { mimeType: "audio/mp4", extension: "mp4" }, // Safari / iOS
  { mimeType: "audio/ogg;codecs=opus", extension: "ogg" },
];

/** Pierwszy format obsługiwany przez przeglądarkę (Android Chrome: webm, iOS Safari: mp4). */
export const pickAudioFormat = (isSupported: (mimeType: string) => boolean) =>
  MIME_TYPES.find((item) => isSupported(item.mimeType));

// Ogranicza rozmiar wysyłanego pliku i koszt transkrypcji.
const MAX_RECORDING_MS = 5 * 60 * 1000;

interface UseAudioRecorderOptions {
  /** Wywoływane, gdy nagranie osiągnie limit długości. */
  onLimitReached: () => void;
}

export function useAudioRecorder({ onLimitReached }: UseAudioRecorderOptions) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const resultRef = useRef<Promise<File | null> | null>(null);
  const limitTimerRef = useRef<number | undefined>(undefined);
  const isStartingRef = useRef(false);
  const isMountedRef = useRef(true);
  const onLimitReachedRef = useRef(onLimitReached);
  const [isSupported, setIsSupported] = useState(true);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onLimitReachedRef.current = onLimitReached;
  }, [onLimitReached]);

  useEffect(() => {
    isMountedRef.current = true;
    setIsSupported(
      typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia),
    );
    return () => {
      isMountedRef.current = false;
      window.clearTimeout(limitTimerRef.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      recorder?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  /** Zwraca komunikat błędu albo null, gdy nagrywanie ruszyło. */
  const start = async (): Promise<string | null> => {
    if (isStartingRef.current || recorderRef.current) return null;
    isStartingRef.current = true;
    setError(null);
    let media: MediaStream | null = null;

    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        media.getTracks().forEach((track) => track.stop());
        return null;
      }

      const format = pickAudioFormat((type) => MediaRecorder.isTypeSupported(type));
      if (!format) throw new Error("Brak obsługiwanego formatu audio");

      const recorder = new MediaRecorder(media, {
        mimeType: format.mimeType,
        audioBitsPerSecond: 32_000,
      });
      const chunks: Blob[] = [];
      resultRef.current = new Promise((resolve) => {
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        recorder.onstop = () => {
          recorder.stream.getTracks().forEach((track) => track.stop());
          if (isMountedRef.current) setStream(null);
          // Typ bez parametru codecs — wystarcza serwerowi i OpenAI.
          const type = format.mimeType.split(";")[0]!;
          resolve(
            chunks.length ? new File(chunks, `nagranie.${format.extension}`, { type }) : null,
          );
        };
      });

      recorder.start();
      recorderRef.current = recorder;
      setStream(media);
      limitTimerRef.current = window.setTimeout(
        () => onLimitReachedRef.current(),
        MAX_RECORDING_MS,
      );
      return null;
    } catch (cause) {
      media?.getTracks().forEach((track) => track.stop());
      const message =
        cause instanceof DOMException && cause.name === "NotAllowedError"
          ? "Brak dostępu do mikrofonu. Zezwól na dostęp lub wpisz wymiary ręcznie."
          : "Nie udało się uruchomić mikrofonu. Wpisz wymiary ręcznie.";
      setError(message);
      return message;
    } finally {
      isStartingRef.current = false;
    }
  };

  /** Kończy nagranie i zwraca plik (null, gdy nic nie nagrano). */
  const stop = async (): Promise<File | null> => {
    const recorder = recorderRef.current;
    const result = resultRef.current;
    if (!recorder || !result) return null;
    recorderRef.current = null;
    resultRef.current = null;
    window.clearTimeout(limitTimerRef.current);
    if (recorder.state !== "inactive") recorder.stop();
    return result;
  };

  return { isSupported, isRecording: stream !== null, stream, error, start, stop };
}
