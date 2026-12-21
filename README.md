WEBSITE LINK:https://umerkhayyam5.github.io/EC-lab/

# VoltLab DC — Interactive DC Circuit Simulator & Nodal Analysis Studio

A browser-based DC electrical circuit simulator built with vanilla **HTML5**, **CSS3**, **ES6+ JavaScript**, and **SVG** for university electrical engineering coursework. VoltLab DC combines an interactive snap-to-grid schematic editor with a **Modified Nodal Analysis (MNA)** solver, real-time conventional current flow animations, power conservation checking, a student answer-checker mode, and an automated validation suite.

---

## Key Features

- **Interactive Schematic Editor**:
  - Snap-to-grid placement and dragging of components (`DC Voltage Source`, `Current Source`, `Resistor`, `Ground`, `Switch`, `Ammeter`, `Voltmeter`) and orthogonal `Wire` routing.
  - Explicit electrical connectivity: crossing wires remain isolated unless connected at endpoints or split T-junctions (marked with junction dots).
  - Visual distinction between connected terminals (green) and disconnected terminals (amber outline).
  - Component rotation (`R`), deletion (`Del`), Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), mouse-wheel zoom, canvas panning, and fit-to-view.
  - Interactive switches: click any switch directly on the canvas to toggle `CLOSED` / `OPEN` and immediately recompute circuit quantities.
- **Modified Nodal Analysis (MNA) DC Solver**:
  - Solves `A × x = z` using Gaussian elimination with scaled partial pivoting.
  - Supports multiple independent DC voltage sources, independent current sources, resistors, ideal ammeters, ideal voltmeters, and open/closed switches.
  - Detects missing Ground reference, disconnected terminals, floating subcircuits, short-circuited voltage sources, conflicting KVL loops, and singular matrices with clear engineering diagnostics.
- **Real-Time Current Visualization**:
  - Animated conventional current dots along every wire segment and active component branch, with direction and speed driven directly by solved currents (zero dots when `I = 0 A`).
  - Toggleable live node voltage pills and branch current/meter badges.
- **Results Dashboard & Extra Educational Features**:
  - **Summary**, **Node Voltages**, **Branch Currents**, and **MNA Matrices** inspection tabs.
  - **Extra 1 — Power Analysis Table**: Per-component `P = V × I` table distinguishing *Absorbed* vs. *Delivered* power and verifying total power balance (`ΔP ≈ 0`).
  - **Extra 2 — Check My Answer Mode**: Students enter their hand-calculated node voltages and branch currents and receive instant pass/fail feedback with numerical difference and Ohm's Law / KCL explanations.
  - **Learning Guide & Sample Library**: Built-in theory reference and 6 ready-to-simulate example circuits.
- **Persistence & Portability**:
  - Auto-restores the last working circuit via `localStorage`, supports named save/load/rename/delete, and exports/imports `.json` circuit files.

---

## Technology Stack

- **HTML5** (`index.html`)
- **CSS3** (`style.css`) — responsive dark-navy engineering interface
- **Vanilla JavaScript (ES6+)** (`components.js`, `solver.js`, `animation.js`, `storage.js`, `editor.js`, `tests.js`, `app.js`)
- **SVG** for resolution-independent schematic rendering and particle animation
- **LocalStorage** for client-side circuit persistence (zero backend, zero build tools)

---

## Project Structure

```text
dc-circuit-simulator/
├── index.html            # Application shell, toolbars, canvas, results drawer, modals
├── style.css             # Dark-navy engineering theme and responsive layout
├── components.js         # Component definitions, terminals, unit scaling, SVG symbols
├── solver.js             # Union-Find connectivity graph, diagnostics, MNA matrix solver
├── animation.js          # requestAnimationFrame current flow animation engine
├── storage.js            # LocalStorage save/load, JSON import/export, sample library
├── editor.js             # Interactive SVG schematic editor, pan/zoom, wire splitting, undo/redo
├── tests.js              # 8 automated validation tests comparing against theoretical values
├── app.js                # Main UI controller, results tables, Check My Answer, learning modals
├── README.md             # Project documentation
├── PROMPTS.md            # Development prompt log
└── VIVA_PREPARATION.md   # Oral defense / viva technical explanation guide
```

---

## Running Locally

Because all scripts use clean relative paths and standard browser script tags (no ES module CORS restrictions on `file://` and no build step), you can run the simulator in either of two ways:

