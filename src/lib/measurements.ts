import { MAX_CABINET_DEPTH_MM } from "./construction";
import { furnitureSpec } from "./furniture-type";
import { defaultDepthMm } from "./default-depth";
import { convertLegacy, deriveLegacyLayout, normalizeLayout, type RoomLayout } from "./layout";
import { layoutWarnings, LOW_OUTLET_ADVICE } from "./layout-audit";
import { missingSolidWarning, shelfWarnings } from "./shelf-audit";
import { roomHeightMm, slopeWarnings } from "./slope-audit";
import { surfaceWarnings } from "./layout-audit-surface";
import { placeFurniture } from "./layout-placement";
import { normalizeSlope, solveSlope, type FurnitureSlope } from "./slope";

export type FloorPlanType = "kitchen" | "wardrobe";
export type ProjectIconType = FloorPlanType;
export type MeasurementMode = "room" | "furniture";
export interface FurnitureDimensions {
  /** Przy skosie: W_max (wysoka strona). */
  heightMm: number;
  widthMm: number;
  depthMm: number;
  /** Szafa pod skosem — patrz slope.ts. */
  slope?: FurnitureSlope;
}

export type CountKind = "drawers" | "shelves" | "rods";
export type ShelfLayout = "even" | "from_bottom" | "from_top";

/** Jedna kolumna (sekcja) wnętrza mebla, liczona od lewej. */
export interface InteriorColumn {
  /** Wolny wymiar/parametr kolejnych sztuk ("" = brak), np. "873 × 560". */
  shelvesSizes?: string[];
  /** Brak = "even" (równo w dostępnej przestrzeni). */
  shelvesLayout?: Exclude<ShelfLayout, "even">;
  shelvesSpacingMm?: number;
  /** Półki tylko w części sekcji ("nad drążkiem równo dwie półki"). */
  shelvesZone?: "above_rod" | "below_rod" | "above_drawers";
  /** Od podłogi (szafki wiszące: od spodu szafki) do spodu półki; null = wg układu. */
  shelvesHeights?: Array<number | null>;
  rodsSizes?: string[];
  /** Oś drążka od podłogi (szafki wiszące: od spodu szafki); null = automatycznie. */
  rodsHeights?: Array<number | null>;
  drawersSizes?: string[];
  /** null = kolumny dzielą pozostałą szerokość po równo. */
  widthMm: number | null;
  shelves: number;
  rods: number;
  drawers: number;
  /** Tylko gdy podana; inaczej wysokość szuflady wylicza układ. */
  drawerHeightMm?: number;
  /** Różne wysokości kolejnych szuflad (od dołu); null = automatycznie. */
  drawersHeights?: Array<number | null>;
}

export interface CabinetInterior {
  /** Cokół wliczony w wysokość mebla. */
  plinthMm: number | null;
  plinthSize?: string;
  columns: InteriorColumn[];
  /** Własne elementy (front, blenda…). Nie są rysowane. */
  details?: InteriorDetail[];
}

export interface InteriorDetail {
  name: string;
  /** null = dotyczy całego mebla. */
  column: number | null;
  count: number | null;
  size: string;
  /** Różne wymiary kolejnych sztuk (np. frontów); wtedy size jest puste. */
  sizes?: string[];
}

export const ROOM_KINDS = [
  "wneka",
  "sciana",
  "drzwi",
  "okno",
  "grzejnik",
  "pion",
  "skos",
  "gniazdko",
] as const;
export const ROOM_ROLES = ["szerokosc", "glebokosc", "wysokosc", "odleglosc"] as const;
export const WALL_SIDES = ["lewa", "tylna", "prawa", "przednia"] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];
export type RoomRole = (typeof ROOM_ROLES)[number];
export type WallSide = (typeof WALL_SIDES)[number];

/** Czym jest dany wymiar na rzucie pomieszczenia. */
export interface RoomMeta {
  kind: RoomKind;
  /** Wspólny klucz wymiarów jednego obiektu, np. "okno-1". */
  element: string;
  role: RoomRole;
  /** Ściana (dla kind "sciana") albo ściana, na której leży obiekt. */
  wall: WallSide | null;
}

