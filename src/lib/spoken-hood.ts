/**
 * "Nad płytą okap 600" (test 13): okap wisi w osi wskazanego mebla i zastępuje zwykłą górną
 * szafkę, która tam wisiała — inaczej oba stoją w tym samym miejscu (krytyczne "Szafki nachodzą
 * na siebie"). Gdy model okapu nie oddał (częste w Dograj bez układu), aplikacja dokłada go ze
 * zdania. Spód 650 mm nad blatem (typowy minimalny odstęp okapu od płyty), góra równo z górną
 * szafką, którą zastąpił.
 */
import { COUNTERTOP_MM } from "./construction";
import { getRoomLayout } from "./layout";
import { hoodStyle } from "./furniture";
import { placeFurniture } from "./layout-placement";
import type { MeasurementItem, MeasurementProject } from "./measurements";

const HOOD = /okap/iu;
const SAID =
  /nad\s+(\p{L}+)(?:\s+\p{L}+)?\s+okap(?:\s+(\d{3,4}))?|okap(?:\s+(\d{3,4}))?\s+nad\s+(\p{L}+)/iu;
/** Odstęp spodu okapu od blatu nad płytą. */
export const HOOD_ABOVE_COUNTER_MM = 650;
const HOOD_DEFAULT = { heightMm: 400, depthMm: 320 };
/** Zwykła szafka wisząca, którą okap może zastąpić (nie półka, nie lustro). */
const PLAIN_UPPER = /^(?:szafk\p{L}*\s+)?(?:g[óo]rn|wisz)\p{L}*(?:\s+szafk\p{L}*)?$/iu;

const stem = (word: string) => word.toLocaleLowerCase("pl").slice(0, 4);

