import { applyRun, detectRuns, withoutRunDuplicates } from "./cabinet-run";
import { ownedBy, ownedNumbers } from "./spoken-owner";
import { sameLabel, spokenRemovedItems, wordStem } from "./spoken-removal";
import {
  withoutUnspokenMoves,
  withSpokenBeside,
  withSpokenSlidingExisting,
} from "./spoken-existing";
import { withSpokenHood } from "./spoken-hood";
import { withItemHeightNotRoom } from "./spoken-item-height";
import { withSpokenDrawerHeights } from "./spoken-drawer-heights";
import { withSpokenSectionDrawers } from "./spoken-section-drawers";
import { withoutUppersOverWindow, withUppersBesideWindowKept } from "./spoken-window-uppers";
import { withSpokenReorder } from "./spoken-reorder";
import { withSpokenAdditions } from "./spoken-additions";
import { withUppersFollowingLowers, withUppersOverLowers } from "./spoken-uppers";
import { CM_BELOW_MM } from "./centimetres";
import { convertModelValues, toMillimetres } from "./spoken-units";
import { withSpokenDistances } from "./spoken-distance";
import { SPOKEN_SHELF_LAYOUT } from "./spoken-guard";
import { canHaveSlidingDoors, furnitureSpec } from "./furniture-type";
import { getRoomLayout, type RoomLayout } from "./layout";
import {
  applyLayoutPatch,
  cabinetWordOrder,
  fullCabinetLabel,
  BENCH_HEIGHT_MM,
  HANGING_SHELF,
  HANGING_SHELF_MM,
  singularCabinet,
  isEmptyPatch,
  isSpoken,
  saidAsPosition,
  spokenModuleCount,
  spokenNumbers,
  spokenRoomHeight,
  spokenWallLengths,
  withSpokenSlope,
  withMirrorDefaults,
  withSpokenWalls,
  type LayoutPatch,
} from "./layout-voice";
import {
  analyzeRedFlags,
  withUpdatedLayout,
  withUpdatedMeasurements,
  type MeasurementItem,
  type MeasurementProject,
} from "./measurements";
import { cabinetMm } from "./centimetres";
import { reconcileInstallations, withSpokenOpeningPlaces } from "./installation-speech";
import { withSpokenPlinths } from "./plinth-voice";
import { withSpokenAlignment } from "./spoken-alignment";
import { placeFurniture } from "./layout-placement";
import { spokenSinkWidth, withApplianceDefaults } from "./appliance-defaults";
import { NAMED_FURNITURE, ROOM_ELEMENT } from "./room-element";
import { withSpokenInterior } from "./wardrobe-voice";

export { ROOM_ELEMENT };

const UNDER_SLOPE = /pod\s+skos/iu;

/**
 * Szafa "pod skosem" ma stać pod skosem. "Szafa pod skosem 1,50 m od lewej" przy skosie na
 * pierwszych 1500 mm: model bierze 1500 za położenie i stawia ją za skosem, na pełnej wysokości.
 * Gdy taka szafa w ogóle nie sięga pod skos, przesuwamy ją do niskiego końca ściany.
 */
export function withSlopedUnderSlope(
  patch: LayoutPatch,
  saved: RoomLayout | null,
  slopedWidthMm: number | null,
): LayoutPatch {
  const slope = patch.ceilingSlope ?? saved?.ceilingSlope ?? null;
  if (!slope?.wallId || !slope.widthMm || !slope.side) return patch;
  const wallMm =
    patch.walls.find((wall) => wall.id === slope.wallId)?.lengthMm ??
    saved?.walls.find((wall) => wall.id === slope.wallId)?.lengthMm ??
    null;
  if (!wallMm) return patch;
  const slopeMm = slope.widthMm;
  return {
    ...patch,
    placements: patch.placements.map((p) => {
      if (p.wallId !== slope.wallId || p.alongMm === null || !UNDER_SLOPE.test(p.label)) return p;
      // Bez szerokości (ani w liście mebli) szafa pod skosem wypełnia skos.
      const width = p.widthMm ?? slopedWidthMm ?? slopeMm;
      const sized = p.widthMm || slopedWidthMm ? {} : { widthMm: width };
      if (slope.side === "left" && p.alongMm >= slopeMm) return { ...p, ...sized, alongMm: 0 };
      if (slope.side === "right" && p.alongMm + width <= wallMm - slopeMm)
        return { ...p, ...sized, alongMm: Math.max(0, wallMm - width) };
      return p;
    }),
  };
}

/** Słupki "do sufitu" w zdaniu: dla każdej wzmianki o słupku (po kolei), czy sięga sufitu. */
function columnsToCeiling(spoken: string): {
  flags: boolean[];
  plural: boolean;
  clauses: string[];
} {
  const marks = [...spoken.matchAll(/s[łl]up(?:ek|ki|ka|ków)(?!\p{L})/giu)];
  const clauses = marks.map((mark, i) => {
    const end = marks[i + 1]?.index ?? spoken.length;
    const clause = spoken.slice(mark.index, end).split(/[.;]/u)[0]!;
    return clause.split(/,\s*(?!\d)/u)[0]!;
  });
  const flags = clauses.map((clause) => /do\s+sufitu/iu.test(clause));
  const plural = marks.some((mark, i) => flags[i] && /ki$|ków$/iu.test(mark[0]));
  return { flags, plural, clauses };
}

/** Standardowa wysokość słupka: 2100 mm, ale pod sufitem (sufit − 450). */
export const columnHeight = (roomMm: number | null | undefined) =>
  Math.min(2100, (roomMm ?? 2600) - 450);

const COLUMN = /s[łl]up(?:ek|ki|ka)|wysok\p{L}*\s+zabudow/iu;

/**
 * Słupek (wysoka zabudowa) z nowych pozycji, którego wysokości nikt nie podał, ma standardowe
 * 2100 mm — nie wysokość szafki dolnej ani liczbę z innego zdania.
 */
export function withColumnHeights(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
  roomMm: number | null | undefined,
): MeasurementItem[] {
  if (!spoken) return items;
  const numbers = spokenNumbers(spoken);
  // "Słupek 600 do sufitu", "dwa słupki do sufitu": wysokość pomieszczenia zamiast 2100.
  const ceiling = roomMm
    ? columnsToCeiling(spoken)
    : { flags: [] as boolean[], plural: false, clauses: [] as string[] };
  const columns = items.filter(
    (item) => !known.has(item.id) && item.dimensions && COLUMN.test(item.label),
  );
  const toCeiling = (item: MeasurementItem) =>
    ceiling.plural ||
    (ceiling.flags.length === columns.length
      ? ceiling.flags[columns.indexOf(item)] === true
      : ceiling.flags.length > 0 && ceiling.flags.every(Boolean));
  return items.map((item) => {
    if (known.has(item.id) || !item.dimensions || !COLUMN.test(item.label)) return item;
    const { heightMm } = item.dimensions;
    const standard = roomMm && toCeiling(item) ? roomMm : columnHeight(roomMm);
    // "Słupek z piekarnikiem 600" obok "słupka na lodówkę do sufitu": model daje obu wysokość
    // pokoju, choć przy tym słupku jej nie powiedziano — standard zamiast liczby z innego zdania.
    const own =
      ceiling.flags.length === columns.length ? ceiling.clauses[columns.indexOf(item)] : undefined;
    const borrowed =
      own !== undefined &&
      !toCeiling(item) &&
      heightMm === roomMm &&
      !spokenNumbers(own).some((n) => cabinetMm(n, spoken) === heightMm);
    if (!borrowed && (isSpoken(heightMm, numbers) || heightMm >= standard)) return item;
    return {
      ...item,
      valueMm: standard,
      dimensions: { ...item.dimensions, heightMm: standard },
      assumedSize: true,
      // Szerokość padła przy tym słupku: przyjęta zostaje tylko wysokość.
      // (Model potrafi oznaczyć zmyśloną wysokość jako potwierdzoną — to oznaczenie odpada.)
      ...(borrowed
        ? isSpoken(item.dimensions.widthMm, numbers)
          ? { confirmedSize: ["widthMm" as const] }
          : { confirmedSize: [] }
        : {}),
    };
  });
}

/** "Szafka narożna ślepa 1050 z blendą 50": szerokość blendy dystansowej przy szafce ślepej. */
const SPOKEN_BLIND =
  /naro[żz]n\p{L}*[\s,]+(?:szafk\p{L}*\s+)?[śs]lep|[śs]lep\p{L}*[\s,]+(?:szafk\p{L}*\s+)?naro[żz]n/iu;

/**
 * "Narożna, ślepa 1050": model od układu bywa gubi słowo "ślepa" i zostawia samą "Narożną".
 * Gdy padło w nagraniu, a nowa szafka narożna jest jedna (i nie jest narożnikiem L o równych
 * ramionach), to ona jest ślepa — inaczej narożnik dostałby blendę i fronty jak zwykła szafka.
 */
export function withSpokenBlind(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!SPOKEN_BLIND.test(spoken) || items.some((item) => /[śs]lep/iu.test(item.label)))
    return items;
  const corners = items.filter(
    (item) =>
      !known.has(item.id) &&
      item.dimensions &&
      /naro[żz]n/iu.test(item.label) &&
      item.dimensions.depthMm < item.dimensions.widthMm * 0.8,
  );
  // Kilka narożnych ("narożna 900" na A, "narożna ślepa 1100" na B): ślepa ta, której szerokość
  // padła przy słowie "ślepa" — i tylko gdy żadna inna narożna nie ma tej szerokości.
  const blindWidths = [
    ...spoken.matchAll(
      /(?:[śs]lep\p{L}*[\s,]+(?:szafk\p{L}*\s+)?naro[żz]n\p{L}*|naro[żz]n\p{L}*[\s,]+(?:szafk\p{L}*\s+)?[śs]lep\p{L}*)\s+(\d{2,4})(?!\d)/giu,
    ),
  ].map((m) => cabinetMm(Number(m[1]), spoken));
  const blind =
    corners.length === 1
      ? corners
      : corners.filter(
          (item) =>
            blindWidths.includes(item.dimensions!.widthMm) &&
            corners.filter((other) => other.dimensions!.widthMm === item.dimensions!.widthMm)
              .length === 1,
        );
  return items.map((item) =>
    blind.includes(item) ? { ...item, label: `${item.label} ślepa` } : item,
  );
}

const SPOKEN_SLIDING =
  /(?:drzw\p{L}*|front\p{L}*|skrzyd\p{L}*)\s+przesuw\p{L}*|przesuwa?n\p{L}*\s+(?:drzw\p{L}*|front\p{L}*)/iu;

/**
 * "Drzwi przesuwne" z nagrania: model nie ma na to pola, więc nowa szafa (szafa, zabudowa
 * wnękowa, szafa pod skosem) bez otwartej zabudowy dostaje drzwi przesuwne — gdy jest jedna.
 */
export function withSpokenSliding(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!SPOKEN_SLIDING.test(spoken)) return items;
  const wardrobes = items.filter(
    (item) =>
      !known.has(item.id) && item.dimensions && !item.open && canHaveSlidingDoors(item.label),
  );
  if (!wardrobes.length) return items;
  if (wardrobes.length === 1)
    return items.map((item) => (item === wardrobes[0] ? { ...item, slidingDoors: true } : item));
  // Kilka szaf: "obie szafy z drzwiami przesuwnymi" — każda; inaczej każda szafa według swojego
  // odcinka zdania, a "druga taka sama szafa" ma drzwi jak poprzednia.
  const sliding = new Set<MeasurementItem>();
  if (/(?<!\p{L})(?:obie|obydwie|wszystkie|każda)\s+szaf/iu.test(spoken))
    wardrobes.forEach((item) => sliding.add(item));
  else {
    const marks = [...spoken.matchAll(/(?<!\p{L})szaf\p{L}*/giu)];
    if (marks.length !== wardrobes.length) return items;
    const flags: boolean[] = [];
    marks.forEach((mark, i) => {
      const own = SPOKEN_SLIDING.test(spoken.slice(mark.index, marks[i + 1]?.index));
      const previous = marks[i - 1];
      const before = previous ? spoken.slice(previous.index! + previous[0].length, mark.index) : "";
      const same = /tak\p{L}*\s+sam\p{L}*\s*$/iu.test(before);
      flags.push(own || (same && flags[i - 1] === true));
    });
    wardrobes.forEach((item, i) => flags[i] && sliding.add(item));
  }
  return items.map((item) => (sliding.has(item) ? { ...item, slidingDoors: true } : item));
}

/**
 * "Szafa …, 3 moduły po 1000", gdy model od mebli nie dał szafy, a utworzyło ją ustawienie z
 * układu: jedyna nowa szafa bez sekcji dostaje tyle równych sekcji, ile modułów padło.
 */
export function withSpokenModules(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const count = spokenModuleCount(spoken);
  if (count < 2) return items;
  const wardrobes = items.filter(
    (item) => !known.has(item.id) && item.dimensions && canHaveSlidingDoors(item.label),
  );
  const [only] = wardrobes;
  if (wardrobes.length !== 1 || (only!.interior?.columns.length ?? 0) > 0) return items;
  const interior = only!.interior ?? { plinthMm: null, columns: [] };
  const columns = Array.from({ length: count }, () => ({
    widthMm: null,
    shelves: 0,
    rods: 0,
    drawers: 0,
  }));
  return items.map((item) =>
    item === only ? { ...item, interior: { ...interior, columns } } : item,
  );
}

/**
 * "Szafa do sufitu" przy podanej wysokości pomieszczenia: wysokość nowego mebla równa wysokości
 * pomieszczenia jest podana, nie przyjęta — nie trafia na listę "do zmierzenia".
 */
