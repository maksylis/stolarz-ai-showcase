/**
 * Ustawienie, które przyjęła aplikacja (albo model, a aplikacja je przepuściła), choć nie padło
 * w zdaniu — "cichy błąd": rysunek wygląda pewnie, a miejsce jest zgadnięte. Każda taka decyzja
 * trafia na listę "Do zmierzenia" (identyfikator zaczyna się od "auto-"). Liczone z gotowego
 * pomiaru i tekstu nagrań, więc po ręcznej poprawce położenia linia znika sama.
 */
import { deviceKind, dictatedDevice, spokenSinkWidth, type DeviceKind } from "./appliance-defaults";
import type { RoomLayout } from "./layout";
import type { LayoutPlacement, PlacedUnit } from "./layout-placement";
import type { MeasurementItem } from "./measurements";
import { withDigits } from "./number-words";
import { inCentimetres, NOT_LENGTH } from "./spoken-units";
import { spokenAbovePairs } from "./spoken-alignment";

export const APP_LINE_PREFIX = "auto-";

export interface AppDecision {
  id: string;
  text: string;
  where: string;
}

/** Wolne miejsce na ścianie, od którego ustawienie "od lewej" to zgadywanie, a nie jedyne wyjście. */
const FREE_MM = 100;

const DEVICE: Record<DeviceKind, { stem: string; sample: string }> = {
  sink: { stem: "zlew", sample: "zlew" },
  dishwasher: { stem: "zmywar", sample: "zmywarka" },
  cooktop: { stem: "p[łl]yt|indukc|kuchenk", sample: "płyta" },
  oven: { stem: "piekarn", sample: "piekarnik" },
  fridge: { stem: "lod[óo]w", sample: "lodówka" },
};

/**
 * "Od lewej", "w rogu", "od narożnika": zdanie mówi, skąd zaczyna się ustawienie ściany. "1000 od
 * lewej" i "od lewej 900" to położenie konkretnej rzeczy, nie początek ustawienia.
 */
const FROM_START =
  /(?<!\d\s)(?<!\p{L})(?:od\s+lew\p{L}*(?!\p{L}|\s*\d)|(?:w|przy|od)\s+(?:lewym\s+|lewego\s+)?(?:rogu|naro[żz]nik)\p{L}*)/iu;
/** Zdanie o instalacji albo otworze ("Gniazdko … przy rogu") nie mówi, gdzie stoją meble. */
const ABOUT_FITTING =
  /^\s*(?:na\s+(?:[śs]cian\p{L}*\s+)?[A-D]\s+)?(?:gniazdk|w[łl][ąa]cznik|odp[łl]yw|woda|grzejnik|okn|drzwi|pion|kratk|punkt|rura|zaw[óo]r)/iu;
const UPPERS_OVER_BASE =
  /(?:wisz\p{L}*|g[óo]rn\p{L}*)[^.;]{0,30}nad\s+(?:dolnymi|nimi|tymi)|nad\s+(?:dolnymi|nimi)[^.;]{0,30}(?:wisz|g[óo]rn)/iu;
const UPPER_WIDTH_SAID =
  /(?:wisz\p{L}*|g[óo]rn\p{L}*)\s+(?:szafk\p{L}*\s+)?(?:po\s+|o\s+)?\d{2,4}(?!\d)/iu;
const OVEN_UNDER_HOB = /piekarn\p{L}*\s+pod\s+p[łl]yt|pod\s+p[łl]yt\p{L}*[^.;]{0,20}piekarn/iu;

/** Zdania mówiące o danej ścianie ("na A …", "ściana A …"). */
const aboutWall = (transcript: string, wallId: string) =>
  transcript
    .split(/[.;!?](?:\s|$)/u)
    .filter((sentence) =>
      new RegExp(`(?:[śs]cian\\p{L}*|(?<!\\p{L})na)\\s+${wallId}(?![\\p{L}\\d])`, "iu").test(
        sentence,
      ),
    )
    .filter((sentence) => !ABOUT_FITTING.test(sentence))
    .join(". ");

