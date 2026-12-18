# Testing

How ProjectCraft Studio is checked: what the automated suites cover, and the manual scenarios to walk through before a release or a deploy.

## Automated

| Command | Where it runs | What it covers |
| --- | --- | --- |
| `pnpm type-check`, `pnpm lint` | locally, CI | TypeScript and ESLint over the frontend |
| `pnpm test` | locally, CI | Frontend unit tests: circuit graph, wiring, layout and zoom, sensors and the new modules, Uno emulator (timers, ADC, encoder clicks, I2C), Pi simulation, serial, plotter, signal analysis, Wokwi import and export, part pages |
| `pnpm test:backend` | locally, CI | Backend API, projects, builds, wiring check, assistant loop, part data against its code |
| `pnpm build` | locally, CI | Every page builds; 100+ static pages |
| `python scripts/part-snippets.py` | CI (needs Arduino CLI) | Every part page's code compiles |
| `python scripts/part-runs.py` | CI, Example projects | Every Run in Studio part page builds, runs in the emulator and prints what the page says |
| `pnpm test:e2e` | CI (Chromium, Firefox, WebKit) | Real browser: create, build, run, serial, signals, circuit edits, Delete key, zoom, Restore, Pi projects |
| `pnpm test:ui`, `pnpm test:a11y` | CI | Layout at phone and desktop sizes, visible focus on every Tab stop, axe accessibility rules |

GitHub checks run on pull requests to `main` and on pushes to `main` only.

## Manual scenarios

Tick each one in a browser on desktop and on a phone. Note the browser and the result.

### Public pages
1. Home, Examples, Parts, Docs, Search, Privacy, Terms and Cookies open with no console errors.
2. Search finds a part and an example by name; an empty search shows a clear message.
3. A part page with Runs in Studio: Run This in Studio opens Studio with the code and circuit.
4. A part page without it: Copy Code copies the sketch.
5. An unknown address shows the Not Found page with a way back.
6. Tab and Shift+Tab move through each page with a visible focus ring; the mobile menu opens and closes with Escape.

### Studio projects
1. New Project for Uno and for Raspberry Pi 4; the name rejects leading, trailing and double spaces.
2. Rename, delete with confirmation, and Undo/Redo of a saved change.
3. Add, rename and delete a file; a `.h` file is included in the build.
4. Export the bundle, import it back; export to Wokwi `diagram.json` and import it.
5. Reload the page: the project, its files and its circuit are kept.

### Build and run
1. Build a working sketch; Problems is empty.
2. Build a sketch with a typo: the error links to the line.
3. Build a sketch with a missing library: the message names it with the install command.
4. Run on the Uno: Serial Monitor shows output, Serial input reaches the sketch, Plotter draws numbers, Signals shows pin timing, VCD downloads.
5. Change the code while running: the simulation stops and says why.
6. Run a Raspberry Pi Python project with gpiozero: a button press fires its callback.

### Circuit builder
1. Add a part from the tray by click and by drag; each card shows its icon.
2. Drag from pin to pin to wire; use Connect by Pin in the panel.
3. Arrow keys move a focused part; Enter opens its panel; Escape closes it.
4. Delete or Backspace on a selected part removes it with its wires; Restore brings it back. The same for a selected wire. Typing in the Name field never deletes.
5. Zoom In and Zoom Out keep the middle of the view; Ctrl/⌘ + wheel and a trackpad pinch zoom about the pointer; + and − zoom with the canvas focused; Fit to View resets.
6. Wiring check flags an LED without a resistor and an analog sensor on a digital pin.

### New parts (relay, joystick, encoder, gas, flame, sound, soil, rain)
1. Each part page's Run in Studio opens a circuit that builds and runs.
2. Joystick: the two sliders change X and Y in Serial; Press Stick shows Pressed.
3. Encoder: Turn Left and Turn Right change the count by one per click; Press Knob is read.
4. Each module: its slider moves AO; DO goes low past 50 %.
5. Relay: shows On while IN is high, or while IN is low when its Value is Active Low.

### Settings and assistant
1. Theme, font size, tab size, word wrap and minimap apply at once and survive a reload.
2. Setup check reports the compiler, core and libraries.
3. Assistant without a key says how to add one; with a key, a proposed change shows a diff and applies only on Apply.

### After a deploy
1. `/api/health` reports healthy.
2. The sitemap at `/sitemap.xml` lists the part pages and the examples with the public address.
3. Build, run and save one project on the live site.