export function withCeilingHeight(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
  roomMm: number | null | undefined,
): MeasurementItem[] {
  if (!roomMm || !/do\s+sufitu/iu.test(spoken)) return items;
  // "Szafa 1800 do sufitu …, na B wieszak": do sufitu jest szafa, nie wieszak. Mebel nazwany
  // w zdaniu musi stać w tym samym zdaniu przed "do sufitu" (nazwa spoza zdania — jak dotąd).
  const lower = spoken.toLocaleLowerCase("pl");
  const ceilingClauses = [...lower.matchAll(/do\s+sufitu/gu)].map((m) =>
    lower.slice(0, m.index).split(/[.;]/).pop()!,
  );
  const saidAtCeiling = (label: string) => {
    const stem = label
      .toLocaleLowerCase("pl")
      .match(/\p{L}{3,}/u)?.[0]
      ?.slice(0, 4);
    if (!stem || !lower.includes(stem)) return true;
    return ceilingClauses.some((clause) => clause.includes(stem));
  };
  return items.map((item) => {
    if (
      known.has(item.id) ||
      !item.assumedSize ||
      item.dimensions?.heightMm !== roomMm ||
      !saidAtCeiling(item.label)
    )
      return item;
    // Szerokość już potwierdzona: nic nie jest przyjęte. Inaczej przyjęta zostaje tylko szerokość.
    if (item.confirmedSize?.includes("widthMm")) {
      const { assumedSize: _assumed, confirmedSize: _confirmed, ...rest } = item;
      return rest;
    }
    return { ...item, confirmedSize: ["heightMm" as const] };
  });
}

/**
 * "Zabudowa RTV: na środku szafka pod telewizor, po bokach słupki, nad szafką półka": nagłówek
 * zdania to nazwa całej zabudowy, a model wpisuje go jeszcze jako osobny mebel na całą ścianę.
 * Taki wpis (nowy, nazwa to nagłówek przed dwukropkiem) przy co najmniej dwóch meblach z listy
 * wypada — jego części to te meble.
 */
export function withoutHeadingContainer(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const fresh = items.filter((item) => !known.has(item.id) && item.dimensions);
  return items.filter((item) => {
    if (known.has(item.id) || !item.dimensions || !/^zabudow/iu.test(item.label)) return true;
    const words = item.label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? [];
    const name = words.map((word) => `${word.slice(0, 5)}\\p{L}*`).join("\\s+");
    const heading = new RegExp(`${name}\\s*:`, "iu").test(spoken);
    return !(heading && fresh.filter((other) => other !== item).length >= 2);
  });
}

/**
 * "Wieszak otwarty 1200 z ławką na wysokości 450": model zostawia sam dodatek ("Ławka", 450 jako
 * wysokość, bez szerokości), a mebel z nazwą i szerokością ginie. Gdy żaden nowy mebel nie nosi
 * nazwy sprzed liczby, a jeden nosi nazwę dodatku spod "z", to on jest tym meblem: pełna nazwa
 * ("Wieszak otwarty z ławką"), szerokość ze zdania, wysokość przyjęta (do potwierdzenia),
 * a dodatek "na wysokości H" to półka w środku na H.
 */
export function withSpokenWhole(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
  roomMm: number | null | undefined,
): MeasurementItem[] {
  const pattern =
    /(?<!\p{L})(\p{L}{4,}(?:\s+\p{L}{4,})?)\s+(\d{3,4})(?:\s*mm)?\s+z\s+(\p{L}{3,})(?:\s+na\s+wysoko[śs]ci\s+(\d{2,4}))?/giu;
  const stem = (text: string, n: number) => text.toLocaleLowerCase("pl").slice(0, n);
  for (const match of spoken.matchAll(pattern)) {
    const head = match[1]!;
    const part = match[3]!;
    const fresh = items.filter((item) => !known.has(item.id) && item.dimensions);
    const mountMm = match[4] ? cabinetMm(Number(match[4]), spoken) : null;
    const heads = fresh.filter((item) => stem(item.label, 5) === stem(head, 5));
    const parts = fresh.filter((item) => stem(item.label, 4) === stem(part, 4));
    // Mebel jest, ale z położeniem dodatku jako swoją wysokością ("Wieszak", 450) — też do poprawy.
    const found =
      heads.length === 0
        ? parts.length === 1
          ? parts[0]!
          : null
        : heads.length === 1 && mountMm !== null && heads[0]!.dimensions!.heightMm === mountMm
          ? heads[0]!
          : null;
    // Mebel już poprawiony (poprzedni przebieg), a z ustawienia na ścianie doszedł dodatek jako
    // osobny mebel: mebel bierze jego miejsce, dodatek znika.
    const lone = heads[0];
    const extra = parts[0];
    if (
      !found &&
      heads.length === 1 &&
      parts.length === 1 &&
      lone !== extra &&
      !lone!.placement &&
      extra!.placement
    ) {
      items = items
        .filter((item) => item !== extra)
        .map((item) => (item === lone ? { ...item, placement: extra!.placement! } : item));
      continue;
    }
    if (!found) continue;
    const label = `${head.replace(/^\p{Ll}/u, (c) => c.toLocaleUpperCase("pl"))} z ${part}`;
    // Z "szafka 600 z szufladami" robi się mebel tylko z nazwy, którą aplikacja zna.
    if (furnitureSpec(label).type !== "hallway") continue;
    const widthMm = cabinetMm(Number(match[2]), spoken);
    const size = found.dimensions!;
    // Wieszak do sufitu (do potwierdzenia); ławka / siedzisko z dodatkiem — wysokość siedziska.
    const heightMm = /wieszak/iu.test(head) ? (roomMm ?? size.heightMm) : BENCH_HEIGHT_MM;
    // Głębokość tylko z odcinka zdania o tym meblu ("…, głębokość 400"); inna liczba od modelu
    // (np. 600 szafy z tego samego nagrania) nie jest jego — wtedy domyślna.
    const clause = spoken.slice(match.index).split(/[.;]|(?<!\p{L})na\s+[A-D](?!\p{L})/u)[0]!;
    const said = /g[łl][ęe]boko[śs][ćc]\s+(\d{2,4})(?!\d)/iu.exec(clause);
    const depthMm = said
      ? cabinetMm(Number(said[1]), spoken)
      : furnitureSpec(label).defaultDepthMm!;
    const depth = said ? {} : { assumedDepth: true };
    const shelf =
      mountMm !== null && !found.interior?.columns.length
        ? {
            interior: {
              plinthMm: found.interior?.plinthMm ?? null,
              columns: [
                { widthMm: null, shelves: 1, shelvesHeights: [mountMm], rods: 0, drawers: 0 },
              ],
            },
          }
        : {};
    const { assumedDepth: _modelDepth, ...rest } = found;
    const whole: MeasurementItem = {
      ...rest,
      label,
      valueMm: heightMm,
      dimensions: { ...size, widthMm, heightMm, depthMm },
      assumedSize: true,
      confirmedSize: ["widthMm"],
      ...depth,
      ...(/otwart/iu.test(head) ? { open: true } : {}),
      ...shelf,
    };
    // Model dał i mebel ("Wieszak otwarty"), i dodatek jako osobny mebel na ścianie ("Ławka"):
    // to jeden mebel — stoi tam, gdzie dodatek, a dodatek znika z listy.
    const twin = found === heads[0] && parts.length === 1 ? parts[0]! : null;
    if (twin && !whole.placement && twin.placement) whole.placement = twin.placement;
    items = items.filter((item) => item !== twin).map((item) => (item === found ? whole : item));
  }
  return items;
}

/**
 * "Obok szafa 1800 do sufitu, głębokość 600": liczba tuż po nazwie mebla to jego szerokość,
 * a "głębokość N" w jego odcinku zdania (do kropki albo nazwy kolejnego mebla) — głębokość.
 * Model potrafi wpisać szerokość sąsiada (600) i zgubić głębokość. Tylko gdy nazwa mebla pada
 * w zdaniu raz i jest jeden taki nowy mebel.
 */
export function withSpokenSizes(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const text = spoken.toLocaleLowerCase("pl");
  const fresh = items.filter((item) => !known.has(item.id) && item.dimensions);
  const firstWord = (label: string) => label.toLocaleLowerCase("pl").match(/\p{L}+/u)?.[0] ?? "";
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return items.map((item) => {
    if (!fresh.includes(item)) return item;
    const name = item.label.toLocaleLowerCase("pl").trim();
    // "Szafa we wnęce 2460": liczba to wnęka, nie szafa (korpus = wnęka − blendy).
    if (/wn[ęe][ck]/u.test(name)) return item;
    // Kilka mebli tego rodzaju ("Dolna", "Szafka dolna" od modelu): nazwa w zdaniu nie wskazuje,
    // który to — zostaje, jak jest.
    const kind = (label: string) => fullCabinetLabel(label).toLocaleLowerCase("pl");
    if (fresh.filter((other) => kind(other.label) === kind(item.label)).length > 1) return item;
    const found = [...text.matchAll(new RegExp(`(?<!\\p{L})${escape(name)}(?!\\p{L})`, "gu"))];
    if (found.length !== 1) return item;
    const after = text.slice(found[0]!.index + name.length);
    const others = fresh
      .filter((other) => other !== item && firstWord(other.label) !== firstWord(item.label))
      .map((other) => firstWord(other.label))
      .filter(Boolean);
    const ends = [
      after.search(/[.;]/u),
      ...others.map((word) =>
        after.search(new RegExp(`(?<!\\p{L})${escape(word)}(?!\\p{L})`, "u")),
      ),
    ].filter((index) => index >= 0);
    const clause = after.slice(0, ends.length ? Math.min(...ends) : after.length);
    const size = item.dimensions!;
    const width = /^\s*(\d{3,4})(?!\d)(?!\s*(?:mm\s+)?od(?!\p{L}))/u.exec(clause);
    const depth = /g[łl][ęe]boko[śs][ćc]\s+(\d{2,4})(?!\d)/u.exec(clause);
    const widthMm = width ? cabinetMm(Number(width[1]), spoken) : size.widthMm;
    const depthMm = depth && item.assumedDepth ? cabinetMm(Number(depth[1]), spoken) : size.depthMm;
    if (widthMm === size.widthMm && depthMm === size.depthMm) return item;
    const { assumedDepth: _assumed, ...rest } = item;
    return {
      ...(depthMm !== size.depthMm ? rest : item),
      dimensions: { ...size, widthMm, depthMm },
    };
  });
}

/**
 * Wiszący mebel z miejscem zawieszenia: "półka wisząca 1800 na wysokości 1500" albo krócej
 * "półka wisząca 1200 na 1400" (druga liczba od 1000 w górę to spód nad podłogą, nie głębokość).
 * `widthMm` — liczba tuż po nazwie, gdy padła.
 */
export function spokenHangingMounts(
  spoken: string,
): Array<{ mountMm: number; widthMm: number | null }> {
  const out: Array<{ mountMm: number; widthMm: number | null }> = [];
  // "Półka wisząca 1200 na 1400", "dwie półki wiszące po 800, na 1300 i na 1650" (każda na swojej
  // wysokości, ta sama szerokość) albo "półka wisząca 1800 na wysokości 1500".
  for (const m of spoken.matchAll(
    /wisz[ąa]c\p{L}*(?:\s+(?:po\s+)?(\d{3,4})(?:\s*mm)?,?\s+na\s+(\d{4})(?!\d)((?:\s*(?:,|i|oraz)\s*(?:na\s+)?\d{4}(?!\d))*)|[^.;]*?na\s+wysoko[śs]ci\s+(\d{2,4})(?!\d))/giu,
  )) {
    if (m[4]) {
      const width = /^\s+(\d{3,4})(?!\d)/u.exec(m[0].replace(/^wisz[ąa]c\p{L}*/iu, ""));
      out.push({
        mountMm: cabinetMm(Number(m[4]), spoken),
        widthMm: width ? cabinetMm(Number(width[1]), spoken) : null,
      });
    } else if (Number(m[2]) >= 1000) {
      const widthMm = cabinetMm(Number(m[1]), spoken);
      for (const mount of [m[2]!, ...(m[3]?.match(/\d{4}/gu) ?? [])])
        if (Number(mount) >= 1000) out.push({ mountMm: cabinetMm(Number(mount), spoken), widthMm });
    }
  }
  return out;
}

/** Szerokość wspólna dla wszystkich wysokości ze zdania ("po 800"); null, gdy różne albo brak. */
function commonWidth(mounts: Array<{ widthMm: number | null }>): number | null {
  const widths = new Set(mounts.map((m) => m.widthMm));
  return widths.size === 1 ? [...widths][0]! : null;
}

/** "Głębokość" padła w zdaniu wiszącego mebla (nie przy regale czy szafce obok). */
function hangingDepthSaid(spoken: string): boolean {
  return spoken
    .split(/[.;]\s*/u)
    .some((clause) => /wisz[ąa]c/iu.test(clause) && /g[łl][ęe]boko[śs]/iu.test(clause));
}

/**
 * "Półka wisząca 1800 na wysokości 1500": spód nowego wiszącego mebla na podanej wysokości. Model
 * od mebli nie ma na to pola (a z samego układu mebel wisiałby pod wiszącymi albo na 1400).
 */
export function withSpokenMount(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const mounts = spokenHangingMounts(spoken);
  const said = mounts.map((m) => m.mountMm);
  if (!said.length) return items;
  const isMount = (n: number | null | undefined) => n != null && said.includes(n);
  const width = commonWidth(mounts);
  // "Półka wisząca ... na wysokości 1500": 1500 to położenie, nie wysokość półki (model wpisuje ją
  // jako wysokość), a głębokość od wiszącej szafki (320) nie dotyczy płytkiej półki.
  items = items.map((item) => {
    const size = item.dimensions;
    if (known.has(item.id) || !size || !HANGING_SHELF.test(item.label)) return item;
    const wrongHeight = isMount(size.heightMm);
    // Głębokość równa szerokości albo wysokości zawieszenia ze zdania, a "głębokość" nie padła.
    const fromSentence =
      !hangingDepthSaid(spoken) &&
      (isMount(size.depthMm) || mounts.some((m) => m.widthMm === size.depthMm));
    const wrongDepth =
      (item.assumedDepth === true || fromSentence) && size.depthMm !== HANGING_SHELF_MM.depthMm;
    const spokenWidth = width;
    const wrongWidth = spokenWidth !== null && isMount(size.widthMm);
    if (!wrongHeight && !wrongDepth && !wrongWidth) return item;
    const heightMm = wrongHeight ? HANGING_SHELF_MM.heightMm : size.heightMm;
    return {
      ...item,
      valueMm: heightMm,
      ...(wrongDepth ? { assumedDepth: true } : {}),
      dimensions: {
        ...size,
        heightMm,
        widthMm: wrongWidth ? spokenWidth : size.widthMm,
        depthMm: wrongDepth ? HANGING_SHELF_MM.depthMm : size.depthMm,
      },
      ...(wrongHeight ? { assumedSize: true, confirmedSize: ["widthMm" as const] } : {}),
    };
  });
  const hanging = items.filter(
    (item) =>
      !known.has(item.id) &&
      item.dimensions &&
      item.mountHeightMm === undefined &&
      /wisz/iu.test(item.label),
  );
  // Jedna wysokość na jeden wiszący mebel ("dwie półki … na 1300 i na 1650" — po kolei).
  if (hanging.length !== said.length) return items;
  return items.map((item) => {
    const at = hanging.indexOf(item);
    return at < 0 ? item : { ...item, mountHeightMm: said[at]! };
  });
}

