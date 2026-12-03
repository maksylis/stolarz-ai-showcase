# Stolarz AI: voice-first site measurement for carpenters

*Stolarz* is Polish for *carpenter*.

Stolarz AI is a mobile web app for custom-furniture makers. On site, the carpenter **dictates** what they measure: walls, windows, pipes, sockets and the planned cabinets. The app turns that speech into a structured project: a 2D floor plan, wall elevations, an interactive 3D model, a collision audit, a bill of materials and a PDF report for the workshop and for the client.

The UI and the voice input are in Polish, because that is the market it was built for.

> Status: working prototype, used for field testing. Data is stored in the browser (localStorage). There is no authentication or rate limiting yet, so it is not deployed publicly.

## Example

A carpenter says (transcribed from a real recording):

> *"Kuchnia w L, ściana A 3100, ściana B 2200, wysokość 250. Na A szafka dolna 600, pod zlew 800. Zmywarka 600, potem narożna, ślepa 1050. Na B dwie dolne po 800. Na B pod oknem grzejnik na 400 od lewej, okno 1200 szerokości od 900 do 2300. Woda i kanalizacja na A na 1000 od lewej."*
>
> In English: "L-shaped kitchen, wall A 3100, wall B 2200, height 250. On A a base cabinet 600, a sink cabinet 800. Dishwasher 600, then a corner one, blind, 1050. On B two base cabinets of 800. On B under the window a radiator 400 from the left, window 1200 wide from 900 to 2300. Water and drain on A at 1000 from the left."

The app produces this:

| Floor plan | Wall A | Wall B | 3D model |
|---|---|---|---|
| ![Floor plan](docs/screenshots/01-plan.png) | ![Wall A](docs/screenshots/02-wall-a.png) | ![Wall B](docs/screenshots/03-wall-b.png) | ![3D model](docs/screenshots/04-3d-model.png) |

It also catches problems that would otherwise surface during installation:

| Collision audit | Walk-in wardrobe (3D) | Niche wardrobe (3D) | PDF report |
|---|---|---|---|
| ![Audit](docs/screenshots/05-audit.png) | ![Walk-in wardrobe](docs/screenshots/06-walk-in-wardrobe-3d.png) | ![Niche wardrobe](docs/screenshots/07-niche-wardrobe-3d.png) | ![PDF report](docs/screenshots/08-pdf-report.png) |

Things the app got right in this example that a naive pipeline gets wrong:

- **"250" is a ceiling height of 2500 mm**, not 250 mm. Speech-to-text dropped a zero.
- **"Narożna, ślepa 1050" is one blind corner cabinet**, not two cabinets. Only the accessible part gets a door (522 mm), and the hidden part has no door or hinges in the bill of materials.
- **"From 900 to 2300" is the bottom and top of the window**, so the window is 1400 mm tall. It is not a window sill at 2300 mm.
- **The window width (1200) is not also its distance from the corner.** The position was never said, so it is flagged for measuring.
- **The countertop on wall B starts where the countertop on wall A ends**, and the two base cabinets fit (578 + 2 × 800 = 2178 ≤ 2200).

## How it works

```
 voice ──► speech-to-text ──► two structured LLM calls ──► deterministic guards ──► project data
                                (furniture list,              (only numbers that
                                 room layout patch)            were actually spoken)
                                                                        │
                       ┌────────────────────────────────────────────────┘
                       ▼
          one shared, pure geometry module
                       │
   ┌──────────┬────────┴───────┬──────────────┬──────────────┐
   ▼          ▼                ▼              ▼              ▼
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
