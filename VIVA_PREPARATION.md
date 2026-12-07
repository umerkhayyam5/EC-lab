# Viva Preparation Guide — VoltLab DC Circuit Simulator

This guide explains the engineering design and mathematical logic behind **VoltLab DC** in clear, beginner-friendly language for university viva / oral defense.

---

## 1. How the Circuit Editor Works

- The schematic canvas in `editor.js` is an interactive **SVG viewport** mapped to an integer grid (`1 grid unit = 24 px`).
- Every component stores an integer position `(x, y)`, a rotation (`0°`, `90°`, `180°`, `270°`), and electrical parameters (`value`, `unit`, or `state`).
- Mouse coordinates are converted to world coordinates (accounting for pan and zoom) and rounded to the nearest integer grid coordinate (`snap-to-grid`).
- Every edit pushes a JSON snapshot onto an `undoStack` so **Undo** (`Ctrl+Z`) and **Redo** (`Ctrl+Y`) restore exact circuit states.
- Both the visual SVG renderer and the electrical solver read the **same single source of truth** (`circuit = { components, wires }`).

---

## 2. How Electrical Nodes Are Identified

- Each component defines fixed local terminal offsets in `components.js`. Rotating the component rotates those offsets mathematically (`(dx, dy) → (-dy, dx)` for `90°`, etc.) to obtain exact terminal grid coordinates `(tx, ty)`.
- In `solver.js`, we use a **Union-Find (Disjoint Set)** algorithm over `"x,y"` coordinate strings:
  1. Every coordinate starts in its own set.
  2. Each wire segment `(x1, y1) ↔ (x2, y2)` unions its two endpoint coordinates into the same electrical node.
  3. All **Ground (`GND`)** terminals are unioned together into **Node `0` (`GND`)**, establishing the `0 V` reference.
  4. Each distinct equivalence class becomes one electrical node (`GND`, `N1`, `N2`, ...).

---

## 3. How Wires Create Connectivity (and Why Crossing Wires Don't Short)

- Wires only merge the coordinates of their **explicit endpoints** `(x1, y1)` and `(x2, y2)`.
- If a horizontal wire from `(2, 4)` to `(10, 4)` crosses a vertical wire from `(6, 1)` to `(6, 7)`, they do **not** share an endpoint at `(6, 4)`, so Union-Find keeps them on separate electrical nodes.
- When the user intentionally starts or ends a new wire on the middle of an existing wire (a **T-junction**), `editor.js` splits the existing wire into two segments meeting at `(6, 4)` and draws a **junction dot**. Now both wires share endpoint `(6, 4)`, so Union-Find merges them cleanly.
- If a component terminal touches only itself (only 1 component terminal in that node), it is flagged as **disconnected** (amber hollow ring).

---

## 4. How the Conductance Matrix (`G`) Is Constructed

- Conductance is the reciprocal of resistance: `G = 1 / R` (measured in Siemens, `S`).
- For `N` non-ground nodes, `G` is an `N × N` matrix initialized to `0`.
- For every resistor of value `R` connected between nodes `a` and `b` (`g = 1/R`):
  - Add `+g` to the diagonal entry `G[a][a]` (if `a` is not Ground).
  - Add `+g` to the diagonal entry `G[b][b]` (if `b` is not Ground).
  - Subtract `g` from the off-diagonal entries `G[a][b]` and `G[b][a]` (if neither is Ground).
- Physically, row `i` of `G × V = I` is simply **Kirchhoff's Current Law (KCL)** at node `i`: total current leaving node `i` through resistors equals total current injected into node `i`.

---

## 5. How Nodal Equations Are Formed (Modified Nodal Analysis / MNA)

Pure nodal analysis (`G × V = I`) cannot directly stamp an **ideal DC voltage source**, because an ideal voltage source has `R = 0` (`1/R = ∞`).

**Modified Nodal Analysis (MNA)** solves this cleanly by adding one extra unknown current variable `J_k` for every voltage-defined branch (voltage source, closed switch `0 V`, or ideal ammeter `0 V`):