/**
 * "Półka wisząca 1800": wiszący mebel, któremu model zgubił szerokość, a w zdaniu liczba stoi
 * zaraz po jego nazwie — ta liczba to szerokość (jedno takie miejsce w zdaniu).
 */
export function withSpokenUpperWidth(patch: LayoutPatch, spoken: string): LayoutPatch {
  const mounts = spokenHangingMounts(spoken);
  const said = mounts.map((m) => m.mountMm);
  const width = commonWidth(mounts);
  const saidDepth = hangingDepthSaid(spoken);
  return {
    ...patch,
    placements: patch.placements.map((p) => {
      // Półka wisząca "na wysokości 1500": 1500 to położenie, nie wysokość półki; głębokość 320
      // (wisząca szafka), której w zdaniu nie ma, to też nie jej głębokość. "Półka wisząca 1200
      // na 1400": model wpisuje 1400 jako szerokość, a 1200 jako głębokość — szerokość ze zdania,
      // głębokość domyślna (żadna z tych liczb nie jest głębokością).
      if (HANGING_SHELF.test(fullCabinetLabel(p.label))) {
        const isMount = (n: number | null | undefined) => n != null && said.includes(n);
        const heightMm = isMount(p.heightMm) ? null : (p.heightMm ?? null);
        const spokenNumber = (n: number | null | undefined) =>
          isMount(n) || (n != null && mounts.some((m) => m.widthMm === n));
        const depthMm =
          (p.depthMm === 320 && !/(?<!\d)320(?!\d)/.test(spoken)) ||
          (!saidDepth && spokenNumber(p.depthMm))
            ? null
            : (p.depthMm ?? null);
        const widthMm =
          width !== null && (p.widthMm == null || isMount(p.widthMm)) ? width : (p.widthMm ?? null);
        p = { ...p, heightMm, depthMm, widthMm };
      }
      const label = fullCabinetLabel(p.label);
      if (p.widthMm != null || furnitureSpec(label).kind !== "upper") return p;
      const words = label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? [];
      if (!words.length) return p;
      const name = words.map((word) => `${word.slice(0, 4)}\\p{L}*`).join("\\s+");
      const found = [...spoken.matchAll(new RegExp(`${name}\\s+(\\d{3,4})(?!\\d)`, "giu"))];
      return found.length === 1 ? { ...p, widthMm: cabinetMm(Number(found[0]![1]), spoken) } : p;
    }),
  };
}

const COUNT_WORDS: Record<string, number> = {
  jedną: 1,
  jedna: 1,
  dwiema: 2,
  dwoma: 2,
  dwie: 2,
  trzema: 3,
  trzy: 3,
  czterema: 4,
  cztery: 4,
  pięcioma: 5,
  pięć: 5,
};

/**
 * "Szafka dolna 800 z trzema szufladami": model potrafi zgubić szuflady (sama "Szafka dolna z
 * szufladami" bez wnętrza). Nowa szafka bez wnętrza o szerokości podanej przed "z N szufladami"
 * dostaje N szuflad — jedna taka szafka (a przy kilku tej szerokości: ta z "szuflad" w nazwie).
 */
export function withSpokenDrawers(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  let result = items;
  // Szerokość przed "z N szufladami" ("szafka 800 z trzema szufladami") albo zaraz po nich
  // ("kontener z trzema szufladami 450").
  const said = [
    ...[...spoken.matchAll(/(\d{3,4})(?:\s*mm)?\s+z\s+(\d|\p{L}+)\s+szuflad\p{L}*/giu)].map(
      (m) => ({ width: m[1]!, count: m[2]!, index: m.index! }),
    ),
    ...[
      ...spoken.matchAll(/\p{L}{3,}\s+z\s+(\d|\p{L}+)\s+szuflad\p{L}*,?\s+(\d{3,4})(?!\d)/giu),
    ].map((m) => ({ width: m[2]!, count: m[1]!, index: m.index! })),
  ];
  const countOf = (word: string) =>
    /^\d$/u.test(word) ? Number(word) : COUNT_WORDS[word.toLocaleLowerCase("pl")];
  const bareOf = (list: MeasurementItem[]) =>
    list.filter(
      (item) =>
        !known.has(item.id) &&
        item.dimensions &&
        !(item.interior?.columns ?? []).some((column) => column.drawers > 0) &&
        !/zlew|zmywar|p[łl]yt|indukc|kuchenk|piekarn|lod[óo]w|naro[żz]n|cargo/iu.test(item.label) &&
        furnitureSpec(item.label).kind !== "upper",
    );
  // Bez szerokości przy szufladach ("biurko 1200, wysokość 760, głębokość 600, z jedną szufladą"):
  // szuflady dostaje mebel nazwany ostatni przed nimi w tym samym zdaniu.
  const withWidth = new Set(said.map((m) => spoken.indexOf(" z ", m.index) + 1));
  for (const m of spoken.matchAll(/(?<!\p{L})z\s+(\d|\p{L}+)\s+szuflad\p{L}*/giu)) {
    const count = countOf(m[1]!);
    if (!count || withWidth.has(m.index!)) continue;
    const sentence = spoken
      .slice(spoken.lastIndexOf(".", m.index!) + 1, m.index!)
      .toLocaleLowerCase("pl");
    const named = bareOf(result)
      .map((item) => ({ item, at: sentence.lastIndexOf(stems(item.label)[0] ?? "\u0000") }))
      .filter((entry) => entry.at >= 0)
      .sort((a, b) => b.at - a.at);
    // Dwa meble o tej samej nazwie w zdaniu — nie wiadomo który.
    if (!named.length || (named[1] && named[1].at === named[0]!.at)) continue;
    const target = named[0]!.item;
    result = result.map((item) =>
      item === target
        ? {
            ...item,
            interior: {
              ...(item.interior ?? { plinthMm: null }),
              columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: count }],
            },
          }
        : item,
    );
  }
  for (const m of said) {
    const count = countOf(m.count);
    if (!count) continue;
    const widthMm = cabinetMm(Number(m.width), spoken);
    // Szuflady już są (z modelu albo z poprzedniego przejścia): nie dajemy ich drugiej szafce.
    const done = result.some(
      (item) =>
        !known.has(item.id) &&
        item.dimensions?.widthMm === widthMm &&
        (item.interior?.columns ?? []).some((column) => column.drawers === count),
    );
    if (done) continue;
    const bare = result.filter(
      (item) =>
        !known.has(item.id) &&
        item.dimensions?.widthMm === widthMm &&
        !(item.interior?.columns ?? []).some((column) => column.drawers > 0) &&
        !/zlew|zmywar|p[łl]yt|indukc|kuchenk|piekarn|lod[óo]w|naro[żz]n|cargo/iu.test(item.label) &&
        furnitureSpec(item.label).kind !== "upper",
    );
    const named = bare.filter((item) => /szuflad/iu.test(item.label));
    // Ściana zdania ("Na A … szafka dolna 800 z trzema szufladami"), gdy szafek jest kilka.
    const sentence = spoken.slice(spoken.lastIndexOf(".", m.index) + 1, m.index);
    const wall = [...sentence.matchAll(/(?:(?<!\p{L})na|[śs]cian\p{L}*)\s+([A-D])(?!\p{L})/giu)]
      .at(-1)?.[1]
      ?.toUpperCase();
    const onWall = bare.filter((item) => item.placement?.wallId === wall);
    const target =
      named.length === 1
        ? named[0]
        : bare.length === 1
          ? bare[0]
          : onWall.length === 1
            ? onWall[0]
            : undefined;
    if (!target) continue;
    const interior = target.interior ?? { plinthMm: null, columns: [] };
    result = result.map((item) =>
      item === target
        ? {
            ...item,
            interior: {
              ...interior,
              columns: [{ widthMm: null, shelves: 0, rods: 0, drawers: count }],
            },
          }
        : item,
    );
  }
  return result;
}

/** Rdzenie słów nazwy (bez "pod", "na"), do szukania mebla w zdaniu. */
const stems = (text: string) =>
  (text.toLocaleLowerCase("pl").match(/\p{L}{4,}/gu) ?? []).map((word) => word.slice(0, 4));

/**
 * "Na środku szafka pod telewizor 1800, po bokach dwa słupki po 600": środkowy mebel w osi ściany,
 * boczne po obu jego stronach (model podaje je po kolei: szafka, słupek, słupek), a mebel "nad
 * szafką" (półka, szafka wisząca bez położenia) w osi środkowego.
 */
export function withCenteredFlanks(
  patch: LayoutPatch,
  spoken: string,
  savedWalls: Array<{ id: string; lengthMm: number }> = [],
): LayoutPatch {
  const said = spoken.match(
    /na\s+[śs]rodku\s+([^,.;]+)[^.;]*?po\s+bokach\s+(?:dw[aóie]\p{L}*\s+)?([^,.;]+)/iu,
  );
  if (!said) return patch;
  const middleWords = new Set(stems(said[1]!));
  const flankWords = new Set(stems(said[2]!));
  const floor = patch.placements.filter(
    (p) =>
      p.wallId && p.alongMm == null && furnitureSpec(fullCabinetLabel(p.label)).kind !== "upper",
  );
  const matches = (p: (typeof floor)[number], words: Set<string>) => {
    const own = stems(fullCabinetLabel(p.label));
    return own.length > 0 && own.every((stem) => words.has(stem));
  };
  const middle = floor.filter((p) => matches(p, middleWords) && !matches(p, flankWords));
  const flanks = floor.filter((p) => matches(p, flankWords) && !matches(p, middleWords));
  if (middle.length !== 1 || flanks.length !== 2) return patch;
  const [center] = middle;
  if (
    flanks.some((p) => p.wallId !== center!.wallId || p.widthMm == null) ||
    center!.widthMm == null
  )
    return patch;
  const wall = [...patch.walls, ...savedWalls].find((w) => w.id === center!.wallId);
  const total = center!.widthMm + flanks[0]!.widthMm! + flanks[1]!.widthMm!;
  if (!wall?.lengthMm || total > wall.lengthMm) return patch;
  const start = Math.round((wall.lengthMm - total) / 2);
  const centerAt = start + flanks[0]!.widthMm!;
  const places = new Map([
    [flanks[0]!, start],
    [center!, centerAt],
    [flanks[1]!, centerAt + center!.widthMm],
  ]);
  const above = /nad\s+(?:szafk\p{L}*|ni[ąm]|telewizor\p{L}*)/iu.test(spoken);
  return {
    ...patch,
    placements: patch.placements.map((p) => {
      const at = places.get(p);
      if (at !== undefined) return { ...p, alongMm: at };
      const upper =
        above &&
        p.wallId === center!.wallId &&
        p.alongMm == null &&
        p.widthMm != null &&
        p.widthMm <= center!.widthMm! &&
        furnitureSpec(fullCabinetLabel(p.label)).kind === "upper";
      return upper
        ? { ...p, alongMm: centerAt + Math.round((center!.widthMm! - p.widthMm!) / 2) }
        : p;
    }),
  };
}

/**
 * "Szafka RTV stoi na środku ściany B", "na środku komoda 1200": jeden mebel nazwany w tym samym
 * fragmencie zdania (do przecinka) co "na środku" staje w osi ściany. Okno "na środku" ma własne
 * pole od modelu; "na środku …, po bokach …" ustawia withCenteredFlanks (wcześniej).
 * Szerokość z ustawienia, a gdy go brak (mebel już stoi) — z listy mebli.
 */
export function withSpokenCentered(
  patch: LayoutPatch,
  spoken: string,
  savedWalls: Array<{ id: string; lengthMm: number }>,
  items: MeasurementItem[],
): LayoutPatch {
  let placements = patch.placements;
  for (const part of spoken.split(/[.;,]/u)) {
    const said = part.match(/(?:^|\s)(?:na|w)\s+[śs]rodku(?:\s+[śs]cian\p{L}*\s+([A-Z])\b)?/iu);
    if (!said || /po\s+bokach/iu.test(spoken)) continue;
    const words = new Set(stems(part));
    const named = placements.filter((p) => p.alongMm == null && namedIn(p.label, words));
    if (named.length !== 1) continue;
    const target = named[0]!;
    const wallId = said[1]?.toUpperCase() ?? target.wallId;
    const wall = [...patch.walls, ...savedWalls].find((w) => w.id === wallId);
    const sameName = items.filter(
      (item) => item.dimensions && fullCabinetLabel(item.label) === fullCabinetLabel(target.label),
    );
    const width =
      target.widthMm ?? (sameName.length === 1 ? sameName[0]!.dimensions!.widthMm : null);
    if (!wall?.lengthMm || !width || width > wall.lengthMm) continue;
    const alongMm = Math.round((wall.lengthMm - width) / 2);
    placements = placements.map((p) => (p === target ? { ...p, wallId, alongMm } : p));
  }
  return placements === patch.placements ? patch : { ...patch, placements };
}

/** Każdy rdzeń nazwy mebla padł w danym fragmencie zdania. */
const namedIn = (label: string, words: Set<string>) => {
  const own = stems(fullCabinetLabel(label));
  return own.length > 0 && own.every((stem) => words.has(stem));
};

/**
 * "Płyta indukcyjna 600 między dwiema szafkami po 600": model zwraca samą płytę, a szafek po jej
 * bokach nie. Dokładamy dwie szafki dolne tej szerokości — przed nią i za nią na tej samej ścianie.
 */
