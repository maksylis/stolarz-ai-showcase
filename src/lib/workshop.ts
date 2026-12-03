import { getInteriorLayout, plinthHeight, sectionName, type CabinetUnit } from "./furniture";

export interface MarkingGroup {
  kind: "shelves" | "rods";
  column: number;
  label: string;
  lines: string[];
}

/**
 * Wysokości do trasowania każdej półki i drążka (także automatycznych): od podłogi
 * i od dołu boku korpusu (nad cokołem). Półka: spód, drążek: oś.
 */
export function getMarkingGroups(unit: CabinetUnit): MarkingGroup[] {
  // Korpus stoi na cokole: dół boku jest na wysokości cokołu.
  const plinth = plinthHeight(unit);
  const layout = getInteriorLayout(unit);
  const hanging = unit.kind === "upper";

  return unit.interior.columns.flatMap((column, index) => {
    const section = sectionName(index, unit.interior.columns.length);
    return (["shelves", "rods"] as const).flatMap((kind): MarkingGroup[] => {
      const items = layout.flatMap((part) => {
        const piece = kind === "shelves" ? part.shelf : part.rod;
        if (!piece || piece.column !== index) return [];
        const height = kind === "shelves" ? part.yMm : part.yMm + part.heightMm / 2;
        return [{ ...piece, height }];
      });
      if (!items.length) return [];
      const lines = items
        .sort((a, b) => a.index - b.index)
        .map(({ index: piece, fixed, height }) => {
          const floor = Math.round(height);
          const where = hanging
            ? `${floor} mm od spodu szafki`
            : `${floor} mm od podłogi / ${Math.round(height - plinth)} mm od dołu boku`;
          const size = column[`${kind}Sizes`]?.[piece];
          const note = fixed ? "" : " (auto)";
          return `Sztuka ${piece + 1}: ${where}${note}${size ? ` · ${size}` : ""}`;
        });
      const name = kind === "shelves" ? "Półki (spód)" : "Drążki (oś)";
      return [{ kind, column: index, label: [name, section].filter(Boolean).join(", "), lines }];
    });
  });
}
