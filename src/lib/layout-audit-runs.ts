import { BOARD_MM, FRONT_MM } from "./construction";
import { columnSpans, getDrawerGroups, getFronts, sideBlendaMm } from "./furniture";
import type { RoomLayout } from "./layout";
import { wallPoint, wallSegments, type Pt } from "./layout-geometry";
import {
  installationName,
  INSTALLATION_NAMES,
  isFloorPoint,
  POINT_KINDS,
  riserBox,
  type Installation,
} from "./layout-items";
import { isRoomElement } from "./room-element";
import {
  blindOpeningMm,
  CORNER_BLENDA_MM,
  counterTop,
  neighbourWall,
  wallRect,
  type LayoutPlacement,
  type PlacedUnit,
} from "./layout-placement";
import type { RedFlagWarning } from "./measurements";
import { collides } from "./wall-fit";

/** Najdłuższy blat bez łączenia na miejscu. */
const COUNTER_MAX_MM = 3000;
/** Miejsce na baterię zlewu pod oknem otwieranym do środka. */
const FAUCET_MM = 300;
/** Bateria na środku zlewu zasłania okno, gdy środek zlewu jest nie dalej niż tyle od jego krawędzi. */
const FAUCET_SIDE_MM = 100;

/** Szafka stykająca się z drzwiami (do tylu mm) nie koliduje ani z otworem, ani ze skrzydłem. */
const DOOR_TOUCH_MM = 5;
/** Skrzydło otwarte na 90° bliżej innego mebla niż tyle: na miejscu łatwo o kolizję. */
const SWING_MARGIN_MM = 50;
/** Skrzydło od tej wysokości (szafa, słupek) przy ścianie wymaga blendy; niższe radzą narożniki. */
const TALL_DOOR_MM = 1200;
/** Typowa blenda przy ścianie dająca zapas na skrzydło i uchwyt. */
const WALL_BLENDA_MM = 50;
/** Punkty instalacyjne bliżej niż to (w poziomie i w pionie) zasłaniają się nawzajem. */
const POINT_CLASH_MM = 70;
/** Zapas na otwarcie skrzydła i uchwytu szafki narożnej (szafka 600 mm → strefa 750 mm). */
const CORNER_OPEN_MM = 150;
/** Szafka dolna bliżej narożnika niż tyle uchodzi za narożną. */
const CORNER_REACH_MM = 700;
/** Parapet wysunięty o tyle i więcej przeszkadza frontom przy narożniku. */
const DEEP_SILL_MM = 100;

/** Najwęższa widoczna część szafki narożnej ślepej, w której zmieszczą się drzwi. */
const BLIND_DOOR_MM = 300;
/** Woda lub kanalizacja dalej niż tyle od szafki pod zlewozmywak: zlew nie stanie nad przyłączem. */
const SINK_REACH_MM = 150;
/** Szafka stojąca bliżej przed drzwiami niż tyle zawęża wejście. */
const DOOR_APPROACH_MM = 600;
/** Wolne miejsce między końcem ciągu a ścianą w tym zakresie to martwa wnęka (blenda, półka). */
const CORNER_GAP_MM = { min: 100, max: 450 };
/** Ciąg na sąsiedniej ścianie bliżej narożnika niż tyle zamyka wnękę (ślepy narożnik). */
const CORNER_FREE_MM = 1000;
/** Moduł w zasłoniętym narożniku: węższy dostęp niż tyle to praktycznie martwe miejsce. */
const CORNER_ACCESS_MM = 300;

const overlaps = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 - 0.5 && b0 < a1 - 0.5;
const unitEnd = (unit: PlacedUnit) => unit.alongMm + unit.widthMm;

/** Narzędnik nazwy mebla: "Szafka dolna" → "szafką dolną", "Słupek" → "słupkiem". */
export function instrumental(label: string): string {
  const words = label.split(/\s+/);
  const stop = words.findIndex((word, i) => i > 0 && /^(pod|na|z|do|ze|od|w|nad)$/i.test(word));
  return words
    .map((word, i) => {
      const lower = i === 0 ? word.charAt(0).toLowerCase() + word.slice(1) : word;
      if (stop !== -1 && i >= stop) return lower;
      if (/[^\p{L}]/u.test(lower) || lower.length < 3) return lower;
      if (/a$/u.test(lower)) return lower.slice(0, -1) + "ą";
      if (/ek$/u.test(lower)) return lower.slice(0, -2) + "kiem";
      if (/[kg]$/u.test(lower)) return lower + "iem";
      if (/[bcćdfhjłlmnńprsśtwzźż]$/u.test(lower)) return lower + "em";
      return lower;
    })
    .join(" ");
}

/** Dopełniacz nazwy mebla: "Szafka pod zlewozmywak" → "szafki pod zlewozmywak", "Słupek" → "słupka". */
export function genitive(label: string): string {
  const words = label.split(/\s+/);
  const stop = words.findIndex((word, i) => i > 0 && /^(pod|na|z|do|ze|od|w|nad)$/i.test(word));
  return words
    .map((word, i) => {
      const lower = i === 0 ? word.charAt(0).toLowerCase() + word.slice(1) : word;
      if (stop !== -1 && i >= stop) return lower;
      if (/[^\p{L}]/u.test(lower) || lower.length < 3) return lower;
      // Pierwszy wyraz to rzeczownik, kolejne (do przyimka) to przymiotniki: "dolna" → "dolnej".
      if (i > 0 && /a$/u.test(lower)) return lower.slice(0, -1) + "ej";
      // Przymiotnik męski: "otwarty" → "otwartego", "wysoki" → "wysokiego".
      if (i > 0 && /y$/u.test(lower)) return lower.slice(0, -1) + "ego";
      if (i > 0 && /i$/u.test(lower)) return lower + "ego";
      if (/[kg]a$/u.test(lower)) return lower.slice(0, -2) + (lower.endsWith("ka") ? "ki" : "gi");
      if (/a$/u.test(lower)) return lower.slice(0, -1) + "y";
      if (/ek$/u.test(lower)) return lower.slice(0, -2) + "ka";
      // Nijakie na -o: "biurko" → "biurka", "lustro" → "lustra".
      if (i === 0 && /o$/u.test(lower)) return lower.slice(0, -1) + "a";
      // Rzeczowniki z dopełniaczem na -u: "regał" → "regału", "stół" → "stołu".
      const genitiveU: Record<string, string> = {
        regał: "regału",
        moduł: "modułu",
        segment: "segmentu",
        korpus: "korpusu",
        panel: "panelu",
        blat: "blatu",
        stół: "stołu",
        cokół: "cokołu",
      };
      if (i === 0 && genitiveU[lower]) return genitiveU[lower];
      if (/[bcćdfhjkgłlmnńprsśtwzźż]$/u.test(lower)) return lower + "a";
      return lower;
    })
    .join(" ");
}

/** Biernik nazwy mebla ("uderzy w …"): "Szafka dolna" → "szafkę dolną", "Wieszak otwarty z ławką" bez zmian. */
export function accusative(label: string): string {
  const words = label.split(/\s+/);
  const stop = words.findIndex((word, i) => i > 0 && /^(pod|na|z|do|ze|od|w|nad)$/i.test(word));
  return words
    .map((word, i) => {
      const lower = i === 0 ? word.charAt(0).toLowerCase() + word.slice(1) : word;
      if (stop !== -1 && i >= stop) return lower;
      if (/[^\p{L}]/u.test(lower) || lower.length < 3) return lower;
      // Rzeczownik żeński "-a" → "-ę", jego przymiotniki "-a" → "-ą"; męskie nieżywotne bez zmian.
      if (/a$/u.test(lower)) return lower.slice(0, -1) + (i === 0 ? "ę" : "ą");
      return lower;
    })
    .join(" ");
}