```text
[ G    B ] [ V ] = [ I ]
[ B^T  0 ] [ J ]   [ E ]
```

- `B` has `+1` at the positive node of branch `k` and `-1` at the negative node.
- The top block enforces **KCL** at each node (resistor currents + voltage-branch currents = injected current-source currents `I`).
- The bottom block `B^T · V = E` enforces **KVL / branch voltage constraint** `V(+) - V(-) = E_k`.
- An **open switch** or **ideal voltmeter** adds no conductance and no MNA row (`0 A` branch current).

---

## 6. How the Matrix Is Solved

- `solveLinearSystem(A, z)` in `solver.js` uses **Gaussian Elimination with Scaled Partial Pivoting**:
  1. Each row's maximum magnitude `scale[i]` is computed.
  2. At step `col`, we choose the pivot row maximizing `|A[r][col]| / scale[r]` to avoid dividing by small numbers and minimize floating-point rounding error.
  3. Rows below the pivot are eliminated to form an upper-triangular matrix.
  4. **Back substitution** computes `V_1 ... V_N` and `J_1 ... J_M`.
- After solving, the solver checks KCL residuals at every node and verifies total power conservation (`Σ P_delivered = Σ P_absorbed`).

---

## 7. How Branch Currents & Powers Are Calculated

Once node voltages `V` and MNA branch currents `J` are known:

- **Resistor**: `V_drop = V(t0) - V(t1)`, and by Ohm's Law `I = V_drop / R`.
- **Voltage Source / Closed Switch / Ammeter**: `I = J_k` directly from the MNA solution vector.
- **Current Source**: `I = -I_src` (with internal flow from `-` to `+`).
- **Open Switch / Voltmeter**: `I = 0 A`, while `V_drop = V(t0) - V(t1)`.
- **Power**: Using passive sign convention `P = V_drop × I`:
  - `P > 0` → component **absorbs** power (e.g., resistors dissipating heat).
  - `P < 0` → component **delivers** power (e.g., sources supplying energy).

---

## 8. How Errors Are Detected

Before and during matrix solving, `solver.js` runs explicit checks so invalid circuits never produce silent wrong answers:

1. **Empty Circuit / Invalid Values**: Rejects negative/zero resistance (`R ≤ 0`) or non-finite inputs.
2. **Missing Ground**: Rejects circuits with no `GND` symbol (voltages would only be defined up to an arbitrary constant).
3. **Disconnected Terminals**: Detects any pin whose electrical node contains fewer than 2 component terminals.
4. **Short Circuits & KVL Loops**: Traverses all zero-impedance branches (`voltage_source`, `closed switch`, `ammeter`) with BFS. A self-short or a zero-ohm loop with `Σ V ≠ 0` is reported as a **Short Circuit / Conflicting Voltage Sources**; a loop with `Σ V = 0` is reported as a **Redundant Zero-Impedance Loop**.
5. **Floating Nodes**: Runs BFS from Ground across DC-conducting branches (`resistor`, `voltage_source`, `closed switch`, `ammeter`). Any unreachable node is flagged as a **Floating Node** (also catches current-source-only cutsets).
6. **Singular Matrix Guard**: During Gaussian elimination, if a scaled pivot falls below `1e-13 × ||A||`, the solver halts with a singular-matrix diagnostic.

---

## 9. How Animation Uses Actual Current Values

- Branch currents tell us the current through components, while wires inside a node can split across T-junctions.
- `computeWireCurrents()` solves a tiny local KCL Laplacian over each electrical node's wire vertices using the exact component terminal currents as boundary injections.
- `animation.js` reads each wire's signed current `I_w` and each component's signed current `I_b`:
  - If `|I| < 1e-9 A`, **zero dots** are rendered.
  - If `I > 0`, dots move from start → end; if `I < 0`, dots reverse direction (end → start).
  - Speed is scaled logarithmically (`24 + 42·log10(1 + |I|·1000)` px/s, multiplied by the user's speed slider) so both `1 mA` and `1 A` flows are clearly visible and proportional.
