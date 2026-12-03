# Stolarz AI: voice-first site measurement for carpenters

*Stolarz* is Polish for *carpenter*.

Stolarz AI is a mobile web app for custom-furniture makers. On site, the carpenter **dictates** what they measure: walls, windows, pipes, sockets and the planned cabinets. The app turns that speech into a structured project: a 2D floor plan, wall elevations, an interactive 3D model, a collision audit, a bill of materials and a PDF report for the workshop and for the client.

The UI and the voice input are in Polish, because that is the market it was built for.

> Status: working prototype, used for field testing. Data is stored in the browser (localStorage). There is no authentication or rate limiting yet, so it is not deployed publicly.

## Example

A carpenter dictates one paragraph on site:

> *"Kuchnia w ksztaĹ‚cie L, wysokoĹ›Ä‡ 2600. Ĺšciana A 2900, Ĺ›ciana B 2500. Na Ĺ›cianie A od lewej: sĹ‚upek 600 wysoki na 2150, szafka dolna 600, szafka pod zlew 800 i w rogu szafka naroĹĽna 900 na 900. Nad szafkami od 600 do 2000 ciÄ…g szafek wiszÄ…cych. Na Ĺ›cianie B okno na 700 od lewej, szerokoĹ›Ä‡ 1200, dĂłĹ‚ okna 900. Pod oknem od 900 do koĹ„ca Ĺ›ciany dwie rĂłwne szafki dolne po 800. Woda i kanalizacja na Ĺ›cianie A na 1500 od lewej na wysokoĹ›ci 550, wĹ‚Ä…cznik Ĺ›wiatĹ‚a na Ĺ›cianie B na 300 od lewej na wysokoĹ›ci 1100."*
>
> In English: "L-shaped kitchen, height 2600. Wall A 2900, wall B 2500. On wall A from the left: a tall unit 600 wide and 2150 high, a base cabinet 600, a sink cabinet 800 and in the corner a corner cabinet 900 by 900. Above the cabinets, from 600 to 2000, a run of wall cabinets. On wall B a window at 700 from the left, width 1200, window bottom at 900. Under the window, from 900 to the end of the wall, two equal base cabinets of 800. Water and drain on wall A at 1500 from the left at a height of 550, a light switch on wall B at 300 from the left at a height of 1100."

The app produces this:

| Floor plan | Wall A | Wall B | 3D view of wall A |
|---|---|---|---|
| ![Floor plan](docs/screenshots/kitchen-l-plan.png) | ![Wall A](docs/screenshots/kitchen-l-wall-a.png) | ![Wall B](docs/screenshots/kitchen-l-wall-b.png) | ![3D model](docs/screenshots/kitchen-l-3d-wall-a.png) |

It also catches problems that would otherwise surface during installation:

| Collision audit | Walk-in wardrobe (3D) | Niche wardrobe (3D) | PDF report |
|---|---|---|---|
| ![Audit](docs/screenshots/kitchen-l-audit.png) | ![Walk-in wardrobe](docs/screenshots/06-walk-in-wardrobe-3d.png) | ![Niche wardrobe](docs/screenshots/07-niche-wardrobe-3d.png) | ![PDF report](docs/screenshots/08-pdf-report.png) |

Things the app got right in this example that a naive pipeline gets wrong:

- **The tall unit is 2150 mm high**, while the other base cabinets keep the standard 820 mm. The countertop starts after the tall unit, so it is 2300 mm long, not 2900.
- **"From 600 to 2000, a run of wall cabinets"** is a range, not a cabinet size. The app splits it into two 700 mm wall cabinets at the right positions.
- **The 900 Ă— 900 corner cabinet takes up the start of wall B**, so the two 800 mm cabinets under the window fit exactly into the remaining 900 to 2500.
- **The water and drain end up behind the sink cabinet.** The audit tells the carpenter to cut a hole in its back panel.
- **Nothing that was not said is made up.** The window height, cabinet depths and corner angles were never dictated. The app uses standard values and puts each one on a "to measure" list (15 items here).