/** Ostrzeżenia ciągów zabudowy na ścianach (narożniki, blaty, okna, drzwi, instalacje). */
export function placementWarnings(
  layout: RoomLayout,
  placement: LayoutPlacement,
  /** Numery szafek z rysunków ("05") — w opisach, żeby było wiadomo, o którą chodzi. */
  numbers: ReadonlyMap<string, string> = new Map(),
): RedFlagWarning[] {
  const warnings: RedFlagWarning[] = [];
  const add = (
    unit: { unit: { id: string; label: string } } | null,
    key: string,
    severity: RedFlagWarning["severity"],
    title: string,
    description: string,
    valueMm: number,
    // Okna, drzwi, instalacje, których dotyczy ostrzeżenie (kropka na liście "Okna i instalacje").
    related: string[] = [],
    valueLabel?: string,
  ) =>
    warnings.push({
      id: `flag-run-${key}`,
      severity,
      title,
      description,
      elementId: unit?.unit.id ?? "layout",
      elementLabel: unit?.unit.label ?? "Układ pomieszczenia",
      valueMm: Math.round(valueMm),
      ...(related.length ? { relatedIds: related } : {}),
      ...(valueLabel ? { valueLabel } : {}),
    });
  const named = (unit: PlacedUnit) => {
    const number = numbers.get(unit.unit.id);
    return number ? `${unit.unit.label} ${number}` : unit.unit.label;
  };
  const genitiveWith = (unit: PlacedUnit) => {
    const number = numbers.get(unit.unit.id);
    return number ? `${genitive(unit.unit.label)} ${number}` : genitive(unit.unit.label);
  };
  const accusativeWith = (unit: PlacedUnit) => {
    const number = numbers.get(unit.unit.id);
    return number ? `${accusative(unit.unit.label)} ${number}` : accusative(unit.unit.label);
  };
  const namedWith = (unit: PlacedUnit) => {
    const number = numbers.get(unit.unit.id);
    return number ? `${instrumental(unit.unit.label)} ${number}` : instrumental(unit.unit.label);
  };
  const { placed, counters } = placement;
  const wallLength = (id: string) => layout.walls.find((wall) => wall.id === id)?.lengthMm ?? 0;

  // Narożnik: gdy ciąg sąsiedniej ściany w nim stoi, ten musi zaczynać się za nim i za blendą.
  const cornerOf = (wallId: string, level: "floor" | "upper", units: PlacedUnit[]) => {
    const previous = neighbourWall(layout, wallId, "start");
    const previousLength = previous ? wallLength(previous) : 0;
    const before = placed.filter((u) => u.wallId === previous && u.level === level);
    const depthHere = Math.max(...units.map((u) => u.depthMm));
    // Zabudowa otwarta nie ma frontu: nie wystaje przed korpus ani nie wymaga blendy narożnej.
    const frontHere = units.some((u) => !u.unit.open) ? FRONT_MM : 0;
    // W narożniku liczą się tylko meble, które do niego sięgają (szafka na buty 350 przy narożniku,
    // a nie szafa 600 dalej na tej samej ścianie).
    const inCorner = before.filter(
      (u) => unitEnd(u) > previousLength - depthHere - frontHere + 0.5,
    );
    const frontBefore = (inCorner.length ? inCorner : before).some((u) => !u.unit.open)
      ? FRONT_MM
      : 0;
    const blendaMm = frontHere && frontBefore ? CORNER_BLENDA_MM : 0;
    const cornerDepth = Math.max(0, ...inCorner.map((u) => u.depthMm));
    return {
      previous,
      previousLength,
      before,
      depthHere,
      frontHere,
      frontBefore,
      blendaMm,
      cornerDepth,
    };
  };

  for (const wall of layout.walls) {
    for (const level of ["floor", "upper"] as const) {
      const list = placed
        .filter((unit) => unit.wallId === wall.id && unit.level === level)
        .sort((a, b) => a.alongMm - b.alongMm);
      // Meble, które nie mieszczą się na ścianie, nie stoją na rysunkach (byłyby poza obrysem).
      const outside = placement.overflow.filter(
        (unit) => unit.wallId === wall.id && unit.level === level,
      );
      if (outside.length) {
        const last = outside.reduce((a, b) => (unitEnd(b) > unitEnd(a) ? b : a));
        const names = outside.map(named).join(", ");
        // Początek ściany zajmuje narożnik z ciągiem sąsiedniej ściany: bez tej informacji
        // "kończyłaby się na 2228 mm" przy szafkach 2 × 800 wygląda na błąd rachunku.
        const corner = cornerOf(wall.id, level, [...list, ...outside]);
        const reserved = corner.cornerDepth + corner.frontBefore + corner.blendaMm;
        const cornerNote = corner.cornerDepth
          ? ` Początek ściany (${reserved} mm) zajmuje narożnik: korpusy ściany ${corner.previous} ${corner.cornerDepth} mm${corner.frontBefore ? ` + front ${corner.frontBefore} mm` : ""}${corner.blendaMm ? ` + blenda narożna ${corner.blendaMm} mm` : ""}.`
          : "";
        add(
          last,
          `${wall.id}-${level}-long`,
          "critical",
          `Zabudowa dłuższa niż ściana ${wall.id}`,
          `${names} nie ${outside.length > 1 ? "mieszczą" : "mieści"} się: zabudowa kończyłaby się na ${unitEnd(last)} mm, a ściana ${wall.id} ma ${wall.lengthMm} mm.${cornerNote} Skróć ciąg albo przenieś mebel (do czasu poprawki nie ma go na rysunku ściany).`,
          unitEnd(last),
        );
      }
      if (!list.length) continue;
      const {
        previous,
        previousLength,
        before,
        depthHere,
        frontHere,
        frontBefore,
        blendaMm,
        cornerDepth,
      } = cornerOf(wall.id, level, list);
      const first = list[0]!;
      // Ramię szafki narożnej L to część tamtej szafki — fronty w narożniku się nie mijają.
      if (first.armOf) continue;
      const cornerUnit = before.length
        ? before.reduce((a, b) => (unitEnd(b) > unitEnd(a) ? b : a))
        : undefined;
      if (cornerDepth && first.alongMm < cornerDepth + frontBefore - 0.5) {
        add(
          first,
          `${wall.id}-${level}-corner`,
          "critical",
          "Szafki kolidują w narożniku",
          `${first.unit.label} (ściana ${wall.id}) wchodzi w ciąg ściany ${previous}: zacznij najwcześniej ${cornerDepth + frontBefore + blendaMm} mm od narożnika${blendaMm ? " (z blendą)" : ""}.`,
          first.alongMm,
        );
      } else if (
        cornerDepth &&
        cornerUnit?.corner === "blind" &&
        first.alongMm < cornerDepth + frontBefore + blendaMm - 0.5
      ) {
        // Szafka ślepa z założenia chowa się za ciągiem tej ściany; drzwi ma tylko w widocznej
        // części — sprawdzamy, czy ta część jest dość szeroka na front.
        const door = blindOpeningMm(previousLength, depthHere, cornerUnit.alongMm);
        if (door < BLIND_DOOR_MM) {
          add(
            cornerUnit,
            `${wall.id}-${level}-blind`,
            "critical",
            "Front szafki ślepej zasłonięty",
            `${named(cornerUnit)} na końcu ściany ${previous} (${cornerUnit.alongMm}–${unitEnd(cornerUnit)} mm) chowa się za ciągiem ściany ${wall.id}; na drzwi zostaje ${Math.max(0, door)} mm (min. ${BLIND_DOOR_MM} mm). Wydłuż szafkę ślepą albo odsuń ciąg ściany ${wall.id}.`,
            Math.max(0, door),
          );
        }
      } else if (cornerDepth && first.alongMm < cornerDepth + frontBefore + blendaMm - 0.5) {
        // Ciąg tej ściany stoi tuż przed frontem ostatniej szafki ściany sąsiedniej: jej drzwi
        // (i uchwyt) uderzą w bok pierwszej szafki tego ciągu — szafka się nie otworzy.
        const corner = cornerUnit!;
        const gap = Math.round(first.alongMm - cornerDepth - frontBefore);
        add(
          corner,
          `${wall.id}-${level}-blenda`,
          "critical",
          "Front szafki w narożniku się nie otworzy",
          `${corner.unit.label} na końcu ściany ${previous} (${corner.alongMm}–${unitEnd(corner)} mm) ma front ${cornerDepth + frontBefore} mm od ściany, a ${first.unit.label} na ścianie ${wall.id} zaczyna się ${first.alongMm} mm od narożnika — zostaje ${gap} mm, więc drzwi uderzą w jej bok. Zastosuj na końcu ciągu szafkę jednodrzwiową z zawiasami od strony przeciwnej do narożnika albo blendę narożną min. ${CORNER_BLENDA_MM}–100 mm.`,
          gap,
        );
      }
      // Garderoba, regał, zabudowa otwarta (bez blendy narożnej): ciąg tej ściany stoi przed
      // końcem ciągu ściany sąsiedniej i zasłania jego ostatnie moduły. Szafki kuchenne z frontami
      // obsługują reguły powyżej (szafka ślepa, blenda).
      // Kuchnia z blendą: tak samo, gdy w narożniku stoi zwykła szafka (nie narożna ślepa ani L) —
      // ciąg tej ściany zasłania jej front i szuflady/drzwi się nie otworzą (test 2026-12-17:
      // szafka z szufladami w rogu, w 3D jej frontu w ogóle nie widać).
      if (
        cornerDepth &&
        (!blendaMm || (cornerUnit !== undefined && !cornerUnit.corner)) &&
        first.alongMm >= cornerDepth + frontBefore - 0.5 &&
        first.alongMm < cornerDepth + frontBefore + CORNER_ACCESS_MM
      ) {
        // Od tego miejsca (wzdłuż ściany sąsiedniej) do narożnika stoi ciąg tej ściany.
        const covered = previousLength - depthHere - frontHere;
        for (const unit of before) {
          if (unitEnd(unit) <= covered + 0.5) continue;
          columnSpans(unit.unit).forEach((column, index, all) => {
            const start = unit.alongMm + column.xMm;
            if (start + column.widthMm <= covered + 0.5) return;
            const access = Math.max(0, Math.round(covered - start));
            // Kuchnia z blendą: szeroka szafka wchodząca w narożnik to zwykły układ L (front dostępny
            // w większości) — zgłaszamy tylko szafkę schowaną w ponad połowie.
            if (access >= column.widthMm * (blendaMm ? 0.5 : 0.75)) return;
            const where = `${Math.round(start)}–${Math.round(start + column.widthMm)} mm od lewego końca ściany ${previous}`;
            const target =
              all.length > 1
                ? `modułem ${index + 1} z ${all.length} (${where}) ${genitiveWith(unit)}`
                : `${namedWith(unit)} (${where})`;
            add(
              unit,
              `${wall.id}-${level}-access-${unit.unit.id}-${index}`,
              access < CORNER_ACCESS_MM ? "critical" : "warning",
              "Narożnik zasłonięty",
              `${first.unit.label} ze ściany ${wall.id} (głębokość ${depthHere} mm) stoi przed ${target}: dostęp tylko ${access} mm z ${Math.round(column.widthMm)} mm. Skróć zabudowę na ścianie ${previous} przed narożnikiem albo zaplanuj tam moduł narożny.`,
              access,
            );
          });
        }
      }
    }
  }

  // Kolizja brył na płaszczyźnie ściany: nakładanie w poziomie ORAZ w pionie (z blatem).
  // Dolna i wisząca nad nią to nie kolizja; wisząca w słupku — tak.
  for (const wall of layout.walls) {
    const list = placed
      .filter((unit) => unit.wallId === wall.id)
      .sort((a, b) => a.alongMm - b.alongMm);
    list.forEach((unit, i) => {
      const other = list
        .slice(0, i)
        .find((before) => collides(wallRect(before, true), wallRect(unit, true)));
      if (!other) return;
      // Wiersze o nazwach instalacji (stary błąd: "Woda", "Gaz" jako szafki) to nie szafki —
      // instalacje sprawdza osobna kontrola punktów (oś X i wysokość).
      if (isRoomElement(unit.unit.label) && isRoomElement(other.unit.label)) return;
      add(
        unit,
        `${unit.unit.id}-overlap`,
        "critical",
        "Szafki nachodzą na siebie",
        `${other.unit.label} i ${unit.unit.label} na ścianie ${wall.id} zajmują to samo miejsce. Popraw odległość od lewego końca ściany.`,
        unit.alongMm,
      );
    });
  }

  counters.forEach((piece, i) => {
    const length = piece.toMm - piece.fromMm;
    if (length > COUNTER_MAX_MM) {
      add(
        null,
        `counter-${i}`,
        "warning",
        "Blat dłuższy niż 3000 mm",
        `Blat na ścianie ${piece.wallId} ma ${Math.round(length)} mm — zaplanuj łączenie na miejscu (złączka, frez).`,
        length,
      );
    }
  });

  // Okna i parapety.
  for (const opening of layout.openings.filter((item) => item.kind === "window")) {
    const sill = opening.sill;
    const sideLeft = opening.alongMm - (sill?.sideOverhangMm ?? 0);
    const sideRight = opening.alongMm + opening.widthMm + (sill?.sideOverhangMm ?? 0);
    const sillBottom = sill ? sill.topMm - sill.thicknessMm : opening.bottomMm;
    for (const unit of placed.filter((u) => u.wallId === opening.wallId)) {
      if (!overlaps(unit.alongMm, unitEnd(unit), sideLeft, sideRight)) continue;
      const piece = counters.find(
        (c) =>
          c.wallId === unit.wallId && unit.alongMm >= c.fromMm - 1 && unitEnd(unit) <= c.toMm + 1,
      );
      const top = unit.level === "floor" && piece ? counterTop(piece) : unit.topMm;
      // "<=": okno od podłogi (dół 0) za szafką dolną to też kolizja.
      const below = unit.bottomMm <= sillBottom;
      if (unit.level === "floor" && below && top > sillBottom && !opening.counterInNiche) {
        add(
          unit,
          `${unit.unit.id}-${opening.id}-sill`,
          "critical",
          piece ? "Blat wyżej niż spód parapetu" : "Parapet blokuje dosunięcie szafki",
          `${unit.unit.label}: ${piece ? "blat" : "szafka"} sięga ${top} mm, a spód ${sill ? "parapetu" : "okna"} jest na ${sillBottom} mm. Obniż zabudowę, skróć parapet albo wpuść blat we wnękę okienną.`,
          top,
          [opening.id],
        );
      }
      // Boczny występ parapetu a szafka wysoka lub wisząca obok okna.
      const besideWindow =
        unitEnd(unit) <= opening.alongMm + 0.5 ||
        unit.alongMm >= opening.alongMm + opening.widthMm - 0.5;
      if (
        sill &&
        sill.sideOverhangMm > 0 &&
        besideWindow &&
        unit.bottomMm < sill.topMm &&
        unit.topMm > sillBottom &&
        (unit.level === "upper" || unit.topMm > 1200)
      ) {
        add(
          unit,
          `${unit.unit.id}-${opening.id}-side`,
          "warning",
          "Boczny występ parapetu koliduje z szafką",
          `${unit.unit.label} stoi przy oknie, a parapet wystaje o ${sill.sideOverhangMm} mm w bok — przytnij parapet albo odsuń szafkę.`,
          sill.sideOverhangMm,
          [opening.id],
        );
      }
      // Płyta pod oknem: gazowa — przeciąg gasi płomień, firanka przy ogniu (błąd); indukcyjna,
      // elektryczna i nieopisana — brak miejsca na okap, sięganie nad garnkami (do przemyślenia).
      if (
        unit.level === "floor" &&
        /p[łl]yt|indukc|kuchenk/iu.test(unit.unit.label) &&
        !/^\s*piekarn/iu.test(unit.unit.label) &&
        overlaps(unit.alongMm, unitEnd(unit), opening.alongMm, opening.alongMm + opening.widthMm)
      ) {
        const gas = /gaz/iu.test(unit.unit.label);
        const known = gas || /indukc|elektr|ceram/iu.test(unit.unit.label);
        add(
          unit,
          `${unit.unit.id}-${opening.id}-cooktop`,
          gas ? "critical" : "warning",
          gas ? "Płyta gazowa pod oknem" : "Płyta pod oknem",
          gas
            ? `${unit.unit.label} stoi pod oknem: przeciąg gasi płomień, firanka i otwarte skrzydło są przy ogniu, a nad oknem nie powiesisz okapu. Przesuń płytę na pełną ścianę.`
            : `${unit.unit.label} stoi pod oknem: nad oknem nie powiesisz okapu (rozważ płytę z pochłaniaczem w blacie), okno otwiera się nad gorącymi garnkami, a para osiada na szybie.${known ? "" : " Sprawdź, czy płyta nie jest gazowa — wtedy to błąd."}`,
          opening.alongMm,
          [opening.id],
        );
      }
      if (
        unit.level === "floor" &&
        /zlew/i.test(unit.unit.label) &&
        piece &&
        opening.bottomMm >= counterTop(piece) &&
        opening.bottomMm - counterTop(piece) < FAUCET_MM &&
        // Bateria stoi na środku zlewu: okno tylko zahaczające o skraj szafki jej nie blokuje.
        (unit.alongMm + unitEnd(unit)) / 2 > opening.alongMm - FAUCET_SIDE_MM &&
        (unit.alongMm + unitEnd(unit)) / 2 < opening.alongMm + opening.widthMm + FAUCET_SIDE_MM
      ) {
        add(
          unit,
          `${unit.unit.id}-${opening.id}-faucet`,
          "warning",
          "Bateria może blokować skrzydło okna",
          `Zlew pod oknem: między blatem a dołem okna jest ${Math.round(opening.bottomMm - counterTop(piece))} mm — wybierz baterię niską lub składaną.`,
          opening.bottomMm,
          [opening.id],
        );
      }
    }
  }

  // Drzwi: szafka w otworze i w zasięgu skrzydła.
  const segments = wallSegments(layout);
  const polygonOf = (unit: PlacedUnit): Pt[] => {
    const wall = segments.find((s) => s.id === unit.wallId)!;
    const depth = unit.depthMm + FRONT_MM;
    const pts: Pt[] = [];
    for (let a = unit.alongMm; a <= unitEnd(unit) + 0.1; a += Math.max(10, unit.widthMm / 10)) {
      pts.push(
        wallPoint(wall, Math.min(a, unitEnd(unit)), 0),
        wallPoint(wall, Math.min(a, unitEnd(unit)), depth),
      );
    }
    for (let d = 0; d <= depth; d += 50)
      pts.push(wallPoint(wall, unit.alongMm, d), wallPoint(wall, unitEnd(unit), d));
    return pts;
  };
  for (const door of layout.openings.filter((item) => item.kind === "door")) {
    const wall = segments.find((s) => s.id === door.wallId);
    if (!wall) continue;
    for (const unit of placed.filter((u) => u.wallId === door.wallId)) {
      // Szafka tuż obok drzwi (styk do 5 mm) nie zasłania otworu.
      if (
        unit.alongMm < door.alongMm + door.widthMm - DOOR_TOUCH_MM &&
        door.alongMm < unitEnd(unit) - DOOR_TOUCH_MM &&
        unit.bottomMm < door.bottomMm + (door.heightMm ?? 2000)
      ) {
        add(
          unit,
          `${unit.unit.id}-${door.id}-door`,
          "critical",
          "Szafka zasłania drzwi",
          `${unit.unit.label} stoi w otworze drzwiowym na ścianie ${door.wallId}.`,
          unit.alongMm,
          [door.id],
        );
      }
    }
    // Szafka z sąsiedniej ściany stojąca tuż przed drzwiami zawęża wejście (niezależnie od skrzydła).
    for (const unit of placed.filter((u) => u.wallId !== door.wallId && u.level === "floor")) {
      const local = polygonOf(unit).map(([x, y]): Pt => {
        const v: Pt = [x - wall.start[0], y - wall.start[1]];
        return [
          v[0] * wall.dir[0] + v[1] * wall.dir[1],
          v[0] * wall.normal[0] + v[1] * wall.normal[1],
        ];
      });
      const a0 = Math.max(door.alongMm, Math.min(...local.map((p) => p[0])));
      const a1 = Math.min(door.alongMm + door.widthMm, Math.max(...local.map((p) => p[0])));
      const near = Math.min(...local.map((p) => p[1]));
      if (a1 - a0 < DOOR_TOUCH_MM || near >= DOOR_APPROACH_MM || near < -1) continue;
      const clear = Math.round(door.widthMm - (a1 - a0));
      add(
        unit,
        `${unit.unit.id}-${door.id}-approach`,
        "warning",
        "Szafka zawęża wejście przez drzwi",
        `${named(unit)} (ściana ${unit.wallId}) stoi ${Math.round(Math.max(0, near))} mm przed drzwiami na ścianie ${door.wallId} i zasłania ${Math.round(a1 - a0)} mm ich szerokości — przy wejściu zostaje ${clear} mm przejścia. Odsuń szafkę od drzwi albo przesuń drzwi.`,
        clear,
        [door.id],
      );
    }

    if (!door.opensInward) continue;
    // Skrzydło od strony zawiasów: punkty szafki w zasięgu i kąt, pod którym skrzydło w nie trafi.
    const hits = (side: "left" | "right") => {
      const hinge = wallPoint(
        wall,
        side === "left" ? door.alongMm : door.alongMm + door.widthMm,
        0,
      );
      const toFree: Pt = side === "left" ? wall.dir : [-wall.dir[0], -wall.dir[1]];
      return (unit: PlacedUnit): number | null => {
        let first: number | null = null;
        for (const [x, y] of polygonOf(unit)) {
          const v: Pt = [x - hinge[0], y - hinge[1]];
          const across = v[0] * wall.normal[0] + v[1] * wall.normal[1];
          const along = v[0] * toFree[0] + v[1] * toFree[1];
          // Ostre nierówności z 5 mm na styk: szafka stojąca dokładnie przy drzwiach (np. od 900 mm
          // przy drzwiach 0–900) nie wchodzi w zasięg skrzydła.
          if (
            Math.hypot(v[0], v[1]) < door.widthMm - DOOR_TOUCH_MM &&
            across > DOOR_TOUCH_MM &&
            along > DOOR_TOUCH_MM
          ) {
            const angle = (Math.atan2(across, along) * 180) / Math.PI;
            first = first === null ? angle : Math.min(first, angle);
          }
        }
        return first;
      };
    };
    const blocks = (side: "left" | "right") => {
      const test = hits(side);
      return placed
        .filter((u) => u.level === "floor" || u.bottomMm < (door.heightMm ?? 2000))
        .map((unit) => ({ unit, angle: test(unit) }))
        .filter((entry): entry is { unit: PlacedUnit; angle: number } => entry.angle !== null);
    };
    const other = door.hinge === "left" ? "right" : "left";
    const otherFree = blocks(other).length === 0;
    const sideName = (side: "left" | "right") => (side === "left" ? "z lewej" : "z prawej");
    for (const { unit, angle } of blocks(door.hinge)) {
      const degrees = Math.max(0, Math.floor(angle));
      const how =
        degrees < 15
          ? "skrzydło praktycznie się nie otworzy"
          : `skrzydło otworzy się tylko na ok. ${degrees}°`;
      const assumed = door.assumedSwing
        ? ` (przyjęto zawiasy ${sideName(door.hinge)}, otwierane do środka — potwierdź na pomiarze)`
        : ` (zawiasy ${sideName(door.hinge)}, do środka)`;
      const fix = otherFree
        ? `Zawiasy ${sideName(other)} usuwają kolizję.`
        : "Zmień kierunek otwierania na zewnątrz albo przesuń szafkę.";
      add(
        unit,
        `${unit.unit.id}-${door.id}-swing`,
        "critical",
        "Kolizja ze skrzydłem drzwi",
        `${named(unit)} wchodzi w zasięg skrzydła drzwi na ścianie ${door.wallId} — ${how}${assumed}. ${fix}`,
        degrees,
        [door.id],
        `${degrees}°`,
      );
    }
  }

  // Skrzydła uchylne mebli (szafa, szafka): obrót o 90° od lica frontu wokół zawiasu. Mebel
  // z dowolnej ściany (ciąg sąsiedniej ściany za narożnikiem, głębszy sąsiad), który stoi w tym
  // zasięgu na wysokości skrzydła, nie da go otworzyć — np. prawe skrzydło szafy przy narożniku
  // uderza w wieszak na ścianie obok.
  for (const unit of placed) {
    const wall = segments.find((s) => s.id === unit.wallId);
    if (!wall || unit.unit.open || unit.unit.slidingDoors || unit.armOf) continue;
    const doors = getFronts(unit.unit).filter((front) => front.type === "door" && front.hinge);
    /**
     * Kąt, na jaki otworzy się skrzydło (zawiasy z danej strony, szerokość od zawiasu) zanim
     * uderzy w `other`; null — nie uderza (albo to narożnik ciągu, zgłaszany regułami narożnika).
     */
    /**
     * Mebel `other` w układzie zawiasu: [wzdłuż frontu w stronę wolnej krawędzi skrzydła, od lica
     * do pokoju]; obrys i punkty na krawędziach co ~20 mm (łuk może przeciąć bok między narożnikami).
     */
    const fromHinge = (
      door: { xMm: number; widthMm: number },
      hingeSide: "left" | "right",
      other: PlacedUnit,
    ) => {
      const hingeAlong = unit.alongMm + (hingeSide === "left" ? door.xMm : door.xMm + door.widthMm);
      const hinge = wallPoint(wall, hingeAlong, unit.depthMm + FRONT_MM);
      const toFree: Pt = hingeSide === "left" ? wall.dir : [-wall.dir[0], -wall.dir[1]];
      const points = polygonOf(other).map(([x, y]): Pt => {
        const v: Pt = [x - hinge[0], y - hinge[1]];
        return [v[0] * toFree[0] + v[1] * toFree[1], v[0] * wall.normal[0] + v[1] * wall.normal[1]];
      });
      // Liczone dopiero po szybkich wyjściach (ciąg kuchni U to setki par skrzydło–mebel).
      const samples = () =>
        points.flatMap((a, i) => {
          const b = points[(i + 1) % points.length]!;
          const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 20));
          return Array.from({ length: steps }, (_, k): Pt => [
            a[0] + ((b[0] - a[0]) * k) / steps,
            a[1] + ((b[1] - a[1]) * k) / steps,
          ]);
        });
      return { points, samples };
    };
    /**
     * Zapas między wolną krawędzią skrzydła otwartego na 90° a meblem `other` w ćwiartce, którą
     * zamiata skrzydło (mm, ujemny — uderza); null — mebel poza ćwiartką.
     */
    const swingGap = (
      door: { xMm: number; widthMm: number },
      hingeSide: "left" | "right",
      other: PlacedUnit,
    ): number | null => {
      const { samples } = fromHinge(door, hingeSide, other);
      const inside = samples().filter(
        ([along, across]) => along > DOOR_TOUCH_MM && across > DOOR_TOUCH_MM,
      );
      if (!inside.length) return null;
      return Math.min(...inside.map(([along, across]) => Math.hypot(along, across))) - door.widthMm;
    };
    const swingHit = (
      door: { xMm: number; widthMm: number },
      hingeSide: "left" | "right",
      widthMm: number,
      other: PlacedUnit,
    ): number | null => {
      const { points, samples } = fromHinge(door, hingeSide, other);
      // Mebel stoi tuż przed zamkniętym skrzydłem (do ~100 mm, jak blenda narożna): to narożnik
      // ciągu — szafka ślepa albo za wąska blenda — i zgłaszają go reguły narożnika wyżej.
      const alongs = points.map(([along]) => along);
      const acrosses = points.map(([, across]) => across);
      const nearest = Math.min(...acrosses);
      // Poza ćwiartką, którą zamiata skrzydło — nie ma czego sprawdzać.
      if (
        Math.max(...alongs) <= DOOR_TOUCH_MM ||
        Math.min(...alongs) >= widthMm ||
        Math.max(...acrosses) <= DOOR_TOUCH_MM ||
        nearest >= widthMm
      )
        return null;
      if (
        Math.max(...alongs) > 0 &&
        Math.min(...alongs) < widthMm &&
        nearest > -DOOR_TOUCH_MM &&
        nearest <= 2 * CORNER_BLENDA_MM
      )
        return null;
      let first: number | null = null;
      for (const [along, across] of samples()) {
        if (
          Math.hypot(along, across) < widthMm - DOOR_TOUCH_MM &&
          across > DOOR_TOUCH_MM &&
          along > DOOR_TOUCH_MM
        ) {
          const angle = (Math.atan2(across, along) * 180) / Math.PI;
          first = first === null ? angle : Math.min(first, angle);
        }
      }
      return first;
    };
    const describeDoor = (index: number) => {
      const door = doors[index]!;
      const which =
        doors.length === 1
          ? "skrzydło"
          : index === 0
            ? "lewe skrzydło"
            : index === doors.length - 1
              ? "prawe skrzydło"
              : "środkowe skrzydło";
      const position = doors.length > 1 ? `${index + 1}. z ${doors.length}, ` : "";
      const side = door.hinge === "left" ? "z lewej" : "z prawej";
      return `${named(unit)} (ściana ${unit.wallId}), ${which} (${position}${Math.round(door.widthMm)} mm, zawiasy ${side})`;
    };
    doors.forEach((door, index) => {
      const hingeSide = door.hinge!;
      const bottom = unit.bottomMm + door.yMm;
      const top = bottom + door.heightMm;
      for (const other of placed) {
        if (other === unit || other.unit.id === unit.unit.id || other.armOf === unit.unit.id)
          continue;
        if (!segments.some((s) => s.id === other.wallId)) continue;
        if (other.topMm <= bottom + DOOR_TOUCH_MM || other.bottomMm >= top - DOOR_TOUCH_MM)
          continue;
        const first = swingHit(door, hingeSide, door.widthMm, other);
        if (first === null) {
          // Skrzydło mija mebel o włos: krzywa ściana, listwa albo uchwyt i już uderza.
          // Najpierw tani test zasięgu (z wyjątkami narożnika), dopiero potem dokładny zapas.
          if (swingHit(door, hingeSide, door.widthMm + SWING_MARGIN_MM, other) === null) continue;
          const gap = swingGap(door, hingeSide, other);
          if (gap !== null && gap >= -DOOR_TOUCH_MM && gap < SWING_MARGIN_MM) {
            const flip = hingeSide === "left" ? "right" : "left";
            const flipGap = swingGap(door, flip, other);
            const flipFree = flipGap === null || flipGap >= SWING_MARGIN_MM;
            add(
              unit,
              `${unit.unit.id}-door-${index}-near-${other.unit.id}`,
              "warning",
              "Skrzydło mebla tuż przy innym meblu",
              `${describeDoor(index)}: otwarte na 90° mija ${accusativeWith(other)} (ściana ${other.wallId}) o ok. ${Math.max(0, Math.round(gap))} mm — przy krzywej ścianie, listwie albo uchwycie uderzy. Sprawdź na miejscu; zapas co najmniej ${SWING_MARGIN_MM} mm daje ${flipFree ? `${flip === "left" ? "zawias z lewej" : "zawias z prawej"}, ` : ""}odsunięcie ${genitiveWith(other)} albo drzwi przesuwne.`,
              Math.max(0, Math.round(gap)),
              [other.unit.id],
              `${Math.max(0, Math.round(gap))} mm`,
            );
          }
          continue;
        }
        const degrees = Math.max(0, Math.floor(first));
        // Radzimy tylko to, co naprawdę usuwa kolizję z tym meblem.
        const flip = hingeSide === "left" ? "right" : "left";
        const fixes = [
          ...(swingHit(door, flip, door.widthMm, other) === null
            ? [`zawiasy ${flip === "left" ? "z lewej" : "z prawej"}`]
            : []),
          ...(swingHit(door, hingeSide, door.widthMm / 2, other) === null &&
          swingHit(door, flip, door.widthMm / 2, other) === null
            ? [`dwa węższe skrzydła (po ${Math.round(door.widthMm / 2)} mm)`]
            : []),
          "drzwi przesuwne",
          `odsunięcie ${genitiveWith(other)}`,
        ];
        const fixText = `${fixes.slice(0, -1).join(", ")} albo ${fixes.at(-1)}`;
        const how =
          degrees < 15
            ? "skrzydło praktycznie się nie otworzy"
            : `skrzydło otworzy się tylko na ok. ${degrees}°`;
        add(
          unit,
          `${unit.unit.id}-door-${index}-hits-${other.unit.id}`,
          "critical",
          "Drzwi mebla uderzą w inny mebel",
          `${describeDoor(index)}: przy otwieraniu uderzy w ${accusativeWith(other)} (ściana ${other.wallId}) — ${how}. Rozwiązanie: ${fixText}.`,
          degrees,
          [other.unit.id],
          `${degrees}°`,
        );
      }
    });

    // Wysokie skrzydło z zawiasami tuż przy ścianie prostopadłej (szafa w narożniku bez blendy):
    // otwierany front i uchwyt opierają się o ścianę — skrzydło nie otworzy się na 90°, a szuflady
    // i półki wysuwane za nim nie wyjdą. Narożnik z meblem na sąsiedniej ścianie zgłaszają reguły
    // narożnika, a blendy boczne ("po bokach blendy po 30") już dają zapas.
    if (sideBlendaMm(unit.unit) > 0 || unit.level !== "floor") continue;
    const length = wallLength(unit.wallId);
    for (const [index, door] of doors.entries()) {
      if (door.heightMm < TALL_DOOR_MM) continue;
      const atStart = door.hinge === "left" && door.xMm < 1 && unit.alongMm <= DOOR_TOUCH_MM;
      const atEnd =
        door.hinge === "right" &&
        door.xMm + door.widthMm > unit.widthMm - 1 &&
        unitEnd(unit) >= length - DOOR_TOUCH_MM;
      if (!atStart && !atEnd) continue;
      const across = neighbourWall(layout, unit.wallId, atStart ? "start" : "end");
      if (!across) continue;
      const acrossLength = wallLength(across);
      const cornerTaken = placed.some(
        (u) =>
          u.wallId === across &&
          u.level === "floor" &&
          (atStart ? unitEnd(u) > acrossLength - CORNER_FREE_MM : u.alongMm < CORNER_FREE_MM),
      );
      if (cornerTaken) continue;
      const flip = atStart ? "z prawej" : "z lewej";
      add(
        unit,
        `${unit.unit.id}-door-${index}-wall-${across}`,
        "warning",
        "Skrzydło z zawiasami przy ścianie",
        `${describeDoor(index)}: zawiasy tuż przy ścianie ${across}, bez blendy — otwierane skrzydło i uchwyt oprą się o ścianę, drzwi nie otworzą się na 90° (szuflady i półki wysuwane za nimi nie wyjdą). Rozwiązanie: blenda ${WALL_BLENDA_MM} mm przy ścianie, zawiasy ${flip} albo drzwi przesuwne.`,
        0,
        [],
        "przy ścianie",
      );
    }
  }

  // Wolne miejsce między końcem ciągu a sąsiednią ścianą (100–450 mm): martwa wnęka.
  for (const wall of layout.walls) {
    const lower = placed.filter((u) => u.wallId === wall.id && u.level === "floor");
    if (!lower.length) continue;
    for (const side of ["start", "end"] as const) {
      const across = neighbourWall(layout, wall.id, side);
      if (!across) continue;
      const edge =
        side === "start"
          ? lower.reduce((a, b) => (b.alongMm < a.alongMm ? b : a))
          : lower.reduce((a, b) => (unitEnd(b) > unitEnd(a) ? b : a));
      const gap = side === "start" ? edge.alongMm : wall.lengthMm - unitEnd(edge);
      // Z ciągiem na sąsiedniej ścianie przy narożniku to zwykły ślepy narożnik pod blatem —
      // tym zajmują się reguły narożnika. Uwaga tylko, gdy wnęka zostaje otwarta do pokoju.
      const acrossLength = wallLength(across);
      const occupied = placed.some(
        (u) =>
          u.wallId === across &&
          u.level === "floor" &&
          (side === "start"
            ? unitEnd(u) > acrossLength - CORNER_FREE_MM
            : u.alongMm < CORNER_FREE_MM),
      );
      if (occupied || gap < CORNER_GAP_MM.min - 0.5 || gap > CORNER_GAP_MM.max + 0.5) continue;
      add(
        edge,
        `${wall.id}-${side}-corner-gap`,
        "warning",
        "Wolne miejsce przy narożniku",
        `Między ${namedWith(edge)} a ścianą ${across} zostaje ${Math.round(gap)} mm — za mało na szafkę. Zaplanuj blendę, półkę otwartą albo przesuń ciąg do ściany (sprawdź drzwi i przejście).`,
        gap,
      );
    }
  }

  // Narożnik: szafka dolna przy ścianie W i grzejnik albo głęboki parapet na ścianie prostopadłej.
  // Głębokość szafki wchodzi w grzejnik (kolizja), a zapas na otwarcie frontu (100 mm) — w jego
  // pobliże (front i uchwyt nie otworzą się w pełni).
  for (const wall of layout.walls) {
    const lower = placed.filter((u) => u.wallId === wall.id && u.level === "floor");
    if (!lower.length) continue;
    const length = wallLength(wall.id);
    for (const side of ["start", "end"] as const) {
      const across = neighbourWall(layout, wall.id, side);
      if (!across) continue;
      const reach = (u: PlacedUnit) => (side === "start" ? u.alongMm : length - unitEnd(u));
      const corner = lower.reduce((a, b) => (reach(b) < reach(a) ? b : a));
      if (reach(corner) > CORNER_REACH_MM) continue;
      const acrossLength = wallLength(across);
      // Odległość od wspólnego narożnika: koniec poprzedniej ściany albo początek następnej.
      const fromCorner = (from: number, to: number) =>
        side === "start" ? acrossLength - to : from;
      type Obstacle = { id: string; name: string; gap: number; bottom: number; top: number };
      const obstacles: Obstacle[] = [
        ...layout.installations
          .filter((i) => i.kind === "radiator" && i.wallId === across)
          .map((i) => {
            const bottom = i.heightMm ?? 0;
            return {
              id: i.id,
              name: "grzejnik",
              gap: fromCorner(i.alongMm, i.alongMm + (i.widthMm ?? 400)),
              bottom,
              top: bottom + (i.sizeHeightMm ?? 600),
            };
          }),
        ...layout.openings
          .filter(
            (o) =>
              o.kind === "window" &&
              o.wallId === across &&
              o.sill &&
              o.sill.projectionMm >= DEEP_SILL_MM,
          )
          .map((o) => {
            const sill = o.sill!;
            return {
              id: o.id,
              name: "głęboki parapet",
              gap: fromCorner(
                o.alongMm - sill.sideOverhangMm,
                o.alongMm + o.widthMm + sill.sideOverhangMm,
              ),
              bottom: sill.topMm - sill.thicknessMm,
              top: sill.topMm,
            };
          }),
      ];
      for (const item of obstacles) {
        if (item.bottom >= corner.topMm || item.top <= corner.bottomMm) continue;
        const front = corner.depthMm + FRONT_MM;
        if (item.gap < front - 0.5) {
          add(
            corner,
            `${corner.unit.id}-${item.id}-corner-radiator`,
            "warning",
            item.name === "grzejnik"
              ? "Kolizja grzejnika z zabudową narożną"
              : "Kolizja parapetu z zabudową narożną",
            `Na ścianie ${across} jest ${item.name} ${Math.round(item.gap)} mm od narożnika, a ${corner.unit.label} ze ściany ${wall.id} sięga ${front} mm od lica — odsuń go od narożnika albo skróć ciąg.`,
            front - item.gap,
            [item.id],
          );
        } else if (item.gap < corner.depthMm + CORNER_OPEN_MM - 0.5) {
          add(
            corner,
            `${corner.unit.id}-${item.id}-corner-open`,
            "warning",
            `Kolizja otwierania frontu z ${item.name === "grzejnik" ? "grzejnikiem" : "parapetem"} w narożniku`,
            `${corner.unit.label} (ściana ${wall.id}) ma ${corner.depthMm} mm głębokości, a ${item.name} na ścianie ${across} zaczyna się ${Math.round(item.gap)} mm od narożnika (strefa otwarcia frontu: ${corner.depthMm + CORNER_OPEN_MM} mm) — szafka przy ścianie sąsiedniej może nie otworzyć się w pełni przez grzejnik lub zawór. Zastosuj blendę dystansową (min. 50–100 mm) albo zmień stronę zawiasów.`,
            corner.depthMm + CORNER_OPEN_MM - item.gap,
            [item.id],
          );
        }
      }
    }
  }

  // Dwa punkty instalacyjne w tym samym miejscu elewacji: liczy się i oś X, i wysokość Z — woda
  // na 550, gaz na 1600 i kanalizacja na 2000 w jednej linii stoją bezpiecznie jedno nad drugim.
  const points = layout.installations.filter((i) => POINT_KINDS.has(i.kind));
  points.forEach((a, i) => {
    for (const b of points.slice(i + 1)) {
      if (a.wallId !== b.wallId || isFloorPoint(a) !== isFloorPoint(b)) continue;
      // Woda i kanalizacja w jednym miejscu to standardowy zestaw pod zlew, nie kolizja.
      const kinds = new Set([a.kind, b.kind]);
      if (kinds.has("water") && kinds.has("waste")) continue;
      // Punkt w podłodze: drugą osią jest odległość od ściany, nie wysokość.
      const za = isFloorPoint(a) ? a.floorFromWallMm! : (a.heightMm ?? 0);
      const zb = isFloorPoint(b) ? b.floorFromWallMm! : (b.heightMm ?? 0);
      if (Math.abs(a.alongMm - b.alongMm) >= POINT_CLASH_MM || Math.abs(za - zb) >= POINT_CLASH_MM)
        continue;
      // Faktyczne położenia obu punktów ("od 1050 i 1100 mm"), nie tylko pierwszego.
      const both = (x: number, y: number) => (x === y ? `${x}` : `${x} i ${y}`);
      const floor = isFloorPoint(a);
      add(
        null,
        `inst-${a.id}-${b.id}`,
        "warning",
        "Kolizja punktów instalacyjnych",
        `${INSTALLATION_NAMES[a.kind]} i ${INSTALLATION_NAMES[b.kind]} na ścianie ${a.wallId} wypadają w tym samym miejscu (od ${both(a.alongMm, b.alongMm)} mm, ${floor ? "od ściany" : "wysokość"} ${both(za, zb)} mm) — sprawdź pomiar.`,
        a.alongMm,
        [a.id, b.id],
      );
    }
  });

  // Instalacje za szafkami.
  for (const item of layout.installations.filter((i) => !isFloorPoint(i))) {
    for (const unit of placed.filter((u) => u.wallId === item.wallId)) {
      installationVsUnit(item, unit, counters, add, namedWith, named);
    }
  }

  // Gniazdko lub włącznik przy narożniku, zasłonięte bokiem zabudowy z sąsiedniej ściany: ciąg
  // sąsiedniej ściany dochodzi do narożnika i jest głębszy niż odległość punktu od narożnika.
  for (const item of layout.installations.filter(
    (i) =>
      !isFloorPoint(i) && (i.kind === "socket" || i.kind === "socket400" || i.kind === "switch"),
  )) {
    if (item.heightMm === null) continue;
    const height = item.heightMm;
    const length = wallLength(item.wallId);
    const sides = [
      { wall: neighbourWall(layout, item.wallId, "start"), distance: item.alongMm, atEnd: true },
      {
        wall: neighbourWall(layout, item.wallId, "end"),
        distance: length - item.alongMm,
        atEnd: false,
      },
    ];
    for (const side of sides) {
      if (!side.wall || side.wall === item.wallId) continue;
      const wallMm = wallLength(side.wall);
      const cover = placed.find(
        (u) =>
          u.wallId === side.wall &&
          (side.atEnd ? unitEnd(u) >= wallMm - 1 : u.alongMm <= 1) &&
          u.depthMm > side.distance &&
          height >= u.bottomMm &&
          height <= u.topMm,
      );
      if (!cover) continue;
      const name = installationName(item);
      add(
        cover,
        `${cover.unit.id}-${item.id}-corner-cover`,
        "warning",
        `${name} za zabudową sąsiedniej ściany`,
        `${name} na ścianie ${item.wallId} (${item.alongMm} mm od lewego końca, wysokość ${height} mm) wypada ${Math.round(side.distance)} mm od narożnika, a ${named(cover)} ze ściany ${side.wall} ma ${cover.depthMm} mm głębokości — punkt jest za jej bokiem i będzie nieosiągalny. Przenieś go dalej od narożnika albo zmień układ zabudowy.`,
        side.distance,
        [item.id],
      );
    }
  }

  // Zlew a przyłącza: szafka pod zlewozmywak ma stać nad wodą i kanalizacją (do 150 mm obok).
  for (const wall of layout.walls) {
    const sinks = placed.filter(
      (u) => u.wallId === wall.id && u.level === "floor" && /zlew/i.test(u.unit.label),
    );
    if (!sinks.length) continue;
    for (const pipe of layout.installations) {
      if (pipe.wallId !== wall.id || isFloorPoint(pipe)) continue;
      if (pipe.kind !== "water" && pipe.kind !== "waste") continue;
      const reach = (u: PlacedUnit) =>
        Math.max(0, u.alongMm - pipe.alongMm, pipe.alongMm - unitEnd(u));
      const sink = sinks.reduce((a, b) => (reach(b) < reach(a) ? b : a));
      if (reach(sink) <= SINK_REACH_MM) continue;
      add(
        sink,
        `${sink.unit.id}-${pipe.id}-sink-reach`,
        "warning",
        "Przyłącze poza szafką zlewową",
        `${INSTALLATION_NAMES[pipe.kind]} (${pipe.alongMm} mm od lewego końca ściany ${wall.id}) wypada ${Math.round(reach(sink))} mm od ${genitiveWith(sink)} (${sink.alongMm}–${unitEnd(sink)} mm) — zlew nie stanie nad przyłączem. Przesuń szafkę zlewową albo zaplanuj przedłużenie instalacji.`,
        reach(sink),
        [pipe.id],
      );
    }
  }

  // Narożnik a poziomy: szafa / słupek stojący w rogu zajmuje też początek sąsiedniej ściany —
  // szafka wisząca albo lustro, które tam wiszą na tej samej wysokości, schowałyby się za jego bokiem
  // (test 6.1). Ciągi tego samego poziomu sprawdza wyżej "Szafki kolidują w narożniku".
  const behindCorner = (tall: PlacedUnit, hanging: PlacedUnit, cornerWall: string) => {
    const reach = tall.depthMm + (tall.unit.open ? 0 : FRONT_MM);
    const start = hanging.wallId === cornerWall ? hanging.alongMm : null;
    const end =
      hanging.wallId === cornerWall ? null : wallLength(hanging.wallId) - unitEnd(hanging);
    const overlap = start !== null ? reach - start : reach - end!;
    if (overlap <= 0.5) return;
    add(
      hanging,
      `${hanging.unit.id}-${tall.unit.id}-behind-corner`,
      "critical",
      "Wchodzi za bok mebla w narożniku",
      `${named(hanging)} (ściana ${hanging.wallId}, ${hanging.alongMm}–${unitEnd(hanging)} mm, wisi na ${hanging.bottomMm}–${hanging.topMm} mm) wchodzi ${Math.round(overlap)} mm za bok: ${named(tall)} stoi w narożniku na ścianie ${tall.wallId} i zajmuje ${reach} mm sąsiedniej ściany (do wysokości ${tall.topMm} mm). Odsuń ${hanging.unit.label.toLocaleLowerCase("pl")} od narożnika co najmniej o ${reach} mm albo zwęź.`,
      overlap,
    );
  };
  for (const wall of layout.walls) {
    const previous = neighbourWall(layout, wall.id, "start");
    if (!previous) continue;
    const previousLength = wallLength(previous);
    const meets = (a: PlacedUnit, b: PlacedUnit) =>
      a.topMm > b.bottomMm + 0.5 && b.topMm > a.bottomMm + 0.5;
    const standing = placed.filter((u) => u.level === "floor" && !u.armOf);
    const hanging = placed.filter((u) => u.level === "upper");
    // Wysoki mebel na końcu poprzedniej ściany, wiszące na początku tej ściany.
    for (const tall of standing.filter((u) => u.wallId === previous)) {
      for (const up of hanging.filter((u) => u.wallId === wall.id && meets(tall, u))) {
        if (unitEnd(tall) > previousLength - up.depthMm + 0.5) behindCorner(tall, up, wall.id);
      }
    }
    // Wysoki mebel na początku tej ściany, wiszące na końcu poprzedniej.
    for (const tall of standing.filter((u) => u.wallId === wall.id)) {
      for (const up of hanging.filter((u) => u.wallId === previous && meets(tall, u))) {
        if (tall.alongMm < up.depthMm - 0.5) behindCorner(tall, up, wall.id);
      }
    }
  }
  return warnings;
}

