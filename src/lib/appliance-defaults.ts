import { furnitureSpec } from "./furniture-type";
import { cabinetMm } from "./centimetres";
import { fullCabinetLabel, type LayoutPatch } from "./layout-voice";
import { spokenAbovePairs } from "./spoken-alignment";

/**
 * Domyślne miejsca urządzeń w ciągu szafek dolnych, gdy w nagraniu nie podano ich położenia.
 * Które szafki ciągu model nazwie "Zlew", "Płyta", "Zmywarka", jest przypadkowe (pierwsza,
 * każda, żadna) — tu ustawiamy je tak, jak zrobiłby stolarz:
 * - zlew pod oknem (gdy znamy położenie okna), inaczej w środkowej szafce;
 * - zmywarka tuż obok zlewu;
 * - płyta nie obok zlewu, nie przy słupku i nie pod oknem;
 * - piekarnik pod płytą (ta sama szafka), lodówka podblatowa na końcu ciągu, z dala od płyty.
 * Zamieniamy tylko nazwy między szafkami tej samej szerokości — liczba i wymiary szafek zostają.
 * Urządzenie podane z wymiarem albo miejscem ("zmywarka 600", "płyta na końcu") zostaje, gdzie
 * postawił je model. Kilka sztuk jednego urządzenia bez "dwie zmywarki" w nagraniu — jedna.
 */

export type DeviceKind = "sink" | "dishwasher" | "cooktop" | "oven" | "fridge";
type Kind = DeviceKind;

const KINDS: Array<[Kind, RegExp, string]> = [
  ["sink", /zlew/iu, "zlew"],
  ["dishwasher", /zmywar/iu, "zmywar"],
  ["cooktop", /p[łl]yt|indukc|kuchenk/iu, "p[łl]yt|indukc|kuchenk"],
  ["oven", /piekarn/iu, "piekarn"],
  ["fridge", /lod[óo]w/iu, "lod[óo]w"],
];
export const deviceKind = (label: string): Kind | null => {
  // Rozstrzyga pierwsze urządzenie w nazwie: "Szafka pod płytę z piekarnikiem" to płyta
  // (piekarnik siedzi w niej), "Piekarnik pod płytą" to piekarnik.
  let best: { kind: Kind; at: number } | null = null;
  for (const [kind, re] of KINDS) {
    const at = label.search(re);
    if (at >= 0 && (!best || at < best.at)) best = { kind, at };
  }
  return best?.kind ?? null;
};
const kindOf = deviceKind;
const SAMPLE: Record<Kind, string> = {
  sink: "zlew",
  dishwasher: "zmywarka",
  cooktop: "płyta",
  oven: "piekarnik",
  fridge: "lodówka",
};
const FEATURE = /cargo|szuflad|naro[żz]n|okap|s[łl]up/iu;
const TALL_MM = 1500;

const PLACE_WORDS =
  "na\\s+ko[ńn]cu|na\\s+pocz[ąa]tku|od\\s+lewej|od\\s+prawej|przy\\s+[śs]cian\\p{L}*|w\\s+rogu|w\\s+naro[żz]nik\\p{L}*|pierwsz\\p{L}*|ostatni\\p{L}*";

/** W nagraniu podano wymiar albo miejsce urządzenia: "pod zlew 800", "zmywarka 600 przy ścianie". */
export const dictatedDevice = (spoken: string, stem: string) =>
  new RegExp(`(?:${stem})\\p{L}*(?:\\s+\\p{L}+)?\\s+(?:na\\s+|o\\s+)?\\d`, "iu").test(spoken) ||
  new RegExp(`(?:${stem})\\p{L}*(?:\\s+\\p{L}+)?\\s+(?:${PLACE_WORDS})`, "iu").test(spoken) ||
  new RegExp(`(?:${PLACE_WORDS})\\s+(?:\\p{L}+\\s+)?(?:${stem})`, "iu").test(spoken);

