import type { RoomLayout } from "./layout";
import type { LayoutPlacement } from "./layout-placement";

export const hasCabinets = (placement: LayoutPlacement, wallId: string) =>
  placement.placed.some((unit) => unit.wallId === wallId);

/** Ściany, na których nie ma czego rysować: ani mebli, ani okien, drzwi i instalacji. */
export function bareWalls(layout: RoomLayout, placement: LayoutPlacement) {
  return layout.walls.filter(
    (wall) =>
      !hasCabinets(placement, wall.id) &&
      !layout.openings.some((item) => item.wallId === wall.id) &&
      !layout.installations.some((item) => item.wallId === wall.id),
  );
}