function installationVsUnit(
  item: Installation,
  unit: PlacedUnit,
  counters: LayoutPlacement["counters"],
  add: (
    unit: PlacedUnit,
    key: string,
    severity: RedFlagWarning["severity"],
    title: string,
    description: string,
    valueMm: number,
    related?: string[],
  ) => void,
  /** Nazwa szafki w narzędniku z numerem ("za szafką dolną 03"). */
  behind: (unit: PlacedUnit) => string = (u) => instrumental(u.unit.label),
  /** Nazwa szafki z numerem ("Szafka dolna 05") w opisach, które ją wskazują. */
  called: (unit: PlacedUnit) => string = (u) => u.unit.label,
) {
  const name = installationName(item);
  const key = `${unit.unit.id}-${item.id}`;
  const height = item.heightMm ?? 0;
  const vertical = (from: number, to: number) => overlaps(unit.bottomMm, unit.topMm, from, to);
  const span = (from: number, to: number) => overlaps(unit.alongMm, unitEnd(unit), from, to);

  if (item.kind === "riser") {
    const box = riserBox(item);
    if (span(box.from, box.to)) {
      add(
        unit,
        key,
        "critical",
        item.gas ? "Pion gazowy koliduje z korpusem" : "Pion koliduje z korpusem",
        item.gas
          ? `${name} na ${item.alongMm} mm od lewego końca ściany ${item.wallId} trafia w ${called(unit)} — wytnij plecy lub bok albo skróć szafkę, zachowując odstęp od rury i dostęp do instalacji gazowej.`
          : `${name} na ${item.alongMm} mm od lewego końca ściany ${item.wallId} trafia w ${called(unit)} — wytnij plecy/bok albo zaplanuj obudowę pionu.`,
        item.alongMm,
        [item.id],
      );
    }
    return;
  }
  if (item.kind === "pipe") {
    const end = item.toAlongMm ?? item.alongMm;
    const top = item.toHeightMm ?? height;
    if (
      span(Math.min(item.alongMm, end) - 1, Math.max(item.alongMm, end) + 1) &&
      vertical(Math.min(height, top) - 1, Math.max(height, top) + 1) &&
      (item.protrudeMm ?? 0) > 0
    ) {
      add(
        unit,
        key,
        "critical",
        "Rura koliduje z korpusem",
        `${name} wystaje ${item.protrudeMm} mm od ściany za ${behind(unit)} — korpus nie dosunie się do ściany.`,
        item.protrudeMm ?? 0,
        [item.id],
      );
    }
    return;
  }
  if (item.kind === "vent" || item.kind === "radiator" || item.kind === "hood") {
    const width = item.widthMm ?? 400;
    const size = item.sizeHeightMm ?? 150;
    if (
      item.kind !== "hood" &&
      span(item.alongMm, item.alongMm + width) &&
      vertical(height, height + size)
    ) {
      add(
        unit,
        key,
        "warning",
        item.kind === "vent" ? "Szafka zasłania kratkę wentylacyjną" : "Szafka zasłania grzejnik",
        item.kind === "vent"
          ? `${called(unit)} zasłania kratkę — przesuń szafkę albo wytnij otwór z kratką.`
          : `${called(unit)} stoi przed grzejnikiem — zaplanuj kratkę w blacie i w cokole.`,
        item.alongMm,
        [item.id],
      );
    }
    return;
  }
  // Punkty: gniazdka, włączniki, przyłącza. Punkt na styku dwóch szafek należy do jednej
  // (tej, która się w nim zaczyna) — bez dwóch takich samych uwag.
  if (item.alongMm < unit.alongMm - 0.5 || item.alongMm >= unitEnd(unit) - 0.5) return;
  const socket = item.kind === "socket" || item.kind === "socket400";
  if (
    socket &&
    unit.level === "floor" &&
    height < unit.topMm &&
    /zmywar|piekarn|lod[óo]w/i.test(unit.unit.label)
  ) {
    add(
      unit,
      `${key}-appliance`,
      "warning",
      "Gniazdko za urządzeniem do zabudowy",
      `${name} na wysokości ${height} mm wypada za ${behind(unit)} — przenieś je do sąsiedniej szafki.`,
      height,
      [item.id],
    );
  }
  // Szafa, garderoba, zabudowa wnękowa: gniazdko na tylnej ścianie zostaje za korpusem.
  if (
    socket &&
    unit.level === "floor" &&
    height < unit.topMm &&
    ["wardrobe", "built-in", "slope-wardrobe"].includes(unit.unit.type)
  ) {
    add(
      unit,
      `${key}-wardrobe`,
      "warning",
      "Gniazdko za szafą",
      `${name} (${item.alongMm} mm od lewego końca ściany ${item.wallId}, na wysokości ${height} mm) jest za ${behind(unit)} — wytnij otwór w plecach albo zaplanuj gniazdko we wnętrzu szafy.`,
      height,
      [item.id],
    );
  }
  // Blat należy do szafek dolnych: wiszący mebel nad tym samym miejscem nie powtarza uwagi.
  const piece =
    unit.level === "floor"
      ? counters.find(
          (c) => c.wallId === unit.wallId && item.alongMm >= c.fromMm && item.alongMm <= c.toMm,
        )
      : undefined;
  if (socket && piece && height > piece.bottomMm - 30 && height < counterTop(piece) + 50) {
    add(
      unit,
      `${key}-counter`,
      "warning",
      "Gniazdko na wysokości blatu",
      `${name} na ${height} mm trafia w krawędź blatu (${piece.bottomMm}–${counterTop(piece)} mm).`,
      height,
      [item.id],
    );
  }
  const nearSide =
    Math.min(Math.abs(item.alongMm - unit.alongMm), Math.abs(item.alongMm - unitEnd(unit))) <
    BOARD_MM + 20;
  if (socket && nearSide && height < unit.topMm && height > unit.bottomMm) {
    add(
      unit,
      `${key}-side`,
      "warning",
      "Gniazdko trafia w bok szafki",
      `${name} jest ${Math.round(Math.min(Math.abs(item.alongMm - unit.alongMm), Math.abs(item.alongMm - unitEnd(unit))))} mm od boku ${called(unit)}.`,
      item.alongMm,
      [item.id],
    );
  }
  // Wystające zawory i przyłącza a szuflady.
  let drawers = false;
  if (!socket && item.kind !== "switch" && (item.protrudeMm ?? 0) > 0 && unit.level === "floor") {
    const stack = Math.max(0, ...getDrawerGroups(unit.unit).map((group) => group.topMm));
    drawers = height < stack;
    if (drawers) {
      add(
        unit,
        `${key}-drawers`,
        "warning",
        "Szuflady kolidują z przyłączem",
        `${name} wystaje ${item.protrudeMm} mm na wysokości ${height} mm, w strefie szuflad ${called(unit)} — zaplanuj skrócone szuflady lub szafkę z drzwiami.`,
        height,
        [item.id],
      );
    }
  }
  // Woda, odpływ i gaz za korpusem: otwór w plecach (informacja dla warsztatu).
  const pipework = item.kind === "water" || item.kind === "waste" || item.kind === "gas";
  if (pipework && !drawers && (item.heightMm === null || vertical(height - 1, height + 1))) {
    const at = item.heightMm === null ? "wysokość nie podana" : `na wysokości ${height} mm`;
    add(
      unit,
      `${key}-behind`,
      "warning",
      `${name} za szafką — otwór w plecach`,
      `${name} (${item.alongMm} mm od lewego końca ściany ${item.wallId}, ${at}) jest za ${behind(unit)} — wytnij otwór w plecach${item.kind === "gas" ? " i zapewnij dostęp do zaworu gazu" : ""}.`,
      item.heightMm ?? item.alongMm,
      [item.id],
    );
  }
}