export interface MeasurementItem {
  id: string;
  label: string;
  /** 0 = pozycja ma tylko parametr tekstowy. */
  valueMm: number;
  /** Dodatkowy wymiar lub parametr, np. "Ø 25". */
  size?: string;
  dimensions?: FurnitureDimensions;
  /** Głębokość nie padła w dyktowaniu — przyjęta domyślna. */
  assumedDepth?: boolean;
  /** Szerokość i wysokość nie padły (mebel podyktowany tylko z miejscem) — przyjęte domyślne. */
  assumedSize?: boolean;
  /** Spód szafki wiszącej od podłogi, gdy inny niż standardowy ("zawieszona na 1500"). */
  mountHeightMm?: number;
  /** Blat podyktowany ("z blatem" / "bez blatu"); brak = wg rodzaju zabudowy. */
  countertop?: boolean;
  /** Zabudowa otwarta (regał, garderoba bez drzwi): bez frontów, bez doliczania frontu w ciągu. */
  open?: boolean;
  /** Które z przyjętych wymiarów poprawiono ręcznie (po obu znika assumedSize). */
  confirmedSize?: Array<"heightMm" | "widthMm">;
  interior?: CabinetInterior;
  room?: RoomMeta;
  /** Mebel ustawiony na ścianie układu (albo na wyspie). */
  placement?: FurniturePlacement;
  /** Nierówności zmierzone na szerokości mebla (podłoga pod nim, ściana za nim). */
  deviations?: ItemDeviation[];
}

/** Odchyłka na szerokości mebla: od lewego boku; ściana — na wysokości od podłogi. */
export interface ItemDeviation {
  surface: "wall" | "floor";
  alongMm: number;
  heightMm: number | null;
  valueMm: number;
}

function normalizeItemDeviations(value: unknown): ItemDeviation[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): ItemDeviation[] => {
    const raw = (entry ?? {}) as Record<string, unknown>;
    const surface =
      raw["surface"] === "wall" ? "wall" : raw["surface"] === "floor" ? "floor" : null;
    const v = raw["valueMm"];
    const a = raw["alongMm"];
    const h = raw["heightMm"];
    if (!surface || typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 300) return [];
    return [
      {
        surface,
        alongMm: typeof a === "number" && a >= 0 ? Math.round(a) : 0,
        heightMm:
          surface === "wall" ? (typeof h === "number" && h >= 0 ? Math.round(h) : 1200) : null,
        valueMm: Math.round(v),
      },
    ];
  });
}

export interface FurniturePlacement {
  /** Ściana "A", "B"… albo "island" (wyspa). */
  wallId: string;
  /** Od lewego końca ściany do lewego boku mebla; null = obok poprzedniego. */
  alongMm: number | null;
  /** Wyspa: strona od kuchni albo od salonu. */
  side?: "kitchen" | "salon";
}

export function normalizePlacement(value: unknown): FurniturePlacement | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const wallId = raw["wallId"];
  if (typeof wallId !== "string" || !/^([A-Z]|island)$/.test(wallId)) return null;
  const along = raw["alongMm"];
  return {
    wallId,
    alongMm:
      typeof along === "number" && Number.isFinite(along) && along >= 0 ? Math.round(along) : null,
    ...(raw["side"] === "salon"
      ? { side: "salon" as const }
      : raw["side"] === "kitchen"
        ? { side: "kitchen" as const }
        : {}),
  };
}

export interface ProjectPhoto {
  id: string;
  name: string;
  dataUrl: string;
  /** Krótki podpis do raportu. */
  caption?: string;
  /** Gdzie zrobione: "Ściana A", "Instalacje", "Skos"… */
  tag?: string;
}

export interface RedFlagWarning {
  id: string;
  severity: "critical" | "warning";
  title: string;
  description: string;
  elementId: string;
  elementLabel: string;
  valueMm: number;
  /** Okna, drzwi i instalacje z układu, których dotyczy ostrzeżenie (kropka na ich liście). */
  relatedIds?: string[];
  /** Wartość do pokazania zamiast "N mm" (np. kąt otwarcia skrzydła "68°"). */
  valueLabel?: string;
}

/** Wartość ostrzeżenia na plakietce i w raporcie. */
export const flagValue = (flag: Pick<RedFlagWarning, "valueMm" | "valueLabel">) =>
  flag.valueLabel ?? `${flag.valueMm} mm`;

/** Najpoważniejsze ostrzeżenie audytu dla elementu układu (okna, drzwi, instalacji) albo null. */
export function flagSeverityFor(
  id: string,
  warnings: RedFlagWarning[],
): RedFlagWarning["severity"] | null {
  const own = warnings.filter((flag) => flag.elementId === id || flag.relatedIds?.includes(id));
  if (!own.length) return null;
  return own.some((flag) => flag.severity === "critical") ? "critical" : "warning";
}

export interface MeasurementProject {
  measurementMode: MeasurementMode;
  id: string;
  title: string;
  address: string;
  floorPlanType: FloorPlanType;
  lastEdited: string;
  transcript: string;
  /** Tekst, z którego ostatnio odczytano wymiary. */
  parsedTranscript?: string;
  measurements: MeasurementItem[];
  /** Układ ścian; brak = wyprowadzany ze starych pozycji ("Ściana lewa…"). */
  layout?: RoomLayout;
  photos: ProjectPhoto[];
  redFlags: RedFlagWarning[];
}

const STORAGE_KEY = "stolarz_pomiary_projects_v1";
const KITCHEN_RESTORE_KEY = "stolarz_pomiary_kitchen_restored_v1";

