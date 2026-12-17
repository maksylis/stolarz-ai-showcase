import type { LayoutPatch } from "@/lib/layout-voice";
import type { MeasurementItem } from "@/lib/measurements";
import type { RecordingInput } from "@/lib/voice-recording";

/**
 * Typowe pomyłki modeli, zebrane z prawdziwych nagrań (2026-12-03/04). Każda zmienia zapisaną
 * odpowiedź modelu tak, jak model potrafi odpowiedzieć na to samo zdanie innym razem. Wynik
 * nagrania ma się od tego nie zmienić: to, co wynika z samego zdania, aplikacja ma odczytać
 * i tak (patrz "expect" w plikach nagrań).
 */
export type Answer = Pick<RecordingInput, "parsed" | "layoutPatch">;

export type ModelMistake = {
  id: string;
  /** Opis dla człowieka (tabela wyników). */
  label: string;
  /** Czy ta pomyłka w ogóle może wystąpić w tej odpowiedzi (jest co zepsuć). */
  applies: (answer: Answer, spoken: string) => boolean;
  mutate: (answer: Answer, spoken?: string) => Answer;
};

const SHELF = /^p[óo][łl]k\p{L}*\s+wisz/iu;
/** "Wieszak otwarty 1200 z ławką na wysokości 450": mebel przedpokoju z dodatkiem. */
const HOLDER =
  /(?:wieszak|[łl]awk|siedzisk)\p{L}*(?:\s+\p{L}+)?\s+\d{3,4}\s+z\s+\p{L}+\s+na\s+wysoko/iu;
const HALL_HEAD = /^wieszak/iu;
const HALL_PART = /^(?:[łl]awk|siedzisk)/iu;
/**
 * Drugi mebel ściany, któremu model może wpisać szerokość poprzedniego: w zdaniu jego nazwa pada
 * raz, tuż przed liczbą (szerokością), a obaj mają inne podane szerokości.
 */
const neighbourVictim = (a: Answer, spoken?: string) => {
  const patch = patchOf(a);
  if (!patch) return null;
  for (const placement of patch.placements) {
    const before = patch.placements.filter(
      (p) => p.wallId === placement.wallId && p.widthMm && p !== placement,
    )[0];
    if (!before || before === placement || !placement.widthMm) continue;
    // Pomyłka z nagrania przedpokoju: szafa (bez wnętrza z listy, które by zginęło).
    if (!/^szaf[ay]?$|^garderob/iu.test(placement.label.trim())) continue;
    if (patch.placements.indexOf(before) > patch.placements.indexOf(placement)) continue;
    if (before.widthMm === placement.widthMm) continue;
    if (patch.placements.filter((p) => p.label === placement.label).length > 1) continue;
    if (spoken !== undefined) {
      const name = placement.label.toLocaleLowerCase("pl");
      const text = spoken.toLocaleLowerCase("pl");
      const said = [...text.matchAll(new RegExp(`(?<!\\p{L})${name}\\s+\\d{3,4}`, "gu"))];
      if (said.length !== 1 || text.split(name).length !== 2) continue;
    }
    return { placement, widthMm: before.widthMm };
  }
  return null;
};
/** "Półki wiszące po 800, na 1300 i na 1650": kilka wysokości zawieszenia po jednej szerokości. */
const STACKED_MOUNTS =
  /wisz[ąa]c\p{L}*\s+po\s+\d{3,4},?\s+na\s+\d{4}(?:\s*(?:,|i)\s*(?:na\s+)?\d{4})+/iu;
/**
 * Mebel stojący bez podanego położenia, który jest też na liście mebli, a jego nazwa pada w zdaniu
 * raz, po nazwie ściany w tym samym zdaniu ("Na A …, obok kontener") — ostatni taki.
 */
/**
 * Mebel "pod oknem" ("Na A pod oknem biurko 1200", "komoda pod oknem"), którego położenie model
 * policzył z okna, choć w zdaniu nie padło "od lewej" dla tego mebla.
 */