export function withSpokenNeighbours(patch: LayoutPatch, spoken: string): LayoutPatch {
  let placements = patch.placements;
  for (const clause of spoken.split(/[.;]/u)) {
    const said = clause.match(
      /^(.*?)mi[ęe]dzy\s+(?:dwiema|dwoma|dwie|dwa)\s+szafk\p{L}*\s+(?:doln\p{L}*\s+)?po\s+(\d{2,4})(?!\d)/iu,
    );
    if (!said) continue;
    const words = new Set(stems(said[1]!.split(",").at(-1)!));
    const widthMm = cabinetMm(Number(said[2]), spoken);
    const centers = placements.filter(
      (p) =>
        p.wallId &&
        p.alongMm == null &&
        furnitureSpec(fullCabinetLabel(p.label)).kind !== "upper" &&
        namedIn(p.label, words),
    );
    if (centers.length !== 1) continue;
    const center = centers[0]!;
    const plain = placements.filter(
      (p) =>
        p.wallId === center.wallId &&
        p.widthMm === widthMm &&
        /^(?:szafk\p{L}*\s+)?doln\p{L}*(?:\s+szafk\p{L}*)?$/iu.test(p.label.trim()),
    );
    if (plain.length >= 2) continue;
    const side = { ...center, label: "Szafka dolna", widthMm, heightMm: null, depthMm: null };
    const at = placements.indexOf(center);
    placements = [
      ...placements.slice(0, at),
      side,
      center,
      { ...side },
      ...placements.slice(at + 1),
    ];
  }
  return placements === patch.placements ? patch : { ...patch, placements };
}

/**
 * "Na końcu narożna ślepa 1100": ciąg ściany kończy się przy jej prawym końcu — nowe szafki dolne
 * bez położenia stoją jedna za drugą tak, by ostatnia (ta "na końcu") dochodziła do końca ściany.
 */
function withSpokenRunEnd(
  measurements: MeasurementItem[],
  layout: RoomLayout,
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const ends = [...spoken.matchAll(/na\s+ko[ńn]cu\s+([^,.;]+)/giu)].map(
    (m) => new Set(stems(m[1]!.replace(/\d+/gu, ""))),
  );
  if (!ends.length) return measurements;
  const floor = (item: MeasurementItem) =>
    !known.has(item.id) &&
    item.dimensions &&
    item.placement?.alongMm === null &&
    furnitureSpec(item.label).kind !== "upper";
  let result = measurements;
  for (const wall of layout.walls) {
    const run = result.filter((item) => floor(item) && item.placement!.wallId === wall.id);
    const last = run.at(-1);
    if (
      !last ||
      !ends.some(
        (words) => words.size > 0 && [...words].every((w) => stems(last.label).includes(w)),
      )
    )
      continue;
    const total = run.reduce((sum, item) => sum + item.dimensions!.widthMm, 0);
    if (total > wall.lengthMm) continue;
    let at = wall.lengthMm - total;
    const places = new Map<MeasurementItem, number>();
    for (const item of run) {
      places.set(item, at);
      at += item.dimensions!.widthMm;
    }
    result = result.map((item) =>
      places.has(item)
        ? { ...item, placement: { ...item.placement!, alongMm: places.get(item)! } }
        : item,
    );
  }
  return result;
}

/**
 * "Nad płytą okap, po bokach górne 600": okap (mebel wiszący bez położenia) w osi płyty, a dwie
 * szafki górne tej ściany bez położenia tuż obok niego — nie po kolei od lewego końca ściany.
 */
function withHoodOverUnit(project: MeasurementProject, spoken: string): MeasurementProject {
  const layout = getRoomLayout(project);
  if (!layout) return project;
  let measurements = project.measurements;
  for (const clause of spoken.split(/[.;]/u)) {
    const said = clause.match(/nad\s+(\p{L}+)\s+okap|okap\s+nad\s+(\p{L}+)/iu);
    if (!said) continue;
    const target = (said[1] ?? said[2]!).toLocaleLowerCase("pl").slice(0, 4);
    const current = { ...project, measurements };
    const placed = placeFurniture(current, layout).placed;
    const lowers = placed.filter(
      (u) => u.level !== "upper" && stems(u.unit.label).includes(target),
    );
    if (lowers.length !== 1) continue;
    const lower = lowers[0]!;
    const byId = new Map(measurements.map((item) => [item.id, item]));
    const free = (u: (typeof placed)[number]) =>
      u.wallId === lower.wallId &&
      u.level === "upper" &&
      byId.get(u.unit.id)?.placement?.alongMm === null;
    const hoods = placed.filter((u) => free(u) && /okap/iu.test(u.unit.label));
    if (hoods.length !== 1) continue;
    const hood = hoods[0]!;
    const wall = layout.walls.find((w) => w.id === lower.wallId)!;
    const hoodAt = Math.round(lower.alongMm + (lower.widthMm - hood.widthMm) / 2);
    const places = new Map<string, number>([[hood.unit.id, hoodAt]]);
    if (/po\s+bokach/iu.test(clause)) {
      const sides = placed.filter((u) => free(u) && u !== hood).slice(0, 2);
      if (sides.length === 2) {
        const left = hoodAt - sides[0]!.widthMm;
        const right = hoodAt + hood.widthMm;
        if (left >= 0 && right + sides[1]!.widthMm <= wall.lengthMm) {
          places.set(sides[0]!.unit.id, left);
          places.set(sides[1]!.unit.id, right);
        }
      }
    }
    measurements = measurements.map((item) =>
      places.has(item.id)
        ? { ...item, placement: { ...item.placement!, alongMm: places.get(item.id)! } }
        : item,
    );
  }
  return measurements === project.measurements ? project : { ...project, measurements };
}

/**
 * "Nad szafką RTV półka wisząca 1200" / "półka wisząca nad komodą": wiszący mebel bez podanego
 * położenia wisi w osi mebla, nad którym go podyktowano — nie od lewego końca wolnego miejsca.
 * Mebel pod spodem rozpoznany po słowach po "nad" (najpierw dwóch, potem jednym); wiszące —
 * nieustawione wiszące meble tej ściany, których nazwa pada w tym samym fragmencie zdania (kilka
 * tylko jeden nad drugim, każdy na swojej wysokości).
 */
function withUpperOverUnit(project: MeasurementProject, spoken: string): MeasurementProject {
  const layout = getRoomLayout(project);
  if (!layout) return project;
  let measurements = project.measurements;
  for (const clause of spoken.split(/[.;]/u)) {
    const said = /nad\s+(\p{L}+)(?:\s+(\p{L}+))?/iu.exec(clause);
    if (!said || /okap/iu.test(clause)) continue;
    const words = clause.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? [];
    const clauseStems = new Set(words.map((word) => word.slice(0, 4)));
    const placed = placeFurniture({ ...project, measurements }, layout).placed;
    const prefix = (word: string | undefined) => word?.toLocaleLowerCase("pl").slice(0, 4);
    // Słowa nazwy od trzech liter ("RTV"), porównane po początku (szafką ~ szafka).
    const own = (label: string) =>
      (label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).map((word) => word.slice(0, 4));
    const lowersBy = (targets: string[]) =>
      placed.filter(
        (u) =>
          u.level !== "upper" &&
          targets.every((t) => own(u.unit.label).some((s) => s === t.slice(0, s.length))),
      );
    const two = [prefix(said[1]), prefix(said[2])].filter((t): t is string => Boolean(t));
    let lowers = two.length === 2 ? lowersBy(two) : [];
    if (lowers.length !== 1) lowers = lowersBy(two.slice(0, 1));
    if (lowers.length !== 1) continue;
    const lower = lowers[0]!;
    const byId = new Map(measurements.map((item) => [item.id, item]));
    const uppers = placed.filter(
      (u) =>
        u.wallId === lower.wallId &&
        u.level === "upper" &&
        byId.get(u.unit.id)?.placement?.alongMm === null &&
        stems(u.unit.label).every((s) => clauseStems.has(s.slice(0, 4))),
    );
    // Kilka wiszących ("dwie półki … na 1300 i na 1650") — jedna nad drugą, gdy każda wisi na
    // swojej wysokości i nie zachodzą na siebie w pionie; inaczej nie wiadomo, która gdzie.
    const stacked = [...uppers].sort((a, b) => a.bottomMm - b.bottomMm);
    if (!stacked.length || stacked.some((u, i) => i > 0 && u.bottomMm < stacked[i - 1]!.topMm))
      continue;
    const wall = layout.walls.find((w) => w.id === lower.wallId)!;
    const places = new Map(
      uppers.map((upper) => [
        upper.unit.id,
        Math.round(
          Math.max(
            0,
            Math.min(
              wall.lengthMm - upper.widthMm,
              lower.alongMm + (lower.widthMm - upper.widthMm) / 2,
            ),
          ),
        ),
      ]),
    );
    measurements = measurements.map((item) =>
      places.has(item.id)
        ? { ...item, placement: { ...item.placement!, alongMm: places.get(item.id)! } }
        : item,
    );
  }
  return measurements === project.measurements ? project : { ...project, measurements };
}

const WARDROBE_WORD = /(?<!\p{L})szaf(?:a|ę|ą|y|ie)?(?!\p{L})/iu;

/**
 * Układ półek "od góry co 300", którego nie było w zdaniu (model dopisuje go do półki nad drążkiem):
 * bez niego półka nad drążkiem stoi w połowie miejsca między drążkiem a górą szafy.
 */
export function withoutUnspokenShelfLayout(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!spoken || SPOKEN_SHELF_LAYOUT.test(spoken)) return items;
  return items.map((item) => {
    const columns = item.interior?.columns;
    if (known.has(item.id) || !columns?.some((column) => column.shelvesLayout)) return item;
    return {
      ...item,
      interior: {
        ...item.interior!,
        columns: columns.map(
          ({ shelvesLayout: _layout, shelvesSpacingMm: _spacing, ...rest }) => rest,
        ),
      },
    };
  });
}

/**
 * Model rozbił jedną szafę na kilka ("Szafa wnękowa" 2000 z modułem 1000 i druga taka sama
 * z drugim modułem 1000): części o tych samych wymiarach, z których żadna nie wypełnia szerokości,
 * a razem dają ją dokładnie, to jedna szafa z ich modułami po kolei.
 */
export function withSplitWardrobe(items: MeasurementItem[], known: Set<string>): MeasurementItem[] {
  const fresh = items.filter(
    (item) =>
      !known.has(item.id) &&
      item.dimensions &&
      canHaveSlidingDoors(item.label) &&
      (item.interior?.columns.length ?? 0) > 0 &&
      item.interior!.columns.every((column) => column.widthMm),
  );
  const sum = (item: MeasurementItem) =>
    item.interior!.columns.reduce((total, column) => total + column.widthMm!, 0);
  const same = (a: MeasurementItem, b: MeasurementItem) =>
    a.label === b.label &&
    a.dimensions!.widthMm === b.dimensions!.widthMm &&
    a.dimensions!.heightMm === b.dimensions!.heightMm &&
    a.dimensions!.depthMm === b.dimensions!.depthMm;
  const drop = new Set<MeasurementItem>();
  const merged = new Map<MeasurementItem, MeasurementItem>();
  for (const first of fresh) {
    if (drop.has(first) || merged.has(first)) continue;
    const group = fresh.filter((item) => item === first || (same(first, item) && !drop.has(item)));
    const width = first.dimensions!.widthMm;
    const total = group.reduce((acc, item) => acc + sum(item), 0);
    // Każda część to tylko kawałek szafy, a razem dają całą jej szerokość.
    if (group.length < 2 || group.some((item) => sum(item) >= width - 50)) continue;
    if (Math.abs(total - width) > 5) continue;
    merged.set(first, {
      ...first,
      interior: {
        ...first.interior!,
        columns: group.flatMap((item) => item.interior!.columns),
      },
    });
    group.slice(1).forEach((item) => drop.add(item));
  }
  if (!drop.size) return items;
  return items.flatMap((item) => (drop.has(item) ? [] : [merged.get(item) ?? item]));
}

/**
 * "Wnęka 2460 … Szafa z trzech modułów": model od mebli potrafi zwrócić samą wnękę (z wymiarami
 * i skosem), bez szafy. Gdy w nagraniu pada szafa, a nowych szaf nie ma, jedyna nowa "Wnęka" to
 * szafa wnękowa na jej wymiar.
 */
export function withNicheWardrobe(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!WARDROBE_WORD.test(spoken)) return items;
  const fresh = items.filter((item) => !known.has(item.id) && item.dimensions);
  const niches = fresh.filter((item) => /^wn[ęe]k\p{L}*$/iu.test(item.label.trim()));
  // Model dał i szafę, i samą wnękę: wnęka to pomieszczenie (układ), nie drugi mebel. Szafa na
  // szerokość wnęki bez podanej głębokości bierze głębokość wnęki (650), nie domyślne 600.
  if (fresh.some((item) => canHaveSlidingDoors(item.label) && !niches.includes(item))) {
    const niche = niches.length === 1 ? niches[0]!.dimensions! : null;
    return items.flatMap((item) => {
      if (niches.includes(item)) return [];
      const size = item.dimensions;
      if (
        !niche ||
        !size ||
        !item.assumedDepth ||
        !fresh.includes(item) ||
        !canHaveSlidingDoors(item.label) ||
        Math.abs(size.widthMm - niche.widthMm) > 5 ||
        niche.depthMm < 300
      )
        return [item];
      const { assumedDepth: _assumed, ...rest } = item;
      return [{ ...rest, dimensions: { ...size, depthMm: niche.depthMm } }];
    });
  }
  if (niches.length !== 1) return items;
  return items.map((item) => (item === niches[0] ? { ...item, label: "Szafa wnękowa" } : item));
}

const NICHE_WIDTH =
  /wn[ęe]k\p{L}*[^.]{0,20}?szeroko\p{L}*\s+(\d{3,4})(?!\d)|wn[ęe]k\p{L}*\s+(\d{3,4})(?!\d)/iu;
const NICHE_HEIGHT = /wysoko\p{L}*\s+(?:wn[ęe]ki\s+)?(\d{3,4})(?!\d)/iu;
const NICHE_DEPTH = /g[łl][ęe]boko\p{L}*\s+(?:wn[ęe]ki\s+)?(\d{3,4})(?!\d)/iu;

/**
 * Model od mebli zwrócił pustą listę, a nagranie opisuje szafę we wnęce ("Wnęka szerokość 2460,
 * wysokość od lewej 2600, od prawej 2200. Szafa z trzech modułów po 800"): szafa wnękowa
 * z liczb wnęki. Skos, moduły i blendy dopisuje dalej ten sam łańcuch co przy odpowiedzi modelu.
 * null, gdy w nagraniu nie ma wnęki z szerokością i wysokością albo nie pada szafa.
 */
