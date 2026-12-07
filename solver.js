/**
 * solver.js
 * Graph-based DC Circuit Connectivity & Modified Nodal Analysis (MNA) Solver.
 *
 * Mathematical Model:
 *   [ G   B ] [ V ] = [ I ]
 *   [ B^T 0 ] [ J ]   [ E ]
 *
 * Where:
 *   G = Nodal conductance matrix (sum of 1/R stamps)
 *   B = Incidence matrix for ideal voltage-defined branches (DC Voltage Sources, Closed Switches, Ammeters)
 *   V = Unknown node voltages (relative to Ground = 0 V)
 *   J = Unknown branch currents through voltage-defined branches (convention: + terminal -> - terminal)
 *   I = Independent current source injections (leaving + terminal into node)
 *   E = Independent branch voltage constraints (V_+ - V_- = E_k)
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  function getCompApi() {
    if (CircuitSim.Components) return CircuitSim.Components;
    if (typeof require === 'function') return require('./components.js');
    throw new Error('CircuitSim.Components module is required before solver.js');
  }

  /**
   * Disjoint-Set (Union-Find) structure for merging electrically connected coordinates.
   */
  class UnionFind {
    constructor() {
      this.parent = new Map();
    }
    add(k) {
      if (!this.parent.has(k)) this.parent.set(k, k);
    }
    find(k) {
      this.add(k);
      let root = k;
      while (this.parent.get(root) !== root) {
        root = this.parent.get(root);
      }
      let curr = k;
      while (curr !== root) {
        const next = this.parent.get(curr);
        this.parent.set(curr, root);
        curr = next;
      }
      return root;
    }
    union(a, b) {
      const ra = this.find(a);
      const rb = this.find(b);
      if (ra !== rb) this.parent.set(rb, ra);
    }
  }

  /**
   * Builds the electrical graph from placed components and wire segments.
   * Crossing wires without shared endpoints are NOT merged.
   */
  function buildCircuitGraph(circuit) {
    const Comp = getCompApi();
    const components = circuit.components || [];
    const wires = (circuit.wires || []).filter(
      (w) => !(w.x1 === w.x2 && w.y1 === w.y2)
    );

    const uf = new UnionFind();
    const pointWireCount = new Map();
    const pointTermCount = new Map();

    // Register wire endpoints and merge connected wire vertices
    for (const w of wires) {
      const k1 = `${w.x1},${w.y1}`;
      const k2 = `${w.x2},${w.y2}`;
      uf.union(k1, k2);
      pointWireCount.set(k1, (pointWireCount.get(k1) || 0) + 1);
      pointWireCount.set(k2, (pointWireCount.get(k2) || 0) + 1);
    }

    // Collect component terminals
    const compTerminals = new Map();
    const groundKeys = [];
    for (const c of components) {
      const terms = Comp.getComponentTerminals(c);
      compTerminals.set(c.id, terms);
      for (const t of terms) {
        uf.add(t.key);
        pointTermCount.set(t.key, (pointTermCount.get(t.key) || 0) + 1);
        if (c.type === 'ground') {
          groundKeys.push(t.key);
        }
      }
    }

    // Merge all Ground terminals into a single electrical reference equivalence class
    if (groundKeys.length > 1) {
      for (let i = 1; i < groundKeys.length; i += 1) {
        uf.union(groundKeys[0], groundKeys[i]);
      }
    }

    const groundRoot = groundKeys.length > 0 ? uf.find(groundKeys[0]) : null;

    // Group roots into Node IDs (0 = GND, 1..N = non-ground nodes)
    const rootToNodeIndex = new Map();
    const nodes = [];

    function ensureNode(root) {
      if (rootToNodeIndex.has(root)) return rootToNodeIndex.get(root);
      const isGround = groundRoot !== null && root === groundRoot;
      const idx = isGround ? 0 : nodes.filter((n) => !n.isGround).length + 1;
      // Reserve index 0 for ground when ground exists
      const nodeObj = {
        index: idx,
        id: isGround ? 'GND' : `N${idx}`,
        isGround,
        root,
        pointKeys: new Set(),
        terminals: [],
        wires: []
      };
      rootToNodeIndex.set(root, nodeObj);
      nodes.push(nodeObj);
      return nodeObj;
    }

    if (groundRoot !== null) {
      ensureNode(groundRoot);
    }

    // Assign every wire to its electrical node
    for (const w of wires) {
      const root = uf.find(`${w.x1},${w.y1}`);
      const nodeObj = ensureNode(root);
      nodeObj.pointKeys.add(`${w.x1},${w.y1}`);
      nodeObj.pointKeys.add(`${w.x2},${w.y2}`);
      nodeObj.wires.push(w);
    }

    // Assign every component terminal to its electrical node
    for (const c of components) {
      const terms = compTerminals.get(c.id);
      for (const t of terms) {
        const root = uf.find(t.key);
        const nodeObj = ensureNode(root);
        nodeObj.pointKeys.add(t.key);
        t.nodeIndex = nodeObj.index;
        t.nodeId = nodeObj.id;
        nodeObj.terminals.push({
          componentId: c.id,
          componentType: c.type,
          terminalId: t.id,
          label: t.label,
          x: t.x,
          y: t.y,
          key: t.key
        });
      }
    }

    // Sort nodes so GND (0) is first, then N1, N2, ...
    nodes.sort((a, b) => a.index - b.index);

    // Mark terminal connection status (connected if node contains >= 2 component terminals)
    const nodeMap = new Map(nodes.map((n) => [n.index, n]));
    for (const c of components) {
      const terms = compTerminals.get(c.id);
      for (const t of terms) {
        const nodeObj = nodeMap.get(t.nodeIndex);
        t.connected = nodeObj ? nodeObj.terminals.length >= 2 : false;
      }
    }

    // Junction points: points where 3 or more wire/terminal connections meet
    const junctions = [];
    const allPoints = new Set([...pointWireCount.keys(), ...pointTermCount.keys()]);
    for (const key of allPoints) {
      const wc = pointWireCount.get(key) || 0;
      const tc = pointTermCount.get(key) || 0;
      if (wc + tc >= 3 || (wc >= 2 && tc >= 1)) {
        const [x, y] = key.split(',').map(Number);
        const nodeObj = ensureNode(uf.find(key));
        junctions.push({ x, y, key, nodeId: nodeObj.id });
      }
    }

    return {
      nodes,
      nodeMap,
      compTerminals,
      junctions,
      hasGround: groundRoot !== null,
      wires
    };
  }

  /**
   * Solves A * x = z using Gaussian elimination with scaled partial pivoting.
   * Returns { ok, x, error }.
   */
  function solveLinearSystem(A, z) {
    const n = z.length;
    if (n === 0) return { ok: true, x: [] };

    // Copy matrix & RHS
    const M = A.map((row, i) => [...row, z[i]]);
    const scale = new Array(n).fill(0);
    let maxNorm = 0;

    for (let i = 0; i < n; i += 1) {
      let rowMax = 0;
      for (let j = 0; j < n; j += 1) {
        const v = Math.abs(M[i][j]);
        if (v > rowMax) rowMax = v;
        if (v > maxNorm) maxNorm = v;
      }
      if (rowMax === 0) {
        return { ok: false, error: 'Singular Matrix: Zero row encountered (floating or unconnected node).' };
      }
      scale[i] = rowMax;
    }

    const eps = 1e-13 * Math.max(1, maxNorm);

    for (let col = 0; col < n; col += 1) {
      // Scaled partial pivoting
      let bestRow = col;
      let bestRatio = -1;
      for (let r = col; r < n; r += 1) {
        const ratio = Math.abs(M[r][col]) / scale[r];
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestRow = r;
        }
      }

      if (Math.abs(M[bestRow][col]) <= eps) {
        return {
          ok: false,
          error: 'Singular Matrix: Circuit equations are linearly dependent (check for floating nodes, current-source cutsets, or redundant voltage source loops).'
        };
      }

      if (bestRow !== col) {
        const tmpRow = M[col];
        M[col] = M[bestRow];
        M[bestRow] = tmpRow;
        const tmpScale = scale[col];
        scale[col] = scale[bestRow];
        scale[bestRow] = tmpScale;
      }

      const pivot = M[col][col];
      for (let r = col + 1; r < n; r += 1) {
        const factor = M[r][col] / pivot;
        if (factor === 0) continue;
        M[r][col] = 0;
        for (let c = col + 1; c <= n; c += 1) {
          M[r][c] -= factor * M[col][c];
        }
      }
    }

    // Back substitution
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i -= 1) {
      let sum = M[i][n];
      for (let j = i + 1; j < n; j += 1) {
        sum -= M[i][j] * x[j];
      }
      x[i] = sum / M[i][i];
      if (!Number.isFinite(x[i])) {
        return { ok: false, error: 'Numerical Overflow: Solution produced non-finite values.' };
      }
    }

    return { ok: true, x };
  }

  /**
   * Validates zero-impedance branches (voltage sources, closed switches, ammeters)
   * for self-shorts, KVL conflicts (e.g. shorted source), or redundant loops.
   */
  function validateZeroImpedanceLoops(components, compTerminals) {
    const Comp = getCompApi();
    const zeroBranches = [];
    for (const c of components) {
      if (c.type === 'voltage_source') {
        const terms = compTerminals.get(c.id);
        zeroBranches.push({
          comp: c,
          u: terms[0].nodeIndex,
          v: terms[1].nodeIndex,
          dv: Comp.toSI(c.value, c.unit) // V(u) - V(v) = dv
        });
      } else if ((c.type === 'switch' && c.state !== 'open') || c.type === 'ammeter') {
        const terms = compTerminals.get(c.id);
        zeroBranches.push({
          comp: c,
          u: terms[0].nodeIndex,
          v: terms[1].nodeIndex,
          dv: 0
        });
      }
    }

    // Check direct self-short
    for (const b of zeroBranches) {
      if (b.u === b.v) {
        if (b.comp.type === 'voltage_source') {
          return `Short Circuit Detected: Voltage source ${b.comp.id} has both terminals connected to the same electrical node.`;
        }
        return `Shorted Zero-Impedance Branch: ${b.comp.id} has both terminals on the same node, forming a redundant loop.`;
      }
    }

    // Build undirected adjacency list for cycle detection
    const adj = new Map();
    for (const b of zeroBranches) {
      if (!adj.has(b.u)) adj.set(b.u, []);
      if (!adj.has(b.v)) adj.set(b.v, []);
      // Moving u -> v: V(v) = V(u) - dv
      adj.get(b.u).push({ to: b.v, delta: -b.dv, comp: b.comp });
      // Moving v -> u: V(u) = V(v) + dv
      adj.get(b.v).push({ to: b.u, delta: b.dv, comp: b.comp });
    }

    const potential = new Map();
    const parentEdge = new Map();

    for (const startNode of adj.keys()) {
      if (potential.has(startNode)) continue;
      potential.set(startNode, 0);
      const queue = [startNode];

      while (queue.length > 0) {
        const curr = queue.shift();
        const currV = potential.get(curr);
        for (const edge of adj.get(curr)) {
          if (parentEdge.get(curr) === edge.comp.id) continue;
          const nextV = currV + edge.delta;
          if (!potential.has(edge.to)) {
            potential.set(edge.to, nextV);
            parentEdge.set(edge.to, edge.comp.id);
            queue.push(edge.to);
          } else {
            const diff = Math.abs(potential.get(edge.to) - nextV);
            if (diff > 1e-9) {
              return `Short Circuit / Conflicting Voltage Sources: Zero-resistance loop including ${edge.comp.id} violates KVL (net loop voltage ≠ 0 V).`;
            }
            return `Redundant Zero-Impedance Loop: Ideal voltage-defined loop including ${edge.comp.id} has indeterminate current sharing.`;
          }
        }
      }
    }

    return null;
  }

  /**
   * Checks that every node has a DC voltage reference path to Ground (node 0)
   * through resistors, voltage sources, closed switches, or ammeters.
   */
  function findFloatingNodes(graph, components) {
    const adj = new Map();
    for (const n of graph.nodes) {
      adj.set(n.index, new Set());
    }

    for (const c of components) {
      if (
        c.type === 'resistor' ||
        c.type === 'voltage_source' ||
        c.type === 'ammeter' ||
        (c.type === 'switch' && c.state !== 'open')
      ) {
        const terms = graph.compTerminals.get(c.id);
        const u = terms[0].nodeIndex;
        const v = terms[1].nodeIndex;
        if (adj.has(u) && adj.has(v)) {
          adj.get(u).add(v);
          adj.get(v).add(u);
        }
      }
    }

    const visited = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      const curr = queue.shift();
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    return graph.nodes.filter((n) => !visited.has(n.index));
  }

  /**
   * Solves local KCL over wire segments inside each electrical node so animations
   * display exact current magnitude and direction on every individual wire segment.
   */
  function computeWireCurrents(graph, branchResults) {
    const wireCurrents = new Map(); // wire.id -> { current, fromX, fromY, toX, toY }

    // Map each pointKey -> net current injected INTO the wire node by attached components
    const pointInjection = new Map();
    for (const br of branchResults) {
      if (br.type === 'ground' || br.type === 'voltmeter' || (br.type === 'switch' && br.state === 'open')) {
        continue;
      }
      // br.current flows from t0 -> t1 INSIDE component.
      // Therefore at t0, component draws +br.current (injects -br.current into wire node).
      // At t1, component outputs +br.current (injects +br.current into wire node).
      const k0 = br.terminals[0].key;
      const k1 = br.terminals[1].key;
      pointInjection.set(k0, (pointInjection.get(k0) || 0) - br.current);
      pointInjection.set(k1, (pointInjection.get(k1) || 0) + br.current);
    }

    // Collect Ground terminal keys so multiple GND symbols act as 0-potential sinks/sources
    const groundTerminalKeys = new Set();
    const groundNode = graph.nodeMap.get(0);
    if (groundNode) {
      for (const t of groundNode.terminals) {
        if (t.componentType === 'ground') {
          groundTerminalKeys.add(t.key);
        }
      }
    }

    for (const nodeObj of graph.nodes) {
      if (nodeObj.wires.length === 0) continue;

      const vertices = Array.from(nodeObj.pointKeys);
      if (vertices.length < 2) continue;

      // For Ground node, fix phi = 0 at every Ground symbol terminal (supports multiple disconnected GND symbols).
      // For non-ground nodes (always wire-connected), fix phi = 0 at vertices[0].
      const fixedZero = new Set();
      if (nodeObj.isGround && groundTerminalKeys.size > 0) {
        for (const k of vertices) {
          if (groundTerminalKeys.has(k)) fixedZero.add(k);
        }
      }
      if (fixedZero.size === 0) {
        fixedZero.add(vertices[0]);
      }

      const unknownVerts = vertices.filter((k) => !fixedZero.has(k));
      if (unknownVerts.length === 0) {
        for (const w of nodeObj.wires) {
          wireCurrents.set(w.id, { id: w.id, current: 0, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 });
        }
        continue;
      }

      const vIndex = new Map(unknownVerts.map((k, idx) => [k, idx]));
      const m = unknownVerts.length;
      const L = Array.from({ length: m }, () => new Array(m).fill(0));
      const rhs = new Array(m).fill(0);

      for (let i = 0; i < m; i += 1) {
        rhs[i] = pointInjection.get(unknownVerts[i]) || 0;
      }

      for (const w of nodeObj.wires) {
        const k1 = `${w.x1},${w.y1}`;
        const k2 = `${w.x2},${w.y2}`;
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
        const gw = 1 / len;
        const i1 = vIndex.get(k1);
        const i2 = vIndex.get(k2);
        if (i1 !== undefined) L[i1][i1] += gw;
        if (i2 !== undefined) L[i2][i2] += gw;
        if (i1 !== undefined && i2 !== undefined) {
          L[i1][i2] -= gw;
          L[i2][i1] -= gw;
        }
      }

      const sol = solveLinearSystem(L, rhs);
      if (!sol.ok) continue;

      const phi = new Map();
      for (const k of fixedZero) phi.set(k, 0);
      for (let i = 0; i < m; i += 1) {
        phi.set(unknownVerts[i], sol.x[i]);
      }

      for (const w of nodeObj.wires) {
        const k1 = `${w.x1},${w.y1}`;
        const k2 = `${w.x2},${w.y2}`;
        const len = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1;
        const gw = 1 / len;
        const i12 = gw * ((phi.get(k1) || 0) - (phi.get(k2) || 0));
        wireCurrents.set(w.id, {
          id: w.id,
          current: Math.abs(i12) < 1e-12 ? 0 : i12, // positive = (x1,y1) -> (x2,y2)
          x1: w.x1,
          y1: w.y1,
          x2: w.x2,
          y2: w.y2
        });
      }
    }

    return wireCurrents;
  }

  /**
   * Main DC Circuit Solver entry point.
   */
  function solveCircuit(circuit) {
    const Comp = getCompApi();
    const components = circuit.components || [];
    const graph = buildCircuitGraph(circuit);

    const baseFail = (error, extra) => ({
      ok: false,
      error,
      graph,
      nodes: [],
      branches: [],
      wireCurrents: new Map(),
      summary: {
        totalNodes: graph.nodes.length,
        totalBranches: components.filter((c) => c.type !== 'ground').length,
        hasGround: graph.hasGround,
        totalPowerDelivered: 0,
        totalPowerAbsorbed: 0,
        powerBalanceError: 0,
        totalSourceCurrent: null,
        equivalentResistance: null,
        statusText: 'Error'
      },
      matrices: null,
      ...(extra || {})
    });

    if (components.length === 0) {
      return baseFail('Circuit is empty. Place components and connect them with wires to simulate.');
    }

    // 1. Validate component values
    for (const c of components) {
      if (c.type === 'resistor') {
        const r = Comp.toSI(c.value, c.unit);
        if (!Number.isFinite(r) || r <= 0) {
          return baseFail(`Invalid Resistance on ${c.id}: Resistance must be a positive number greater than 0 Ω.`);
        }
      } else if (c.type === 'voltage_source') {
        const v = Comp.toSI(c.value, c.unit);
        if (!Number.isFinite(v)) {
          return baseFail(`Invalid Voltage on ${c.id}: Voltage must be a finite number.`);
        }
      } else if (c.type === 'current_source') {
        const iVal = Comp.toSI(c.value, c.unit);
        if (!Number.isFinite(iVal)) {
          return baseFail(`Invalid Current on ${c.id}: Current must be a finite number.`);
        }
      }
    }

    // 2. Check Ground Reference
    if (!graph.hasGround) {
      return baseFail('Missing Ground Reference: Add a Ground (GND) component to establish the 0 V reference node.');
    }

    // 3. Check Disconnected Component Terminals
    for (const c of components) {
      const terms = graph.compTerminals.get(c.id);
      for (const t of terms) {
        if (!t.connected) {
          return baseFail(
            `Disconnected Terminal: ${c.id} (${Comp.COMPONENT_DEFS[c.type].name}) terminal "${t.label}" is not connected to any other component.`
          );
        }
      }
    }

    // 4. Check Zero-Impedance Loops / Shorted Ideal Voltage Sources
    const shortErr = validateZeroImpedanceLoops(components, graph.compTerminals);
    if (shortErr) {
      return baseFail(shortErr);
    }

    // 5. Check Floating Nodes (no DC path to Ground)
    const floating = findFloatingNodes(graph, components);
    if (floating.length > 0) {
      const ids = floating.map((n) => n.id).join(', ');
      return baseFail(
        `Floating Node(s) Detected (${ids}): These nodes have no DC conductive path to Ground (0 V). Check open switches, missing ground connections, or isolated subcircuits.`
      );
    }

    // 6. Build Modified Nodal Analysis (MNA) System
    const nonGroundNodes = graph.nodes.filter((n) => !n.isGround);
    const N = nonGroundNodes.length;
    const nodeIndexToRow = new Map(nonGroundNodes.map((n, idx) => [n.index, idx]));

    const mnaBranches = components.filter(
      (c) =>
        c.type === 'voltage_source' ||
        c.type === 'ammeter' ||
        (c.type === 'switch' && c.state !== 'open')
    );
    const M = mnaBranches.length;
    const S = N + M;

    const A = Array.from({ length: S }, () => new Array(S).fill(0));
    const z = new Array(S).fill(0);

    // Stamp Resistors into G
    for (const c of components) {
      if (c.type !== 'resistor') continue;
      const r = Comp.toSI(c.value, c.unit);
      const g = 1 / r;
      const terms = graph.compTerminals.get(c.id);
      const r0 = nodeIndexToRow.get(terms[0].nodeIndex);
      const r1 = nodeIndexToRow.get(terms[1].nodeIndex);
      if (r0 !== undefined) A[r0][r0] += g;
      if (r1 !== undefined) A[r1][r1] += g;
      if (r0 !== undefined && r1 !== undefined) {
        A[r0][r1] -= g;
        A[r1][r0] -= g;
      }
    }

    // Stamp Independent Current Sources into RHS I vector
    // Convention: arrow points neg -> pos internally, so I leaves pos into node and enters neg
    for (const c of components) {
      if (c.type !== 'current_source') continue;
      const iVal = Comp.toSI(c.value, c.unit);
      const terms = graph.compTerminals.get(c.id);
      const rPos = nodeIndexToRow.get(terms[0].nodeIndex);
      const rNeg = nodeIndexToRow.get(terms[1].nodeIndex);
      if (rPos !== undefined) z[rPos] += iVal;
      if (rNeg !== undefined) z[rNeg] -= iVal;
    }

    // Stamp MNA Voltage-Defined Branches (B, B^T, E)
    const mnaBranchIndex = new Map();
    mnaBranches.forEach((c, k) => {
      mnaBranchIndex.set(c.id, k);
      const terms = graph.compTerminals.get(c.id);
      const rPos = nodeIndexToRow.get(terms[0].nodeIndex);
      const rNeg = nodeIndexToRow.get(terms[1].nodeIndex);
      const col = N + k;
      if (rPos !== undefined) {
        A[rPos][col] += 1;
        A[col][rPos] += 1;
      }
      if (rNeg !== undefined) {
        A[rNeg][col] -= 1;
        A[col][rNeg] -= 1;
      }
      if (c.type === 'voltage_source') {
        z[col] = Comp.toSI(c.value, c.unit);
      } else {
        z[col] = 0; // Closed switch or ideal ammeter
      }
    });

    // 7. Solve A * x = z
    const linearRes = solveLinearSystem(A, z);
    if (!linearRes.ok) {
      return baseFail(linearRes.error);
    }

    const x = linearRes.x;
    const nodeVoltages = new Map([[0, 0]]);
    nonGroundNodes.forEach((n, idx) => {
      const val = Math.abs(x[idx]) < 1e-12 ? 0 : x[idx];
      nodeVoltages.set(n.index, val);
    });

    // Extract matrices for educational inspection
    const G_mat = A.slice(0, N).map((row) => row.slice(0, N));
    const B_mat = A.slice(0, N).map((row) => row.slice(N, S));
    const I_rhs = z.slice(0, N);
    const E_rhs = z.slice(N, S);

    // 8. Compute Branch Currents, Voltage Drops, and Power
    const branchResults = [];
    let totalPowerAbsorbed = 0;
    let totalPowerDelivered = 0;

    for (const c of components) {
      if (c.type === 'ground') continue;
      const terms = graph.compTerminals.get(c.id);
      const v0 = nodeVoltages.get(terms[0].nodeIndex);
      const v1 = nodeVoltages.get(terms[1].nodeIndex);
      const vDrop = Math.abs(v0 - v1) < 1e-12 ? 0 : v0 - v1; // V(t0) - V(t1)

      let current = 0; // t0 -> t1 inside component
      let resistance = null;
      let status = 'active';

      if (c.type === 'resistor') {
        resistance = Comp.toSI(c.value, c.unit);
        current = vDrop / resistance;
      } else if (c.type === 'voltage_source' || c.type === 'ammeter' || (c.type === 'switch' && c.state !== 'open')) {
        const k = mnaBranchIndex.get(c.id);
        current = x[N + k];
        if (c.type === 'switch') status = 'closed';
      } else if (c.type === 'switch' && c.state === 'open') {
        current = 0;
        status = 'open';
      } else if (c.type === 'current_source') {
        // Flows neg -> pos internally, so t0->t1 is -I_src
        current = -Comp.toSI(c.value, c.unit);
      } else if (c.type === 'voltmeter') {
        current = 0;
        status = 'ideal-open';
      }

      if (Math.abs(current) < 1e-12) current = 0;

      // Passive sign convention: P = V(t0 - t1) * I(t0 -> t1)
      let power = vDrop * current;
      if (Math.abs(power) < 1e-14) power = 0;

      if (power > 0) totalPowerAbsorbed += power;
      else if (power < 0) totalPowerDelivered += -power;

      let directionText = '0 A (No Flow)';
      if (current > 0) {
        directionText = `${terms[0].nodeId} (${terms[0].label}) → ${terms[1].nodeId} (${terms[1].label})`;
      } else if (current < 0) {
        directionText = `${terms[1].nodeId} (${terms[1].label}) → ${terms[0].nodeId} (${terms[0].label})`;
      }

      branchResults.push({
        id: c.id,
        type: c.type,
        name: Comp.COMPONENT_DEFS[c.type].name,
        state: c.state,
        status,
        terminals: terms,
        nodeFrom: terms[0].nodeId,
        nodeTo: terms[1].nodeId,
        vDrop,
        absVDrop: Math.abs(vDrop),
        current, // signed t0 -> t1
        absCurrent: Math.abs(current),
        resistance,
        power, // >0 absorbed, <0 delivered
        absPower: Math.abs(power),
        powerRole: power > 0 ? 'Absorbed' : power < 0 ? 'Delivered' : 'Neutral',
        directionText
      });
    }

    // 9. Equivalent Resistance & Total Source Current (meaningful when 1 independent voltage source and 0 current sources)
    const vSources = branchResults.filter((b) => b.type === 'voltage_source');
    const iSources = branchResults.filter((b) => b.type === 'current_source');
    let totalSourceCurrent = null;
    let equivalentResistance = null;

    if (vSources.length === 1 && iSources.length === 0) {
      const vs = vSources[0];
      // Current delivered out of + terminal is -vs.current
      const deliveredI = -vs.current;
      totalSourceCurrent = Math.abs(deliveredI) < 1e-12 ? 0 : deliveredI;
      if (Math.abs(vs.vDrop) > 1e-12) {
        if (Math.abs(totalSourceCurrent) > 1e-12) {
          equivalentResistance = vs.vDrop / totalSourceCurrent;
        } else {
          equivalentResistance = Infinity; // Open circuit
        }
      }
    }

    // 10. KCL Verification at every non-ground node
    let maxKclResidual = 0;
    for (const n of nonGroundNodes) {
      let sumOut = 0;
      for (const br of branchResults) {
        if (br.terminals[0].nodeIndex === n.index) sumOut += br.current;
        if (br.terminals[1].nodeIndex === n.index) sumOut -= br.current;
      }
      if (Math.abs(sumOut) > maxKclResidual) maxKclResidual = Math.abs(sumOut);
    }

    const nodeResults = graph.nodes.map((n) => ({
      index: n.index,
      id: n.id,
      isGround: n.isGround,
      voltage: nodeVoltages.get(n.index) || 0,
      terminalCount: n.terminals.length,
      terminals: n.terminals
    }));

    // 11. Wire segment currents for accurate flow animation
    const wireCurrents = computeWireCurrents(graph, branchResults);

    const powerBalanceError = Math.abs(totalPowerDelivered - totalPowerAbsorbed);

    return {
      ok: true,
      error: null,
      graph,
      nodes: nodeResults,
      nodeVoltages,
      branches: branchResults,
      wireCurrents,
      summary: {
        totalNodes: graph.nodes.length,
        nonGroundNodes: N,
        totalBranches: branchResults.length,
        hasGround: true,
        totalPowerDelivered,
        totalPowerAbsorbed,
        powerBalanceError,
        maxKclResidual,
        totalSourceCurrent,
        equivalentResistance,
        statusText: 'Converged (MNA)'
      },
      matrices: {
        nodeIds: nonGroundNodes.map((n) => n.id),
        mnaBranchIds: mnaBranches.map((c) => c.id),
        A,
        z,
        x,
        G: G_mat,
        B: B_mat,
        I: I_rhs,
        E: E_rhs
      }
    };
  }

  CircuitSim.Solver = {
    buildCircuitGraph,
    solveLinearSystem,
    solveCircuit
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CircuitSim.Solver;
  }
})(typeof window !== 'undefined' ? window : globalThis);