const underWindow = (a: Answer, spoken: string) => {
  const text = spoken.toLocaleLowerCase("pl");
  return patchOf(a)?.placements.find((p) => {
    if (p.alongMm == null) return false;
    const stem = p.label
      .toLocaleLowerCase("pl")
      .match(/\p{L}{4,}/u)?.[0]
      .slice(0, 4);
    if (!stem) return false;
    const near = new RegExp(
      `pod\\s+okn\\p{L}*\\s+${stem}\\p{L}*([^.;]*)|${stem}\\p{L}*\\s+pod\\s+okn\\p{L}*([^.;]*)`,
      "u",
    ).exec(text);
    return Boolean(near) && !/od\s+(?:lewej|prawej)/u.test(near![1] ?? near![2] ?? "");
  });
};

const droppable = (a: Answer, spoken: string) => {
  const text = spoken.toLocaleLowerCase("pl");
  const listed = new Set(
    items(a)
      .filter((i) => i.dimensions)
      .map((i) => i.label),
  );
  return patchOf(a)
    ?.placements.filter((p) => {
      if (p.alongMm != null || p.wallId === "island" || !listed.has(p.label)) return false;
      // Ostatni mebel stojący ściany (jak kontener za biurkiem): kolejność reszty się nie zmienia.
      const floor = patchOf(a)!.placements.filter(
        (o) => o.wallId === p.wallId && !/wisz|g[óo]rn|okap/iu.test(o.label),
      );
      if (floor.at(-1) !== p) return false;
      if (/wisz|g[óo]rn|okap|zlew|naro[żz]n/iu.test(p.label)) return false;
      const word = p.label.toLocaleLowerCase("pl").match(/\p{L}{4,}/u)?.[0];
      if (!word) return false;
      const stem = word.slice(0, Math.max(4, word.length - 2));
      const hits = [...text.matchAll(new RegExp(`(?<!\\p{L})${stem}\\p{L}*`, "gu"))];
      if (hits.length !== 1) return false;
      const at = hits[0]!.index!;
      const sentence = text.slice(text.lastIndexOf(".", at) + 1, at);
      const wall = [...sentence.matchAll(/(?:(?<!\p{L})na|[śs]cian\p{L}*)\s+([a-d])(?!\p{L})/gu)]
        .at(-1)?.[1]
        ?.toUpperCase();
      return (
        wall === p.wallId && patchOf(a)!.placements.filter((o) => o.label === p.label).length === 1
      );
    })
    .at(-1);
};
const patchOf = (answer: Answer) => answer.layoutPatch;
const items = (answer: Answer): MeasurementItem[] => (answer.parsed.ok ? answer.parsed.data : []);
const withItems = (answer: Answer, data: MeasurementItem[]): Answer =>
  answer.parsed.ok ? { ...answer, parsed: { ...answer.parsed, data } } : answer;
const withPatch = (answer: Answer, change: (patch: LayoutPatch) => LayoutPatch): Answer =>
  answer.layoutPatch ? { ...answer, layoutPatch: change(answer.layoutPatch) } : answer;
const isWallItem = (item: MeasurementItem) => /^[śs]ciana [A-D]$/iu.test(item.label.trim());
const isSink = (label: string) => /zlew/iu.test(label);
/** Szafka bez własnej nazwy ("Szafka dolna", "Dolna") — tylko takie model nazywał "Zlew". */
const isPlain = (label: string) => /^(?:szafka\s+)?doln\p{L}*(?:\s+szafka)?$/iu.test(label.trim());
/** Szafka ustawiana po kolei (bez położenia) w ciągu co najmniej trzech szafek na ścianie. */
const placedByOrder = (patch: LayoutPatch, placement: LayoutPatch["placements"][number]) =>
  placement.alongMm == null &&
  placement.wallId !== "island" &&
  patch.placements.filter((o) => o.wallId === placement.wallId && o.alongMm == null).length >= 3;
/** Szafa z co najmniej dwoma modułami o podanych szerokościach, które razem dają jej szerokość. */
const splittable = (item: MeasurementItem) => {
  const columns = item.interior?.columns ?? [];
  return (
    /szaf|garderob/iu.test(item.label) &&
    Boolean(item.dimensions) &&
    columns.length >= 2 &&
    columns.every((column) => column.widthMm) &&
    Math.abs(
      columns.reduce((sum, column) => sum + column.widthMm!, 0) - item.dimensions!.widthMm,
    ) <= 5
  );
};
const cm = (value: unknown) => (typeof value === "number" ? Math.round(value / 10) : value);