export function nicheWardrobeFromText(spoken: string): MeasurementItem | null {
  if (!WARDROBE_WORD.test(spoken)) return null;
  const heights = SIDE_HEIGHTS.exec(spoken);
  const nicheMatch = NICHE_WIDTH.exec(spoken);
  const widthMm = Number(nicheMatch?.[1] ?? nicheMatch?.[2]);
  const sides = heights
    ? [Number(heights[1] ?? heights[4]), Number(heights[2] ?? heights[3])]
    : null;
  const heightMm = sides ? Math.max(...sides) : Number(NICHE_HEIGHT.exec(spoken)?.[1]);
  if (!widthMm || !heightMm) return null;
  const depth = Number(NICHE_DEPTH.exec(spoken)?.[1]);
  const lowMm = sides ? Math.min(...sides) : null;
  return {
    id: "szafa-wnekowa",
    label: "Szafa wnękowa",
    valueMm: heightMm,
    dimensions: {
      heightMm,
      widthMm,
      depthMm: depth || 600,
      ...(lowMm !== null && lowMm < heightMm
        ? {
            slope: {
              lowHeightMm: lowMm,
              side: sides![0]! > sides![1]! ? ("right" as const) : ("left" as const),
              flatWidthMm: 0,
              input: "heights" as const,
            },
          }
        : {}),
    },
    ...(depth ? {} : { assumedDepth: true }),
  };
}

/**
 * Wnęka z nagrania jako pomieszczenie (gdy modelu układu nie pytano, bo nie padły ściany):
 * układ U — boki A i C na głębokość wnęki (albo szafy), tył B na szerokość wnęki, wysokość
 * wyższego boku i skos sufitu ku niższemu bokowi na całej szerokości. Szafa wnękowa stoi na B.
 */
export function nicheLayoutPatch(spoken: string, items: MeasurementItem[]): LayoutPatch | null {
  const nicheMatch = NICHE_WIDTH.exec(spoken);
  const widthMm = Number(nicheMatch?.[1] ?? nicheMatch?.[2]);
  const wardrobe = items.find((item) => item.dimensions && canHaveSlidingDoors(item.label));
  if (!widthMm || !wardrobe) return null;
  const heights = SIDE_HEIGHTS.exec(spoken);
  const sides = heights
    ? [Number(heights[1] ?? heights[4]), Number(heights[2] ?? heights[3])]
    : null;
  const heightMm = sides ? Math.max(...sides) : Number(NICHE_HEIGHT.exec(spoken)?.[1]) || null;
  const depthMm = Number(NICHE_DEPTH.exec(spoken)?.[1]) || wardrobe.dimensions!.depthMm;
  const lowMm = sides ? Math.min(...sides) : null;
  return {
    shape: "U",
    walls: [
      { id: "A", lengthMm: depthMm },
      { id: "B", lengthMm: widthMm },
      { id: "C", lengthMm: depthMm },
    ],
    cornersDeg: [],
    heightMm,
    ceilingSlope:
      sides && lowMm !== null && heightMm !== null && lowMm < heightMm
        ? { wallId: sides[0]! > sides[1]! ? "C" : "A", lowHeightMm: lowMm, widthMm }
        : null,
    openings: [],
    installations: [],
    island: null,
    deviations: [],
    placements: [{ label: wardrobe.label, wallId: "B", alongMm: null, side: null }],
  };
}

/** "Wysokość od lewej 2600, od prawej 2200": wysokości przy obu bokach. */
const SIDE_HEIGHTS =
  /(?:od|z|po)\s+lew\p{L}*\s+(?:strony\s+)?(\d{3,4})[^.]{0,40}?(?:od|z|po)\s+praw\p{L}*\s+(?:strony\s+)?(\d{3,4})|(?:od|z|po)\s+praw\p{L}*\s+(?:strony\s+)?(\d{3,4})[^.]{0,40}?(?:od|z|po)\s+lew\p{L}*\s+(?:strony\s+)?(\d{3,4})/iu;

/**
 * Strona opadania skosu z wysokości przy bokach ("od lewej 2600, od prawej 2200" — opada w
 * prawo): nowy mebel ze skosem o przyjętej stronie dostaje stronę z nagrania.
 */
export function withSpokenSlopeSide(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const match = SIDE_HEIGHTS.exec(spoken);
  if (!match) return items;
  const left = Number(match[1] ?? match[4]);
  const right = Number(match[2] ?? match[3]);
  if (left === right) return items;
  const side = left > right ? ("right" as const) : ("left" as const);
  return items.map((item) => {
    const slope = item.dimensions?.slope;
    if (known.has(item.id) || !slope?.sideAssumed) return item;
    const { sideAssumed: _assumed, ...rest } = slope;
    return { ...item, dimensions: { ...item.dimensions!, slope: { ...rest, side } } };
  });
}

const BLIND_BLENDA = /[śs]lep\p{L}*[^.;]{0,40}?blend\p{L}*\s+(?:o\s+)?(?:szeroko\p{L}*\s+)?(\d+)/iu;

/**
 * Szafka narożna ślepa z blendą z nagrania: model albo ustawienie z układu gubi blendę (sama
 * szerokość szafki) — dopisujemy ją jako szczegół wnętrza, z którego liczy ją rozmieszczenie.
 */
export function withBlindBlenda(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const blendaMm = Number(spoken.match(BLIND_BLENDA)?.[1]);
  if (!blendaMm) return items;
  return items.map((item) => {
    if (known.has(item.id) || !item.dimensions || !/[śs]lep/iu.test(item.label)) return item;
    if (item.interior?.details?.some((detail) => /blend/iu.test(detail.name))) return item;
    const interior = item.interior ?? { plinthMm: null, columns: [] };
    return {
      ...item,
      interior: {
        ...interior,
        details: [
          ...(interior.details ?? []),
          { name: "Blenda", column: null, count: 1, size: String(blendaMm) },
        ],
      },
    };
  });
}

/**
 * "Kuchnia w kształcie L, ściana A 3600, wysokość pomieszczenia 2650": model od mebli potrafi
 * zrobić z tego mebel "Kuchnia" 2650 × 3600. Nowa pozycja bez nazwy konkretnego mebla, której
 * szerokość to długość podyktowanej ściany albo wysokość to wysokość pomieszczenia, jest
 * opisem pokoju — trafia tylko do układu.
 */
export function withoutRoomAsFurniture(
  items: MeasurementItem[],
  known: Set<string>,
  patch: LayoutPatch,
): MeasurementItem[] {
  const walls = new Set(patch.walls.flatMap((wall) => (wall.lengthMm ? [wall.lengthMm] : [])));
  return items.filter((item) => {
    if (known.has(item.id) || NAMED_FURNITURE.test(item.label)) return true;
    // Model od mebli potrafi dać oknu wymiary (wysunięcie parapetu jako głębokość).
    if (ROOM_ELEMENT.test(item.label)) return false;
    if (!item.dimensions) return true;
    // Garderoba z wyposażeniem sekcji to zabudowa, nawet gdy jej szerokość równa się ścianie.
    if (item.interior?.columns.some((c) => c.shelves + c.rods + c.drawers > 0)) return true;
    const { widthMm, heightMm } = item.dimensions;
    return !walls.has(widthMm) && heightMm !== patch.heightMm;
  });
}

/**
 * Łączy wynik nagrania: zmiany mebli (lista) i zmiany układu (patch). Gdy nagranie opisało układ,
 * nowe pozycje pomieszczenia bez wymiarów (ściany, okna jako wiersze tabeli) nie są dublowane.
 */
/**
 * Model potrafi wpisać ciąg szafek ze ściany ("600, 800, 600, 1050") jako sekcje jednej szafki
 * kuchennej. Sekcje, które razem są wyraźnie szersze niż sama szafka, nie są jej wnętrzem —
 * szafka dostaje zwykłe wnętrze (domyślna półka), a szerokości zostają przy szafkach ciągu.
 */
function withoutRunAsSections(item: MeasurementItem): MeasurementItem {
  const columns = item.interior?.columns ?? [];
  const width = item.dimensions?.widthMm;
  const type = furnitureSpec(item.label).type;
  if (columns.length < 2 || !width || (type !== "kitchen-base" && type !== "upper")) return item;
  const sum = columns.reduce((total, column) => total + (column.widthMm ?? 0), 0);
  if (sum <= width * 1.2) return item;
  return { ...item, interior: { ...item.interior!, columns: [] } };
}

/**
 * "Dolne 3 po 800, okno nad zlewem": model potrafi nazwać każdą szafkę ciągu "Zlew". Kilka
 * zlewów z szerokością na jednej ścianie to ciąg szafek dolnych — zlew zostaje w środkowej
 * ("Szafka dolna pod zlew"), reszta to "Szafka dolna". Gdy w zdaniu padła szerokość zlewu,
 * zlew jest w szafce o tej szerokości.
 */
/** Szafka bez własnej nazwy ("Szafka dolna", "Dolna", "Dolna szafka"). */
const PLAIN_BASE = /^(?:szafka\s+)?doln\p{L}*(?:\s+szafka)?$/iu;
const HOW_MANY: Record<string, number> = { dwie: 2, dwa: 2, trzy: 3, cztery: 4, pięć: 5 };

/** Ile szafek o tej szerokości padło w zdaniu ("dwie dolne po 800" to dwie). */
export function spokenWidthCount(spoken: string, widthMm: number, wallId?: string): number {
  // Odcinki zdania przypisane ścianie ("Na A …", "na ścianie B …"); przed pierwszą ścianą — każdej.
  const marks = [
    ...spoken.matchAll(/(?:(?<!\p{L})[Nn]a|[śs]cian\p{L}*)\s+([A-D])(?![\p{L}\d])/gu),
  ].map((m) => ({ at: m.index!, wall: m[1]! }));
  const wallAt = (at: number) => marks.filter((m) => m.at <= at).at(-1)?.wall;
  const counts = (at: number) => {
    const wall = wallAt(at);
    return !wallId || wall === undefined || wall === wallId;
  };
  let count = 0;
  for (const m of spoken.matchAll(/(?<![\d.,])(\d+)(?![\d]|[.,]\d)/g))
    if (counts(m.index!) && cabinetMm(Number(m[1]), spoken) === widthMm) count += 1;
  for (const m of [
    ...spoken.matchAll(
      /(?<!\p{L})(dwie|dwa|trzy|cztery|pięć|[2-5])\s+(?:\p{L}+\s+){0,3}(?:po\s+)?(\d+)(?![\d]|[.,]\d)/giu,
    ),
  ].filter((m) => counts(m.index!)))
    if (cabinetMm(Number(m[2]), spoken) === widthMm)
      count += (HOW_MANY[m[1]!.toLowerCase()] ?? Number(m[1])) - 1;
  return count;
}

/**
 * "600, 800 pod zlew, 600": model wpisuje jedną szafkę dwa razy — "Szafka dolna 800" i zaraz obok
 * "Zlew 800" (albo dwa razy tak samo nazwaną). Gdy szafek tej szerokości jest więcej, niż padło
 * w zdaniu, druga z pary sąsiednich wypada (zostaje ta nazwana zlewem); inaczej ciąg wychodzi za
 * ścianę, a ostatnia szafka zostaje bez przypisania.
 */
export function withoutSinkTwin(patch: LayoutPatch, spoken: string): LayoutPatch {
  if (!spoken) return patch;
  const list = patch.placements;
  const base = (label: string) => /zlew/iu.test(label) || PLAIN_BASE.test(label.trim());
  const drop = new Set<number>();
  // Para to sąsiednie szafki po odrzuceniu bliźniaków (trzy takie same pod rząd też się łapią).
  let prev = 0;
  for (let i = 1; i < list.length; i += 1) {
    const [p, q] = [list[prev]!, list[i]!];
    const pair =
      p.widthMm != null &&
      q.widthMm === p.widthMm &&
      p.wallId === q.wallId &&
      p.alongMm == null &&
      q.alongMm == null &&
      base(p.label) &&
      base(q.label);
    const placed = list.filter(
      (r, j) => !drop.has(j) && r.wallId === q.wallId && r.widthMm === q.widthMm,
    ).length;
    if (!pair || placed <= spokenWidthCount(spoken, q.widthMm!, q.wallId)) {
      prev = i;
      continue;
    }
    // Zostaje ta nazwana zlewem (gdy obie albo żadna — pierwsza).
    if (/zlew/iu.test(q.label) && !/zlew/iu.test(p.label)) {
      drop.add(prev);
      prev = i;
    } else drop.add(i);
  }
  return drop.size ? { ...patch, placements: list.filter((_, i) => !drop.has(i)) } : patch;
}

function withOneSinkPerWall(patch: LayoutPatch, spoken = ""): LayoutPatch {
  const relabel = new Map<number, string>();
  const saidWidth = spokenSinkWidth(spoken);
  for (const wallId of new Set(patch.placements.map((p) => p.wallId))) {
    const onWall = patch.placements
      .map((p, i) => [p, i] as const)
      .filter(([p]) => p.wallId === wallId);
    const named = onWall.filter(([p]) => /zlew/iu.test(p.label)).map(([, i]) => i);
    // "Szafka dolna 600, pod zlew 800": zlewem jest szafka o podanej szerokości, choćby model
    // nazwał "Zlew" inną (pierwszą albo każdą zwykłą szafkę ciągu).
    // Najpierw szafka już nazwana zlewem; zwykła tylko wtedy, gdy jest jedyną o tej szerokości
    // ("szafka dolna 800, szafka dolna 600, szafka pod zlew 800": zlew w nazwanej, nie w pierwszej).
    const wide = onWall.filter(([p]) => saidWidth !== null && p.widthMm === saidWidth);
    const plain = wide.filter(([p]) => PLAIN_BASE.test(p.label.trim()));
    const spokenHost = (wide.find(([p]) => /pod\s+zlew/iu.test(p.label)) ??
      wide.find(([p]) => /zlew/iu.test(p.label)) ??
      (plain.length === 1 ? plain[0] : undefined))?.[1];
    if (spokenHost !== undefined && named.some((i) => i !== spokenHost)) {
      for (const i of named) relabel.set(i, "Szafka dolna");
      relabel.set(spokenHost, "Szafka dolna pod zlew");
      continue;
    }
    const sinks = named.filter((i) => patch.placements[i]!.widthMm != null);
    if (sinks.length < 2) continue;
    const host = sinks[Math.floor((sinks.length - 1) / 2)]!;
    for (const i of sinks) relabel.set(i, i === host ? "Szafka dolna pod zlew" : "Szafka dolna");
  }
  if (!relabel.size) return patch;
  return {
    ...patch,
    placements: patch.placements.map((p, i) =>
      relabel.has(i) ? { ...p, label: relabel.get(i)! } : p,
    ),
  };
}