const dictated = dictatedDevice;

/** "Dwie zmywarki", "2 zlewy": kilka sztuk jest zamierzone. */
const several = (spoken: string, stem: string) =>
  new RegExp(`(?:dw[aie]\\p{L}*|trzy|[2-9])\\s+(?:\\p{L}+\\s+)?(?:${stem})`, "iu").test(spoken);

/**
 * Szerokość szafki zlewu ze zdania: "pod zlew 800", "zlew na 60", "800 pod zlew". Bez niej
 * zlew dostałby szerokość pierwszej szafki ciągu.
 */
export function spokenSinkWidth(spoken: string): number | null {
  const found =
    /(\d+)(?!\d|[.,]\d)\s+pod\s+zlew/iu.exec(spoken) ??
    /zlew\p{L}*\s+(?:na\s+|o\s+)?(?:szeroko\p{L}*\s+)?(\d+)(?!\d|[.,]\d)/iu.exec(spoken);
  return found ? cabinetMm(Number(found[1]), spoken) : null;
}

/** Rodzaj płyty z nagrania ("płyta gazowa", "indukcja") — potrzebny audytowi okna nad płytą. */
function withCooktopType(label: string, spoken: string): string {
  if (/gaz|indukc|elektr|ceram/iu.test(label)) return label;
  const type = spoken.match(
    /(?:p[łl]yt\p{L}*|kuchenk\p{L}*)\s+(gazow|indukcyjn|elektryczn|ceramiczn)|(indukcj)/iu,
  );
  if (!type) return label;
  const word = (type[1] ?? "indukcyjn").toLocaleLowerCase("pl");
  return `${label} ${word}a`;
}

interface Slot {
  index: number; // w patch.placements
  pos: number; // kolejność na ścianie (od lewej)
  width: number;
  tall: boolean;
  free: boolean; // zwykła szafka dolna albo urządzenie do ustawienia
}

