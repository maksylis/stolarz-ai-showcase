let context: AudioContext | null = null;

/**
 * Jeden AudioContext dla dźwięków i analizy mikrofonu. Wywołany z kliknięcia odblokowuje
 * dźwięk na iOS; null, gdy przeglądarka nie obsługuje Web Audio.
 */
export function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Constructor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Constructor) return null;
  context ??= new Constructor();
  if (context.state === "suspended") void context.resume();
  return context;
}

const CUES = {
  start: [523.25, 783.99], // C5 → G5
  stop: [783.99, 523.25], // G5 → C5
};
const NOTE_SECONDS = 0.055;
/** Przerwa między sygnałem startu a włączeniem mikrofonu. */
export const CUE_LEAD_MS = 120;

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Sygnał 110 ms generowany w locie. AudioContext powstaje synchronicznie (w geście
 * użytkownika), a dźwięk jest planowany dopiero po jego wznowieniu — wymóg iOS Safari.
 */
export async function playCue(kind: keyof typeof CUES): Promise<void> {
  try {
    const audio = getAudioContext();
    if (!audio) return;
    // Safari bywa też w stanie "interrupted"; wznowienie nie może zablokować nagrywania.
    if (audio.state !== "running") await Promise.race([audio.resume(), delay(250)]);
    CUES[kind].forEach((frequency, index) => {
      const begin = audio.currentTime + index * NOTE_SECONDS;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      // Miękkie narastanie i wybrzmienie, żeby nie było trzasków.
      gain.gain.setValueAtTime(0.0001, begin);
      gain.gain.exponentialRampToValueAtTime(kind === "start" ? 0.3 : 0.18, begin + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, begin + NOTE_SECONDS);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(begin);
      oscillator.stop(begin + NOTE_SECONDS);
    });
  } catch (error) {
    // Dźwięk jest dodatkiem — nie może zablokować nagrywania.
    console.error(error);
  }
}