/**
 * "Dolne 3 po 800, okno nad zlewem": które szafki ciągu model nazwie "Zlew", jest przypadkowe
 * (pierwsza, każda, żadna). Gdy w zdaniu nie ma szerokości ani położenia zlewu, zlew stoi
 * w środkowej szafce dolnej ciągu — tam, gdzie zwykle jest okno. Podany zlew ("zlew 800",
 * "pod zlew 600") zostaje tam, gdzie postawił go model.
 */
export function withSinkInMiddle(
  patch: LayoutPatch,
  spoken: string,
  projectHasSink = false,
): LayoutPatch {
  if (!/zlew/iu.test(spoken)) return patch;
  if (/zlew\p{L}*\s+(?:na\s+|o\s+)?(?:szeroko\p{L}*\s+)?\d/iu.test(spoken)) return patch;
  const isSink = (label: string) => /zlew/iu.test(label);
  const runs = [...new Set(patch.placements.map((p) => p.wallId))].map((wallId) =>
    patch.placements
      .map((p, i) => [p, i] as const)
      .filter(
        ([p]) =>
          p.wallId === wallId &&
          p.widthMm != null &&
          p.alongMm == null &&
          (isSink(p.label) || furnitureSpec(fullCabinetLabel(p.label)).type === "kitchen-base"),
      )
      .map(([, i]) => i),
  );
  const withSink = runs.filter((run) => run.some((i) => isSink(patch.placements[i]!.label)));
  // Bez szafki zlewowej w nagraniu: zlew w środkowej, gdy ciąg dolnych jest tylko na jednej ścianie.
  const bases = runs.filter((run) => run.length >= 2);
  const targets = withSink.length
    ? withSink.filter((run) => run.length >= 2)
    : !projectHasSink && bases.length === 1
      ? bases
      : [];
  const relabel = new Map<number, string>();
  for (const run of targets) {
    const host = run[Math.floor((run.length - 1) / 2)]!;
    const sinks = run.filter((i) => isSink(patch.placements[i]!.label));
    // Zlew innej szerokości niż środkowa szafka: przeniesienie zmieniłoby wymiary — zostaje.
    if (sinks.some((i) => patch.placements[i]!.widthMm !== patch.placements[host]!.widthMm))
      continue;
    for (const i of sinks) relabel.set(i, "Szafka dolna");
    relabel.set(host, "Szafka dolna pod zlew");
  }
  if (!relabel.size) return patch;
  return {
    ...patch,
    placements: patch.placements.map((p, i) =>
      relabel.has(i) ? { ...p, label: relabel.get(i)! } : p,
    ),
  };
}

/**
 * "Trzy dolne po 600, nad dolnymi wiszące": wiszące mają szerokości szafek pod nimi — model
 * zostawia je puste (i aplikacja przyjmowała 600 "do potwierdzenia"). Gdy wiszących bez
 * szerokości jest tyle, ile dolnych z szerokością na tej ścianie, dostają ich szerokości po kolei.
 */
export function withUpperWidthsFromBase(patch: LayoutPatch, spoken: string): LayoutPatch {
  const said =
    /(?:wisz\p{L}*|g[óo]rn\p{L}*)[^.;]{0,30}nad\s+(?:dolnymi|nimi|ni[mi]i|tymi)|nad\s+(?:dolnymi|nimi)[^.;]{0,30}(?:wisz|g[óo]rn)/iu;
  if (!said.test(spoken)) return patch;
  const widths = new Map<number, number>();
  for (const wallId of new Set(patch.placements.map((p) => p.wallId))) {
    const onWall = patch.placements
      .map((p, i) => [p, i] as const)
      .filter(([p]) => p.wallId === wallId);
    const type = (label: string) => furnitureSpec(fullCabinetLabel(label)).type;
    const bases = onWall.filter(([p]) => type(p.label) === "kitchen-base" && p.widthMm != null);
    const uppers = onWall.filter(([p]) => type(p.label) === "upper");
    if (!uppers.length || uppers.length !== bases.length) continue;
    if (uppers.every(([p]) => p.widthMm != null)) continue;
    uppers.forEach(([p, i], k) => {
      if (p.widthMm == null) widths.set(i, bases[k]![0].widthMm!);
    });
  }
  if (!widths.size) return patch;
  return {
    ...patch,
    placements: patch.placements.map((p, i) =>
      widths.has(i) ? { ...p, widthMm: widths.get(i)! } : p,
    ),
  };
}

/**
 * "Dolne trzy po 800, zlew pod oknem": model dokłada "Zlew" bez szerokości jako osobną szafkę,
 * choć zlew stoi w jednej z wymienionych szafek. Gdy taka szafka nie mieści się już na ścianie,
 * zlew trafia do środkowej szafki dolnej tej ściany zamiast stać się kolejnym meblem.
 */
/**
 * "Szafa do sufitu na całą ścianę": jeden mebel na długość ściany. Gdy model mebli nic nie zwrócił
 * (pusta lista), ustawienie "Szafa" bez szerokości dostałoby szerokość domyślną (600) — szerokość
 * wynika ze zdania: to długość ściany, od jej lewego końca (chyba że padło położenie).
 */
export function withWholeWallWardrobe(
  patch: LayoutPatch,
  spoken: string,
  savedWalls: Array<{ id: string; lengthMm: number }> = [],
): LayoutPatch {
  const said = (spoken.match(/[^.!?;]+/gu) ?? []).some(
    (sentence) =>
      /(?:przez|na)\s+ca[łl][ąa]\s+(?:d[łl]ugo[śs][ćc]\s+)?[śs]cian\p{L}*/iu.test(sentence) &&
      /(?<!\p{L})(?:szaf(?:a|ę|ą)|zabudow\p{L}*)(?!\p{L})/iu.test(sentence),
  );
  if (!said) return patch;
  const isWardrobe = (label: string) => /(?<!\p{L})(?:szaf(?!k)|zabudow)/iu.test(label);
  return {
    ...patch,
    placements: patch.placements.map((p) => {
      if (p.widthMm != null || !isWardrobe(p.label)) return p;
      const wall = [...patch.walls, ...savedWalls].find((w) => w.id === p.wallId);
      const alone = !patch.placements.some((o) => o !== p && o.wallId === p.wallId);
      if (!wall?.lengthMm || !alone || (p.alongMm ?? 0) !== 0) return p;
      return { ...p, widthMm: wall.lengthMm, alongMm: 0 };
    }),
  };
}

export function withSinkInRun(
  patch: LayoutPatch,
  savedWalls: Array<{ id: string; lengthMm: number }> = [],
  spoken = "",
): LayoutPatch {
  patch = withOneSinkPerWall(withoutSinkTwin(patch, spoken), spoken);
  const sinkIndex = patch.placements.findIndex(
    (p) => /zlew/iu.test(p.label) && p.widthMm == null && p.wallId,
  );
  if (sinkIndex < 0) return patch;
  const sink = patch.placements[sinkIndex]!;
  const wall = [...patch.walls, ...savedWalls].find((w) => w.id === sink.wallId);
  if (!wall?.lengthMm) return patch;
  const others = patch.placements.filter((p, i) => i !== sinkIndex && p.wallId === sink.wallId);
  const bases = others
    .map((p) => patch.placements.indexOf(p))
    .filter((i) => {
      const p = patch.placements[i]!;
      return p.widthMm != null && furnitureSpec(fullCabinetLabel(p.label)).type === "kitchen-base";
    });
  const used = others.reduce((sum, p) => sum + (p.widthMm ?? 0), 0);
  // Szafka pod zlew bez podanej szerokości ma standardowo 800.
  if (!bases.length || used + 800 <= wall.lengthMm) return patch;
  const host = bases[Math.floor((bases.length - 1) / 2)]!;
  return {
    ...patch,
    placements: patch.placements
      .map((p, i) => (i === host ? { ...p, label: "Szafka dolna pod zlew" } : p))
      .filter((_, i) => i !== sinkIndex),
  };
}

/**
 * Dograj "biurko ma 1600" (było 1400): mebel stojący na stałym miejscu rośnie w stronę wolnego
 * miejsca. Gdy z prawej styka się z sąsiadem (regał w rogu), a z lewej nie — prawa krawędź zostaje,
 * mebel rośnie w lewo; inaczej jak dotąd w prawo. Tylko meble tego samego poziomu (stojące).
 */
export function withWidthKeepingNeighbours(
  items: MeasurementItem[],
  before: MeasurementItem[],
): MeasurementItem[] {
  const standing = (item: MeasurementItem) => furnitureSpec(item.label).kind !== "upper";
  return items.map((item) => {
    const old = before.find((other) => other.id === item.id);
    const along = old?.placement?.alongMm;
    const oldWidth = old?.dimensions?.widthMm;
    const width = item.dimensions?.widthMm;
    if (along == null || !oldWidth || !width || width === oldWidth || !standing(item)) return item;
    if (item.placement?.wallId !== old!.placement!.wallId || item.placement?.alongMm !== along)
      return item;
    const touches = (edge: number, side: "left" | "right") =>
      before.some((other) => {
        const at = other.placement?.alongMm;
        const w = other.dimensions?.widthMm;
        if (other.id === item.id || at == null || !w || !standing(other)) return false;
        if (other.placement!.wallId !== old!.placement!.wallId) return false;
        return side === "right" ? Math.abs(at - edge) < 1 : Math.abs(at + w - edge) < 1;
      });
    const rightNeighbour = touches(along + oldWidth, "right");
    const leftNeighbour = along < 1 || touches(along, "left");
    if (!rightNeighbour || leftNeighbour) return item;
    return {
      ...item,
      placement: { ...item.placement!, alongMm: Math.max(0, along - (width - oldWidth)) },
    };
  });
}

/**
 * Lista mebli od modelu po regułach zdania: bez zmian, o których zdanie nie mówi, i bez mebli,
 * które kazano usunąć. Podgląd Dograj pokazuje to samo, co potem trafia do projektu.
 */
export function withSpokenListFixes(
  items: MeasurementItem[],
  before: MeasurementItem[],
  spoken: string,
): MeasurementItem[] {
  if (!spoken) return items;
  const fixed = withWidthKeepingNeighbours(withoutUnspokenChanges(items, before, spoken), before);
  const gone = new Set(spokenRemovedItems(fixed, before, spoken).map((item) => item.id));
  return gone.size ? fixed.filter((item) => !gone.has(item.id)) : fixed;
}

