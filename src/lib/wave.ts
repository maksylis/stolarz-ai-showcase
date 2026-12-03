/** Jedna krawędź wstęgi: dwie sinusoidy o łagodnych częstotliwościach. */
export interface Curve {
  frequency: number;
  speed: number;
  phase: number;
  scale: number;
}

export interface Ribbon {
  /** Kolory od lewej do prawej, jako "r, g, b". */
  colors: [string, string, string];
  alpha: number;
  edges: [Curve, Curve];
}

const SILENCE_RMS = 0.008;
const GAIN = 13.5;

/** Poziom głosu 0–1 z wartości skutecznej przebiegu; poniżej progu ciszy 0. */
export function levelFromRms(rms: number): number {
  return Math.min(1, Math.max(0, (rms - SILENCE_RMS) * GAIN));
}

/** Jaką część wolnej wysokości fala zajmuje przy najgłośniejszym dźwięku. */
export const VOICE_REACH = 0.7;

/**
 * Dwustopniowe wygładzanie: pojedyncze sylaby nie szarpią falą, tylko ją płynnie unoszą.
 * Pierwszy stopień szybciej rośnie niż opada, drugi zaokrągla załamania.
 */
export function createLevelSmoother() {
  let first = 0;
  let level = 0;
  return (target: number, dt: number): number => {
    first += (target - first) * (1 - Math.exp(-dt * (target > first ? 7 : 3)));
    level += (first - level) * (1 - Math.exp(-dt * 8));
    return level;
  };
}

/**
 * Wychylenie w punkcie t ∈ [0, 1], zawsze w [-1, 1] z samej budowy (wagi sumują się do 1),
 * więc nic nie trzeba przycinać i fala nie ma płaskich wierzchołków. Zero na brzegach.
 */
export function waveOffset(t: number, time: number, curve: Curve): number {
  const envelope = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** 2;
  const main = Math.sin(2 * Math.PI * curve.frequency * t - time * curve.speed + curve.phase);
  const detail = Math.sin(
    2 * Math.PI * curve.frequency * 1.7 * t + time * curve.speed * 0.6 + curve.phase * 2,
  );
  return envelope * (0.76 * main + 0.24 * detail) * curve.scale;
}

const SLATE = "51, 65, 85";
const ORANGE = "244, 90, 6";
const AMBER = "250, 162, 6";
const CORAL = "234, 62, 56";

// Od tyłu do przodu. Zbliżone częstotliwości dają wspólny rytm.
export const RIBBONS: readonly Ribbon[] = [
  {
    colors: [AMBER, SLATE, SLATE],
    alpha: 0.7,
    edges: [
      { frequency: 1.05, speed: 0.9, phase: 2.6, scale: 0.85 },
      { frequency: 1.2, speed: 0.7, phase: 4.1, scale: 0.55 },
    ],
  },
  {
    colors: [AMBER, ORANGE, AMBER],
    alpha: 0.8,
    edges: [
      { frequency: 1.35, speed: -1.1, phase: 0.9, scale: 0.8 },
      { frequency: 1.1, speed: -0.8, phase: 3.0, scale: 0.6 },
    ],
  },
  {
    colors: [AMBER, ORANGE, CORAL],
    alpha: 1,
    edges: [
      { frequency: 1.15, speed: 1.3, phase: 0, scale: 1 },
      { frequency: 1.3, speed: 1.05, phase: 1.5, scale: 0.7 },
    ],
  },
];

const SAMPLES = 56;
/** Liczba cienkich linii tkających wnętrze wstęgi. */
const THREADS = 9;

/**
 * Poświata krawędzi z nakładanych pociągnięć [szerokość, krycie]. Zamiast shadowBlur, który
 * na iOS dławi animację i na gęstych ekranach wychodzi węższy i bledszy.
 */
const GLOW: ReadonlyArray<[number, number]> = [
  [7, 0.07],
  [4, 0.14],
];
const EDGE_WIDTH = 1.7;

