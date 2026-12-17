/**
 * Otwory (okna, drzwi) i instalacje na ścianach i w podłodze. Położenie zawsze względem ściany:
 * odległość od jej lewego końca (patrząc ze środka), wysokość od podłogi i odsunięcie od lica.
 */
export interface WindowSill {
  /** Górna krawędź parapetu od podłogi. */
  topMm: number;
  thicknessMm: number;
  /** Wysunięcie poza lico ściany do pomieszczenia. */
  projectionMm: number;
  /** Występ boczny poza wnękę okienną (z każdej strony). */
  sideOverhangMm: number;
}

export interface Opening {
  id: string;
  kind: "window" | "door";
  wallId: string;
  /** Od lewego końca ściany do lewej krawędzi otworu. */
  alongMm: number;
  widthMm: number;
  /** Wysokość otworu; null = nie zmierzono. */
  heightMm: number | null;
  /** Dolna krawędź otworu od podłogi (drzwi: 0). */
  bottomMm: number;
  /** Strona zawiasów skrzydła, patrząc ze środka pomieszczenia. */
  hinge: "left" | "right";
  /** Drzwi: skrzydło otwiera się do pomieszczenia. */
  opensInward: boolean;
  /** Drzwi: szerokość opaski / ościeżnicy. */
  frameMm: number;
  sill: WindowSill | null;
  /** Okno: głębokość wnęki okiennej (od lica ściany do ramy). */
  revealMm: number | null;
  /** Okno: blat wchodzi we wnękę okienną zamiast parapetu. */
  counterInNiche: boolean;
  /** Położenie przyjęte (brak odległości od narożnika w pomiarze). */
  estimated?: boolean;
  /** Okno: dół i wysokość przyjęte standardowo (900 / 1400), nie z pomiaru. */
  assumedHeights?: boolean;
  /** Okno: które z dwóch przyjęto (bez nich — oba, jak w starszych zapisach). */
  assumedBottom?: boolean;
  assumedHeight?: boolean;
  /** Okno: szerokość przyjęta ("zlew pod oknem" bez wymiarów okna). */
  assumedWidth?: boolean;
  /** Drzwi: strona zawiasów lub kierunek otwierania przyjęte (nie padły w nagraniu). */
  assumedSwing?: boolean;
}

export const INSTALLATION_KINDS = [
  "socket",
  "socket400",
  "switch",
  "water",
  "waste",
  "gas",
  "riser",
  "pipe",
  "radiator",
  "vent",
  "hood",
] as const;
export type InstallationKind = (typeof INSTALLATION_KINDS)[number];

export interface Installation {
  id: string;
  kind: InstallationKind;
  /** Ściana odniesienia — także dla punktów w podłodze (np. pod wyspą). */
  wallId: string;
  alongMm: number;
  /** Punkty: środek od podłogi; grzejnik, kratka, rura pozioma: dolna krawędź / oś. */
  heightMm: number | null;
  /** Punkt w podłodze: odległość od lica ściany odniesienia; 0 = na ścianie. */
  floorFromWallMm: number | null;
  /** Ile wystaje od lica ściany / podłogi (wtyczka, zawór, odstanie grzejnika, oś rury). */
  protrudeMm: number | null;
  widthMm: number | null;
  /** Grzejnik, kratka: wysokość elementu. */
  sizeHeightMm: number | null;
  /** Rury i piony. */
  diameterMm: number | null;
  /** Rura: koniec trasy (wzdłuż ściany i wysokość). */
  toAlongMm: number | null;
  toHeightMm: number | null;
  estimated?: boolean;
  /** Wysokość od podłogi przyjęta standardowo (np. włącznik 1050), nie z pomiaru. */
  assumedHeight?: boolean;
  /** Grzejnik: szerokość przyjęta z okna (podane było tylko położenie). */
  assumedWidth?: boolean;
  /** Pion: instalacja gazowa ("pion gazowy"), nie wod-kan. */
  gas?: boolean;
}

/** Nazwa instalacji z rodzajem medium ("Pion gazowy"). */
export const installationName = (item: Pick<Installation, "kind" | "gas">) =>
  item.kind === "riser" && item.gas ? "Pion gazowy" : INSTALLATION_NAMES[item.kind];

export const INSTALLATION_NAMES: Record<InstallationKind, string> = {
  socket: "Gniazdko 230 V",
  socket400: "Gniazdko 400 V (siła)",
  switch: "Włącznik",
  water: "Przyłącze wody",
  waste: "Kanalizacja",
  gas: "Zawór gazu",
  riser: "Pion",
  pipe: "Rura",
  radiator: "Grzejnik",
  vent: "Kratka wentylacyjna",
  hood: "Wylot okapu",
};