/** Czy zdanie samo mówi, gdzie stoi urządzenie (wymiar, miejsce, "pod oknem", "obok zmywarki"). */
function placeSaid(transcript: string, kind: DeviceKind): boolean {
  const { stem, sample } = DEVICE[kind];
  if (dictatedDevice(transcript, stem)) return true;
  if (kind === "sink" && spokenSinkWidth(transcript) !== null) return true;
  if (
    new RegExp(
      `(?:obok|potem|dalej|nast[ęe]pnie|mi[ęe]dzy|za)\\s+(?:\\p{L}+\\s+)?(?:${stem})|(?:${stem})\\p{L}*\\s+(?:obok|mi[ęe]dzy|za\\s)`,
      "iu",
    ).test(transcript)
  )
    return true;
  return spokenAbovePairs(transcript).some(({ upper, lower }) =>
    [upper, lower].some((side) => side.kind === "unit" && side.label.test(sample)),
  );
}

const unitsText = (units: PlacedUnit[]) => {
  const labels = [...new Set(units.map((unit) => unit.unit.label))];
  return labels.length > 3 ? `${labels.slice(0, 3).join(", ")}…` : labels.join(", ");
};

/**
 * Liczby bez jednostki, którym jednostkę nadano z wielkości: w zdaniu "400", "80" czy "2,6", a w
 * wyniku 4000, 800, 2600 (tej samej liczby wprost w wyniku nie ma).
 */
function guessedUnits(
  transcript: string,
  measurements: MeasurementItem[],
  layout: RoomLayout,
  placement: LayoutPlacement,
): Record<"cm" | "m", string[]> {
  const values = new Set<number>();
  const collect = (node: unknown) => {
    if (typeof node === "number") values.add(node);
    else if (node && typeof node === "object") Object.values(node).forEach(collect);
  };
  collect([
    layout,
    measurements.map((item) => [item.dimensions, item.placement, item.mountHeightMm]),
    placement.placed.map((unit) => [unit.alongMm, unit.widthMm]),
  ]);
  const text = withDigits(transcript);
  const centimetres = inCentimetres(text);
  const result: Record<"cm" | "m", Set<string>> = { cm: new Set(), m: new Set() };
  for (const match of text.matchAll(/(?<![\p{L}\d.,])(\d+(?:,\d+)?)(?!\d|[.,]\d)/gu)) {
    const said = match[1]!;
    const after = text.slice(match.index + said.length);
    const value = Number(said.replace(",", "."));
    // "Głęboka 50 m": pięćdziesięciu metrów nie ma — aplikacja przyjęła centymetry.
    if (value > 20 && /^\s*(?:m(?![\p{L}²³])|metr)/iu.test(after)) {
      if (values.has(value * 10)) result.cm.add(said);
      continue;
    }
    if (NOT_LENGTH.test(after) || /^\s*(?:mm|cm|m(?!\p{L})|milimetr|centymetr|metr)/iu.test(after))
      continue;
    // "400 nad nimi", "300 od blatu": odstęp od mebla, nie długość w innej jednostce (test 11:
    // 400 = 4000 / 10 przy ścianie 4000 dawało fałszywe "Jednostka przyjęta: cm").
    if (/^\s*(?:nad|pod)(?!\p{L})|^\s*od\s+(?:blat|g[óo]r|spod|podłog|pod[łl]og)/iu.test(after))
      continue;
    if (said.includes(",")) {
      if (values.has(Math.round(value * 1000))) result.m.add(said);
    } else if (value >= 20 && value < 1000 && (centimetres || !values.has(value))) {
      if (values.has(value * 10)) result.cm.add(said);
    }
  }
  return { cm: [...result.cm], m: [...result.m] };
}