function mergeParsed(
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): MeasurementProject {
  const known = new Set(project.measurements.map((item) => item.id));
  if (items && spoken)
    items = withUppersBesideWindowKept(
      project,
      withWidthKeepingNeighbours(
        withoutUnspokenChanges(items, project.measurements, spoken),
        project.measurements,
      ),
      spoken,
    );
  // "Usuń komodę": mebel znika, choć model oddał go w liście; jego ustawienie od modelu też.
  const removed = items && spoken ? spokenRemovedItems(items, project.measurements, spoken) : [];
  if (removed.length) {
    const gone = new Set(removed.map((item) => item.id));
    items = items!.filter((item) => !gone.has(item.id));
    const left = items;
    patch = patch && {
      ...patch,
      placements: patch.placements.filter(
        (p) =>
          !removed.some((item) => sameLabel(item.label, p.label)) ||
          left.some((item) => sameLabel(item.label, p.label)),
      ),
    };
  }
  // "szafki dolne", "Szafka górne" od modelu to jedna szafka: jedna nazwa dla wszystkich reguł niżej.
  const one = (label: string) => {
    const single = singularCabinet(label);
    return single === label.trim().replace(/\s+/g, " ") ? label : fullCabinetLabel(single);
  };
  if (patch)
    patch = { ...patch, placements: patch.placements.map((p) => ({ ...p, label: one(p.label) })) };
  if (items)
    items = items.map((item) =>
      known.has(item.id) ? item : withMirrorDefaults({ ...item, label: one(item.label) }),
    );
  // "Wysokość 2650" ze zdania wygrywa z liczbą od modelu (np. 820 z szafki) — także dla słupków.
  const room =
    (patch ? spokenRoomHeight(spoken) : null) ??
    patch?.heightMm ??
    getRoomLayout(project)?.heightMm;
  const fixed = (list: MeasurementItem[]) =>
    withSpokenMount(
      withCeilingHeight(
        withSpokenModules(
          withSpokenSliding(
            withSpokenInterior(
              withBlindBlenda(
                withSpokenBlind(
                  withColumnHeights(
                    withSpokenSlopeSide(
                      withNicheWardrobe(
                        withSplitWardrobe(
                          withoutUnspokenShelfLayout(
                            withSpokenSizes(
                              withSpokenWhole(
                                withoutHeadingContainer(list, known, spoken),
                                known,
                                spoken,
                                room,
                              ),
                              known,
                              spoken,
                            ),
                            known,
                            spoken,
                          ),
                          known,
                        ),
                        known,
                        spoken,
                      ),
                      known,
                      spoken,
                    ),
                    known,
                    spoken,
                    room,
                  ),
                  known,
                  spoken,
                ),
                known,
                spoken,
              ),
              known,
              spoken,
            ),
            known,
            spoken,
          ),
          known,
          spoken,
        ),
        known,
        spoken,
        room,
      ),
      known,
      spoken,
    );
  const fixedAll = (list: MeasurementItem[]) =>
    withoutForeignDeskShelves(withSpokenDrawers(fixed(list), known, spoken), known, spoken);
  // Nowe pozycje: "Dolna szafka" od modelu to "Szafka dolna" (zapisanych nazw nie ruszamy).
  // Ściany z nagrania ("ściana A, 1,80 m") mają pierwszeństwo przed liczbą od modelu.
  const wallsSaid = spokenWallLengths(spoken);
  // Model potrafi dać dwóm nowym pozycjom ten sam id ("gorna-szafka-2" dwa razy): każda nowa
  // pozycja dostaje własny, inaczej druga nadpisuje pierwszą przy ustawianiu na ścianie.
  const seen = new Set<string>();
  const unique = (items ?? project.measurements).map((item) => {
    let id = item.id;
    for (
      let n = 2;
      seen.has(id) || (!known.has(item.id) && known.has(id) && id !== item.id);
      n += 1
    )
      id = `${item.id}-${n}`;
    seen.add(id);
    return id === item.id ? item : { ...item, id };
  });
  const given = withSpokenDrawers(unique, known, spoken).map((item) => {
    if (known.has(item.id)) return item;
    const wall = /^[śs]ciana ([A-D])$/iu.exec(item.label.trim())?.[1]?.toUpperCase();
    if (wall && wallsSaid.has(wall)) return { ...item, valueMm: wallsSaid.get(wall)! };
    return withoutRunAsSections({ ...item, label: cabinetWordOrder(item.label) });
  });
  if (patch && wallsSaid.size) patch = { ...patch, walls: withSpokenWalls(patch.walls, spoken) };
  if (patch) {
    const wallIds = [
      ...new Set([
        ...(getRoomLayout(project)?.walls ?? []).map((w) => w.id),
        ...patch.walls.map((w) => w.id),
      ]),
    ];
    // Położenie szafki tylko wtedy, gdy padło w zdaniu (model liczy je sam z szerokości).
    // Wyspa "w odstępie 1100": model wpisuje odstęp jako jej położenie wzdłuż ściany.
    if (spoken && patch.island)
      patch = {
        ...patch,
        island: { ...patch.island, alongMm: saidAsPosition(patch.island.alongMm, spoken, false) },
      };
    if (spoken)
      patch = {
        ...patch,
        installations: reconcileInstallations(patch.installations, spoken),
        // Położenia okien ze zdania, gdy model je zgubił ("pierwsze na 500 od lewej").
        openings: withSpokenOpeningPlaces(patch.openings, spoken),
      };
    patch = {
      ...patch,
      placements: patch.placements.map((p) => ({
        ...p,
        alongMm: spoken ? saidAsPosition(p.alongMm, spoken) : p.alongMm,
      })),
    };
    if (spoken)
      patch = withSpokenCentered(
        withCenteredFlanks(
          withSpokenNeighbours(withSpokenUpperWidth(patch, spoken), spoken),
          spoken,
          getRoomLayout(project)?.walls ?? [],
        ),
        spoken,
        getRoomLayout(project)?.walls ?? [],
        [...given, ...project.measurements.filter((item) => !given.some((g) => g.id === item.id))],
      );
    // Odległości ze zdania ("od lewej 500", "od prawej", "od okna") liczy aplikacja, nie model.
    if (spoken)
      patch = withSpokenDistances(patch, spoken, {
        walls: getRoomLayout(project)?.walls ?? [],
        openings: getRoomLayout(project)?.openings ?? [],
      });
    patch = { ...patch, ceilingSlope: withSpokenSlope(patch.ceilingSlope, spoken, wallIds) };
    patch = withSlopedUnderSlope(
      patch,
      getRoomLayout(project),
      given.find((item) => item.dimensions?.slope)?.dimensions?.widthMm ?? null,
    );
    patch = withSinkWindow(patch, spoken, getRoomLayout(project)?.openings ?? []);
    // "Wysokość 2500" ze zdania wygrywa z liczbą od modelu (np. wysokością szafki 820).
    const height = spokenRoomHeight(spoken);
    if (height !== null) patch = { ...patch, heightMm: height };
  }
  // Wnęka bez pytania modelu układu: układ z liczb wnęki (tylko gdy projekt nie ma jeszcze układu).
  // Model układu bez ścian (same "Szafa na A", "Półki na A") też nie zbuduje pomieszczenia.
  if ((patch === null || patch.walls.length === 0) && !getRoomLayout(project))
    patch = nicheLayoutPatch(spoken, fixed(given.filter((item) => item.dimensions))) ?? patch;
  if (patch)
    patch = withApplianceDefaults(
      withUpperWidthsFromBase(
        withSinkInRun(
          withWholeWallWardrobe(patch, spoken, getRoomLayout(project)?.walls ?? []),
          getRoomLayout(project)?.walls ?? [],
          spoken,
        ),
        spoken,
      ),
      spoken,
      {
        hasSink: project.measurements.some((item) => /zlew/iu.test(item.label)),
        wallsWithUnits: new Set(
          project.measurements.flatMap((item) => (item.placement ? [item.placement.wallId] : [])),
        ),
        windows: (getRoomLayout(project)?.openings ?? []).filter(
          (o) => o.kind === "window" && !o.estimated,
        ),
      },
    );
  const hasPatch = patch !== null && !isEmptyPatch(patch);
  // Wnęka z listy staje się szafą przed odsianiem pozycji pomieszczenia (ma szerokość ściany B).
  const proposed = hasPatch
    ? withNicheWardrobe(
        withSplitWardrobe(withoutUnspokenShelfLayout(given, known, spoken), known),
        known,
        spoken,
      )
    : given;
  const measurements = hasPatch
    ? withoutRoomAsFurniture(
        proposed.filter((item) => known.has(item.id) || item.dimensions),
        known,
        patch!,
      )
    : proposed;
  const updated = withUpdatedMeasurements(project, fixedAll(measurements));
  // Bez układu od modelu (częste w Dograj): "górne nad zmywarką …" i tak stawia aplikacja,
  // gdy pomieszczenie już ma ściany.
  if (!hasPatch)
    return getRoomLayout(updated) ? withUppersOverLowers(updated, spoken, known) : updated;
  const result = applyLayoutPatch(getRoomLayout(project), patch!, fixedAll(measurements), spoken);
  if (!result.layout) return updated;
  return withUpperOverUnit(
    withHoodOverUnit(
      withSpokenAlignment(
        withUppersOverLowers(
          withUpdatedLayout(
            {
              ...updated,
              measurements: withSpokenRunEnd(
                withSpokenRightEnd(
                  withVanityOnWaste(
                    withSingleWall(
                      withSpokenWallOfUnplaced(
                        fixedAll(result.measurements),
                        result.layout,
                        known,
                        spoken,
                      ),
                      result.layout,
                      known,
                      patch!.placements.length === 0,
                    ),
                    result.layout,
                    known,
                  ),
                  result.layout,
                  known,
                  spoken,
                ),
                result.layout,
                known,
                spoken,
              ),
            },
            result.layout,
          ),
          spoken,
          known,
        ),
        spoken,
        known,
      ),
      spoken,
    ),
    spoken,
  );
}

/**
 * "Zlew pod oknem" bez wymiarów okna: okno i tak jest — dorysowane 1200 (szerokość przyjęta, do
 * potwierdzenia), a wyrównanie "nad/pod" stawia je w osi zlewu. Tylko gdy na tej ścianie nie ma
 * jeszcze okna (ani w nagraniu, ani w zapisanym układzie).
 */
const SINK_UNDER_WINDOW =
  /zlew\p{L}*[^.;]{0,20}?pod\s+okn\p{L}*|okn\p{L}*[^.;\d]{0,20}?nad\s+zlew/iu;
export const ASSUMED_WINDOW_WIDTH_MM = 1200;

function withSinkWindow(
  patch: LayoutPatch,
  spoken: string,
  saved: RoomLayout["openings"],
): LayoutPatch {
  if (!SINK_UNDER_WINDOW.test(spoken)) return patch;
  const sink = patch.placements.find((p) => /zlew/iu.test(p.label));
  const wallId = sink?.wallId ?? patch.placements[0]?.wallId ?? patch.walls[0]?.id ?? "A";
  if (wallId === "island") return patch;
  const hasWindow = (list: Array<{ kind: string; wallId?: unknown }>) =>
    list.some((o) => o.kind === "window" && (o.wallId == null || o.wallId === wallId));
  if (hasWindow(patch.openings) || hasWindow(saved)) return patch;
  const window = {
    kind: "window" as const,
    wallId,
    alongMm: null,
    widthMm: ASSUMED_WINDOW_WIDTH_MM,
    heightMm: null,
    bottomMm: null,
    sillTopMm: null,
    sillThicknessMm: null,
    sillProjectionMm: null,
    sillSideOverhangMm: null,
    hinge: null,
    opensInward: null,
    frameMm: null,
    centered: null,
    fromFloor: null,
    assumedWidth: true,
  };
  return { ...patch, openings: [...patch.openings, window] };
}

/**
 * "Szafka … od prawej" (bez liczby): szafka bez położenia stoi przy prawym końcu swojej ściany,
 * a nie od lewego (aplikacja dosuwa nowe meble od lewej). "Od lewej" bez liczby to i tak lewy
 * koniec. Fragment zdania od nazwy mebla do kolejnego mebla albo kropki.
 */
/**
 * "Biurko 1600 …. Nad biurkiem dwie półki wiszące po 800": model potrafi wpisać półki wiszące
 * także jako półki wnętrza biurka (biurko z "Półki 2×", trasowanie pod blatem). Nowe biurko traci
 * półki i drążki, które nie padły w jego własnym fragmencie zdania (od nazwy do kropki, "obok"
 * albo nazwy następnego mebla); szuflady zostają.
 */
export function withoutForeignDeskShelves(
  items: MeasurementItem[],
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  if (!spoken) return items;
  const text = spoken.toLocaleLowerCase("pl");
  return items.map((item) => {
    const columns = item.interior?.columns ?? [];
    if (known.has(item.id) || furnitureSpec(item.label).type !== "desk") return item;
    if (!columns.some((column) => column.shelves > 0 || column.rods > 0)) return item;
    const at = text.search(/(?<!pod\s*)biurk/u);
    if (at < 0) return item;
    const rest = text.slice(at).replace(/^\p{L}+/u, "");
    const end = rest.search(
      /[.;]|(?<!\p{L})(?:obok|nad|szafk|szaf[ay]|s[łl]up|rega[łl]|komod|kontener|p[óo][łl]k\p{L}*\s+wisz)/u,
    );
    const clause = end < 0 ? rest : rest.slice(0, end);
    const shelvesSaid = /p[óo][łl]k/u.test(clause);
    const rodsSaid = /dr[ąa][żz]/u.test(clause);
    const kept = columns
      .map((column) => {
        const next = { ...column };
        if (!shelvesSaid) {
          next.shelves = 0;
          delete next.shelvesHeights;
          delete next.shelvesSizes;
          delete next.shelvesLayout;
        }
        if (!rodsSaid) {
          next.rods = 0;
          delete next.rodsHeights;
          delete next.rodsSizes;
        }
        return next;
      })
      .filter((column) => column.shelves + column.rods + column.drawers > 0);
    return { ...item, interior: { ...item.interior!, columns: kept } };
  });
}

/**
 * "Na A od lewej biurko 1600, …, obok kontener 450": model potrafi pominąć mebel w ustawieniu na
 * ścianach (zostaje "bez przypisania"), choć ściana padła w tym samym zdaniu przed jego nazwą.
 * Nowy mebel bez ściany dostaje ostatnią ścianę wymienioną w zdaniu przed jego nazwą (staje
 * w kolejności listy, za meblami podanymi przed nim). Tylko gdy jego nazwa pada w nagraniu raz.
 */
/**
 * Dograj: model w liście potrafi zmienić mebel, który już stoi, liczbą z innego miejsca zdania
 * ("górne szafki …, wysokość 700" → istniejąca szafka dolna ma nagle 700 mm i dwie sekcje). Zmiana
 * wymiaru istniejącego mebla przechodzi tylko wtedy, gdy ta liczba padła w zdaniu tuż przy jego
 * nazwie; zmiana wnętrza (sekcje, półki, szuflady, drążki) — gdy zdanie o nich mówi.
 */
export function withoutUnspokenChanges(
  items: MeasurementItem[],
  before: MeasurementItem[],
  spoken: string,
): MeasurementItem[] {
  // Liczba zmienia istniejący mebel tylko wtedy, gdy w zdaniu należy do niego (nie do mebla, przy
  // którym stoi jako odniesienie: "górne nad płytą i zmywarką …, wysokość 700").
  const owned = ownedNumbers(spoken);
  const named = (item: MeasurementItem, value: number) =>
    owned.some(
      ({ value: said, owner }) =>
        [said, said * 10, said * 1000].some((mm) => Math.abs(mm - value) < 0.5) &&
        ownedBy(owner, item.label),
    );
  // Wnętrze i wyposażenie mebla: sekcje, półki, szuflady, drążki, cokół, nóżki, wieszaki, kosze…
  const SECTIONS =
    /p[óo][łl]k|szuflad|dr[ąa][żz]|sekcj|modu[łl]|kolumn|przegr[óo]d|drzwi|front|cok[óo][łl]|n[óo][żz]k|wiesza|kosz|cargo|organiz|podzia[łl]|wn[ęe]trz|wyposa[żz]/iu;
  // Zmiana wnętrza przechodzi, gdy zdanie o wnętrzu dotyczy tego mebla (albo nie wymienia żadnego
  // istniejącego, np. „dodaj dwie półki”). „Półki wiszące nad komodą” to nowy mebel na ścianie, nie
  // półki w komodzie (test 11: model dołożył półki i sekcje komodzie, RTV i regałowi).
  const HANGING = /p[óo][łl]k\p{L}*\s+wisz\p{L}*|wisz\p{L}*\s+p[óo][łl]k\p{L}*/giu;
  const stemsOf = (text: string) => (text.match(/\p{L}{3,}/gu) ?? []).map(wordStem);
  const sentences = spoken
    .split(/[.;!?]+/u)
    .map((sentence) => sentence.replace(HANGING, " "))
    .filter((sentence) => SECTIONS.test(sentence))
    .map((sentence) => new Set(stemsOf(sentence)));
  const names = (said: Set<string>, label: string) => {
    const own = stemsOf(label);
    return own.length > 0 && own.every((stem) => said.has(stem));
  };
  const interiorSpoken = (label: string) =>
    sentences.some(
      (said) =>
        names(said, label) || !before.some((other) => other.dimensions && names(said, other.label)),
    );
  return items.map((item) => {
    const old = before.find((other) => other.id === item.id);
    if (!old || !item.dimensions || !old.dimensions) return item;
    let result = item;
    const dimensions = { ...item.dimensions };
    for (const axis of ["heightMm", "widthMm", "depthMm"] as const) {
      const value = dimensions[axis];
      if (value !== old.dimensions[axis] && !named(item, value))
        dimensions[axis] = old.dimensions[axis];
    }
    if (JSON.stringify(dimensions) !== JSON.stringify(item.dimensions))
      result = { ...result, dimensions, valueMm: dimensions.heightMm };
    if (
      JSON.stringify(item.interior) !== JSON.stringify(old.interior) &&
      !interiorSpoken(item.label)
    ) {
      const { interior: _model, ...rest } = result;
      result = old.interior ? { ...rest, interior: old.interior } : rest;
    }
    // Wymiar, który się nie zmienił, zostaje tak samo pewny jak był: model gubi znaczniki
    // "przyjęta domyślnie", a wtedy lista "Do zmierzenia" przestaje prosić o pomiar.
    const same = (axis: "heightMm" | "widthMm" | "depthMm") =>
      result.dimensions![axis] === old.dimensions![axis];
    if (old.assumedDepth && same("depthMm") && !result.assumedDepth)
      result = { ...result, assumedDepth: true };
    if (old.assumedSize && same("heightMm") && same("widthMm") && !result.assumedSize) {
      result = { ...result, assumedSize: true };
      if (old.confirmedSize) result = { ...result, confirmedSize: old.confirmedSize };
    }
    return result;
  });
}