/** Krótki znak na rysunku. */
export const INSTALLATION_CODES: Record<InstallationKind, string> = {
  socket: "G",
  socket400: "G400",
  // "Wł", nie "W": na ścianie "W 2600" to wysokość pokoju, a "W 1100" brało się za wymiar.
  switch: "Wł",
  water: "Wd",
  waste: "K",
  gas: "Gaz",
  riser: "Pion",
  pipe: "Rura",
  radiator: "Grz",
  vent: "Wen",
  hood: "Okap",
};

/** Elementy punktowe (mają środek na wysokości od podłogi albo leżą w podłodze). */
export const POINT_KINDS: ReadonlySet<InstallationKind> = new Set([
  "socket",
  "socket400",
  "switch",
  "water",
  "waste",
  "gas",
]);

const num = (value: unknown, min = 0, max = 30000): number | null =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    ? Math.round(value)
    : null;

/** Typowy parapet, gdy nie podano wysunięcia i występu bocznego. */
export const SILL_PROJECTION_MM = 40;
export const SILL_SIDE_MM = 25;

function normalizeSill(value: unknown): WindowSill | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const topMm = num(raw["topMm"], 1);
  if (topMm === null) return null;
  return {
    topMm,
    thicknessMm: num(raw["thicknessMm"]) ?? 20,
    // Bez podanych wymiarów: typowy parapet — 40 mm przed lico ściany, 25 mm na boki otworu.
    projectionMm: num(raw["projectionMm"]) ?? SILL_PROJECTION_MM,
    sideOverhangMm: num(raw["sideOverhangMm"]) ?? SILL_SIDE_MM,
  };
}

export function normalizeOpenings(value: unknown, wallIds: string[]): Opening[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index): Opening[] => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const kind = raw["kind"] === "door" ? "door" : raw["kind"] === "window" ? "window" : null;
    const wallId = typeof raw["wallId"] === "string" ? raw["wallId"] : "";
    const widthMm = num(raw["widthMm"], 1);
    if (!kind || !wallIds.includes(wallId) || widthMm === null) return [];
    return [
      {
        id: typeof raw["id"] === "string" ? raw["id"] : `${kind}-${index + 1}`,
        kind,
        wallId,
        alongMm: num(raw["alongMm"]) ?? 0,
        widthMm,
        heightMm: num(raw["heightMm"], 1),
        bottomMm: kind === "door" ? 0 : (num(raw["bottomMm"]) ?? 0),
        hinge: raw["hinge"] === "right" ? "right" : "left",
        opensInward: raw["opensInward"] !== false,
        frameMm: num(raw["frameMm"]) ?? 0,
        sill: kind === "window" ? normalizeSill(raw["sill"]) : null,
        revealMm: kind === "window" ? num(raw["revealMm"]) : null,
        counterInNiche: kind === "window" && raw["counterInNiche"] === true,
        ...(raw["estimated"] === true ? { estimated: true } : {}),
        ...(kind === "window" && raw["assumedHeights"] === true ? { assumedHeights: true } : {}),
        ...(kind === "window" && raw["assumedBottom"] === true ? { assumedBottom: true } : {}),
        ...(kind === "window" && raw["assumedHeight"] === true ? { assumedHeight: true } : {}),
        ...(kind === "window" && raw["assumedWidth"] === true ? { assumedWidth: true } : {}),
        ...(kind === "door" && raw["assumedSwing"] === true ? { assumedSwing: true } : {}),
      },
    ];
  });
}

export function normalizeInstallations(value: unknown, wallIds: string[]): Installation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index): Installation[] => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const kind = INSTALLATION_KINDS.find((item) => item === raw["kind"]);
    const wallId = typeof raw["wallId"] === "string" ? raw["wallId"] : "";
    if (!kind || !wallIds.includes(wallId)) return [];
    return [
      {
        id: typeof raw["id"] === "string" ? raw["id"] : `${kind}-${index + 1}`,
        kind,
        wallId,
        alongMm: num(raw["alongMm"]) ?? 0,
        heightMm: num(raw["heightMm"]),
        floorFromWallMm: num(raw["floorFromWallMm"]),
        protrudeMm: num(raw["protrudeMm"]),
        widthMm: num(raw["widthMm"], 1),
        sizeHeightMm: num(raw["sizeHeightMm"], 1),
        diameterMm: num(raw["diameterMm"], 1),
        toAlongMm: num(raw["toAlongMm"]),
        toHeightMm: num(raw["toHeightMm"]),
        ...(raw["estimated"] === true ? { estimated: true } : {}),
        ...(raw["assumedHeight"] === true ? { assumedHeight: true } : {}),
        ...(raw["assumedWidth"] === true ? { assumedWidth: true } : {}),
        ...(kind === "riser" && raw["gas"] === true ? { gas: true } : {}),
      },
    ];
  });
}