export function withApplianceDefaults(
  patch: LayoutPatch,
  spoken: string,
  saved: {
    hasSink?: boolean;
    /** Ściany z meblami już w projekcie (ciąg z nagrania nie zaczyna się tam od 0). */
    wallsWithUnits?: Set<string>;
    /** Okna z podanym położeniem w zapisanym układzie. */
    windows?: Array<{ wallId: string; alongMm: number; widthMm: number }>;
  } = {},
): LayoutPatch {
  const labels = patch.placements.map((p) => p.label);
  const pairs = spokenAbovePairs(spoken);
  const pairedWithWindow = new Set<Kind>(
    pairs.flatMap(({ upper, lower }) =>
      upper.kind === "opening" && upper.opening === "window" && lower.kind === "unit"
        ? (Object.keys(SAMPLE) as Kind[]).filter((kind) => lower.label.test(SAMPLE[kind]))
        : [],
    ),
  );
  const fixedKinds = new Set(
    KINDS.filter(([, , stem]) => dictated(spoken, stem)).map(([kind]) => kind),
  );
  const severalKinds = new Set(
    KINDS.filter(([, , stem]) => several(spoken, stem)).map(([kind]) => kind),
  );
  const anySinkPlaced = labels.some((label) => kindOf(label) === "sink");

  const walls = [...new Set(patch.placements.map((p) => p.wallId))];
  const baseWalls = walls.filter(
    (wallId) =>
      patch.placements.filter(
        (p) =>
          p.wallId === wallId &&
          p.alongMm == null &&
          p.widthMm != null &&
          furnitureSpec(fullCabinetLabel(p.label)).type === "kitchen-base",
      ).length >= 2,
  );

  for (const wallId of walls) {
    const onWall = patch.placements
      .map((p, index) => ({ p, index }))
      .filter(({ p }) => p.wallId === wallId && p.alongMm == null);
    const slots: Slot[] = [];
    onWall.forEach(({ p, index }, pos) => {
      const type = furnitureSpec(fullCabinetLabel(p.label)).type;
      const tall = type === "kitchen-tall" || (p.heightMm ?? 0) >= TALL_MM;
      const kind = kindOf(p.label);
      const base = type === "kitchen-base" && p.widthMm != null && !tall;
      const free = base && (kind === null ? !FEATURE.test(p.label) : !fixedKinds.has(kind));
      slots.push({ index, pos, width: p.widthMm ?? 0, tall, free });
    });
    const freeSlots = slots.filter((s) => s.free);
    if (freeSlots.length < 2) continue;

    // Urządzenia do ustawienia: z listy modelu (bez podanego miejsca) i zlew wspomniany w zdaniu.
    const wanted: Array<{ kind: Kind; label: string; width: number }> = [];
    for (const slot of freeSlots) {
      const label = labels[slot.index]!;
      const kind = kindOf(label);
      if (!kind) continue;
      if (!severalKinds.has(kind) && wanted.some((w) => w.kind === kind)) continue;
      wanted.push({ kind, label, width: slot.width });
    }
    if (
      !wanted.some((w) => w.kind === "sink") &&
      !anySinkPlaced &&
      !saved.hasSink &&
      /zlew/iu.test(spoken) &&
      !fixedKinds.has("sink") &&
      baseWalls.length === 1 &&
      baseWalls[0] === wallId
    ) {
      wanted.push({
        kind: "sink",
        label: "Szafka dolna pod zlew",
        width: spokenSinkWidth(spoken) ?? freeSlots[0]!.width,
      });
    }
    if (!wanted.length) continue;

    // Położenie szafek: po kolei od 0, gdy na ścianie nie ma innych mebli.
    const packed =
      !saved.wallsWithUnits?.has(wallId) &&
      !patch.placements.some((p) => p.wallId === wallId && p.alongMm != null);
    const centers = new Map<number, number>();
    if (packed) {
      let along = 0;
      for (const { p, index } of onWall) {
        centers.set(index, along + (p.widthMm ?? 0) / 2);
        along += p.widthMm ?? 0;
      }
    }
    const window = [
      ...patch.openings
        .filter(
          (o) => o.kind === "window" && o["wallId"] === wallId && typeof o["alongMm"] === "number",
        )
        .map((o) => ({
          alongMm: o["alongMm"] as number,
          widthMm: typeof o["widthMm"] === "number" ? o["widthMm"] : 0,
        })),
      ...(saved.windows ?? []).filter((w) => w.wallId === wallId),
    ][0];
    const underWindow = (slot: Slot) => {
      if (!window || !packed) return false;
      const from = centers.get(slot.index)! - slot.width / 2;
      return from < window.alongMm + window.widthMm && from + slot.width > window.alongMm;
    };
    const windowDistance = (slot: Slot) =>
      window && packed
        ? Math.abs(centers.get(slot.index)! - (window.alongMm + window.widthMm / 2))
        : null;

    // Ustawianie od nowa: wolne szafki tracą nazwy urządzeń, potem urządzenia po kolei.
    const assigned = new Map<number, Kind>();
    const result = new Map<number, string>();
    const done = new Set<number>(); // ustawione pozycje z `wanted`
    const neighbours = (slot: Slot) => slots.filter((s) => Math.abs(s.pos - slot.pos) === 1);
    const middle = freeSlots[Math.floor((freeSlots.length - 1) / 2)]!;
    const pick = (kind: Kind, score: (slot: Slot) => number) => {
      const at = wanted.findIndex((w, i) => w.kind === kind && !done.has(i));
      if (at < 0) return null;
      const item = wanted[at]!;
      const options = freeSlots.filter((s) => !assigned.has(s.index) && s.width === item.width);
      if (!options.length) return null;
      const best = options.reduce((a, b) => (score(b) < score(a) ? b : a));
      assigned.set(best.index, kind);
      result.set(best.index, item.label);
      done.add(at);
      return best;
    };
    const slotOf = (kind: Kind) =>
      freeSlots.find((s) => assigned.get(s.index) === kind) ??
      slots.find((s) => !s.free && kindOf(labels[s.index]!) === kind) ??
      null;
    const near = (a: Slot | null, b: Slot) => (a ? Math.abs(a.pos - b.pos) : 0);

    const windowKind: Kind | null = pairedWithWindow.has("cooktop")
      ? "cooktop"
      : pairedWithWindow.has("dishwasher")
        ? "dishwasher"
        : "sink";
    // 1. To, co ma stać pod oknem (zwykle zlew): pod znanym oknem, inaczej w środku.
    const windowFirst = (slot: Slot) =>
      windowDistance(slot) ?? Math.abs(slot.pos - middle.pos) * 1000;
    if (windowKind !== "sink") pick(windowKind, windowFirst);
    const cooktopEarly = slotOf("cooktop");
    pick("sink", (slot) =>
      windowKind === "sink"
        ? windowFirst(slot)
        : (cooktopEarly && near(cooktopEarly, slot) <= 1 ? 100000 : 0) +
          Math.abs(slot.pos - middle.pos) * 1000,
    );
    const sink = slotOf("sink");
    // 2. Zmywarka tuż obok zlewu (najpierw z prawej).
    pick("dishwasher", (slot) =>
      sink ? Math.abs(near(sink, slot) - 1) * 10 + (slot.pos < sink.pos ? 1 : 0) : 0,
    );
    // 3. Płyta: nie obok zlewu, nie przy słupku, nie pod oknem; blisko zlewu (trójkąt roboczy).
    pick("cooktop", (slot) => {
      const sinkNear = sink ? near(sink, slot) : 99;
      return (
        (sinkNear <= 1 ? 100 : 0) +
        (neighbours(slot).some((s) => s.tall) ? 50 : 0) +
        (underWindow(slot) ? 200 : 0) +
        (sink ? sinkNear : 0)
      );
    });
    const cooktop = slotOf("cooktop");
    // 4. Piekarnik pod płytą: ta sama szafka, a jego miejsce staje się zwykłą szafką.
    const oven = wanted.findIndex((w) => w.kind === "oven");
    if (oven >= 0 && cooktop && assigned.get(cooktop.index) === "cooktop") {
      const label = result.get(cooktop.index)!;
      result.set(cooktop.index, /piekarn/iu.test(label) ? label : `${label} z piekarnikiem`);
      done.add(oven);
    } else {
      pick("oven", (slot) => (sink ? -near(sink, slot) : 0));
    }
    // 5. Lodówka podblatowa: na końcu ciągu, z dala od płyty.
    pick("fridge", (slot) => {
      const end = Math.min(slot.pos, slots.length - 1 - slot.pos);
      return end * 10 + (cooktop && near(cooktop, slot) <= 1 ? 100 : 0);
    });

    const unplaced = wanted.some((_, i) => !done.has(i));
    if (unplaced) continue; // nie da się ustawić bez zmiany wymiarów — zostawiamy jak u modelu
    for (const slot of freeSlots) {
      const label = result.get(slot.index);
      const kind = assigned.get(slot.index);
      labels[slot.index] =
        label === undefined
          ? kindOf(labels[slot.index]!)
            ? "Szafka dolna"
            : labels[slot.index]!
          : kind === "sink" && /^zlew$/iu.test(label.trim())
            ? "Szafka dolna pod zlew"
            : kind === "cooktop"
              ? withCooktopType(label, spoken)
              : label;
    }
  }

  // Rodzaj płyty także dla płyty postawionej przez model w podanym miejscu.
  const final = labels.map((label) =>
    kindOf(label) === "cooktop" ? withCooktopType(label, spoken) : label,
  );
  if (final.every((label, i) => label === patch.placements[i]!.label)) return patch;
  return {
    ...patch,
    placements: patch.placements.map((p, i) => ({ ...p, label: final[i]! })),
  };
}
