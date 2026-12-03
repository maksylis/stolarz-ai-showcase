import { ISO_DASH, ISO_VIEW, type IsoShape, type Rgb } from "@/lib/isometric";

const rgb = ([r, g, b]: Rgb) => `rgb(${r} ${g} ${b})`;

/** Wektorowy rzut izometryczny (ekran i wydruk); białe tło jak na papierze. */
export function IsometricView({ shapes }: { shapes: IsoShape[] }) {
  return (
    <svg
      viewBox={`0 0 ${ISO_VIEW.width} ${ISO_VIEW.height}`}
      className="block h-auto w-full bg-white"
      role="img"
      aria-label="Rzut izometryczny mebla"
    >
      {shapes.map((shape, index) => {
        if (shape.type === "polygon") {
          return (
            <polygon
              key={index}
              points={shape.points.map((point) => point.join(",")).join(" ")}
              fill={rgb(shape.fill)}
              fillOpacity={shape.opacity}
              stroke={rgb(shape.stroke)}
              strokeWidth="0.6"
              strokeLinejoin="round"
            />
          );
        }
        if (shape.type === "line") {
          return (
            <line
              key={index}
              x1={shape.from[0]}
              y1={shape.from[1]}
              x2={shape.to[0]}
              y2={shape.to[1]}
              stroke={rgb(shape.color)}
              strokeWidth={shape.width}
              strokeLinecap={shape.dash ? "butt" : "round"}
              strokeDasharray={shape.dash ? ISO_DASH.join(" ") : undefined}
            />
          );
        }
        if (shape.type === "circle") {
          return (
            <circle
              key={index}
              cx={shape.at[0]}
              cy={shape.at[1]}
              r={shape.radius}
              fill="white"
              stroke={rgb(shape.color)}
              strokeWidth={shape.width}
            />
          );
        }
        const [x, y] = shape.at;
        return (
          <text
            key={index}
            x={x}
            y={y}
            textAnchor={shape.anchor}
            dominantBaseline="middle"
            fontSize={shape.size}
            fontWeight="700"
            fontFamily="Helvetica, Arial, sans-serif"
            fill={rgb(shape.color)}
            transform={shape.angle ? `rotate(${shape.angle} ${x} ${y})` : undefined}
          >
            {shape.text}
          </text>
        );
      })}
    </svg>
  );
}