/** Punkt w podłodze (np. przyłącze pod wyspą). */
/**
 * Ślad pionu wzdłuż ściany i od jej lica: obudowa prostokątna (szerokość × głębokość, od lewej
 * krawędzi) albo rura okrągła (oś w alongMm).
 */
/** Przyjęta średnica pionu gazowego, gdy nie padła. */
export const GAS_RISER_MM = 40;

export function riserBox(item: Installation): { from: number; to: number; depth: number } {
  if (item.widthMm !== null)
    return {
      from: item.alongMm,
      to: item.alongMm + item.widthMm,
      depth: item.protrudeMm ?? item.widthMm,
    };
  // Pion kanalizacyjny ok. 110 mm; gazowy to cienka rura stalowa (przyjęte 40 mm).
  const diameter = item.diameterMm ?? (item.gas ? GAS_RISER_MM : 110);
  return {
    from: item.alongMm - diameter / 2,
    to: item.alongMm + diameter / 2,
    depth: Math.max(diameter, item.protrudeMm ?? diameter),
  };
}

export const isFloorPoint = (item: Installation) =>
  POINT_KINDS.has(item.kind) && item.floorFromWallMm !== null && item.floorFromWallMm > 0;

/** Krótki opis do listy i tabeli. */
export function describeOpening(opening: Opening): string {
  const name = opening.kind === "window" ? "Okno" : "Drzwi";
  const size = `${opening.widthMm}${opening.heightMm ? ` × ${opening.heightMm}` : ""}`;
  const sill = opening.sill ? ` · parapet ${opening.sill.topMm}` : "";
  const bottom = opening.kind === "window" ? ` · dół ${opening.bottomMm}` : "";
  return `${name} ${size} mm · ściana ${opening.wallId}, od ${opening.alongMm}${bottom}${sill}`;
}

export function describeInstallation(item: Installation): string {
  const where = isFloorPoint(item)
    ? `w podłodze ${item.floorFromWallMm} od ściany ${item.wallId}, od ${item.alongMm}`
    : `ściana ${item.wallId}, od ${item.alongMm}${item.heightMm !== null ? `, wys. ${item.heightMm}` : ""}`;
  if (item.kind === "riser") {
    const box =
      item.widthMm !== null
        ? ` ${item.widthMm} × ${riserBox(item).depth}`
        : item.diameterMm
          ? ` Ø ${item.diameterMm}`
          : "";
    return `${installationName(item)}${box} · ściana ${item.wallId}, od ${item.alongMm} · podłoga–sufit`;
  }
  const size =
    item.kind === "radiator" || item.kind === "vent" || item.kind === "hood"
      ? ` · ${item.widthMm ?? "?"} × ${item.sizeHeightMm ?? "?"}`
      : item.diameterMm
        ? ` · Ø ${item.diameterMm}`
        : "";
  return `${INSTALLATION_NAMES[item.kind]}${size} · ${where}`;
}

/**
 * Rzędy opisów, żeby napisy bliskich punktów się nie nakładały: kolejny opis trafia do
 * pierwszego rzędu, w którym najbliższy napis jest dalej niż `gap` (w jednostkach rysunku).
 */
export function labelRows(positions: number[], gap: number): number[] {
  const order = positions.map((x, index) => ({ x, index })).sort((a, b) => a.x - b.x);
  const last: number[] = [];
  const rows = new Array<number>(positions.length).fill(0);
  for (const { x, index } of order) {
    let row = 0;
    while (last[row] !== undefined && x - last[row]! < gap) row += 1;
    last[row] = x;
    rows[index] = row;
  }
  return rows;
}

/**
 * Odchyłka powierzchni zmierzona w punkcie. Ściana: na wysokości od podłogi, + wybrzuszenie do
 * środka pomieszczenia, − wklęśnięcie (ściana ucieka). Podłoga: punkt wzdłuż ściany odniesienia
 * i od jej lica (także pod wyspą), + wzniesienie, − spadek względem poziomu bazowego 0.
 */