const KITCHEN_MEASUREMENTS: MeasurementItem[] = [
  { id: "sciana-lewa", label: "Ściana lewa", valueMm: 2645 },
  { id: "okno", label: "Okno", valueMm: 820 },
  { id: "parapet", label: "Parapet", valueMm: 860 },
  { id: "gniazdko", label: "Gniazdko", valueMm: 420 },
];

const WARDROBE_MEASUREMENTS: MeasurementItem[] = [
  { id: "szerokosc-wneki", label: "Szerokość wnęki", valueMm: 2400 },
  { id: "wysokosc", label: "Wysokość", valueMm: 2650 },
  { id: "glebokosc", label: "Głębokość", valueMm: 620 },
  { id: "cokol", label: "Cokół", valueMm: 100 },
];

export const DEFAULT_PROJECTS: MeasurementProject[] = [
  {
    id: "kuchnia-mokotowska",
    measurementMode: "room",
    title: "Kuchnia Mokotowska",
    address: "ul. Mokotowska 27",
    floorPlanType: "kitchen",
    lastEdited: "Ostatnia edycja: wczoraj",
    transcript: "Ściana lewa 2645 mm, okno 820 mm, parapet 860 mm, gniazdko 420 mm",
    measurements: KITCHEN_MEASUREMENTS,
    photos: [],
    redFlags: analyzeRedFlags(KITCHEN_MEASUREMENTS),
  },
  {
    id: "szafa-wilanow",
    measurementMode: "room",
    title: "Szafa Wilanów",
    address: "ul. Wilanowska 12",
    floorPlanType: "wardrobe",
    lastEdited: "",
    transcript: "Szerokość wnęki 2400 mm, wysokość 2650 mm, głębokość 620 mm, cokół 100 mm",
    measurements: WARDROBE_MEASUREMENTS,
    photos: [],
    redFlags: analyzeRedFlags(WARDROBE_MEASUREMENTS),
  },
];

function cloneDefaults(): MeasurementProject[] {
  return DEFAULT_PROJECTS.map((project) => ({
    ...project,
    measurements: project.measurements.map((item) => ({ ...item })),
    photos: project.photos.map((photo) => ({ ...photo })),
    redFlags: project.redFlags.map((flag) => ({ ...flag })),
  }));
}

export function normalizeMeasurements(value: unknown): MeasurementItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if (typeof item["label"] !== "string" || typeof item["valueMm"] !== "number") return [];
    const interior = normalizeInterior(item["interior"]);
    const room = normalizeRoomMeta(item["room"]);
    const size = cleanText(item["size"]);
    const placement = normalizePlacement(item["placement"]);
    const deviations = normalizeItemDeviations(item["deviations"]);
    return [
      {
        ...(deviations.length ? { deviations } : {}),
        ...(interior ? { interior } : {}),
        ...(placement ? { placement } : {}),
        ...(room ? { room } : {}),
        ...(size ? { size } : {}),
        ...(item["assumedDepth"] === true ? { assumedDepth: true } : {}),
        ...(item["assumedSize"] === true ? { assumedSize: true } : {}),
        ...(typeof item["mountHeightMm"] === "number" &&
        item["mountHeightMm"] >= 300 &&
        item["mountHeightMm"] <= 3000
          ? { mountHeightMm: Math.round(item["mountHeightMm"]) }
          : {}),
        ...(typeof item["countertop"] === "boolean" ? { countertop: item["countertop"] } : {}),
        ...(item["open"] === true ? { open: true } : {}),
        ...(item["assumedSize"] === true && Array.isArray(item["confirmedSize"])
          ? {
              confirmedSize: item["confirmedSize"].filter(
                (axis): axis is "heightMm" | "widthMm" => axis === "heightMm" || axis === "widthMm",
              ),
            }
          : {}),
        id: typeof item["id"] === "string" ? item["id"] : `wymiar-${index + 1}`,
        label: item["label"],
        valueMm: item["valueMm"],
        ...(normalizeDimensions(item["dimensions"])
          ? { dimensions: normalizeDimensions(item["dimensions"]) as FurnitureDimensions }
          : {}),
      },
    ];
  });
}

export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, 60) : "";
}

function clampCount(value: unknown, max: number): number {
  return typeof value === "number" && Number.isInteger(value)
    ? Math.min(max, Math.max(0, value))
    : 0;
}