export const MODEL_MISTAKES: ModelMistake[] = [
  {
    id: "wall-missing",
    label: "zgubiona długość ściany",
    applies: (a) => Boolean(patchOf(a)?.walls.length) || items(a).some(isWallItem),
    mutate: (a) =>
      withItems(
        withPatch(a, (p) => ({ ...p, walls: [] })),
        items(a).filter((item) => !isWallItem(item)),
      ),
  },
  {
    id: "wall-in-cm",
    label: "ściana w cm (3100 → 310)",
    applies: (a) => Boolean(patchOf(a)?.walls.some((w) => (w.lengthMm ?? 0) >= 1000)),
    mutate: (a) =>
      withItems(
        withPatch(a, (p) => ({
          ...p,
          walls: p.walls.map((w) => ({ ...w, lengthMm: cm(w.lengthMm) as number | null })),
        })),
        items(a).map((item) =>
          isWallItem(item) ? { ...item, valueMm: cm(item.valueMm) as number } : item,
        ),
      ),
  },
  {
    id: "installations-in-cm",
    label: "instalacje w cm (1000 → 100)",
    applies: (a) =>
      Boolean(
        patchOf(a)?.installations.some(
          (i) => (i["alongMm"] as number) >= 100 || (i["heightMm"] as number) >= 100,
        ),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        installations: p.installations.map((i) => ({
          ...i,
          alongMm: cm(i["alongMm"]) as number | null,
          heightMm: cm(i["heightMm"]) as number | null,
        })),
      })),
  },
  {
    id: "room-height-from-elsewhere",
    label: "wysokość pokoju wzięta z innej liczby (szafka 820)",
    applies: (a) => Boolean(patchOf(a)),
    mutate: (a) => withPatch(a, (p) => ({ ...p, heightMm: 820 })),
  },
  {
    id: "invented-window-place",
    label: "dopisane „na środku” i „od podłogi” przy oknie",
    applies: (a) => Boolean(patchOf(a)?.openings.some((o) => o.kind === "window")),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        openings: p.openings.map((o) =>
          o.kind === "window" ? { ...o, centered: true, fromFloor: true } : o,
        ),
      })),
  },
  {
    id: "positions-lost",
    label: "zgubione położenia („od lewej”) instalacji i okien",
    applies: (a) =>
      Boolean(
        patchOf(a)?.installations.some((i) => i["alongMm"] != null) ||
        patchOf(a)?.openings.some((o) => o["alongMm"] != null),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        installations: p.installations.map((i) => ({ ...i, alongMm: null })),
        openings: p.openings.map((o) => ({ ...o, alongMm: null })),
      })),
  },
  {
    id: "sink-every-unit",
    label: "każda zwykła szafka ciągu nazwana „Zlew”",
    applies: (a) => Boolean(patchOf(a)?.placements.some((p) => isSink(p.label))),
    mutate: (a) =>
      withPatch(a, (p) => {
        const wall = p.placements.find((x) => isSink(x.label))!.wallId;
        return {
          ...p,
          placements: p.placements.map((x) =>
            x.wallId === wall && isPlain(x.label) ? { ...x, label: "Zlew" } : x,
          ),
        };
      }),
  },
  {
    id: "sink-unnamed",
    label: "żadna szafka nie nazwana „Zlew”",
    applies: (a) => Boolean(patchOf(a)?.placements.some((p) => isSink(p.label))),
    mutate: (a) =>
      withItems(
        withPatch(a, (p) => ({
          ...p,
          // Osobny "Zlew" bez szerokości (zlew w ciągu): bez nazwy model by go nie wypisał.
          placements: p.placements
            .filter((x) => !(isSink(x.label) && x.widthMm == null))
            .map((x) => (isSink(x.label) ? { ...x, label: "Szafka dolna" } : x)),
        })),
        items(a).map((item) => (isSink(item.label) ? { ...item, label: "Szafka dolna" } : item)),
      ),
  },
  {
    id: "slope-partial",
    label: "niepełny skos (bez szerokości)",
    applies: (a) => Boolean(patchOf(a)?.ceilingSlope),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        ceilingSlope: p.ceilingSlope && { ...p.ceilingSlope, widthMm: null },
      })),
  },
  {
    id: "positions-computed",
    label: "położenia szafek policzone przez model (600, 1200, 1800 …), choć nie padły w zdaniu",
    applies: (a) => Boolean(patchOf(a)?.placements.some((p) => placedByOrder(patchOf(a)!, p))),
    mutate: (a) =>
      withPatch(a, (p) => {
        const seen = new Map<string, number>();
        return {
          ...p,
          placements: p.placements.map((x) => {
            if (!placedByOrder(p, x)) return x;
            const step = p.placements.find((o) => o.wallId === x.wallId && o.widthMm)?.widthMm;
            const index = seen.get(x.wallId) ?? 0;
            seen.set(x.wallId, index + 1);
            return index === 0 || !step ? x : { ...x, alongMm: index * step };
          }),
        };
      }),
  },
  // Pomyłki poprawiane wcześniej (historia zmian 2026-11-29 … 2026-12-03).
  {
    id: "sink-first-unit",
    label: "„Zlew” nazwana tylko pierwsza zwykła szafka (be3b7aa)",
    applies: (a) =>
      Boolean(patchOf(a)?.placements.some((p) => isSink(p.label))) &&
      Boolean(patchOf(a)?.placements.some((p) => isPlain(p.label))),
    mutate: (a) =>
      withPatch(a, (p) => {
        const first = p.placements.findIndex((x) => isPlain(x.label));
        return {
          ...p,
          placements: p.placements
            .filter((x) => !(isSink(x.label) && x.widthMm == null))
            .map((x, i) =>
              i === first
                ? { ...x, label: "Zlew" }
                : isSink(x.label)
                  ? { ...x, label: "Szafka dolna" }
                  : x,
            ),
        };
      }),
  },
  {
    id: "short-names",
    label: "skrócone nazwy: „Dolna”, „Narożna”, „Ślepa” (856c707)",
    applies: (a) =>
      [...items(a).map((i) => i.label), ...(patchOf(a)?.placements.map((p) => p.label) ?? [])].some(
        (label) => /szafka (?:dolna|narożna)/iu.test(label),
      ),
    mutate: (a) => {
      const short = (label: string) =>
        label
          .replace(/^szafka narożna ślepa$/iu, "Ślepa")
          .replace(/^szafka narożna$/iu, "Narożna")
          .replace(/^szafka dolna$/iu, "Dolna");
      return withItems(
        withPatch(a, (p) => ({
          ...p,
          placements: p.placements.map((x) => ({ ...x, label: short(x.label) })),
        })),
        items(a).map((item) => ({ ...item, label: short(item.label) })),
      );
    },
  },
  {
    id: "plural-names",
    label: "nazwy w liczbie mnogiej: „szafki dolne”, „szafki wiszące” (nagranie 4.12)",
    applies: (a) =>
      Boolean(
        patchOf(a)?.placements.some((p) => /^(?:szafka\s+)?(?:dolna|wisząca)$/iu.test(p.label)),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        placements: p.placements.map((x) =>
          /^(?:szafka\s+)?dolna$/iu.test(x.label)
            ? { ...x, label: "szafki dolne" }
            : /^(?:szafka\s+)?wisząca$/iu.test(x.label)
              ? { ...x, label: "szafki wiszące" }
              : x,
        ),
      })),
  },
  {
    id: "number-mismatch",
    label:
      "rodzaj szafki w liczbie mnogiej przy „Szafka”: „Szafka górne”, „Szafka dolne” (2026-12-05)",
    applies: (a) =>
      Boolean(patchOf(a)?.placements.some((p) => /^szafka\s+(?:dolna|górna)$/iu.test(p.label))),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        placements: p.placements.map((x) =>
          /^szafka\s+(?:dolna|górna)$/iu.test(x.label)
            ? { ...x, label: x.label.replace(/(doln|górn)a$/iu, "$1e") }
            : x,
        ),
      })),
  },
  {
    id: "blind-lost",
    label: "zgubione „ślepa” w szafce narożnej (856c707)",
    applies: (a) =>
      [...items(a).map((i) => i.label), ...(patchOf(a)?.placements.map((p) => p.label) ?? [])].some(
        (label) => /ślep/iu.test(label),
      ),
    mutate: (a) => {
      const lost = (label: string) => label.replace(/\s*ślep\p{L}*/iu, "").trim() || "Narożna";
      return withItems(
        withPatch(a, (p) => ({
          ...p,
          placements: p.placements.map((x) => ({ ...x, label: lost(x.label) })),
        })),
        items(a).map((item) => ({ ...item, label: lost(item.label) })),
      );
    },
  },
  {
    id: "word-order",
    label: "„Dolna szafka” zamiast „Szafka dolna” (573038f)",
    applies: (a) => items(a).some((i) => /^szafka dolna/iu.test(i.label)),
    mutate: (a) =>
      withItems(
        a,
        items(a).map((item) => ({
          ...item,
          label: item.label.replace(/^szafka dolna/iu, "Dolna szafka"),
        })),
      ),
  },
  {
    id: "furniture-list-empty",
    label: "model mebli zwraca pustą listę (c5b9a52, 2298687)",
    applies: (a) => items(a).some((item) => !isWallItem(item)),
    mutate: (a) => withItems(a, []),
  },
  {
    id: "modules-as-wardrobes",
    label: "moduły szafy jako osobne szafy (af92c08)",
    applies: (a, spoken) =>
      /modu[łl]/iu.test(spoken) &&
      Boolean(
        patchOf(a)?.placements.some((p) => /szaf/iu.test(p.label) && (p.widthMm ?? 0) >= 1500),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        placements: p.placements.flatMap((x) =>
          /szaf/iu.test(x.label) && (x.widthMm ?? 0) >= 1500
            ? [0, 1, 2].map(() => ({ ...x, label: "Szafa", widthMm: Math.round(x.widthMm! / 3) }))
            : [x],
        ),
      })),
  },
  {
    id: "uppers-without-width",
    label: "wiszące bez szerokości (6d837a5)",
    applies: (a) => Boolean(patchOf(a)?.placements.some((p) => /wisz/iu.test(p.label))),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        placements: p.placements.map((x) => (/wisz/iu.test(x.label) ? { ...x, widthMm: null } : x)),
      })),
  },
  {
    id: "window-range-as-sill",
    label: "„od 900 do 2300” wpisane jako dół i góra parapetu",
    applies: (a) =>
      Boolean(
        patchOf(a)?.openings.some(
          (o) =>
            o.kind === "window" &&
            typeof o["bottomMm"] === "number" &&
            typeof o["heightMm"] === "number",
        ),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        openings: p.openings.map((o) =>
          o.kind === "window" &&
          typeof o["bottomMm"] === "number" &&
          typeof o["heightMm"] === "number"
            ? { ...o, sillTopMm: o["bottomMm"] + o["heightMm"], heightMm: null }
            : o,
        ),
      })),
  },
  {
    id: "hanging-mount-as-width",
    label: "„półka wisząca 1200 na 1400”: 1400 jako szerokość, 1200 jako głębokość (2026-12-06)",
    applies: (a, spoken) =>
      /wisz[ąa]c\p{L}*\s+\d{3,4}\s+na\s+\d{4}(?!\d)/iu.test(spoken) &&
      Boolean(patchOf(a)?.placements.some((p) => SHELF.test(p.label) && p.widthMm)),
    mutate: (a, spoken = "") => {
      const said = /wisz[ąa]c\p{L}*\s+(\d{3,4})\s+na\s+(\d{4})(?!\d)/iu.exec(spoken);
      if (!said) return a;
      return withPatch(a, (p) => ({
        ...p,
        placements: p.placements.map((x) =>
          SHELF.test(x.label) && x.widthMm
            ? { ...x, widthMm: Number(said[2]), depthMm: Number(said[1]), heightMm: null }
            : x,
        ),
      }));
    },
  },
  {
    id: "mounts-as-heights",
    label:
      "„dwie półki wiszące po 800, na 1300 i na 1650”: wysokości zawieszenia jako wysokości półek (2026-12-07)",
    applies: (a, spoken) =>
      STACKED_MOUNTS.test(spoken) &&
      (patchOf(a)?.placements.filter((p) => SHELF.test(p.label)).length ?? 0) >= 2,
    mutate: (a, spoken = "") => {
      const mounts = (STACKED_MOUNTS.exec(spoken)?.[0].match(/\d{4}/gu) ?? []).map(Number);
      let k = 0;
      return withPatch(a, (p) => ({
        ...p,
        placements: p.placements.map((x) =>
          SHELF.test(x.label) && k < mounts.length ? { ...x, heightMm: mounts[k++]! } : x,
        ),
      }));
    },
  },
  {
    id: "hanging-shelves-in-desk",
    label:
      "półki wiszące „nad biurkiem” wpisane też jako półki wnętrza biurka (Półki 2× · 800 × 300) (2026-12-07)",
    applies: (a, spoken) =>
      /nad\s+biurk/iu.test(spoken) &&
      /p[óo][łl]k\p{L}*\s+wisz/iu.test(spoken) &&
      items(a).some((i) => /^biurk/iu.test(i.label) && i.dimensions),
    mutate: (a) =>
      withItems(
        a,
        items(a).map((i) =>
          /^biurk/iu.test(i.label) && i.dimensions
            ? {
                ...i,
                interior: {
                  plinthMm: null,
                  columns: [
                    {
                      widthMm: null,
                      shelves: 2,
                      shelvesSizes: ["800 x 300", "800 x 300"],
                      rods: 0,
                      drawers: 0,
                    },
                  ],
                },
              }
            : i,
        ),
      ),
  },
  {
    id: "placement-dropped",
    label: "mebel z listy pominięty w ustawieniu na ścianach („obok kontener”) (2026-12-07)",
    applies: (a, spoken) => Boolean(droppable(a, spoken)),
    mutate: (a, spoken = "") => {
      const victim = droppable(a, spoken);
      return victim
        ? withPatch(a, (p) => ({ ...p, placements: p.placements.filter((x) => x !== victim) }))
        : a;
    },
  },
  {
    id: "under-window-position-dropped",
    label: "„pod oknem biurko 1200”: model nie policzył położenia mebla z osi okna (2026-12-07)",
    applies: (a, spoken) => Boolean(underWindow(a, spoken)),
    mutate: (a, spoken = "") => {
      const victim = underWindow(a, spoken);
      return victim
        ? withPatch(a, (p) => ({
            ...p,
            placements: p.placements.map((x) => (x === victim ? { ...x, alongMm: null } : x)),
          }))
        : a;
    },
  },
  {
    id: "sill-dropped",
    label: "„parapet na 850” wpisane tylko jako dół okna, parapet zgubiony (2026-12-06)",
    applies: (a, spoken) =>
      /parapet\p{L}*\s+(?:jest\s+)?na\s+(?:wysoko[śs]ci\s+)?\d{3,4}/iu.test(spoken) &&
      !/(?:bez|brak)\s+parapet/iu.test(spoken) &&
      Boolean(
        patchOf(a)?.openings.some((o) => o.kind === "window" && typeof o["sillTopMm"] === "number"),
      ),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        openings: p.openings.map((o) =>
          o.kind === "window" && typeof o["sillTopMm"] === "number"
            ? { ...o, bottomMm: o["bottomMm"] ?? o["sillTopMm"], sillTopMm: null }
            : o,
        ),
      })),
  },
  {
    id: "wardrobe-split",
    label:
      "szafa z modułami rozbita na kilka szaf tej samej szerokości, po jednym module (2026-12-05)",
    applies: (a) => items(a).some(splittable),
    mutate: (a) =>
      withItems(
        a,
        items(a).flatMap((item) =>
          splittable(item)
            ? item.interior!.columns.map((column, i) => ({
                ...item,
                id: i ? `${item.id}-${i + 1}` : item.id,
                interior: { ...item.interior!, columns: [column] },
              }))
            : [item],
        ),
      ),
  },
  {
    id: "duplicate-ids",
    label: "dwie pozycje z tym samym id („gorna-szafka-2” dwa razy) (2026-12-05)",
    applies: (a) => items(a).filter((i) => i.dimensions).length >= 2,
    mutate: (a) => {
      const furniture = items(a).filter((i) => i.dimensions);
      const twin = furniture.find((i, k) =>
        furniture.slice(k + 1).some((o) => o.label === i.label),
      );
      // Najlepiej dwie o tej samej nazwie; inaczej dwie ostatnie.
      const pair = twin
        ? furniture.filter((i) => i.label === twin.label).slice(0, 2)
        : furniture.slice(-2);
      return withItems(
        a,
        items(a).map((i) => (i === pair[1] ? { ...i, id: pair[0]!.id } : i)),
      );
    },
  },
  {
    id: "interior-dropped",
    label: "zgubione wnętrze szafki („z trzema szufladami” bez szuflad) (2026-12-05)",
    applies: (a, spoken) =>
      /z\s+\S+\s+szuflad/iu.test(spoken) &&
      items(a).some((i) => (i.interior?.columns ?? []).some((c) => c.drawers > 0)),
    mutate: (a) =>
      withItems(
        a,
        items(a).map((i) => {
          if (!(i.interior?.columns ?? []).some((c) => c.drawers > 0)) return i;
          const { interior: _dropped, ...rest } = i;
          return rest;
        }),
      ),
  },
  {
    id: "columns-all-to-ceiling",
    label: "wysokość pokoju dla każdego słupka, choć „do sufitu” padło przy jednym (2026-12-05)",
    applies: (a, spoken) =>
      /s[łl]up\p{L}*[^,.;]*do\s+sufitu/iu.test(spoken) &&
      typeof patchOf(a)?.heightMm === "number" &&
      items(a).filter((i) => /s[łl]up/iu.test(i.label) && i.dimensions).length >= 2,
    mutate: (a) =>
      withItems(
        a,
        items(a).map((i) =>
          /s[łl]up/iu.test(i.label) && i.dimensions
            ? {
                ...i,
                valueMm: patchOf(a)!.heightMm!,
                dimensions: { ...i.dimensions, heightMm: patchOf(a)!.heightMm! },
              }
            : i,
        ),
      ),
  },
  {
    id: "neighbours-given",
    label:
      "szafki „między dwiema szafkami po 600” zwrócone przez model (bez dokładania drugi raz) (2026-12-05)",
    applies: (a, spoken) =>
      /mi[ęe]dzy\s+dwiema\s+szafkami\s+po\s+600/iu.test(spoken) &&
      Boolean(patchOf(a)?.placements.some((p) => /p[łl]yt/iu.test(p.label))),
    mutate: (a) =>
      withPatch(a, (p) => ({
        ...p,
        placements: p.placements.flatMap((x) => {
          if (!/p[łl]yt/iu.test(x.label)) return [x];
          const side = { ...x, label: "Szafka dolna", widthMm: 600 };
          return [side, x, { ...side }];
        }),
      })),
  },
  {
    id: "heading-container",
    label:
      "nagłówek „Zabudowa RTV:” wpisany jeszcze jako mebel na całą ścianę (test taty 2026-12-05)",
    applies: (a, spoken) =>
      /zabudow\p{L}*\s+rtv\s*:/iu.test(spoken) && items(a).filter((i) => i.dimensions).length >= 2,
    mutate: (a) =>
      withItems(a, [
        {
          id: "zabudowa-rtv",
          label: "Zabudowa RTV",
          valueMm: 2600,
          dimensions: { heightMm: 2600, widthMm: 3600, depthMm: 450 },
          assumedDepth: true,
          interior: {
            plinthMm: null,
            columns: [{ widthMm: null, shelves: 1, rods: 0, drawers: 0 }],
          },
        },
        ...items(a),
      ]),
  },
  {
    id: "mount-as-height",
    label: "„na wysokości 1500” wpisane jako wysokość półki wiszącej (i głębokość 320) (test taty)",
    applies: (a, spoken) =>
      /wisz[ąa]c\p{L}*[^.;]*?na\s+wysoko[śs]ci\s+\d{3,4}/iu.test(spoken) &&
      (items(a).some((i) => SHELF.test(i.label) && i.dimensions) ||
        Boolean(patchOf(a)?.placements.some((p) => SHELF.test(p.label)))),
    mutate: (a) => {
      const moved = withItems(
        a,
        items(a).map((i) =>
          SHELF.test(i.label) && i.dimensions
            ? {
                ...i,
                valueMm: 1500,
                dimensions: { ...i.dimensions, heightMm: 1500, depthMm: 320 },
                assumedDepth: true,
              }
            : i,
        ),
      );
      return withPatch(moved, (patch) => ({
        ...patch,
        placements: patch.placements.map((p) =>
          SHELF.test(p.label) ? { ...p, heightMm: 1500, depthMm: 320 } : p,
        ),
      }));
    },
  },
  {
    id: "width-from-neighbour",
    label:
      "mebel z szerokością sąsiada (szafa 600 zamiast 1800), bez głębokości, zgubiony z listy (2026-12-06)",
    applies: (a, spoken) => Boolean(neighbourVictim(a, spoken)),
    mutate: (a) => {
      const victim = neighbourVictim(a);
      if (!victim) return a;
      const { placement, widthMm } = victim;
      return withItems(
        withPatch(a, (patch) => ({
          ...patch,
          placements: patch.placements.map((p) =>
            p === placement ? { ...p, widthMm: widthMm ?? null, heightMm: null, depthMm: null } : p,
          ),
        })),
        items(a).filter((i) => i.label !== placement.label),
      );
    },
  },
  {
    id: "whole-as-part",
    label:
      "„wieszak 1200 z ławką na 450”: sam dodatek (Ławka, 450 jako wysokość, bez szerokości) (2026-12-06)",
    applies: (a, spoken) =>
      HOLDER.test(spoken) &&
      (items(a).some((i) => HALL_HEAD.test(i.label)) ||
        Boolean(patchOf(a)?.placements.some((p) => HALL_HEAD.test(p.label)))),
    mutate: (a) =>
      withPatch(
        withItems(
          a,
          items(a).filter((i) => !HALL_HEAD.test(i.label)),
        ),
        (patch) => ({
          ...patch,
          placements: patch.placements.map((p) =>
            HALL_HEAD.test(p.label)
              ? { ...p, label: "Ławka", widthMm: null, heightMm: 450, depthMm: null }
              : p,
          ),
        }),
      ),
  },
  {
    id: "whole-mount-as-height",
    label:
      "mebel z dodatkiem bez szerokości, z położeniem dodatku (450) jako swoją wysokością (2026-12-06)",
    applies: (a, spoken) =>
      HOLDER.test(spoken) && Boolean(patchOf(a)?.placements.some((p) => HALL_PART.test(p.label))),
    mutate: (a) =>
      withPatch(a, (patch) => ({
        ...patch,
        placements: patch.placements.map((p) =>
          HALL_PART.test(p.label) ? { ...p, label: "Wieszak otwarty", widthMm: null } : p,
        ),
      })),
  },
  {
    id: "part-takes-width",
    label: "dodatek (ławka) na całą ścianę i z głębokością szafki (2026-12-06)",
    applies: (a, spoken) =>
      HOLDER.test(spoken) && Boolean(patchOf(a)?.placements.some((p) => HALL_PART.test(p.label))),
    mutate: (a) =>
      withPatch(a, (patch) => ({
        ...patch,
        placements: patch.placements.map((p) =>
          HALL_PART.test(p.label)
            ? {
                ...p,
                widthMm: patch.walls.find((w) => w.id === p.wallId)?.lengthMm ?? 1000,
                depthMm: 600,
              }
            : p,
        ),
      })),
  },
  {
    id: "placements-reversed",
    label: "meble ściany podane od końca (słupki przed szafką pod telewizor) (2026-12-05)",
    applies: (a, spoken) =>
      Boolean(
        /na\s+[śs]rodku[^.;]*po\s+bokach/iu.test(spoken) &&
        patchOf(a)?.placements.some((p) => /s[łl]up/iu.test(p.label)) &&
        patchOf(a)!.placements.every((p) => p.alongMm == null),
      ),
    mutate: (a) => withPatch(a, (p) => ({ ...p, placements: [...p.placements].reverse() })),
  },
  {
    id: "sink-twin",
    label: "szafka pod zlew wpisana dwa razy: „Szafka dolna 800” i zaraz „Zlew 800” (2026-12-04)",
    applies: (a) =>
      Boolean(
        patchOf(a)?.placements.some(
          (p) => isSink(p.label) && p.widthMm != null && p.alongMm == null && p.wallId !== "island",
        ),
      ),
    mutate: (a) =>
      withPatch(a, (p) => {
        const at = p.placements.findIndex(
          (x) => isSink(x.label) && x.widthMm != null && x.alongMm == null && x.wallId !== "island",
        );
        const sink = p.placements[at]!;
        return {
          ...p,
          placements: [
            ...p.placements.slice(0, at),
            { ...sink, label: "Szafka dolna" },
            ...p.placements.slice(at),
          ],
        };
      }),
  },
];
