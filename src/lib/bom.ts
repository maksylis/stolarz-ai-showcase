import { getCabinetSolids, solidOutline, type Solid } from "./cabinet-geometry";
import { BACK_MM, BOARD_MM, COUNTERTOP_OVERHANG_MM, FRONT_MM } from "./construction";
import { getCabinetUnits, getInteriorLayout, hoodStyle, plinthHeight, type CabinetUnit } from "./furniture";
import { getRoomLayout } from "./layout";
import { islandFillers, type IslandFiller } from "./layout-island";
import { placeFurniture, plinthRuns, wallRowUnits } from "./layout-placement";
import type { MeasurementProject } from "./measurements";

export interface BomPanel {
  name: string;
  /** Wzdłuż: wysokość boku, szerokość wieńca i półki; front: szerokość × wysokość. */
  lengthMm: number;
  widthMm: number;
  thicknessMm: number;
  count: number;
  note?: string;
}

export interface Bom {
  /** Płyta korpusowa 18 mm. */
  boards: BomPanel[];
  /** Plecy HDF 3 mm. */
  backs: BomPanel[];
  fronts: { panels: BomPanel[]; doors: number; drawerFronts: number; areaM2: number };
  counter: {
    pieces: Array<{ lengthMm: number; depthMm: number }>;
    lengthMm: number;
    areaM2: number;
  };
  hardware: {
    hinges: number;
    drawerSlides: number;
    legs: number;
    plinthMm: number;
    rods: number;
    rodLengthMm: number;
    /** Drzwi przesuwne: liczba skrzydeł i długość kompletu prowadnic (górna + dolna, na szerokość szafy). */
    slidingPanels: number;
    slidingTrackMm: number;
  };
  /** Listwy cokołowe ścian (z układu): ściana, wysokość × długość. */
  plinths: Array<{ wallId: string; heightMm: number; lengthMm: number }>;
  /** Zastrzeżenia do sprawdzenia przed zamówieniem. */
  notes: string[];
}

/** Zawiasy puszkowe na skrzydło wg wysokości frontu. */
export const hingesFor = (heightMm: number) =>
  heightMm <= 900 ? 2 : heightMm <= 1600 ? 3 : heightMm <= 2000 ? 4 : 5;

const DISHWASHER = /zmywar/i;
const round = Math.round;

/** Meble tak, jak stoją na rysunkach: z blatem ciągu i plecami wyspy. */
function projectUnits(project: MeasurementProject) {
  const layout = getRoomLayout(project);
  if (!layout) {
    const units = getCabinetUnits(project);
    return {
      units,
      counters: units
        .filter((unit) => unit.countertop)
        .map((unit) => ({
          lengthMm: unit.dimensions.widthMm,
          depthMm: unit.dimensions.depthMm + FRONT_MM + COUNTERTOP_OVERHANG_MM,
        })),
      plinths: [],
      fillers: [] as IslandFiller[],
      islandPlinths: [] as Array<{ heightMm: number; lengthMm: number }>,
    };
  }
  const placement = placeFurniture(project, layout);
  const island = placement.island;
  return {
    units: [
      ...layout.walls.flatMap((wall) => wallRowUnits(placement, wall.id)),
      ...(island?.units.map((unit) => unit.unit) ?? []),
      ...placement.unassigned,
    ],
    counters: [
      ...placement.counters.map((piece) => ({
        lengthMm: round(piece.toMm - piece.fromMm),
        depthMm: piece.depthMm,
      })),
      ...(island ? [{ lengthMm: island.lengthMm, depthMm: round(island.layers.counterEnd) }] : []),
    ],
    plinths: plinthRuns(placement).map((run) => ({
      wallId: run.wallId,
      heightMm: run.heightMm,
      lengthMm: round(run.toMm - run.fromMm),
    })),
    fillers: island ? islandFillers(island) : [],
    islandPlinths:
      island && island.plinthMm > 0
        ? (island.island.twoSided ? [0, 1] : [0]).map(() => ({
            heightMm: round(island.plinthMm),
            lengthMm: round(island.lengthMm),
          }))
        : [],
  };
}