export function withSpokenHood(project: MeasurementProject, spoken: string): MeasurementProject {
  const layout = getRoomLayout(project);
  if (!layout) return project;
  let measurements = project.measurements;
  for (const clause of spoken.split(/[.;!?]+/u)) {
    const said = SAID.exec(clause);
    if (!said) continue;
    const target = stem(said[1] ?? said[4]!);
    const widthSaid = Number(said[2] ?? said[3] ?? 0) || null;
    const placed = placeFurniture({ ...project, measurements }, layout).placed;
    const lowers = placed.filter(
      (u) =>
        u.level === "floor" &&
        !u.armOf &&
        (u.unit.label.toLocaleLowerCase("pl").match(/\p{L}{3,}/gu) ?? []).some(
          (word) => word.slice(0, 4) === target,
        ),
    );
    if (lowers.length !== 1) continue;
    const lower = lowers[0]!;
    const hoods = measurements.filter((item) => HOOD.test(item.label));
    if (hoods.length > 1) continue;
    const hood: MeasurementItem = hoods[0] ?? {
      id: `okap-glos-${Date.now().toString(36)}`,
      label: "Okap",
      valueMm: HOOD_DEFAULT.heightMm,
      dimensions: { widthMm: widthSaid ?? lower.widthMm, ...HOOD_DEFAULT },
      assumedDepth: true,
      assumedSize: true,
      confirmedSize: ["widthMm"],
    };
    const widthMm = widthSaid ?? hood.dimensions?.widthMm ?? lower.widthMm;
    const alongMm = Math.round(lower.alongMm + (lower.widthMm - widthMm) / 2);
    // Zwykłe górne szafki na tej ścianie w miejscu okapu — okap je zastępuje.
    const replaced = placed.filter(
      (u) =>
        u.level === "upper" &&
        u.wallId === lower.wallId &&
        u.unit.id !== hood.id &&
        PLAIN_UPPER.test(u.unit.label.trim()) &&
        u.alongMm < alongMm + widthMm - 0.5 &&
        alongMm < u.alongMm + u.widthMm - 0.5,
    );
    // Okap już wisi nad tym meblem, a w jego miejscu nic nie wisi ("nad płytą okap, po bokach
    // górne"): bez zmian. Okap gdzie indziej (model postawił go nad zlewem na innej ścianie,
    // test 2026-12-16) albo ukryty, bo nie mieścił się w ciągu, przenosimy nad wskazany mebel.
    const current = hoods.length ? placed.find((u) => u.unit.id === hood.id) : undefined;
    const above =
      current !== undefined &&
      current.wallId === lower.wallId &&
      current.alongMm < lower.alongMm + lower.widthMm &&
      lower.alongMm < current.alongMm + current.widthMm;
    if (hoods.length && !replaced.length && above) continue;
    const mountHeightMm = lower.topMm + COUNTERTOP_MM + HOOD_ABOVE_COUNTER_MM;
    // Góra okapu: jak zastąpione górne, inaczej równo z górnymi szafkami w kuchni (test 2026-12-17:
    // okap 1508–2228 sterczał nad górnymi 1358–2078 na sąsiedniej ścianie).
    const uppers = placed.filter((u) => u.level === "upper" && PLAIN_UPPER.test(u.unit.label.trim()));
    const sameWall = uppers.filter((u) => u.wallId === lower.wallId);
    const top = replaced.length
      ? Math.max(...replaced.map((u) => u.topMm))
      : (sameWall.length ? sameWall : uppers).length
        ? Math.max(...(sameWall.length ? sameWall : uppers).map((u) => u.topMm))
        : null;
    const heightMm =
      top !== null && top - mountHeightMm >= 300
        ? top - mountHeightMm
        : (hood.dimensions?.heightMm ?? HOOD_DEFAULT.heightMm);
    const placedHood: MeasurementItem = {
      ...hood,
      valueMm: heightMm,
      dimensions: {
        depthMm: HOOD_DEFAULT.depthMm,
        ...hood.dimensions,
        widthMm,
        heightMm,
      },
      placement: { wallId: lower.wallId, alongMm },
      mountHeightMm,
      // Wysokość i spód przyjęte przez aplikację: na listę „Do zmierzenia”.
      assumedSize: true,
      confirmedSize: ["widthMm"],
    };
    // Okap na swoim miejscu listy (numery mebli się nie przesuwają), nowy — na końcu.
    const gone = new Set(replaced.map((u) => u.unit.id));
    const at = measurements.findIndex((item) => item.id === hood.id);
    const swapped =
      at < 0
        ? [...measurements, placedHood]
        : measurements.map((item, i) => (i === at ? placedHood : item));
    measurements = swapped.filter((item) => !gone.has(item.id));
  }
  measurements = builtinLikeUppers({ ...project, measurements }, layout);
  return measurements === project.measurements ? project : { ...project, measurements };
}

/**
 * Okap podszafkowy (w szafce) to w praktyce szafka górna: z przyjętym położeniem w pionie wisi
 * jak górne szafki w kuchni (ten sam spód i wysokość), nie 650 mm nad blatem jak okap kominowy.
 */
function builtinLikeUppers(
  project: MeasurementProject,
  layout: NonNullable<ReturnType<typeof getRoomLayout>>,
): MeasurementItem[] {
  const hoods = project.measurements.filter(
    (item) => item.assumedSize && item.dimensions && hoodStyle({ label: item.label }) === "builtin",
  );
  if (!hoods.length) return project.measurements;
  const uppers = placeFurniture(project, layout).placed.filter(
    (u) => u.level === "upper" && PLAIN_UPPER.test(u.unit.label.trim()),
  );
  if (!uppers.length) return project.measurements;
  const bottom = Math.min(...uppers.map((u) => u.bottomMm));
  const heightMm = Math.max(...uppers.map((u) => u.topMm)) - bottom;
  return project.measurements.map((item) =>
    hoods.includes(item) && (item.mountHeightMm !== bottom || item.dimensions!.heightMm !== heightMm)
      ? { ...item, valueMm: heightMm, mountHeightMm: bottom, dimensions: { ...item.dimensions!, heightMm } }
      : item,
  );
}