1. **Direct File Open**: Double-click `index.html` (or open it directly in Chrome, Edge, or Firefox).
2. **Local Static Server** (optional): Serve the folder with any static HTTP server (e.g., VS Code Live Server) and open `http://localhost:<port>/`.

---

## How to Use the Simulator

1. **Build or Load a Circuit**:
   - Click **Examples** in the top bar to load a pre-built circuit (Series, Parallel, Mixed, Multiple Sources, Switch, Current Source), or build your own from the left toolbar.
   - Click a component button (or drag it onto the grid) and click on the grid to place it. Press `R` to rotate `90°`.
   - Select **Wire**, click a starting terminal/point, move the pointer (press `Space` to flip the L-bend), and click the destination point.
   - Always include at least one **Ground (GND)** component to establish the `0 V` reference node.
2. **Simulate & Inspect**:
   - Click **Run Simulation** (or press `F5`).
   - Observe node voltage pills (`N1: 6.00 V`), branch current badges (`6.00 mA →`), and animated current particles.
   - Click any **Switch** directly on the schematic to toggle `OPEN`/`CLOSED` and recalculate instantaneously.
   - Expand the bottom **Results** drawer to view Node Voltages, Branch Currents, Power Analysis, Check My Answer, and the MNA Matrices.
3. **Save / Export**:
   - Click **Save** to store in browser `localStorage` or download a `.json` file. Click **Load** to restore saved circuits or import a `.json` file.

---

## Mathematical Formulation (MNA Solver)

VoltLab DC formulates Kirchhoff's Current Law (KCL), Ohm's Law (`I = G·V`), and ideal voltage branch constraints as a single linear system:

```text
[ G    B ] [ V ] = [ I ]
[ B^T  0 ] [ J ]   [ E ]
```

- **Conductance Matrix `G` (`N × N`)**:
  - For a resistor `R` between non-ground nodes `a` and `b` with conductance `g = 1 / R`:
    - `G[a][a] += g`, `G[b][b] += g`
    - `G[a][b] -= g`, `G[b][a] -= g`
- **Voltage Branch Incidence `B` (`N × M`)**:
  - Each ideal DC voltage source, closed switch (`0 V`), or ideal ammeter (`0 V`) adds an unknown branch current `J_k` flowing from `+` to `-`:
    - `+1` at node `p` (`+` terminal), `-1` at node `n` (`-` terminal)
    - Constraint row: `V_p - V_n = E_k`
- **Current Vector `I` (`N × 1`)**:
  - Independent current source `I_s` (arrow `neg → pos`) adds `+I_s` to node `pos` and `-I_s` to node `neg`.
- **Linear Solver**:
  - Solved via Gaussian elimination with scaled partial pivoting (`solver.js`), followed by KCL residual verification and passive-sign power balance (`P = V · I`).

---

## Automated Testing

Click **Tests** in the top navigation bar to execute the built-in 8-case validation suite (`tests.js`):

1. Two resistors in series (`12 V`, `1 kΩ + 1 kΩ` → `Req = 2 kΩ`, `I = 6 mA`, `V_mid = 6 V`)
2. Parallel circuit (`12 V`, `1 kΩ || 2 kΩ` → `12 mA`, `6 mA`, `18 mA`, `Req ≈ 666.67 Ω`)
3. Mixed series-parallel (`12 V`, `1 kΩ + (1 kΩ || 1 kΩ)` → `Req = 1.5 kΩ`, `I = 8 mA`, `4 V`, `4 mA` per branch)
4. Open switch branch (`0 A` current, `12 V` across open switch)
5. Short-circuited ideal voltage source (diagnostic error detection)
6. Floating / ungrounded subcircuit (diagnostic error detection)
7. Multiple independent DC voltage sources (`12 V` and `6 V` T-network)
8. Independent current source current divider (`15 mA` into `1 kΩ || 2 kΩ` → `10 V`, `10 mA`, `5 mA`)

You can also click **Inspect** on any test row to load that exact test circuit onto the canvas and run it interactively.

---

## Deploying to GitHub Pages

1. Create a new GitHub repository and push all files in `dc-circuit-simulator/` to the `main` branch root (or `/docs` folder).
2. Open **Settings → Pages** in the GitHub repository.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
4. Select branch `main` and folder `/ (root)`, then click **Save**.
5. Wait ~1 minute for GitHub Pages to publish your live URL (`https://<username>.github.io/<repo>/`). No build step is required.