const span = ([a, b]: [number, number]) => round(b - a);

/** Pole wielokąta (wzór Gaussa), mm². */
const polygonArea = (points: Array<[number, number]>) =>
  Math.abs(
    points.reduce((sum, [x1, y1], i) => {
      const [x2, y2] = points[(i + 1) % points.length]!;
      return sum + x1 * y2 - x2 * y1;
    }, 0),
  ) / 2;

function boardOf(solid: Solid, desk = false): Omit<BomPanel, "count"> | null {
  const panel = (name: string, lengthMm: number, widthMm: number, note?: string) => ({
    name,
    lengthMm,
    widthMm,
    thicknessMm: BOARD_MM,
    ...(note ? { note } : {}),
  });
  const cut = solid.profile ? "docinane pod skos" : undefined;
  switch (solid.type) {
    case "side":
      return panel("Bok", span(solid.y), span(solid.z), cut);
    case "divider":
      return panel("Przegroda", span(solid.y), span(solid.z), cut);
    case "shelf":
      return panel("Półka", span(solid.x), span(solid.z), cut);
    case "rail":
      return panel("Blenda tylna biurka", span(solid.x), span(solid.y));
    // Lustro: płyta pod lustro; samo szkło zamawia się u szklarza (wymiar ten sam).
    case "panel":
      return panel("Płyta pod lustro", span(solid.y), span(solid.x), "lustro zamówić osobno");
    case "bottom":
      return panel("Wieniec dolny", span(solid.x), span(solid.z));
    case "top": {
      if (desk) return panel("Blat biurka", span(solid.x), span(solid.z));
      if (!solid.sloped) return panel("Wieniec górny", span(solid.x), span(solid.z));
      const [, , c, d] = solidOutline(solid);
      return panel(
        "Wieniec skośny",
        round(Math.hypot(c![0] - d![0], c![1] - d![1])),
        span(solid.z),
        "cięcie pod kątem na obu końcach",
      );
    }
    default:
      return null;
  }
}

function add(list: BomPanel[], panel: Omit<BomPanel, "count">) {
  const same = list.find(
    (entry) =>
      entry.name === panel.name &&
      entry.lengthMm === panel.lengthMm &&
      entry.widthMm === panel.widthMm &&
      entry.thicknessMm === panel.thicknessMm &&
      entry.note === panel.note,
  );
  if (same) same.count += 1;
  else list.push({ ...panel, count: 1 });
}

