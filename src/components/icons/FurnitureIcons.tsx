import type { SVGProps } from "react";
import { furnitureIconKind, type FurnitureIconKind } from "@/lib/project-icon";
import type { MeasurementItem } from "@/lib/measurements";

type IconProps = SVGProps<SVGSVGElement>;

/**
 * Rysunek na siatce 24×24 w stylu "blueprint": płyty (półprzezroczyste), kreska i pomarańczowe
 * detale. Zestaw w jednym miejscu — podmiana rysunku nie rusza reszty aplikacji.
 */
interface Drawing {
  fill?: string[];
  line: string[];
  accentFill?: string[];
  accentLine?: string[];
}

const ruler: Drawing = {
  fill: ["M4 3v17h17z"],
  line: ["M4 3v17h17z", "M8 20v-2M12 20v-2M16 20v-2"],
  accentLine: ["M7.5 11v4h4z"],
};

const DRAWINGS: Record<FurnitureIconKind, Drawing> = {
  // Okap, szafka górna, blat z baterią i szafki dolne.
  kitchen: {
    fill: ["M13.5 2.5h7.5v5.5h-7.5z", "M3 15.5h18V22H3z"],
    line: [
      "M13.5 2.5h7.5v5.5h-7.5z",
      "M17.25 2.5V8",
      "M3 15.5V22h18v-6.5",
      "M12 15.5V22",
      "M5.5 18h4v2h-4z",
      "M15 18h3",
    ],
    accentFill: ["M5 4.5h3L10.5 9h-8z", "M2 13h20v2.5H2z"],
    accentLine: ["M6.5 2v2.5", "M18 13v-1.7a1.5 1.5 0 0 0-3 0"],
  },
  // Salon: telewizor nad niską szafką RTV.
  living: {
    fill: ["M4 2.5h16v10H4z", "M2 16.5h20v4.5H2z"],
    line: ["M4 2.5h16v10H4z", "M2 16.5h20v4.5H2z", "M9 16.5V21M15 16.5V21", "M4 21v1.5M20 21v1.5"],
    accentFill: ["M10.5 12.5h3v2h-3z", "M8 14.5h8v2H8z"],
    accentLine: ["M5.5 18.75h1.5M17 18.75h1.5"],
  },
  // Dwudrzwiowa szafa na cokole.
  wardrobe: {
    fill: ["M5 2h14v17H5z"],
    line: ["M5 2h14v17H5z", "M12 2v17", "M6.5 19v3h11v-3"],
    accentLine: ["M10 9.5v3M14 9.5v3"],
  },
  // Szafa ze ściętym dachem.
  slope: {
    fill: ["M5 22V10.5l7-4.9h7V22z"],
    line: [
      "M2 22V9",
      "M12 2h10v20",
      "M5 22V10.5M19 5.6V22M12 5.6h7",
      "M12 5.6V22",
      "M9.8 14v3M14.2 14v3",
    ],
    accentLine: ["M2 9l10-7", "M5 10.5l7-4.9"],
  },
  // Szuflada i drzwiczki na nóżkach.
  cabinet: {
    fill: ["M4 5h16v14H4z"],
    line: ["M4 5h16v14H4z", "M4 10h16M12 10v9", "M6 19v2.5M18 19v2.5"],
    accentLine: ["M10 7.5h4M9.5 13v2.5M14.5 13v2.5"],
  },
  // Otwarte półki z przedmiotami.
  shelf: {
    fill: ["M5 3h14v18H5z"],
    line: ["M5 2v20M19 2v20", "M5 3h14M5 9h14M5 15h14M5 21h14"],
    accentFill: ["M7.5 5.5h2V9h-2z", "M10.5 4.5h2V9h-2z", "M14 11h3v4h-3z"],
  },
  // Blat na nogach z szufladą.
  table: {
    fill: ["M13 9.5h7V14h-7z"],
    line: ["M4 9.5V20M20 9.5V20", "M13 9.5V14h7", "M15.5 12h2"],
    accentFill: ["M2 7h20v2.5H2z"],
  },
  // Ekierka stolarska: wnęki proste i pozostałe pomiary.
  measure: ruler,
};

function Glyph({ drawing, ...props }: IconProps & { drawing: Drawing }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {drawing.fill?.map((d) => (
        <path key={d} d={d} fill="currentColor" fillOpacity="0.18" stroke="none" />
      ))}
      {drawing.line.map((d) => (
        <path key={d} d={d} />
      ))}
      {drawing.accentFill?.map((d) => (
        <path
          key={d}
          d={d}
          data-accent
          fill="var(--primary)"
          stroke="var(--primary)"
          strokeWidth="1.3"
        />
      ))}
      {drawing.accentLine?.map((d) => (
        <path key={d} d={d} data-accent stroke="var(--primary)" strokeWidth="1.8" />
      ))}
    </svg>
  );
}

export const ICONS = Object.fromEntries(
  (Object.keys(DRAWINGS) as FurnitureIconKind[]).map((kind) => [
    kind,
    (props: IconProps) => <Glyph drawing={DRAWINGS[kind]} {...props} />,
  ]),
) as Record<FurnitureIconKind, (props: IconProps) => React.JSX.Element>;

/** Ikona projektu na kafelku warsztatowym; siatka tylko w większym rozmiarze. */
export function ProjectTile({
  title,
  measurements,
  size = "md",
}: {
  title: string;
  measurements?: MeasurementItem[];
  size?: "sm" | "md";
}) {
  const kind = furnitureIconKind(title, measurements);
  const Icon = ICONS[kind];
  return (
    <div
      data-icon={kind}
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-xl text-white ${size === "sm" ? "h-10 w-10 bg-blueprint" : "h-12 w-12 bg-blueprint bg-blueprint-grid"}`}
    >
      <Icon className={size === "sm" ? "h-6 w-6" : "h-7.5 w-7.5"} />
    </div>
  );
}