interface Paints {
  width: number;
  dark: boolean;
  ribbons: CanvasGradient[];
}
const paintCache = new WeakMap<CanvasRenderingContext2D, Paints>();

/**
 * Barwa płynie wzdłuż krawędzi; gradient powstaje raz na rozmiar. Wygaszanie przy brzegach
 * ekranu robi maska CSS na płótnie (liczona przez układ graficzny).
 */
function paintsFor(ctx: CanvasRenderingContext2D, width: number, dark: boolean): CanvasGradient[] {
  const cached = paintCache.get(ctx);
  if (cached && cached.width === width && cached.dark === dark) return cached.ribbons;
  const ribbons = RIBBONS.map(({ colors: [left, middle, right], alpha }) => {
    const gradient = ctx.createLinearGradient(0, 0, width, 0);
    gradient.addColorStop(0.18, `rgba(${left}, ${alpha})`);
    gradient.addColorStop(0.52, `rgba(${middle}, ${alpha})`);
    gradient.addColorStop(0.82, `rgba(${right}, ${alpha})`);
    return gradient;
  });
  paintCache.set(ctx, { width, dark, ribbons });
  return ribbons;
}

function trace(ctx: CanvasRenderingContext2D, points: Float32Array, width: number) {
  const step = width / (points.length - 1);
  ctx.moveTo(0, points[0]!);
  for (let i = 1; i < points.length - 1; i += 1) {
    ctx.quadraticCurveTo(i * step, points[i]!, (i + 0.5) * step, (points[i]! + points[i + 1]!) / 2);
  }
  ctx.lineTo(width, points[points.length - 1]!);
}

/** Rysuje całą falę; `dark` włącza sumowanie światła na ciemnym tle. */
export function drawWave(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  amplitude: number,
  time: number,
  level: number,
  dark = false,
): void {
  const center = height / 2;
  const paints = paintsFor(ctx, width, dark);
  ctx.clearRect(0, 0, width, height);
  ctx.globalCompositeOperation = dark ? "lighter" : "source-over";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  RIBBONS.forEach((ribbon, index) => {
    const [top, bottom] = ribbon.edges.map((curve) => {
      const points = new Float32Array(SAMPLES + 1);
      for (let i = 0; i <= SAMPLES; i += 1) {
        points[i] = center - waveOffset(i / SAMPLES, time, curve) * amplitude;
      }
      return points;
    }) as [Float32Array, Float32Array];
    const paint = paints[index]!;
    // Duże powierzchnie jednym kolorem — gradient na nich był najdroższy.
    const solid = `rgb(${ribbon.colors[1]})`;
    ctx.fillStyle = solid;
    ctx.strokeStyle = solid;

    // Półprzezroczyste ciało wstęgi.
    ctx.globalAlpha = 0.17;
    ctx.beginPath();
    trace(ctx, top, width);
    for (let i = SAMPLES; i >= 0; i -= 1) ctx.lineTo((i / SAMPLES) * width, bottom[i]!);
    ctx.fill();

    // Jedwabista struktura: wszystkie nitki w jednej ścieżce.
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    const thread = new Float32Array(SAMPLES + 1);
    for (let n = 1; n < THREADS; n += 1) {
      for (let i = 0; i <= SAMPLES; i += 1) {
        thread[i] = top[i]! + ((bottom[i]! - top[i]!) * n) / THREADS;
      }
      trace(ctx, thread, width);
    }
    ctx.stroke();

    // Świecące krawędzie.
    ctx.beginPath();
    trace(ctx, top, width);
    trace(ctx, bottom, width);
    for (const [lineWidth, alpha] of GLOW) {
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha * ribbon.alpha * (1 + level * 0.6);
      ctx.stroke();
    }
    ctx.strokeStyle = paint;
    ctx.lineWidth = EDGE_WIDTH;
    ctx.globalAlpha = 0.88;
    ctx.stroke();
  });
}
