# Stolarz AI: voice-first site measurement for carpenters

*Stolarz* is Polish for *carpenter*.

Stolarz AI is a mobile web app for custom-furniture makers. On site, the carpenter **dictates** what they measure: walls, windows, pipes, sockets and the planned cabinets. The app turns that speech into a structured project: a 2D floor plan, wall elevations, an interactive 3D model, a collision audit, a bill of materials and a PDF report for the workshop and for the client.

The UI and the voice input are in Polish, because that is the market it was built for.

> Status: working prototype, used for field testing. Data is stored in the browser (localStorage). There is no authentication or rate limiting yet, so it is not deployed publicly.

## Example 1: a U-shaped kitchen with an island

A carpenter dictates one paragraph on site:

> *"Kuchnia w kształcie U z wyspą. Ściana A 3600, ściana B 5400, ściana C 3600, wysokość 2600. Na B okno 1000 szerokości, 1080 od lewej, dół okna 1300. Na A od lewej słupek z lodówką 600, słupek z piekarnikiem 600, szafka z szufladami 600, szafka dolna 800, szafka narożna ślepa 1000. Na B od lewej szafka z szufladami 600, zlew 800, zmywarka 600, szafka z szufladami 600, szafka dolna 600, szafka narożna ślepa 1200. Na C od lewej płyta indukcyjna 800, szafka z szufladami 600, szafka dolna 600, szafka dolna 600. Górne szafki nad całą ścianą A, 500 od blatu. Górne szafki nad całą ścianą C, 500 od blatu. Nad płytą okap 800. Wyspa 1800 na 900 na środku, równolegle do ściany B, przejście 1200 od szafek. Na B gniazdko nad blatem 3600 od lewej, wysokość 1100. Na C gniazdko nad blatem 2400 od lewej, wysokość 1100. Na B pod zlewem zawór wody i odpływ, 1580 od lewej, wysokość 450."*
>
> In English: "U-shaped kitchen with an island. Wall A 3600, wall B 5400, wall C 3600, height 2600. On wall B a window 1000 wide, 1080 from the left, window bottom at 1300. On wall A from the left: a tall fridge unit 600, a tall oven unit 600, a drawer cabinet 600, a base cabinet 800, a blind corner cabinet 1000. On wall B from the left: a drawer cabinet 600, a sink 800, a dishwasher 600, a drawer cabinet 600, a base cabinet 600, a blind corner cabinet 1200. On wall C from the left: an induction hob 800, a drawer cabinet 600, two base cabinets 600. Wall cabinets over the whole of walls A and C, 500 above the countertop. A hood 800 over the hob. An island 1800 by 900 in the middle, parallel to wall B, with a 1200 aisle. Sockets above the countertop on walls B and C at 1100, a water valve and a drain under the sink at 450."

The app produces this (21 cabinets and a hood, the island, 4 installation points):

<table>
  <tr>
    <th width="25%">3D model</th>
    <th width="25%">Floor plan</th>
    <th width="25%">Wall C</th>
    <th width="25%">Collision audit</th>
  </tr>
  <tr>
    <td width="25%"><img src="docs/screenshots/kitchen-u-3d-model.png" alt="3D model" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-plan.png" alt="Floor plan" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-wall-c.png" alt="Wall C" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-audit.png" alt="Audit" width="100%"></td>
  </tr>
</table>

Things the app got right here that a naive pipeline gets wrong:

- **"Wall cabinets over the whole of wall A"** becomes one wall cabinet over each base cabinet, matching its width. The tall fridge and oven units get none.
- **"A hood 800 over the hob"** replaces the wall cabinet above the hob and lines up with the tops of the cabinets next to it.
- **The blind corner cabinets** sit at the end of each run, behind the next wall's run. The audit checks that enough of the front stays free for a door.
- **The island** is centred, and the 1200 mm aisle to every run is checked.
- **The water valve and the drain end up behind the sink cabinet.** The audit tells the carpenter to cut a hole in its back panel. A 4.8 m countertop gets a note that it needs a joint. These are the only 3 notes: no critical issues.
- **Nothing that was not said is made up.** Cabinet depths and the window height were never dictated. The app uses standard values and puts each one on a "to measure" list.

## Example 2: a kitchen with mistakes

A similar U-shaped kitchen, dictated with three mistakes: wall cabinets over the whole of wall B (where the window is), a 700 mm aisle by the island, and a socket at 300 mm behind the dishwasher.

<table>
  <tr>
    <th width="25%">Floor plan</th>
    <th width="25%">Wall B</th>
    <th width="25%">Collision audit</th>
    <th width="25%">3D model</th>
  </tr>
  <tr>
    <td width="25%"><img src="docs/screenshots/kitchen-u-errors-plan.png" alt="Floor plan with problems" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-errors-wall-b.png" alt="Wall B with problems" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-errors-audit.png" alt="Audit with problems" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/kitchen-u-errors-3d.png" alt="3D model" width="100%"></td>
  </tr>
</table>

The audit flags what would otherwise surface during installation:

- **Two wall cabinets cover the window.** They are highlighted in red on the plan and on the wall drawing.
- **The aisle between the island and wall B is too narrow:** 700 mm, where 1100 mm is recommended and 1000 mm is the minimum. An open dishwasher or oven and the island drawers would block each other.
- **The socket is behind the dishwasher**, where the appliance needs the space. The audit suggests moving it to the next cabinet.

Each note has a "Fix by voice" button, and notes about a cabinet also have "Fix the dimension", so the carpenter goes straight to the correction.

## Example 3: a wardrobe from a carpenter's paper notes

Dictated from a real job sheet (a guest-room wardrobe):

> *"Szafa 246 cm szerokości, wysokość 255, głębokość 58, drzwi przesuwne, dwa skrzydła, cokół 5 cm. Dwie sekcje. W lewej pięć półek co 27,1 cm, na dole dwie przegródki po 50. W prawej na górze półka, pod nią drążek, na wieszaki 145 cm. Płyta PF 8031 SG, uchwyty inox szampan."*
>
> In English: "Wardrobe 246 cm wide, 255 high, 58 deep, sliding doors with two panels, a 5 cm plinth. Two sections. On the left, five shelves every 27.1 cm, two 50 cm compartments at the bottom. On the right, a shelf at the top, a rod under it, 145 cm for hanging. Board PF 8031 SG, champagne stainless handles."

Centimetres with decimal commas are converted to millimetres, and the board and handle codes are kept as notes instead of being read as dimensions.

<table>
  <tr>
    <th width="25%">3D model</th>
    <th width="25%">3D, interior</th>
    <th width="25%">Front view</th>
    <th width="25%">PDF report</th>
  </tr>
  <tr>
    <td width="25%"><img src="docs/screenshots/wardrobe-3d.png" alt="Wardrobe 3D" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/wardrobe-3d-interior.png" alt="Wardrobe interior" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/wardrobe-front.png" alt="Wardrobe front" width="100%"></td>
    <td width="25%"><img src="docs/screenshots/pdf-report.png" alt="PDF report" width="100%"></td>
  </tr>
</table>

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

About **2,400 tests in 109 files** cover the parts that matter in the field:

- **Recorded sessions:** 59 real dictations and 16 voice updates, stored with the model's actual responses and replayed through the full pipeline. Each one is also re-run with typical model mistakes injected (a missing wall, centimetres instead of millimetres, an empty furniture list, shortened names) to check that the guards still produce the right project.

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
