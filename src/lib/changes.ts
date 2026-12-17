import { diffMeasurements } from "./ai-measurements";
import {
  counted,
  sectionName,
  summarizeShelfPlacement,
  summarizeSizes,
  type CountKind,
} from "./cabinet-parts";
import {
  formatMeasurementWithUnit,
  type InteriorColumn,
  type InteriorDetail,
  type MeasurementItem,
} from "./measurements";

export interface ChangeLine {
  sign: "+" | "~" | "-";
  text: string;
  /** Nazwa mebla, którego dotyczy linia; null dla samodzielnych pozycji. */
  subject: string | null;
}
type Line = Omit<ChangeLine, "subject">;

const SIZE_NAMES: Record<CountKind, string> = {
  shelves: "wymiar półek",
  rods: "wymiar drążków",
  drawers: "wymiar szuflad",
};
const KINDS = ["drawers", "shelves", "rods"] as const;
const EMPTY: InteriorColumn = { widthMm: null, shelves: 0, rods: 0, drawers: 0 };

const mm = (value: number | null | undefined) => (value ? `${value} mm` : "auto");
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Linia dla pola tekstowego: dodane, usunięte albo zmienione. */
function textChange(label: string, before: string, after: string): Line[] {
  if (before === after) return [];
  if (!before) return [{ sign: "+", text: `${label}: ${after}` }];
  if (!after) return [{ sign: "-", text: `${label}: ${before}` }];
  return [{ sign: "~", text: `${label}: ${before} → ${after}` }];
}

const describeDetail = (detail: InteriorDetail) =>
  [detail.count ? `${detail.count} szt.` : "", detail.size || summarizeSizes(detail.sizes)]
    .filter(Boolean)
    .join(", ");

function equipment(item: MeasurementItem): string {
  const columns = item.interior?.columns ?? [];
  const parts = [
    item.interior?.plinthMm ? `cokół ${item.interior.plinthMm} mm` : "",
    ...KINDS.map((kind) => {
      const total = columns.reduce((sum, column) => sum + column[kind], 0);
      const sizes = summarizeSizes(columns.flatMap((column) => column[`${kind}Sizes`] ?? []));
      return total ? [counted(total, kind), sizes].filter(Boolean).join(" ") : "";
    }),
    ...(item.interior?.details ?? []).map((detail) =>
      [detail.name, describeDetail(detail)].filter(Boolean).join(" "),
    ),
  ].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}

function detailChanges(before: InteriorDetail[], after: InteriorDetail[]): Line[] {
  const key = (detail: InteriorDetail) => `${detail.name.toLowerCase()}|${detail.column}`;
  const same = (a: InteriorDetail, b: InteriorDetail) =>
    key(a) === key(b) && describeDetail(a) === describeDetail(b);
  // Najpierw odkładamy identyczne, potem parujemy po nazwie i sekcji.
  const remaining = [...before];
  const changed = after.filter((detail) => {
    const index = remaining.findIndex((old) => same(old, detail));
    if (index >= 0) remaining.splice(index, 1);
    return index < 0;
  });
  const lines: Line[] = changed.flatMap((detail): Line[] => {
    const index = remaining.findIndex((old) => key(old) === key(detail));
    if (index < 0) {
      return [{ sign: "+", text: [detail.name, describeDetail(detail)].join(" ").trim() }];
    }
    const [old] = remaining.splice(index, 1);
    return textChange(detail.name, describeDetail(old!) || "—", describeDetail(detail) || "—");
  });
  return [
    ...lines,
    ...remaining.map((detail): Line => ({
      sign: "-",
      text: [detail.name, describeDetail(detail)].join(" ").trim(),
    })),
  ];
}

/** "opada w prawo, W min 1100 mm" — pusty tekst bez skosu. */
function describeSlope(item: MeasurementItem): string {
  const slope = item.dimensions?.slope;
  if (!slope) return "";
  return `opada w ${slope.side === "left" ? "lewo" : "prawo"}, W min ${slope.lowHeightMm} mm${
    slope.flatWidthMm ? `, odcinek prosty ${slope.flatWidthMm} mm` : ""
  }`;
}

