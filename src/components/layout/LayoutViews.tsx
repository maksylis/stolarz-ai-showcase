import { useMemo } from "react";
import { getCabinetUnits, type CabinetUnit } from "@/lib/furniture";
import { getRoomLayout, type RoomLayout } from "@/lib/layout";
import {
  counterTop,
  placeFurniture,
  runDepthAt,
  type LayoutPlacement,
} from "@/lib/layout-placement";
import type { ItemDeviation, MeasurementProject } from "@/lib/measurements";
import type { Pt } from "@/lib/layout-geometry";
import { islandFrame, islandRect } from "@/lib/layout-island";
import { IslandElevation, PlanIsland } from "./IslandViews";
import { PlanFurniture, WallFurniture, type UnitFlags, type UnitNumbers } from "./LayoutFurniture";
import { LayoutPlanSvg } from "./LayoutPlanSvg";
import { WallElevation } from "./WallElevation";

export interface LayoutData {
  layout: RoomLayout;
  placement: LayoutPlacement;
  numbers: UnitNumbers;
  /** Obrys wyspy na rzucie (do skalowania rysunku). */
  extent: Pt[];
  /** Nierówności zapisane przy meblach (znaczniki w 3D). */
  unitDeviations: Array<[string, ItemDeviation[]]>;
}

/** Układ, rozmieszczenie mebli i numery modułów — liczone raz na zmianę projektu. */
export function layoutData(project: MeasurementProject): LayoutData | null {
  const layout = getRoomLayout(project);
  if (!layout) return null;
  const numbers: UnitNumbers = new Map(
    getCabinetUnits(project).map((unit, i) => [unit.id, String(i + 1).padStart(2, "0")]),
  );
  const placement = placeFurniture(project, layout);
  const island = placement.island;
  const frame = island && islandFrame(layout, placement, island);
  const extent =
    island && frame ? islandRect(frame, 0, island.lengthMm, 0, island.layers.counterEnd) : [];
  const unitDeviations = project.measurements.flatMap((item): LayoutData["unitDeviations"] =>
    item.deviations?.length ? [[item.id, item.deviations]] : [],
  );
  return { layout, placement, numbers, extent, unitDeviations };
}

export function useLayoutData(project: MeasurementProject): LayoutData | null {
  return useMemo(() => layoutData(project), [project]);
}

/** Rzut z góry z meblami. `client` = bez instalacji i danych warsztatowych. */
export function LayoutPlanView({
  data,
  client = false,
  editable = false,
  flagged,
}: {
  data: LayoutData;
  client?: boolean;
  editable?: boolean;
  flagged?: UnitFlags | undefined;
}) {
  return (
    <LayoutPlanSvg
      layout={data.layout}
      client={client}
      extent={data.extent}
      editable={editable}
      behind={(wallId, alongMm) => runDepthAt(data.placement, wallId, alongMm)}
    >
      {({ toSvg, walls }) => (
        <>
          <PlanFurniture
            placement={data.placement}
            walls={walls}
            toSvg={toSvg}
            numbers={data.numbers}
            flagged={flagged}
          />
          <PlanIsland
            layout={data.layout}
            placement={data.placement}
            walls={walls}
            toSvg={toSvg}
            numbers={data.numbers}
          />
        </>
      )}
    </LayoutPlanSvg>
  );
}

/** Rozwinięcie ściany z meblami. */
export function WallView({
  data,
  wallId,
  client = false,
  editable = false,
  flagged,
}: {
  data: LayoutData;
  wallId: string;
  client?: boolean;
  editable?: boolean;
  flagged?: UnitFlags | undefined;
}) {
  return (
    <WallElevation
      layout={data.layout}
      wallId={wallId}
      client={client}
      editable={editable}
      units={data.placement.placed
        .filter((unit) => unit.wallId === wallId)
        .map((unit) => ({
          fromMm: unit.alongMm,
          toMm: unit.alongMm + unit.widthMm,
          bottomMm: unit.bottomMm,
          topMm: unit.topMm,
        }))}
      counters={data.placement.counters
        .filter((piece) => piece.wallId === wallId)
        .map((piece) => ({
          fromMm: piece.fromMm,
          toMm: piece.toMm,
          bottomMm: piece.bottomMm,
          topMm: counterTop(piece),
        }))}
    >
      {(tools) => (
        <WallFurniture
          placement={data.placement}
          wallId={wallId}
          tools={tools}
          numbers={data.numbers}
          client={client}
          editable={editable}
          flagged={flagged}
          windows={data.layout.openings
            .filter((o) => o.kind === "window" && o.wallId === wallId)
            .map((o) => ({ fromMm: o.alongMm, toMm: o.alongMm + o.widthMm, bottomMm: o.bottomMm }))}
          points={data.layout.installations.filter((item) => item.wallId === wallId)}
        />
      )}
    </WallElevation>
  );
}

/** Meble bez przypisania obok siebie (jak dawny widok z przodu), bez dziur po przypisanych. */
export function rowUnits(units: CabinetUnit[]): CabinetUnit[] {
  let lower = 0;
  let upper = 0;
  return units.map((unit) => {
    const isUpper = unit.kind === "upper";
    const xMm = isUpper ? upper : lower;
    if (isUpper) upper += unit.dimensions.widthMm;
    else lower += unit.dimensions.widthMm;
    return { ...unit, xMm };
  });
}

/** Wyspa z przodu (od kuchni albo od salonu). */
export function IslandView({
  data,
  side,
  client = false,
}: {
  data: LayoutData;
  side: "kitchen" | "salon";
  client?: boolean;
}) {
  return data.placement.island ? (
    <IslandElevation
      placement={data.placement.island}
      side={side}
      numbers={data.numbers}
      client={client}
    />
  ) : null;
}