export function normalizeInterior(value: unknown): CabinetInterior | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const columns = (Array.isArray(raw["columns"]) ? raw["columns"] : [])
    .slice(0, 8)
    .flatMap((entry): InteriorColumn[] => {
      if (!entry || typeof entry !== "object") return [];
      const column = entry as Record<string, unknown>;
      const drawerHeightMm = validateMeasurementMm(String(column["drawerHeightMm"]));
      const result: InteriorColumn = {
        ...(drawerHeightMm !== null ? { drawerHeightMm } : {}),
        widthMm: validateMeasurementMm(String(column["widthMm"])),
        shelves: clampCount(column["shelves"], 12),
        rods: clampCount(column["rods"], 3),
        drawers: clampCount(column["drawers"], 8),
      };
      for (const kind of ["drawers", "shelves", "rods"] as const) {
        const raw = column[`${kind}Sizes`];
        if (!Array.isArray(raw)) continue;
        const sizes = Array.from({ length: result[kind] }, (_, i) => cleanText(raw[i]));
        if (sizes.some(Boolean)) result[`${kind}Sizes`] = sizes;
      }
      const layout = column["shelvesLayout"];
      if (result.shelves && (layout === "from_bottom" || layout === "from_top")) {
        result.shelvesLayout = layout;
        const spacing = validateMeasurementMm(String(column["shelvesSpacingMm"]));
        if (spacing !== null) result.shelvesSpacingMm = spacing;
      }
      const zone = column["shelvesZone"];
      if (
        result.shelves &&
        (zone === "above_rod" || zone === "below_rod" || zone === "above_drawers")
      ) {
        result.shelvesZone = zone;
      }
      const rawHeights = column["shelvesHeights"];
      if (Array.isArray(rawHeights)) {
        const heights = Array.from({ length: result.shelves }, (_, i) =>
          validateMeasurementMm(String(rawHeights[i])),
        );
        if (heights.some((height) => height !== null)) result.shelvesHeights = heights;
      }
      const rodHeights = column["rodsHeights"];
      if (Array.isArray(rodHeights)) {
        const heights = Array.from({ length: result.rods }, (_, i) =>
          validateMeasurementMm(String(rodHeights[i])),
        );
        if (heights.some((height) => height !== null)) result.rodsHeights = heights;
      }
      const drawerHeights = column["drawersHeights"];
      if (result.drawers && Array.isArray(drawerHeights)) {
        const heights = Array.from({ length: result.drawers }, (_, i) =>
          validateMeasurementMm(String(drawerHeights[i])),
        );
        if (heights.some((height) => height !== heights[0])) {
          result.drawersHeights = heights;
          delete result.drawerHeightMm;
        } else if (heights[0] != null) result.drawerHeightMm = heights[0];
      }
      return [result];
    });
  const plinthMm = validateMeasurementMm(String(raw["plinthMm"]));
  const plinthSize = plinthMm === null ? "" : cleanText(raw["plinthSize"]);
  const details = (Array.isArray(raw["details"]) ? raw["details"] : [])
    .slice(0, 30)
    .flatMap((entry): InteriorDetail[] => {
      if (!entry || typeof entry !== "object") return [];
      const detail = entry as Record<string, unknown>;
      const name = cleanText(detail["name"]);
      if (!name) return [];
      const column = detail["column"];
      return [
        {
          name,
          column:
            typeof column === "number" && Number.isInteger(column) && column >= 0
              ? Math.min(column, Math.max(0, columns.length - 1))
              : null,
          count: clampCount(detail["count"], 99) || null,
          size: cleanText(detail["size"]),
          ...(Array.isArray(detail["sizes"])
            ? { sizes: detail["sizes"].slice(0, 99).map(cleanText) }
            : {}),
        },
      ];
    });
  if (!columns.length && plinthMm === null && !details.length) return null;
  return {
    plinthMm,
    columns,
    ...(plinthSize ? { plinthSize } : {}),
    ...(details.length ? { details } : {}),
  };
}

export function normalizeRoomMeta(value: unknown): RoomMeta | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const kind = ROOM_KINDS.find((item) => item === raw["kind"]);
  const role = ROOM_ROLES.find((item) => item === raw["role"]);
  if (!kind || !role) return null;
  const element = typeof raw["element"] === "string" ? raw["element"].trim() : "";
  const wall = WALL_SIDES.find((item) => item === raw["wall"]) ?? null;
  return { kind, role, element: element || kind, wall };
}

function normalizePhotos(value: unknown): ProjectPhoto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    if (!entry || typeof entry !== "object") return [];
    const photo = entry as Record<string, unknown>;
    if (typeof photo["dataUrl"] !== "string") return [];
    return [
      {
        id: typeof photo["id"] === "string" ? photo["id"] : `zdjecie-${index + 1}`,
        name: typeof photo["name"] === "string" ? photo["name"] : `Zdjęcie ${index + 1}`,
        dataUrl: photo["dataUrl"],
        ...(typeof photo["caption"] === "string" && photo["caption"].trim()
          ? { caption: photo["caption"].trim().slice(0, 200) }
          : {}),
        ...(typeof photo["tag"] === "string" && photo["tag"].trim()
          ? { tag: photo["tag"].trim().slice(0, 40) }
          : {}),
      },
    ];
  });
}