## How it works

```
 voice â”€â”€â–ş speech-to-text â”€â”€â–ş two structured LLM calls â”€â”€â–ş deterministic guards â”€â”€â–ş project data
                                (furniture list,              (only numbers that
                                 room layout patch)            were actually spoken)
                                                                        â”‚
                       â”Śâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                       â–Ľ
          one shared, pure geometry module
                       â”‚
   â”Śâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
   â–Ľ          â–Ľ                â–Ľ              â–Ľ              â–Ľ
 2D plan   wall elevations   3D model    collision audit   BOM + PDF
```

1. **Speech-to-text.** The phone records audio and a server function sends it to a transcription model (currently OpenAI Whisper). The transcription step is isolated, so another speech-to-text provider can be swapped in.
2. **Two parallel structured-output calls.** One extracts the furniture list (dimensions and interiors: shelves, rods, drawers). The other extracts a room layout patch (walls, corners, windows and doors, installations, and where each cabinet stands). Both use JSON schemas.
3. **Deterministic guards.** LLM output is never trusted as-is. Code checks it against the transcript:
   - a number the model returns must have been spoken,
   - centimetres are converted to millimetres,
   - interior parts ("shelf", "rod") are not standalone furniture,
   - shortened names ("Dolna", "Zlew") are matched to cabinets from the list instead of creating duplicates,
   - cabinets keep the order they were spoken in.
4. **One source of geometry.** A pure TypeScript module places every cabinet, corner unit, filler panel, plinth and countertop. The 2D drawings, the 3D scene, the audit, the bill of materials and the PDF all read the same data, so they cannot disagree.
5. **Collision audit ("Red Flags").** These are rules a carpenter would check by hand, for example:
   - a door blocked by the cabinet run on the next wall,
   - a radiator or socket hidden behind a cabinet,
   - a run longer than the wall,
   - a window sill clashing with a countertop.
6. **Voice updates.** "Add a wall cabinet 720 by 600 by 320" changes the existing project instead of starting over.

Hand-drawn sketches can also be photographed. A vision model reads the dimensions from the photo.

## Tech stack

- **App:** TanStack Start (React 19, server functions), TypeScript, Vite, Tailwind CSS, Radix UI
- **3D:** three.js with react-three-fiber. The viewer is loaded lazily on the client only and renders on demand, not continuously.
- **AI:** Whisper for speech-to-text, GPT-4o-mini with structured outputs for parsing, GPT-4o for sketch photos. All calls run server-side.
- **Tests:** Vitest and Testing Library

## Testing

About **400 tests in 51 files** cover the parts that matter in the field:

- **Scenario bank:** JSON files with a transcript, the model's response (recorded from the real model or written by hand) and the expected result. Each scenario runs through the full pipeline: guards, merge, placement, audit and bill of materials. A new real-world failure becomes a new scenario.
- **Randomised invariants:** a generator builds random rooms and cabinet runs and checks that nothing overlaps, nothing leaves the wall, and every drawing stays inside its outline. Run more seeds with `SCENARIO_SEEDS=1500`.
- **Geometry and rendering:** placement, corner units, filler panels, 3D camera framing and label collisions in the 2D drawings.

## Running locally

```sh
npm install
echo "OPENAI_API_KEY=sk-..." > .env.local   # needed only for voice and photo parsing
npm run dev
npm test
```

The app is designed for a phone-sized screen. Open it in your browser's mobile view.

## Project structure

```
src/
  lib/          pure logic: parsing guards, geometry, placement, audit, BOM (no React)
  components/   UI: plan, elevations, 3D viewer, dialogs, PDF report
  routes/       pages: project list, active measurement (recording), results
  test/         unit tests, scenario bank (test/scenarios/data/*.json), generators
```

## Background

The project was scaffolded with Lovable and developed further with AI coding assistants. The product decisions, carpentry rules and field testing are the author's own.