/** Jedna ściana, model nic nie ustawił: meble z listy stoją na tej ścianie w kolejności listy. */
export function withSingleWall(
  measurements: MeasurementItem[],
  layout: RoomLayout,
  known: Set<string>,
  enabled: boolean,
): MeasurementItem[] {
  if (!enabled || layout.walls.length !== 1) return measurements;
  const wallId = layout.walls[0]!.id;
  return measurements.map((item) =>
    known.has(item.id) ||
    !item.dimensions ||
    item.placement ||
    furnitureSpec(item.label).type === "other"
      ? item
      : { ...item, placement: { wallId, alongMm: null } },
  );
}

export function withSpokenWallOfUnplaced(
  measurements: MeasurementItem[],
  layout: RoomLayout,
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const text = spoken.toLocaleLowerCase("pl");
  const walls = new Set(layout.walls.map((wall) => wall.id));
  return measurements.map((item) => {
    if (known.has(item.id) || !item.dimensions || item.placement) return item;
    const word = item.label.toLocaleLowerCase("pl").match(/\p{L}{4,}/u)?.[0];
    if (!word) return item;
    const stem = word.slice(0, Math.max(4, word.length - 2));
    const hits = [...text.matchAll(new RegExp(`(?<!\\p{L})${stem}\\p{L}*`, "gu"))];
    if (hits.length !== 1) return item;
    const at = hits[0]!.index!;
    const sentence = text.slice(text.lastIndexOf(".", at) + 1, at);
    const wallId = [...sentence.matchAll(/(?:(?<!\p{L})na|[śs]cian\p{L}*)\s+([a-d])(?!\p{L})/gu)]
      .at(-1)?.[1]
      ?.toUpperCase();
    if (!wallId || !walls.has(wallId)) return item;
    return { ...item, placement: { wallId, alongMm: null } };
  });
}

function withSpokenRightEnd(
  given: MeasurementItem[],
  layout: RoomLayout,
  known: Set<string>,
  spoken: string,
): MeasurementItem[] {
  const text = spoken.toLocaleLowerCase("pl");
  // "Na A drzwi 800, 200 od lewej. Na A od prawej szafa 1200" (test 14): model potrafi dać szafie
  // liczbę z drzwi (200). Położenie, którego liczba nie pada przy meblu, a zdanie stawia go
  // "od prawej" — jest nieustalone, ustawia je reguła niżej.
  const measurements = given.map((item) => {
    const along = item.placement?.alongMm;
    if (known.has(item.id) || along === null || along === undefined || !item.dimensions)
      return item;
    const name = item.label.toLocaleLowerCase("pl").split(/\s+/)[0]!;
    const at = text.search(new RegExp(`(?<!\\p{L})${name.slice(0, 4)}`, "u"));
    if (at < 0 || text.indexOf(name.slice(0, 4), at + 1) >= 0) return item;
    const before = text.slice(0, at).split(/[.;,]/u).pop()!;
    if (!/(?:od|przy)\s+praw\p{L}*\s+$/iu.test(before)) return item;
    const rest = text.slice(at);
    const end = rest.search(/[.;]/u);
    const clause = end < 0 ? rest : rest.slice(0, end);
    if (new RegExp(`(?<!\\d)${along}(?!\\d)`, "u").test(clause)) return item;
    return { ...item, placement: { ...item.placement!, alongMm: null } };
  });
  // "Na B od prawej regał 900, obok biurko 1400": ciąg od prawego rogu w lewo, jak "od lewej" w
  // prawo — pierwszy wymieniony stoi w rogu, każdy następny na lewo od poprzedniego.
  const chain = new Map<string, number>();
  for (const wall of layout.walls) {
    const run = measurements.filter(
      (item) =>
        !known.has(item.id) &&
        item.dimensions &&
        item.placement?.wallId === wall.id &&
        item.placement.alongMm === null &&
        furnitureSpec(item.label).kind !== "upper",
    );
    if (run.length < 2) continue;
    const first = run[0]!.label.toLocaleLowerCase("pl").split(/\s+/)[0]!;
    const at = text.search(
      new RegExp(
        `na\\s+(?:[śs]cian\\p{L}*\\s+)?${wall.id.toLowerCase()}\\s+(?:od|przy)\\s+praw\\p{L}*[\\s,:]+${first.slice(0, 4)}`,
        "u",
      ),
    );
    if (at < 0) continue;
    let cursor = wall.lengthMm;
    for (const item of run) {
      cursor -= item.dimensions!.widthMm;
      chain.set(item.id, Math.max(0, cursor));
    }
  }
  return measurements.map((item) => {
    const width = item.dimensions?.widthMm;
    const wallId = item.placement?.wallId;
    if (known.has(item.id) || !width || !wallId || item.placement!.alongMm !== null) return item;
    if (chain.has(item.id))
      return { ...item, placement: { ...item.placement!, alongMm: chain.get(item.id)! } };
    const wall = layout.walls.find((w) => w.id === wallId);
    // "Wieszak otwarty z ławką" w zdaniu jako "wieszak otwarty 900 z ławką": najdłuższy początek
    // nazwy (do trzech słów), który w zdaniu pada.
    const words = item.label.toLocaleLowerCase("pl").split(/\s+/);
    const name =
      [3, 2, 1].map((n) => words.slice(0, n).join(" ")).find((part) => text.includes(part)) ??
      words.slice(0, 3).join(" ");
    // Kilka mebli o tej samej nazwie: n-ty z listy to n-te wystąpienie nazwy w zdaniu.
    const twins = measurements.filter(
      (other) => !known.has(other.id) && other.label.toLocaleLowerCase("pl").startsWith(name),
    );
    let at = name ? text.indexOf(name) : -1;
    for (let k = twins.indexOf(item); k > 0 && at >= 0; k -= 1)
      at = text.indexOf(name, at + name.length);
    if (!wall || at < 0) return item;
    const rest = text.slice(at + name.length);
    const end = rest.search(
      /[.;]|(?<!\p{L})(?:szafk|szaf[ay]|s[łl]upek|rega[łl]|komod|p[óo][łl]k)/u,
    );
    const clause = end < 0 ? rest : rest.slice(0, end);
    // "Na B od prawej wieszak …": strona tuż przed nazwą mebla (w tym samym odcinku zdania).
    const before = text.slice(0, at).split(/[.;,]/u).pop()!;
    const right =
      /(?:od|do|przy|w)\s+praw\p{L}*(?!\p{L})(?![\s,]*\d)|prawym\s+(?:rogu|ko[ńn]cu)/iu.test(
        clause,
      ) || /(?:od|przy)\s+praw\p{L}*\s+$/iu.test(before);
    if (!right) return item;
    // Do prawego rogu dosuwamy tylko ostatni nieustawiony mebel ściany (pozostałe stoją przed nim).
    const unplaced = measurements.filter(
      (other) => other.placement?.wallId === wallId && other.placement.alongMm === null,
    );
    if (unplaced.at(-1) !== item) return item;
    return {
      ...item,
      placement: { ...item.placement!, alongMm: Math.max(0, wall.lengthMm - width) },
    };
  });
}

/**
 * Szafka pod umywalkę bez podanego położenia stoi w osi odpływu na swojej ścianie (syfon na
 * środku szafki), a nie od lewego końca ściany z odpływem obok. Tylko gdy na ścianie jest jeden
 * odpływ z położeniem i ta szafka jest jedynym nowym meblem bez położenia na tej ścianie.
 */
function withVanityOnWaste(
  measurements: MeasurementItem[],
  layout: RoomLayout,
  known: Set<string>,
): MeasurementItem[] {
  return measurements.map((item) => {
    const width = item.dimensions?.widthMm;
    const wallId = item.placement?.wallId;
    if (known.has(item.id) || !width || !wallId || item.placement!.alongMm !== null) return item;
    if (!/umywalk/iu.test(item.label)) return item;
    const wastes = layout.installations.filter(
      (i) => i.kind === "waste" && i.wallId === wallId && !i.estimated,
    );
    const wall = layout.walls.find((w) => w.id === wallId);
    const unplaced = measurements.filter(
      (other) => other.placement?.wallId === wallId && other.placement.alongMm === null,
    );
    if (wastes.length !== 1 || !wall || unplaced.length !== 1) return item;
    const along = Math.round(
      Math.max(0, Math.min(wall.lengthMm - width, wastes[0]!.alongMm - width / 2)),
    );
    return { ...item, placement: { ...item.placement!, alongMm: along } };
  });
}

/**
 * Wynik nagrania razem z ciągiem "na całą ścianę" (liczonym w aplikacji, nie przez model).
 * `run` opisuje wstawiony ciąg albo powód, dla którego go nie ma.
 */
/** Wymiar mebla poniżej CM_BELOW_MM to centymetry (jak w liście mebli od modelu). */
const furnitureInMillimetres = (placement: LayoutPatch["placements"][number]) => {
  if (furnitureSpec(fullCabinetLabel(placement.label)).type === "other") return placement;
  const result = { ...placement };
  for (const key of ["widthMm", "heightMm", "depthMm"] as const) {
    const value = result[key];
    if (typeof value === "number" && value > 0 && value < CM_BELOW_MM) result[key] = value * 10;
  }
  return result;
};

/** Okno albo drzwi o szerokości lub wysokości poniżej 300 mm nie istnieją: to centymetry. */
const openingInMillimetres = (opening: LayoutPatch["openings"][number]) => {
  const result = { ...opening };
  for (const key of ["widthMm", "heightMm"] as const) {
    const value = result[key];
    if (typeof value === "number" && value > 0 && value < 300) result[key] = value * 10;
  }
  return result;
};

export function planVoiceResult(
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): { project: MeasurementProject; run: string | null } {
  // Cm, mm i metry na milimetry — raz, zanim cokolwiek odczyta liczby (także surowe od modelu).
  const units = toMillimetres(spoken, `${project.transcript ?? ""} ${spoken}`);
  if (spoken) {
    spoken = units.text;
    patch = convertModelValues(patch, units);
    patch = patch && {
      ...patch,
      placements: patch.placements.map(furnitureInMillimetres),
      openings: patch.openings.map(openingInMillimetres),
    };
    const saved = new Set(project.measurements.map((item) => item.id));
    items =
      items && items.map((item) => (saved.has(item.id) ? item : convertModelValues(item, units)));
  }
  // "Dodaj wieszak 400 na B": mebel, którego model nie oddał, dokłada aplikacja.
  if (spoken) patch = withSpokenAdditions(patch, items, project.measurements, spoken);
  // "…słupek z lodówką 60, wysokość 205": wysokość mebla, nie pomieszczenia.
  if (spoken) ({ patch, items } = withItemHeightNotRoom(patch, items, spoken));
  // "Trzy szuflady: 15,7, 23,8 i 31,8 cm od góry": różne wysokości szuflad.
  if (spoken) items = withSpokenDrawerHeights(withSpokenSectionDrawers(items, spoken), spoken);
  const requests = detectRuns(spoken);
  // "Zmywarkę przestaw na lewo od zlewu", "nad płytą okap 600" (test 13): po złożeniu wyniku,
  // na ostatecznej liście mebli.
  // Stojące meble zostają na swoich ścianach, chyba że zdanie mówi inaczej; "obok biurka po lewej
  // regał", "szafa ma drzwi przesuwne" (test 14).
  const before = new Set(project.measurements.map((item) => item.id));
  const merged = withSpokenSlidingExisting(
    withSpokenBeside(
      withoutUnspokenMoves(
        mergeParsed(project, items, patch, spoken),
        project.measurements,
        spoken,
      ),
      before,
      spoken,
    ),
    spoken,
  );
  let current = withUppersFollowingLowers(
    project,
    withoutUppersOverWindow(withSpokenHood(withSpokenReorder(merged, spoken), spoken), spoken),
  );
  const messages: string[] = [];
  // Każdy ciąg po kolei (np. wiszące na A i dolne na B). Zwykłe szafki, które model sam zrobił
  // z tych zdań, zastępuje wyliczony ciąg — podyktowane szafki innego rzędu i ściany zostają.
  const known = new Set(project.measurements.map((item) => item.id));
  for (const request of requests) {
    const result = applyRun(withoutRunDuplicates(current, request, known), request);
    current = result.project;
    for (const item of current.measurements) if (item.id.startsWith("ciag-")) known.add(item.id);
    messages.push(result.message);
  }
  // Cokół pod szafkami ściany — po ciągach, żeby dostały go też szafki wstawione tym nagraniem.
  const plinth = withSpokenPlinths(current.measurements, spoken);
  if (plinth.message) {
    current = withUpdatedMeasurements(current, plinth.items);
    messages.push(plinth.message);
  }
  // Ostatnie kroki (górne szafki nad dolnymi, wyrównanie, okap) przestawiają meble już po audycie:
  // uwagi liczymy na nowo z ostatecznego ustawienia.
  current = { ...current, redFlags: analyzeRedFlags(current.measurements, current.layout) };
  return { project: current, run: messages.length ? messages.join(" ") : null };
}

export const mergeVoiceResult = (
  project: MeasurementProject,
  items: MeasurementItem[] | null,
  patch: LayoutPatch | null,
  spoken = "",
): MeasurementProject => planVoiceResult(project, items, patch, spoken).project;