function normalizeProject(value: unknown): MeasurementProject | null {
  if (!value || typeof value !== "object") return null;
  const project = value as Record<string, unknown>;
  if (typeof project["id"] !== "string") return null;

  const title =
    typeof project["title"] === "string"
      ? project["title"]
      : typeof project["name"] === "string"
        ? project["name"]
        : "Projekt bez nazwy";
  const floorPlanType: FloorPlanType =
    project["floorPlanType"] === "wardrobe" || project["icon"] === "wardrobe"
      ? "wardrobe"
      : "kitchen";
  const isLegacyWardrobeSeed =
    project["id"] === "szafa-wilanow" &&
    project["icon"] === "wardrobe" &&
    typeof project["transcript"] === "string" &&
    project["transcript"].includes("Ściana lewa 2420");
  const measurements = isLegacyWardrobeSeed
    ? WARDROBE_MEASUREMENTS.map((item) => ({ ...item }))
    : normalizeMeasurements(project["measurements"]);
  const layout = normalizeLayout(project["layout"]) ?? undefined;
  const transcript = isLegacyWardrobeSeed
    ? (DEFAULT_PROJECTS[1]?.transcript ?? "")
    : typeof project["transcript"] === "string"
      ? project["transcript"]
      : "";

  return {
    id: project["id"],
    measurementMode: project["measurementMode"] === "furniture" ? "furniture" : "room",
    title,
    address: typeof project["address"] === "string" ? project["address"] : "",
    floorPlanType,
    lastEdited: typeof project["lastEdited"] === "string" ? project["lastEdited"] : "",
    transcript,
    ...(typeof project["parsedTranscript"] === "string"
      ? { parsedTranscript: project["parsedTranscript"] }
      : {}),
    measurements,
    ...(layout ? { layout } : {}),
    photos: normalizePhotos(project["photos"]),
    redFlags: analyzeRedFlags(measurements, layout),
  };
}

/**
 * Ostatni odczyt: parsowanie i audyt wszystkich projektów przy każdej zmianie ekranu blokowały
 * dotyk na telefonie. Ten sam zapis = te same obiekty (nie modyfikujemy ich w miejscu).
 */
let readCache: { raw: string; projects: MeasurementProject[] } | null = null;

/** Projekty znane z wcześniejszego odczytu — null przy pierwszym wejściu (i na serwerze). */
export function knownProjects(): MeasurementProject[] | null {
  return typeof window !== "undefined" && readCache ? loadProjects() : null;
}

export function loadProjects(): MeasurementProject[] {
  if (typeof window === "undefined") return cloneDefaults();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) {
      const defaults = cloneDefaults();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(defaults));
      window.localStorage.setItem(KITCHEN_RESTORE_KEY, "done");
      return defaults;
    }
    if (readCache?.raw === raw) return [...readCache.projects];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return cloneDefaults();
    const projects = parsed.flatMap((project) => {
      const normalized = normalizeProject(project);
      return normalized ? [normalized] : [];
    });

    if (window.localStorage.getItem(KITCHEN_RESTORE_KEY) === "done") {
      readCache = { raw, projects };
      return [...projects];
    }
    window.localStorage.setItem(KITCHEN_RESTORE_KEY, "done");
    if (projects.some((project) => project.id === "kuchnia-mokotowska")) return projects;

    const kitchen = cloneDefaults().find((project) => project.id === "kuchnia-mokotowska");
    if (!kitchen) return projects;
    const restored = [kitchen, ...projects];
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(restored));
    return restored;
  } catch {
    return cloneDefaults();
  }
}

export function saveProjects(projects: MeasurementProject[]): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
    return true;
  } catch {
    return false;
  }
}

export function upsertProject(
  projects: MeasurementProject[],
  project: MeasurementProject,
): MeasurementProject[] {
  return projects.some((item) => item.id === project.id)
    ? projects.map((item) => (item.id === project.id ? project : item))
    : [project, ...projects];
}

export function saveProject(project: MeasurementProject): boolean {
  return saveProjects(upsertProject(loadProjects(), project));
}

export function inferFloorPlanType(title: string): FloorPlanType {
  return /szafa|garderob|wnęk|wnek/i.test(title) ? "wardrobe" : "kitchen";
}

export function createMeasurementProject(
  title: string,
  address: string,
  id: string,
  measurementMode: MeasurementMode = "room",
): MeasurementProject {
  return {
    id,
    measurementMode,
    title: title.trim(),
    address: address.trim(),
    floorPlanType: inferFloorPlanType(title),
    lastEdited: "Ostatnia edycja: przed chwilą",
    transcript: "",
    measurements: [],
    photos: [],
    redFlags: [],
  };
}

export function withUpdatedMeasurements(
  project: MeasurementProject,
  measurements: MeasurementItem[],
): MeasurementProject {
  return {
    ...project,
    measurements,
    redFlags: analyzeRedFlags(measurements, project.layout),
    lastEdited: "Ostatnia edycja: przed chwilą",
  };
}