function interiorChanges(before: MeasurementItem, after: MeasurementItem): Line[] {
  const lines: Line[] = [];
  const oldPlinth = before.interior?.plinthMm ?? null;
  const newPlinth = after.interior?.plinthMm ?? null;
  lines.push(
    ...textChange("Cokół", oldPlinth ? `${oldPlinth} mm` : "", newPlinth ? `${newPlinth} mm` : ""),
    ...textChange(
      "Wymiar cokołu",
      before.interior?.plinthSize ?? "",
      after.interior?.plinthSize ?? "",
    ),
  );

  const oldColumns = before.interior?.columns ?? [];
  const newColumns = after.interior?.columns ?? [];
  // Brak podziału to jedna sekcja.
  const oldCount = Math.max(1, oldColumns.length);
  const newCount = Math.max(1, newColumns.length);
  for (let index = 0; index < Math.max(oldCount, newCount); index += 1) {
    const old = oldColumns[index] ?? EMPTY;
    const next = newColumns[index] ?? EMPTY;
    const name = sectionName(index, index < newCount ? newCount : oldCount);
    const prefix = name ? `${capitalize(name)}: ` : "";
    if (index >= oldCount) lines.push({ sign: "+", text: `Nowa ${name}` });
    if (index >= newCount) {
      lines.push({ sign: "-", text: `Usunięta ${name}` });
      continue;
    }

    for (const kind of KINDS) {
      const delta = next[kind] - old[kind];
      if (delta) {
        lines.push({
          sign: delta > 0 ? "+" : "-",
          // Znak linii wystarcza; po nazwie sekcji powtarzamy go dla czytelności.
          text: `${prefix}${prefix ? (delta > 0 ? "+" : "−") : ""}${counted(Math.abs(delta), kind)} (teraz ${next[kind]})`,
        });
      }
      if (next[kind]) {
        const label = prefix ? `${prefix}${SIZE_NAMES[kind]}` : capitalize(SIZE_NAMES[kind]);
        lines.push(
          ...textChange(
            label,
            summarizeSizes(old[`${kind}Sizes`]),
            summarizeSizes(next[`${kind}Sizes`]),
          ),
        );
      }
    }
    if (next.shelves) {
      lines.push(
        ...textChange(
          `${prefix}${prefix ? "u" : "U"}kład półek`,
          summarizeShelfPlacement(old) || "równo",
          summarizeShelfPlacement(next) || "równo",
        ),
      );
    }
    const rodList = (column: InteriorColumn) =>
      (column.rodsHeights ?? []).map((height) => height ?? "auto").join(", ");
    if (next.rods) {
      lines.push(
        ...textChange(`${prefix}wysokość drążków od podłogi`, rodList(old), rodList(next)),
      );
    }
    const drawerList = (column: InteriorColumn) =>
      column.drawersHeights?.map((height) => height ?? "auto").join(", ");
    if (next.drawers && (drawerList(old) || drawerList(next))) {
      lines.push(
        ...textChange(
          `${prefix}wysokości szuflad`,
          drawerList(old) ?? mm(old.drawerHeightMm),
          drawerList(next) ?? mm(next.drawerHeightMm),
        ),
      );
    } else if (next.drawers && old.drawerHeightMm !== next.drawerHeightMm) {
      lines.push({
        sign: "~",
        text: `${prefix}wysokość szuflady: ${mm(old.drawerHeightMm)} → ${mm(next.drawerHeightMm)}`,
      });
    }
    if (old.widthMm !== next.widthMm) {
      lines.push({
        sign: "~",
        text: `${prefix}szerokość: ${mm(old.widthMm)} → ${mm(next.widthMm)}`,
      });
    }
  }
  lines.push(...detailChanges(before.interior?.details ?? [], after.interior?.details ?? []));
  return lines;
}

function itemChanges(before: MeasurementItem, after: MeasurementItem): ChangeLine[] {
  const subject = after.dimensions ? after.label : null;
  const lines: ChangeLine[] = [];
  const add = (text: string, sign: ChangeLine["sign"] = "~") => lines.push({ sign, text, subject });

  if (before.label !== after.label) add(`Nazwa: ${before.label} → ${after.label}`);

  if (before.dimensions && after.dimensions) {
    for (const [key, name] of [
      ["heightMm", "Wysokość"],
      ["widthMm", "Szerokość"],
      ["depthMm", "Głębokość"],
    ] as const) {
      const from = before.dimensions[key];
      const to = after.dimensions[key];
      if (from !== to) add(`${name}: ${from} mm → ${to} mm`);
    }
    const nested = [
      ...textChange("Parametr", before.size ?? "", after.size ?? ""),
      ...textChange("Skos", describeSlope(before), describeSlope(after)),
      ...interiorChanges(before, after),
    ];
    lines.push(...nested.map((line) => ({ ...line, subject })));
    // Drzwi przesuwne i liczba skrzydeł (test 14): bez tego wiersza podgląd pisał „Nie rozpoznano
    // żadnych zmian”, choć zmiana trafiała do projektu.
    const doors = (item: MeasurementItem) =>
      item.slidingDoors
        ? `przesuwne${item.slidingPanels ? `, ${item.slidingPanels} skrzydła` : ""}`
        : "uchylne";
    if (doors(before) !== doors(after)) add(`Drzwi: ${doors(before)} → ${doors(after)}`);
  } else if (
    before.valueMm !== after.valueMm ||
    before.size !== after.size ||
    Boolean(before.dimensions) !== Boolean(after.dimensions)
  ) {
    add(
      `${after.label}: ${formatMeasurementWithUnit(before)} → ${formatMeasurementWithUnit(after)}`,
    );
  }

  if (before.room?.wall !== after.room?.wall && after.room) {
    add(`${after.label}, ściana: ${before.room?.wall ?? "brak"} → ${after.room.wall ?? "brak"}`);
  }
  return lines;
}

/** Wyłącznie to, co faktycznie się zmieni po zatwierdzeniu. */
export function describeChanges(before: MeasurementItem[], after: MeasurementItem[]): ChangeLine[] {
  const diff = diffMeasurements(before, after);
  const whole = (item: MeasurementItem, sign: "+" | "-"): ChangeLine => ({
    sign,
    text: `${item.label}: ${formatMeasurementWithUnit(item)}${equipment(item)}`,
    subject: null,
  });
  return [
    ...diff.changed.flatMap(({ before: old, after: next }) => itemChanges(old, next)),
    ...diff.added.map((item) => whole(item, "+")),
    ...diff.removed.map((item) => whole(item, "-")),
  ];
}