export function appDecisions(
  measurements: MeasurementItem[],
  layout: RoomLayout,
  placement: LayoutPlacement,
  transcript: string,
): AppDecision[] {
  const result: AppDecision[] = [];
  const add = (id: string, text: string, where: string) =>
    result.push({ id: APP_LINE_PREFIX + id, text, where });
  const byId = new Map(measurements.map((item) => [item.id, item]));
  const placed = placement.placed.filter((unit) => !unit.armOf);
  const unsaid = (unit: PlacedUnit) => byId.get(unit.unit.id)?.placement?.alongMm === null;

  // Położenie z nagrania odrzucone, bo zachodziło na inny mebel: aplikacja przestawiła po swojemu.
  for (const item of measurements) {
    const spot = item.placement;
    if (spot?.alongMm === null && spot.droppedAlongMm !== undefined)
      add(
        `dropped-${item.id}`,
        `Podane ${spot.droppedAlongMm} mm od lewej pominięte (zachodziło na inny mebel) — sprawdź miejsce`,
        item.label,
      );
  }

  for (const item of measurements) {
    const from = item.placement?.sideAssumedFrom;
    if (from) add(`side-${item.id}`, `Stronę od ${from} przyjęła aplikacja — sprawdź`, item.label);
  }

  for (const [unit, said] of Object.entries(
    guessedUnits(transcript, measurements, layout, placement),
  ))
    if (said.length)
      add(`unit-${unit}`, `Jednostka przyjęta: ${unit} — sprawdź`, `Liczby ${said.join("; ")}`);

  // Pomiar wpisany ręcznie nie ma zdania, z którym można porównać ustawienie.
  const spoken = withDigits(transcript.trim());
  if (!spoken) return result;
  for (const unit of placed) {
    const label = unit.unit.label;
    const kind = deviceKind(label);
    // Słupek (lodówka, piekarnik w zabudowie) to osobna wysoka szafka, nie miejsce w ciągu.
    if (!kind || !unsaid(unit) || unit.unit.type === "kitchen-tall") continue;
    // "Na A od lewej …" wylicza szafki po kolei: kolejność padła.
    if (FROM_START.test(aboutWall(spoken, unit.wallId))) continue;
    // Urządzenie, którego nikt nie dyktował, dodano ręcznie.
    if (!new RegExp(DEVICE[kind].stem, "iu").test(spoken)) continue;
    if (!placeSaid(spoken, kind))
      add(`device-${unit.unit.id}`, "Miejsce w ciągu ustaliła aplikacja — sprawdź", label);
    if (kind === "cooktop" && /piekarn/iu.test(label) && !OVEN_UNDER_HOB.test(spoken))
      add(`oven-${unit.unit.id}`, "Piekarnik w szafce płyty ustaliła aplikacja — sprawdź", label);
  }

  for (const wall of layout.walls) {
    const onWall = placed.filter((unit) => unit.wallId === wall.id);
    const floor = onWall.filter((unit) => unit.level === "floor");
    const run = floor.length ? floor : onWall;
    if (run.length && run.every(unsaid)) {
      const end = Math.max(...run.map((unit) => unit.alongMm + unit.widthMm));
      const free = Math.round(wall.lengthMm - end);
      if (
        free >= FREE_MM &&
        !run.some((unit) => unit.corner) &&
        !FROM_START.test(aboutWall(spoken, wall.id))
      )
        add(
          `start-${wall.id}`,
          `Brak odległości od narożnika — aplikacja ustawiła od lewej (wolne ${free} mm)`,
          `Ściana ${wall.id}: ${unitsText(run)}`,
        );
    }

    const uppers = onWall.filter(
      (unit) => unit.level === "upper" && byId.get(unit.unit.id)?.mountHeightMm === undefined,
    );
    for (const bottom of new Set(uppers.map((unit) => unit.bottomMm)))
      add(
        `mount-${wall.id}-${bottom}`,
        `Wysokość zawieszenia przyjęta (spód ${bottom}) — sprawdź`,
        `Ściana ${wall.id}: ${unitsText(uppers.filter((unit) => unit.bottomMm === bottom))}`,
      );

    if (placement.blendas.some((blenda) => blenda.wallId === wall.id && blenda.auto))
      add(`blenda-${wall.id}`, "Blendę narożną dodała aplikacja — sprawdź", `Ściana ${wall.id}`);

    if (
      UPPERS_OVER_BASE.test(spoken) &&
      !UPPER_WIDTH_SAID.test(spoken) &&
      onWall.some((unit) => unit.level === "upper") &&
      floor.length
    )
      add(
        `width-${wall.id}`,
        "Szerokości wiszących wzięte z szafek dolnych — sprawdź",
        `Ściana ${wall.id}`,
      );
  }

  // Szafka pod umywalkę dosunięta do osi odpływu, choć jej położenie nie padło.
  for (const unit of placed) {
    const spot = byId.get(unit.unit.id)?.placement;
    if (!/umywalk/iu.test(unit.unit.label) || spot?.alongMm == null) continue;
    const onAxis = layout.installations.some(
      (item) =>
        item.kind === "waste" &&
        item.wallId === unit.wallId &&
        Math.abs(unit.alongMm + unit.widthMm / 2 - item.alongMm) <= 1,
    );
    if (
      onAxis &&
      !/umywalk\p{L}*(?:\s+\d+)?\s*,?\s*(?:od\s+(?:lew|praw)|na\s+[śs]rodku)/iu.test(spoken)
    )
      add(
        `vanity-${unit.unit.id}`,
        "Ustawiona w osi odpływu przez aplikację — sprawdź",
        unit.unit.label,
      );
  }

  return result;
}