/** Wstępne zestawienie płyt, frontów, blatu i okuć z tych samych brył co rysunki. */
export function buildBom(project: MeasurementProject): Bom {
  const { units, counters, plinths, fillers, islandPlinths } = projectUnits(project);
  const boards: BomPanel[] = [];
  const backs: BomPanel[] = [];
  const fronts: BomPanel[] = [];
  const hardware = {
    hinges: 0,
    drawerSlides: 0,
    legs: 0,
    plinthMm: 0,
    rods: 0,
    rodLengthMm: 0,
    slidingPanels: 0,
    slidingTrackMm: 0,
  };
  let doors = 0;
  // Fronty docięte pod skos: pole prostokąta do cięcia minus rzeczywiste pole skrzydła.
  let slopeOffcutM2 = 0;
  let drawerFronts = 0;
  let innerDrawers = 0;
  let dishwashers = 0;
  let noPlinth = 0;

  const standsOnFloor = (unit: CabinetUnit) =>
    unit.kind !== "upper" &&
    (unit.countertop ||
      unit.type === "kitchen-base" ||
      unit.type === "kitchen-tall" ||
      plinthHeight(unit) > 0);

  for (const unit of units) {
    // Okap kominowy to sprzęt AGD: bez płyt, frontów i okuć.
    if (hoodStyle(unit) === "chimney") continue;
    const { widthMm, heightMm } = unit.dimensions;
    const floor = standsOnFloor(unit);
    if (floor) hardware.plinthMm += widthMm;
    // Zmywarka do zabudowy to sprzęt: tylko front.
    if (DISHWASHER.test(unit.label)) {
      dishwashers += 1;
      add(fronts, {
        name: "Front zmywarki",
        lengthMm: widthMm,
        widthMm: heightMm - plinthHeight(unit),
        thicknessMm: FRONT_MM,
      });
      doors += 1;
      continue;
    }
    if (floor) {
      hardware.legs += widthMm > 800 ? 6 : 4;
      if (!plinthHeight(unit)) noPlinth += 1;
    }
    // Blendy boczne ("po bokach blendy po 30"): osobne sztuki obok korpusu.
    const sideBlenda = unit.interior.details?.find((detail) =>
      /blend\p{L}*\s+boczn/iu.test(detail.name),
    );
    if (sideBlenda && Number(sideBlenda.size) > 0) {
      for (let i = 0; i < (sideBlenda.count ?? 2); i += 1) {
        add(boards, {
          name: "Blenda boczna",
          lengthMm: heightMm,
          widthMm: Number(sideBlenda.size),
          thicknessMm: BOARD_MM,
        });
      }
    }
    if (unit.slidingDoors && !unit.open) hardware.slidingTrackMm += widthMm;
    const frontsBefore = drawerFronts;
    for (const solid of getCabinetSolids(unit)) {
      const board = boardOf(solid, unit.type === "desk");
      if (board) add(boards, board);
      else if (solid.type === "back") {
        const visible = Boolean(unit.finishedBack);
        add(visible ? boards : backs, {
          name: visible ? "Plecy widoczne (płyta)" : "Plecy HDF",
          lengthMm: span(solid.x),
          widthMm: span(solid.y),
          thicknessMm: visible ? BOARD_MM : BACK_MM,
          ...(solid.profile ? { note: "docinane pod skos" } : {}),
        });
      } else if (solid.type === "door" || solid.type === "drawer-front") {
        const drawer = solid.type === "drawer-front";
        if (solid.profile)
          slopeOffcutM2 +=
            (span(solid.x) * span(solid.y) -
              polygonArea(solidOutline(solid) as Array<[number, number]>)) /
            1e6;
        add(fronts, {
          name: drawer
            ? "Czoło szuflady"
            : solid.part?.track !== undefined
              ? "Skrzydło przesuwne"
              : "Skrzydło",
          lengthMm: span(solid.x),
          widthMm: span(solid.y),
          thicknessMm: FRONT_MM,
          ...(solid.profile ? { note: "docinane pod skos" } : {}),
        });
        if (drawer) {
          drawerFronts += 1;
          hardware.drawerSlides += 1;
        } else if (solid.part?.track !== undefined) {
          // Drzwi przesuwne: bez zawiasów; prowadnice liczone na szerokość szafy (niżej).
          doors += 1;
          hardware.slidingPanels += 1;
        } else {
          doors += 1;
          hardware.hinges += hingesFor(span(solid.y));
        }
      } else if (solid.type === "rod") {
        hardware.rods += 1;
        hardware.rodLengthMm += span(solid.x);
      }
    }
    // Szuflady bez własnego czoła (za drzwiami przesuwnymi, w zabudowie otwartej): też na prowadnicach.
    const drawers = getInteriorLayout(unit).filter((part) => part.type === "drawer").length;
    const inner = drawers - (drawerFronts - frontsBefore);
    if (inner > 0) {
      innerDrawers += inner;
      hardware.drawerSlides += inner;
    }
  }

  // Korpus wyspy poza szafkami (przyjęta konstrukcja): boki, wieńce, fronty i plecy dopełnień.
  const NOTE = "korpus wyspy (przyjęty)";
  for (const f of fillers) {
    const length = round(f.l1 - f.l0);
    const depth = round(f.k1 - f.k0);
    const height = round(f.y1 - f.y0);
    if (f.part === "carcass") {
      const inner = Math.max(0, length - 2 * BOARD_MM);
      for (let i = 0; i < 2; i += 1)
        add(boards, {
          name: "Bok",
          lengthMm: height,
          widthMm: depth,
          thicknessMm: BOARD_MM,
          note: NOTE,
        });
      for (const name of ["Wieniec dolny", "Wieniec górny"])
        add(boards, { name, lengthMm: inner, widthMm: depth, thicknessMm: BOARD_MM, note: NOTE });
    } else if (f.part === "front") {
      add(fronts, {
        name: "Front wyspy",
        lengthMm: length,
        widthMm: height,
        thicknessMm: FRONT_MM,
        note: NOTE,
      });
    } else {
      add(boards, {
        name: "Plecy widoczne (płyta)",
        lengthMm: length,
        widthMm: height,
        thicknessMm: BOARD_MM,
        note: NOTE,
      });
    }
  }
  const islandPlinthList = islandPlinths.map((p) => ({ wallId: "wyspa", ...p }));

  const area = (list: Array<{ lengthMm: number; widthMm: number; count: number }>) =>
    list.reduce((sum, p) => sum + (p.lengthMm * p.widthMm * p.count) / 1e6, 0);
  const assumed = project.measurements.filter(
    (item) => item.dimensions && (item.assumedDepth || item.assumedSize),
  ).length;
  const notes = [
    ...(assumed
      ? [`Mebli z przyjętymi wymiarami: ${assumed} — potwierdź przed zamówieniem płyt.`]
      : []),
    ...(noPlinth
      ? [`Mebli bez podanego cokołu: ${noPlinth} — boki policzone na pełną wysokość.`]
      : []),
    ...units
      .filter((unit) => unit.blindFrontMm !== undefined)
      .map(
        (unit) =>
          `${unit.label}: front tylko na części dostępnej (${unit.blindFrontMm} mm) — reszta chowa się za ciągiem sąsiedniej ściany i nie ma drzwi.`,
      ),
    ...(innerDrawers
      ? [`Szuflady wewnętrzne (bez czoła frontowego): ${innerDrawers} — prowadnice są w okuciach.`]
      : []),
    ...(drawerFronts || innerDrawers
      ? ["Skrzynki szuflad nie są wliczone (zależą od systemu prowadnic)."]
      : []),
    ...(dishwashers ? ["Zmywarka: tylko front i cokół, bez korpusu."] : []),
    "Fronty w wymiarach nominalnych — odejmij szczeliny według okuć.",
    "Bez blend narożnych i przyściennych, oklein i naddatków na cięcie (blendy boczne szafy są w zestawieniu).",
  ];
  const lengthMm = counters.reduce((sum, piece) => sum + piece.lengthMm, 0);
  return {
    boards,
    backs,
    fronts: { panels: fronts, doors, drawerFronts, areaM2: area(fronts) - slopeOffcutM2 },
    counter: {
      pieces: counters,
      lengthMm,
      areaM2: counters.reduce((sum, p) => sum + (p.lengthMm * p.depthMm) / 1e6, 0),
    },
    hardware,
    plinths: [...plinths, ...islandPlinthList],
    notes,
  };
}

