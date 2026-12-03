import type { MeasurementItem, RoomKind, RoomMeta, RoomRole, WallSide } from "./measurements";

export interface RoomWall {
  side: WallSide;
  lengthMm: number;
}

export interface RoomFeature {
  kind: Exclude<RoomKind, "wneka" | "sciana">;
  wall: WallSide;
  widthMm: number | null;
  depthMm: number | null;
  heightMm: number | null;
  /** Odległość od lewego (ściany tylna/przednia) lub tylnego (lewa/prawa) narożnika. */
  offsetMm: number | null;
}

export interface RoomPlan {
  isNiche: boolean;
  walls: RoomWall[];
  features: RoomFeature[];
  /** Wysokość wnęki — informacja, nigdy wymiar na rzucie. */
  nicheHeightMm: number | null;
  /** Elementy podane w nagraniu, których nie da się umieścić bez zgadywania. */
  unplaced: string[];
}

/** Rozpoznanie z etykiety dla pozycji bez metadanych (ręczne, prosty parser, starsze projekty). */
export function inferRoomMeta(item: MeasurementItem): RoomMeta | null {
  const label = item.label.toLowerCase();
  const kind: RoomKind | null = /okn|parapet/.test(label)
    ? "okno"
    : /drzwi/.test(label)
      ? "drzwi"
      : /gniazd/.test(label)
        ? "gniazdko"
        : /grzejnik|kaloryfer/.test(label)
          ? "grzejnik"
          : /\bpion/.test(label)
            ? "pion"
            : /skos/.test(label)
              ? "skos"
              : /wn[ęe]k/.test(label)
                ? "wneka"
                : /[śs]cian/.test(label)
                  ? "sciana"
                  : /^(szeroko|g[łl][ęe]boko|wysoko)/.test(label)
                    ? "wneka"
                    : null;
  if (!kind) return null;

  const role: RoomRole = /odleg|od naro/.test(label)
    ? "odleglosc"
    : /g[łl][ęe]boko/.test(label)
      ? "glebokosc"
      : /wysoko|parapet/.test(label) || kind === "gniazdko"
        ? "wysokosc"
        : "szerokosc";
  const wall: WallSide | null = /lew/.test(label)
    ? "lewa"
    : /praw/.test(label)
      ? "prawa"
      : /tyln|g[łl][óo]wn/.test(label)
        ? "tylna"
        : /przedni|frontow/.test(label)
          ? "przednia"
          : null;
  return { kind, role, wall, element: kind === "sciana" ? `sciana-${wall ?? item.id}` : kind };
}

export function buildRoomPlan(measurements: MeasurementItem[]): RoomPlan {
  const entries = measurements.flatMap((item) => {
    if (item.dimensions || item.valueMm <= 0) return [];
    const meta = item.room ?? inferRoomMeta(item);
    return meta ? [{ item, meta }] : [];
  });

  const elements = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = `${entry.meta.kind}:${entry.meta.element}`;
    elements.set(key, [...(elements.get(key) ?? []), entry]);
  }
  const groups = [...elements.values()].map((group) => {
    const value = (role: RoomRole) =>
      group.find((entry) => entry.meta.role === role)?.item.valueMm ?? null;
    return {
      kind: group[0]!.meta.kind,
      wall: group.find((entry) => entry.meta.wall)?.meta.wall ?? null,
      widthMm: value("szerokosc"),
      depthMm: value("glebokosc"),
      heightMm: value("wysokosc"),
      offsetMm: value("odleglosc"),
      text: group.map((entry) => `${entry.item.label} ${entry.item.valueMm} mm`).join(", "),
    };
  });

  const walls: RoomWall[] = [];
  const unplaced: string[] = [];
  const wallGroups = groups.filter((group) => group.kind === "sciana");
  for (const group of wallGroups) {
    // Jedna ściana bez nazwy strony: rysujemy ją poziomo.
    const side = group.wall ?? (wallGroups.length === 1 ? "tylna" : null);
    if (side && group.widthMm !== null && !walls.some((wall) => wall.side === side)) {
      walls.push({ side, lengthMm: group.widthMm });
    } else unplaced.push(group.text);
  }

  const niche = groups.find((group) => group.kind === "wneka");
  const isNiche = Boolean(niche) && wallGroups.length === 0;
  if (niche && isNiche) {
    if (niche.widthMm !== null) walls.push({ side: "tylna", lengthMm: niche.widthMm });
    if (niche.depthMm !== null) {
      walls.push({ side: "lewa", lengthMm: niche.depthMm });
      walls.push({ side: "prawa", lengthMm: niche.depthMm });
    }
    if (niche.widthMm === null) unplaced.push("Wnęka: brak szerokości");
    if (niche.depthMm === null) unplaced.push("Wnęka: brak głębokości");
  } else if (niche) unplaced.push(niche.text);

  const features: RoomFeature[] = [];
  for (const group of groups) {
    const { kind, wall, text, widthMm, depthMm, heightMm, offsetMm } = group;
    if (kind === "wneka" || kind === "sciana") continue;
    if (wall && walls.some((item) => item.side === wall)) {
      features.push({ kind, wall, widthMm, depthMm, heightMm, offsetMm });
    } else unplaced.push(text);
  }

  return {
    isNiche,
    walls,
    features,
    nicheHeightMm: isNiche ? (niche?.heightMm ?? null) : null,
    unplaced,
  };
}