export interface SurfaceDeviation {
  id: string;
  surface: "wall" | "floor";
  wallId: string;
  alongMm: number;
  heightMm: number | null;
  floorFromWallMm: number | null;
  valueMm: number;
}

/** Szybkie wysokości pomiaru pionu ściany (ustalone z warsztatem). */
export const WALL_HEIGHT_PRESETS = [
  { label: "Dół", heightMm: 100 },
  { label: "Środek", heightMm: 1200 },
  { label: "Góra", heightMm: 2200 },
] as const;

const signed = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 300
    ? Math.round(value)
    : null;

export function normalizeDeviations(value: unknown, wallIds: string[]): SurfaceDeviation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index): SurfaceDeviation[] => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const surface =
      raw["surface"] === "floor" ? "floor" : raw["surface"] === "wall" ? "wall" : null;
    const wallId = typeof raw["wallId"] === "string" ? raw["wallId"] : "";
    const valueMm = signed(raw["valueMm"]);
    if (!surface || !wallIds.includes(wallId) || valueMm === null) return [];
    return [
      {
        id: typeof raw["id"] === "string" ? raw["id"] : `odchylka-${index + 1}`,
        surface,
        wallId,
        alongMm: num(raw["alongMm"]) ?? 0,
        heightMm: surface === "wall" ? (num(raw["heightMm"]) ?? 1200) : null,
        floorFromWallMm: surface === "floor" ? (num(raw["floorFromWallMm"]) ?? 0) : null,
        valueMm,
      },
    ];
  });
}

export const formatSigned = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}`;

export function describeDeviation(
  item: Pick<SurfaceDeviation, "surface" | "alongMm" | "heightMm" | "valueMm"> & {
    wallId?: string;
    floorFromWallMm?: number | null;
  },
  owner?: string,
): string {
  const where = owner ?? `ściana ${item.wallId}`;
  return item.surface === "wall"
    ? `Pion: ${formatSigned(item.valueMm)} mm · ${where}, od ${item.alongMm}, wys. ${item.heightMm}`
    : `Podłoga: ${formatSigned(item.valueMm)} mm · ${where}, od ${item.alongMm}${item.floorFromWallMm ? `, ${item.floorFromWallMm} od ściany` : ""}`;
}

/**
 * Odległość (px rysunku) numeru szafki od jej górnej krawędzi na rozwinięciu ściany. Zwykle 10;
 * gdy znacznik punktu instalacji (kwadrat 6 px) wchodzi na numer — numer schodzi pod znaczniki
 * (np. kanalizacja na 550 za szafką pod umywalkę 650).
 */
export function unitNumberDrop(
  unit: { fromMm: number; toMm: number; topMm: number; bottomMm: number },
  points: ReadonlyArray<Pick<Installation, "kind" | "alongMm" | "heightMm">>,
  scale: number,
): number {
  const center = ((unit.fromMm + unit.toMm) / 2) * scale;
  const below = points
    .filter((p) => POINT_KINDS.has(p.kind) && Math.abs(p.alongMm * scale - center) < 10)
    .map((p) => (unit.topMm - (p.heightMm ?? 0)) * scale)
    .sort((a, b) => a - b);
  let drop = 10;
  // Numer zajmuje od drop−7 do drop+1, znacznik od d−3 do d+3.
  for (const d of below) if (d + 3 > drop - 7 && d - 3 < drop + 1) drop = d + 3 + 8;
  return drop <= (unit.topMm - unit.bottomMm) * scale - 2 ? drop : 10;
}

/**
 * Legenda skrótów na rzucie (O, D, G, Wd, K…): tylko te, które są na rysunku. Klient nie widzi
 * instalacji, więc jego legenda ma same otwory.
 */
export function planLegend(
  layout: { openings: Opening[]; installations: Installation[] },
  client = false,
): string[] {
  const entries = new Map<string, string>();
  for (const opening of layout.openings)
    entries.set(opening.kind === "window" ? "O" : "D", opening.kind === "window" ? "okno" : "drzwi");
  if (!client)
    for (const item of layout.installations)
      {
      const name = INSTALLATION_NAMES[item.kind];
      entries.set(INSTALLATION_CODES[item.kind], name.charAt(0).toLocaleLowerCase("pl") + name.slice(1));
    }
  return [...entries].map(([code, name]) => `${code} ${name}`);
}