/** "Cokół · ściana A · 100 × 2900 mm". */
export const plinthLine = (p: Bom["plinths"][number]) =>
  `Cokół · ${p.wallId === "wyspa" ? "wyspa" : `ściana ${p.wallId}`} · ${p.heightMm} × ${p.lengthMm} mm`;

const decimal = (value: number) => value.toFixed(2).replace(".", ",");
const panelLine = (p: BomPanel) =>
  `${p.name} ${p.lengthMm} × ${p.widthMm} — ${p.count} szt.${p.note ? ` (${p.note})` : ""}`;

/** Sekcje zestawienia jako tekst — wspólne dla okna, raportu PDF i schowka. */
export function bomSections(bom: Bom): Array<{ heading: string; lines: string[] }> {
  const { hardware: h, counter, fronts } = bom;
  return [
    { heading: `Płyta ${BOARD_MM} mm (dł × szer)`, lines: bom.boards.map(panelLine) },
    { heading: `Plecy HDF ${BACK_MM} mm`, lines: bom.backs.map(panelLine) },
    {
      heading: `Fronty: ${decimal(fronts.areaM2)} m² · skrzydła ${fronts.doors} · czoła szuflad ${fronts.drawerFronts}`,
      lines: fronts.panels.map(panelLine),
    },
    {
      heading: counter.lengthMm
        ? `Blat: ${counter.lengthMm} mm (${decimal(counter.lengthMm / 1000)} mb) · ${decimal(counter.areaM2)} m²`
        : "Blat",
      lines: counter.pieces.map((p) => `Odcinek ${p.lengthMm} × ${p.depthMm}`),
    },
    {
      heading: "Okucia i akcesoria",
      lines: [
        ...(h.hinges ? [`Zawiasy puszkowe — ${h.hinges} szt.`] : []),
        ...(h.drawerSlides ? [`Prowadnice szuflad — ${h.drawerSlides} kpl.`] : []),
        ...(h.legs ? [`Nóżki regulowane — ${h.legs} szt.`] : []),
        ...(bom.plinths.length
          ? bom.plinths.map(plinthLine)
          : h.plinthMm
            ? [`Cokół — ${decimal(h.plinthMm / 1000)} mb`]
            : []),
        ...(h.rods ? [`Drążki — ${h.rods} szt., razem ${h.rodLengthMm} mm`] : []),
        ...(h.slidingPanels
          ? [
              `System drzwi przesuwnych — ${h.slidingPanels} skrzydła, prowadnice górna i dolna po ${decimal(h.slidingTrackMm / 1000)} mb`,
            ]
          : []),
      ],
    },
  ].filter((section) => section.lines.length);
}