/**
 * Zapis układu ścian. Przy pierwszym zapisie stare pozycje (ściany, wnęka, okna, gniazdka…)
 * są już w układzie, więc znikają z tabeli (dane się nie dublują).
 */
export function withUpdatedLayout(
  project: MeasurementProject,
  layout: RoomLayout,
): MeasurementProject {
  const moved = project.layout ? [] : (convertLegacy(project.measurements)?.usedIds ?? []);
  const measurements = project.measurements.filter((item) => !moved.includes(item.id));
  return {
    ...project,
    layout,
    measurements,
    redFlags: analyzeRedFlags(measurements, layout),
    lastEdited: "Ostatnia edycja: przed chwilą",
  };
}

export function validateMeasurementMm(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const num = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(num) || num < 10 || num > 20000) return null;
  return num;
}

export function measurementIdFromLabel(label: string): string {
  return label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function parseDictatedMeasurements(
  transcript: string,
  fallback: MeasurementItem[],
): MeasurementItem[] {
  let normalizedTranscript = transcript.replace(/[„”"']/g, "");
  const furniture: MeasurementItem[] = [];
  // Mianownik/biernik: "szerokość wnęki 2400" to nadal pojedynczy wymiar, nie mebel.
  const names =
    "(?<!\\p{L})(?:szafka|szafkę|szafki|szafa|szafę|komoda|komodę|witryna|witrynę|regał|kuchnia|kuchnię|zabudowa|zabudowę|wnęka|wnękę|moduł)(?!\\p{L})";
  const blocks = new RegExp(
    `${names}[\\s\\S]*?(?=${names}|(?<!\\p{L})(?:ściana|sciana|okno|parapet|gniazdko|drzwi)(?!\\p{L})|$)`,
    "giu",
  );
  normalizedTranscript = normalizedTranscript.replace(blocks, (block) => {
    const parsedBlock = parseFurnitureBlock(block);
    // Blok bez dwóch wymiarów zostaje w tekście dla pojedynczych pomiarów.
    if (!parsedBlock) return block;
    const label = (
      block.split(
        /\d|wysoko[śs][ćc]|szeroko[śs][ćc]|g[łl][ęe]boko[śs][ćc]|ściank\S*\s+kolankow|k[ąa]t\s/i,
      )[0] ?? ""
    )
      .trim()
      .replace(/[,;:]+$/g, "")
      .trim();
    const title = label.charAt(0).toUpperCase() + label.slice(1) || "Szafka";
    furniture.push({
      id: `${measurementIdFromLabel(title)}-${furniture.length + 1}`,
      label: title,
      valueMm: parsedBlock.dimensions.heightMm,
      ...parsedBlock,
    });
    return " ";
  });
  const pattern = /([A-Za-zÀ-ž][A-Za-zÀ-ž0-9\s/-]*?)\s+(\d{2,5})\s*(?:mm|milimetr[óo]w)?/gi;
  const parsed: MeasurementItem[] = [];

  for (const match of normalizedTranscript.matchAll(pattern)) {
    const rawLabel = match[1]?.trim().replace(/[,;.\n]+$/g, "") ?? "";
    const valueMm = validateMeasurementMm(match[2] ?? "");
    if (!rawLabel || valueMm === null) continue;

    const label = rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1).toLowerCase();
    const id = measurementIdFromLabel(label) || `element-${parsed.length + 1}`;
    parsed.push({ id, label, valueMm });
  }

  return parsed.length + furniture.length > 0 ? [...parsed, ...furniture] : fallback;
}

export function normalizeDimensions(value: unknown): FurnitureDimensions | null {
  if (!value || typeof value !== "object") return null;
  const d = value as Record<string, unknown>;
  const h = validateMeasurementMm(String(d["heightMm"]));
  const w = validateMeasurementMm(String(d["widthMm"]));
  const depth = validateMeasurementMm(String(d["depthMm"]));
  if (h === null || w === null || depth === null) return null;
  const slope = normalizeSlope(d["slope"]);
  return { heightMm: h, widthMm: w, depthMm: depth, ...(slope ? { slope } : {}) };
}

export function formatMeasurement(item: MeasurementItem): string {
  return [formatNumbers(item), item.size].filter(Boolean).join(" · ");
}

function formatNumbers(item: MeasurementItem): string {
  const d = item.dimensions;
  if (d) return `${d.heightMm} × ${d.widthMm} × ${d.depthMm}`;
  return item.valueMm > 0 ? String(item.valueMm) : "";
}

export function formatMeasurementWithUnit(item: MeasurementItem): string {
  const numbers = formatNumbers(item);
  return [numbers && `${numbers} mm`, item.size].filter(Boolean).join(" · ");
}

const WORD_NUMBERS: Record<string, number> = {
  jedna: 1,
  dwie: 2,
  trzy: 3,
  cztery: 4,
  pięć: 5,
  sześć: 6,
};

function countOf(block: string, noun: string): number {
  const match = block.match(
    new RegExp(
      `(?<![\\p{L}\\d])(\\d{1,2}|${Object.keys(WORD_NUMBERS).join("|")})\\s+${noun}`,
      "iu",
    ),
  );
  if (!match) return 0;
  return WORD_NUMBERS[match[1]!.toLowerCase()] ?? Number(match[1]);
}

/**
 * Skos w dyktowaniu bez modelu: "wysokość 2400 na 1100" albo "ścianka kolankowa 1100, kąt 35
 * stopni" (+ szerokość). Zwraca W max i skos; null, gdy blok nie mówi o skosie.
 */
function parseSlopeBlock(
  block: string,
  read: (axis: string) => string | undefined,
): { heightMm: number | null; slope: FurnitureSlope | null } | null {
  if (!/skos|poddasz|kolankow/i.test(block)) return null;
  const pair = block.match(
    /wysoko\p{L}*\s*[:=]?\s*(\d{2,5})\s*(?:mm\s*)?(?:na|i|do)\s*(\d{2,5})/iu,
  );
  const [a, b] = pair ? [Number(pair[1]), Number(pair[2])] : [null, null];
  const lowText = block.match(
    /(?:ściank\p{L}*\s+kolankow\p{L}*|nisk\p{L}*\s+stron\p{L}*|w\s*min)\s*[:=]?\s*(\d{2,5})/iu,
  )?.[1];
  const angleText = block.match(/(\d{1,2}(?:[.,]\d)?)\s*(?:°|stopni|stopnie|stopień)/iu)?.[1];
  const sideText = block.match(
    /(?:opada\p{L}*|spada\p{L}*|nisk\p{L}*(?:\s+stron\p{L}*)?)[^.,;]{0,20}?(lew|praw)/iu,
  )?.[1];
  const flatText = block.match(
    /(?:odcin\p{L}*\s+prost\p{L}*|p[łl]aski\p{L}*\s+sufit\p{L}*)\s*[:=]?\s*(\d{2,5})/iu,
  )?.[1];
  const widthMm = validateMeasurementMm(read("szeroko[śs][ćc]|szeroko[śs]ci") ?? "");
  const high =
    a !== null && b !== null
      ? Math.max(a, b)
      : validateMeasurementMm(read("wysoko[śs][ćc]|wysoko[śs]ci") ?? "");
  const low = a !== null && b !== null ? Math.min(a, b) : lowText ? Number(lowText) : null;
  const angle = angleText ? Number(angleText.replace(",", ".")) : null;
  const flatWidthMm = flatText ? Number(flatText) : 0;
  if (widthMm === null) return { heightMm: high, slope: null };
  const solved = solveSlope({
    widthMm,
    heightMm: high,
    lowHeightMm: low,
    angleDeg: angle,
    flatWidthMm,
  });
  if ("error" in solved) return { heightMm: high, slope: null };
  const byAngle = angle !== null && (high === null || low === null);
  return {
    heightMm: solved.heightMm,
    slope: {
      lowHeightMm: solved.lowHeightMm,
      side: sideText ? (/lew/i.test(sideText) ? "left" : "right") : "right",
      flatWidthMm,
      input: byAngle ? "angle" : "heights",
      ...(byAngle ? { angleDeg: solved.angleDeg } : {}),
      ...(sideText ? {} : { sideAssumed: true }),
    },
  };
}

/** Wymiary i wyposażenie mebla; brak głębokości uzupełnia wartość domyślna. */
function parseFurnitureBlock(
  block: string,
):
  | (Pick<MeasurementItem, "assumedDepth" | "interior"> & { dimensions: FurnitureDimensions })
  | null {
  const by = "\\s*(?:×|x|na)\\s*";
  const read = (axis: string) => {
    const before = block.match(new RegExp(`(?:${axis})\\s*[:=]?\\s*(\\d{2,5})`, "i"));
    const after = block.match(new RegExp(`(\\d{2,5})\\s*(?:mm\\s*)?(?:${axis})`, "i"));
    return before?.[1] ?? after?.[1];
  };
  const slope = parseSlopeBlock(block, read);
  // Przy skosie "wysokość 2400 na 1100" to dwie wysokości, nie wysokość i szerokość.
  const numbers = slope
    ? null
    : block.match(new RegExp(`(\\d{2,5})${by}(\\d{2,5})(?:${by}(\\d{2,5}))?`, "i"));
  const height = slope?.heightMm ?? numbers?.[1] ?? read("wysoko[śs][ćc]|wysoko[śs]ci");
  const width = numbers?.[2] ?? read("szeroko[śs][ćc]|szeroko[śs]ci");
  const depth = numbers?.[3] ?? read("g[łl][ęe]boko[śs][ćc]|g[łl][ęe]boko[śs]ci");
  const fallback = depth ? null : defaultDepthMm(block.split(/\d/)[0] ?? "");
  const dimensions = normalizeDimensions({
    heightMm: height,
    widthMm: width,
    depthMm: depth ?? fallback,
    ...(slope?.slope ? { slope: slope.slope } : {}),
  });
  if (!dimensions) return null;

  const drawers = countOf(block, "szuflad");
  const shelves = countOf(block, "p[óo][łl](?:ki|ek|ka)");
  const interior =
    drawers || shelves
      ? normalizeInterior({
          plinthMm: null,
          columns: [{ widthMm: null, shelves, rods: 0, drawers }],
        })
      : null;
  return {
    dimensions,
    ...(fallback ? { assumedDepth: true } : {}),
    ...(interior ? { interior } : {}),
  };
}

export function analyzeRedFlags(
  measurements: MeasurementItem[],
  layout?: RoomLayout,
): RedFlagWarning[] {
  const effective = layout ?? deriveLegacyLayout(measurements);
  const warnings: RedFlagWarning[] = [
    ...layoutWarnings(effective, measurements, Boolean(layout)),
    // Nierówności podłogi i ścian (także pod pojedynczym meblem bez układu).
    ...surfaceWarnings(
      effective,
      effective ? placeFurniture({ measurements }, effective) : null,
      measurements,
    ),
  ];
  const hasExpansionJoint = measurements.some((item) => {
    const label = item.label.toLowerCase();
    return (label.includes("dylat") || label.includes("szczelin")) && item.valueMm > 0;
  });

  const roomHeight = roomHeightMm(measurements);
  for (const item of measurements) {
    warnings.push(...shelfWarnings(item));
    warnings.push(...slopeWarnings(item, roomHeight));
    const noSolid = missingSolidWarning(item);
    if (noSolid) warnings.push(noSolid);
    const depth = item.dimensions?.depthMm ?? 0;
    // "600 centymetrów" zamiast milimetrów: szafka kuchenna ani wisząca nie ma ponad 1200 mm.
    if (depth > MAX_CABINET_DEPTH_MM && /^kitchen|^upper/.test(furnitureSpec(item.label).type)) {
      warnings.push({
        id: `flag-${item.id}-depth`,
        severity: "critical",
        title: "Nietypowa głębokość mebla (> 1200 mm) — sprawdź czy nie chodziło o milimetry",
        description: `${item.label}: głębokość ${depth} mm. Popraw ją przed cięciem.`,
        elementId: item.id,
        elementLabel: item.label,
        valueMm: depth,
      });
    }
    // Reguły dotyczą wysokości i długości, nie położenia obiektu na ścianie.
    if (item.dimensions || item.valueMm <= 0 || item.room?.role === "odleglosc") continue;
    const lower = item.label.toLowerCase();
    const base = {
      elementId: item.id,
      elementLabel: item.label,
      valueMm: item.valueMm,
    };

    if (lower.includes("gniazd") && item.valueMm < 450) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-low-outlet`,
        severity: "warning",
        title: "Gniazdko poniżej 450 mm",
        description: `Gniazdko na wysokości ${item.valueMm} mm wypada w strefie szafek dolnych. ${LOW_OUTLET_ADVICE.any}`,
      });
    } else if (lower.includes("gniazd") && item.valueMm <= 850) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-outlet-zone`,
        severity: "warning",
        title: "Gniazdko w strefie zabudowy dolnej",
        description: `Wysokość ${item.valueMm} mm wypada w strefie pleców szafek dolnych. Sprawdź korpus oraz dostęp do gniazdka przed produkcją.`,
      });
    }

    if (lower.includes("ściana") || lower.includes("sciana")) {
      const remainder = item.valueMm % 600;
      if (remainder > 0 && remainder < 300) {
        warnings.push({
          ...base,
          id: `flag-${item.id}-module`,
          severity: "warning",
          title: "Niemodułowa długość ściany — wymagana blenda",
          description: `Długość ${item.valueMm} mm przy modułach 600 mm zostawia resztę ${remainder} mm. Zaplanuj blendę dystansową lub korektę szerokości szafki skrajnej.`,
        });
      }
    }

    if (lower.includes("parapet") && item.valueMm < 880) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-sill`,
        severity: "warning",
        title: "Niski parapet względem blatu roboczego",
        description: `Parapet na wysokości ${item.valueMm} mm może kolidować z blatem kuchennym (860–900 mm) oraz otwieraniem skrzydła okna.`,
      });
    }

    if (lower.includes("szerokość wnęki") && item.valueMm > 2700 && !hasExpansionJoint) {
      warnings.push({
        ...base,
        id: `flag-${item.id}-expansion`,
        severity: "critical",
        title: "Szeroka wnęka bez szczeliny dylatacyjnej",
        description: `Szerokość ${item.valueMm} mm przekracza 2700 mm. Dodaj pomiar szczeliny dylatacyjnej i zaplanuj podział zabudowy oraz luz montażowy.`,
      });
    }
  }

  return warnings;
}
