import type { ReactNode } from "react";
import type { EditTarget } from "@/lib/dimension-edit";

/**
 * Etykieta wymiaru na rysunku, którą można dotknąć. Bez `editable` (wydruk, PDF) rysuje tylko
 * sam napis; w podglądzie dodaje ramkę i pole dotyku ok. 40 px.
 */
export function EditTag({
  target,
  editable,
  x,
  y,
  width,
  transform,
  children,
}: {
  target: EditTarget;
  editable: boolean;
  /** Środek napisu. */
  x: number;
  y: number;
  width: number;
  transform?: string | undefined;
  children: ReactNode;
}) {
  if (!editable) return <>{children}</>;
  return (
    <g
      data-edit={JSON.stringify(target)}
      role="button"
      tabIndex={0}
      aria-label="Popraw wymiar"
      className="cursor-pointer"
    >
      <rect
        x={x - Math.max(width, 44) / 2}
        y={y - 20}
        width={Math.max(width, 44)}
        height={40}
        fill="transparent"
        transform={transform}
      />
      <rect
        x={x - width / 2}
        y={y - 8}
        width={width}
        height={16}
        rx={4}
        fill="var(--card)"
        stroke="var(--primary)"
        strokeOpacity="0.55"
        strokeWidth="0.8"
        transform={transform}
      />
      {children}
    </g>
  );
}