export function bomToText(bom: Bom, title: string): string {
  return [
    `ZESTAWIENIE MATERIAŁÓW (wstępne) — ${title}`,
    ...bomSections(bom).flatMap((section) => ["", section.heading.toUpperCase(), ...section.lines]),
    "",
    ...bom.notes.map((note) => `! ${note}`),
  ].join("\n");
}

/** CSV dla polskiego Excela: średniki, przecinek dziesiętny, znacznik UTF-8. */
export function bomToCsv(bom: Bom): string {
  const cell = (value: string | number) => {
    const text = String(value);
    // Pole zaczynające się od =, +, -, @ arkusz uznałby za formułę.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const panels = (group: string, list: BomPanel[]) =>
    list.map((p) => [group, p.name, p.lengthMm, p.widthMm, p.thicknessMm, p.count, p.note ?? ""]);
  const other = (name: string, count: number | string, note: string) => [
    "Okucia",
    name,
    "",
    "",
    "",
    count,
    note,
  ];
  const h = bom.hardware;
  const rows: Array<Array<string | number>> = [
    ["Grupa", "Element", "Długość mm", "Szerokość mm", "Grubość mm", "Sztuk", "Uwagi"],
    ...panels("Płyta", bom.boards),
    ...panels("HDF", bom.backs),
    ...panels("Front", bom.fronts.panels),
    ...bom.counter.pieces.map((p) => ["Blat", "Blat", p.lengthMm, p.depthMm, 38, 1, ""]),
    ...(h.hinges ? [other("Zawias puszkowy", h.hinges, "szt.")] : []),
    ...(h.drawerSlides ? [other("Prowadnice", h.drawerSlides, "kpl.")] : []),
    ...(h.slidingPanels
      ? [
          other(
            "System drzwi przesuwnych",
            h.slidingPanels,
            `skrzydła; prowadnice górna i dolna po ${decimal(h.slidingTrackMm / 1000)} mb`,
          ),
        ]
      : []),
    ...(h.legs ? [other("Nóżka regulowana", h.legs, "szt.")] : []),
    ...(bom.plinths.length
      ? bom.plinths.map((p) => [
          "Cokół",
          p.wallId === "wyspa" ? "Cokół · wyspa" : `Cokół · ściana ${p.wallId}`,
          p.lengthMm,
          p.heightMm,
          BOARD_MM,
          1,
          "listwa cokołowa",
        ])
      : h.plinthMm
        ? [other("Cokół", decimal(h.plinthMm / 1000), "mb")]
        : []),
    ...(h.rods ? [other("Drążek", h.rods, `razem ${h.rodLengthMm} mm`)] : []),
  ];
  return "﻿" + rows.map((row) => row.map(cell).join(";")).join("\r\n");
}
