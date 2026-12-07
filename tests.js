/**
 * tests.js
 * Automated Validation Test Suite for the DC Circuit MNA Solver.
 * Compares calculated voltages, currents, equivalent resistances, and error diagnostics
 * against independently derived theoretical values.
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  function approxEqual(actual, expected, tol) {
    const t = tol !== undefined ? tol : 1e-6;
    return Math.abs(actual - expected) <= t;
  }

  function makeTestHarness() {
    const Comp = CircuitSim.Components || require('./components.js');
    const Solver = CircuitSim.Solver || require('./solver.js');

    function wire(id, x1, y1, x2, y2) {
      return { id, x1, y1, x2, y2 };
    }

    const cases = [
      {
        name: 'TEST 1: Two Resistors in Series (Voltage Divider)',
        description: '12 V source with R1 = 1 kΩ and R2 = 1 kΩ in series. Verifies Req = 2 kΩ, I = 6 mA, V(R1) = 6 V, V(R2) = 6 V, V(mid) = 6 V.',
        build() {
          // V1 at (2,4): pos(2,2), neg(2,6)
          // R1 at (6,2): a(4,2), b(8,2)
          // R2 at (10,4) rot 90: a(10,2), b(10,6)
          // GND at (2,7): gnd(2,6)
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('resistor', 6, 2, { id: 'R1', value: 1, unit: 'kΩ' }),
              Comp.createComponent('resistor', 10, 4, { id: 'R2', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 4, 2),
              wire('W2', 8, 2, 10, 2),
              wire('W3', 10, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const r1 = res.branches.find((b) => b.id === 'R1');
          const r2 = res.branches.find((b) => b.id === 'R2');
          const midNode = res.nodes.find((n) => n.terminals.some((t) => t.componentId === 'R1' && t.terminalId === 'b'));
          const gndNode = res.nodes.find((n) => n.isGround);

          const checks = [
            ['Total Resistance = 2000 Ω', approxEqual(res.summary.equivalentResistance, 2000, 1e-3), `${res.summary.equivalentResistance} Ω`],
            ['Total Current = 6 mA', approxEqual(res.summary.totalSourceCurrent, 0.006, 1e-6), `${(res.summary.totalSourceCurrent * 1e3).toFixed(4)} mA`],
            ['V across R1 = 6 V', approxEqual(r1.absVDrop, 6, 1e-6), `${r1.absVDrop.toFixed(4)} V`],
            ['V across R2 = 6 V', approxEqual(r2.absVDrop, 6, 1e-6), `${r2.absVDrop.toFixed(4)} V`],
            ['Ground Voltage = 0 V', approxEqual(gndNode.voltage, 0, 1e-9), `${gndNode.voltage} V`],
            ['Intermediate Node = 6 V', approxEqual(midNode.voltage, 6, 1e-6), `${midNode.voltage.toFixed(4)} V`],
            ['Power Balance Error ≈ 0', res.summary.powerBalanceError < 1e-9, `${res.summary.powerBalanceError.toExponential(2)} W`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      },
      {
        name: 'TEST 2: Parallel Circuit',
        description: '12 V source across parallel R1 = 1 kΩ and R2 = 2 kΩ. Verifies I(R1) = 12 mA, I(R2) = 6 mA, I_total = 18 mA, Req ≈ 666.67 Ω.',
        build() {
          // V1 at (2,4): pos(2,2), neg(2,6)
          // R1 at (6,4) rot 90: a(6,2), b(6,6)
          // R2 at (10,4) rot 90: a(10,2), b(10,6)
          // GND at (2,7): gnd(2,6)
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('resistor', 6, 4, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('resistor', 10, 4, { id: 'R2', value: 2, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 6, 2),
              wire('W2', 6, 2, 10, 2),
              wire('W3', 10, 6, 6, 6),
              wire('W4', 6, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const r1 = res.branches.find((b) => b.id === 'R1');
          const r2 = res.branches.find((b) => b.id === 'R2');
          const checks = [
            ['I(R1) = 12 mA', approxEqual(r1.absCurrent, 0.012, 1e-6), `${(r1.absCurrent * 1e3).toFixed(4)} mA`],
            ['I(R2) = 6 mA', approxEqual(r2.absCurrent, 0.006, 1e-6), `${(r2.absCurrent * 1e3).toFixed(4)} mA`],
            ['Total Current = 18 mA', approxEqual(res.summary.totalSourceCurrent, 0.018, 1e-6), `${(res.summary.totalSourceCurrent * 1e3).toFixed(4)} mA`],
            ['Req ≈ 666.67 Ω', approxEqual(res.summary.equivalentResistance, 2000 / 3, 0.01), `${res.summary.equivalentResistance.toFixed(2)} Ω`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      },
      {
        name: 'TEST 3: Mixed Series-Parallel Circuit',
        description: '12 V source -> R1 = 1 kΩ in series with parallel (R2 = 1 kΩ || R3 = 1 kΩ). Verifies Req = 1.5 kΩ, I = 8 mA, V(R1) = 8 V, V_parallel = 4 V, I(R2) = I(R3) = 4 mA.',
        build() {
          // V1 at (2,4): pos(2,2), neg(2,6)
          // R1 at (6,2): a(4,2), b(8,2)
          // R2 at (10,4) rot 90: a(10,2), b(10,6)
          // R3 at (14,4) rot 90: a(14,2), b(14,6)
          // GND at (2,7): gnd(2,6)
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('resistor', 6, 2, { id: 'R1', value: 1, unit: 'kΩ' }),
              Comp.createComponent('resistor', 10, 4, { id: 'R2', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('resistor', 14, 4, { id: 'R3', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 4, 2),
              wire('W2', 8, 2, 10, 2),
              wire('W3', 10, 2, 14, 2),
              wire('W4', 14, 6, 10, 6),
              wire('W5', 10, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const r1 = res.branches.find((b) => b.id === 'R1');
          const r2 = res.branches.find((b) => b.id === 'R2');
          const r3 = res.branches.find((b) => b.id === 'R3');
          const checks = [
            ['Total Req = 1.5 kΩ', approxEqual(res.summary.equivalentResistance, 1500, 1e-3), `${res.summary.equivalentResistance.toFixed(2)} Ω`],
            ['Total Current = 8 mA', approxEqual(res.summary.totalSourceCurrent, 0.008, 1e-6), `${(res.summary.totalSourceCurrent * 1e3).toFixed(4)} mA`],
            ['V(R1) = 8 V', approxEqual(r1.absVDrop, 8, 1e-6), `${r1.absVDrop.toFixed(4)} V`],
            ['V(R2) = 4 V', approxEqual(r2.absVDrop, 4, 1e-6), `${r2.absVDrop.toFixed(4)} V`],
            ['I(R2) = 4 mA', approxEqual(r2.absCurrent, 0.004, 1e-6), `${(r2.absCurrent * 1e3).toFixed(4)} mA`],
            ['I(R3) = 4 mA', approxEqual(r3.absCurrent, 0.004, 1e-6), `${(r3.absCurrent * 1e3).toFixed(4)} mA`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      },
      {
        name: 'TEST 4: Open Switch Branch',
        description: '12 V source -> Open Switch -> R1 = 1 kΩ -> GND. Verifies zero current through open switch and resistor.',
        build() {
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('switch', 6, 2, { id: 'SW1', state: 'open' }),
              Comp.createComponent('resistor', 10, 4, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 4, 2),
              wire('W2', 8, 2, 10, 2),
              wire('W3', 10, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const sw = res.branches.find((b) => b.id === 'SW1');
          const r1 = res.branches.find((b) => b.id === 'R1');
          const checks = [
            ['I(SW1) = 0 A', sw.absCurrent === 0, `${sw.absCurrent} A`],
            ['I(R1) = 0 A', r1.absCurrent === 0, `${r1.absCurrent} A`],
            ['V across open SW1 = 12 V', approxEqual(sw.absVDrop, 12, 1e-6), `${sw.absVDrop.toFixed(4)} V`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      },
      {
        name: 'TEST 5: Short-Circuited Ideal Voltage Source',
        description: '12 V source with positive and negative terminals directly shorted by a wire. Verifies error diagnostic.',
        build() {
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 6, 2),
              wire('W2', 6, 2, 6, 6),
              wire('W3', 6, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          const detected = !res.ok && /short circuit/i.test(res.error || '');
          return {
            pass: detected,
            details: detected
              ? `PASS Correctly rejected short circuit: "${res.error}"`
              : `FAIL Expected short-circuit error, got ok=${res.ok}, error="${res.error}"`
          };
        }
      },
      {
        name: 'TEST 6: Floating / Ungrounded Circuit Section',
        description: 'Closed loop (V1 + R1) with no Ground connection, plus another grounded resistor, OR isolated island. Verifies floating node diagnostic.',
        build() {
          // Grounded resistor loop V1+R1 on left, completely isolated floating R2+R3 loop on right
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('resistor', 6, 4, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' }),
              Comp.createComponent('resistor', 12, 2, { id: 'R2', value: 1, unit: 'kΩ' }),
              Comp.createComponent('resistor', 12, 6, { id: 'R3', value: 1, unit: 'kΩ' })
            ],
            wires: [
              wire('W1', 2, 2, 6, 2),
              wire('W2', 6, 6, 2, 6),
              wire('W3', 10, 2, 10, 6),
              wire('W4', 14, 2, 14, 6)
            ]
          };
        },
        verify(res) {
          const detected = !res.ok && /floating/i.test(res.error || '');
          return {
            pass: detected,
            details: detected
              ? `PASS Correctly detected floating section: "${res.error}"`
              : `FAIL Expected floating node diagnostic, got ok=${res.ok}, error="${res.error}"`
          };
        }
      },
      {
        name: 'TEST 7: Multiple Independent DC Voltage Sources (Superposition)',
        description: 'V1 = 12 V on left -> R1 = 1 kΩ -> mid node -> R2 = 1 kΩ <- V2 = 6 V on right, with R3 = 1 kΩ from mid node to GND. Exact V_mid = (12/1k + 6/1k)/(3/1k) = 6 V, I(R3) = 6 mA, I(R1) = 6 mA, I(R2) = 0 A.',
        build() {
          // V1 at (2,4): pos(2,2), neg(2,6)
          // R1 at (6,2): a(4,2), b(8,2)
          // R3 at (8,4) rot 90: a(8,2), b(8,6)
          // R2 at (10,2): a(8,2), b(12,2)
          // V2 at (14,4): pos(14,2), neg(14,6)
          // GND at (8,7): gnd(8,6)
          return {
            components: [
              Comp.createComponent('voltage_source', 2, 4, { id: 'V1', value: 12, unit: 'V' }),
              Comp.createComponent('resistor', 6, 2, { id: 'R1', value: 1, unit: 'kΩ' }),
              Comp.createComponent('resistor', 8, 4, { id: 'R3', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('resistor', 10, 2, { id: 'R2', value: 1, unit: 'kΩ' }),
              Comp.createComponent('voltage_source', 14, 4, { id: 'V2', value: 6, unit: 'V' }),
              Comp.createComponent('ground', 8, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 4, 2),
              wire('W2', 12, 2, 14, 2),
              wire('W3', 2, 6, 8, 6),
              wire('W4', 8, 6, 14, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const r1 = res.branches.find((b) => b.id === 'R1');
          const r2 = res.branches.find((b) => b.id === 'R2');
          const r3 = res.branches.find((b) => b.id === 'R3');
          const midNode = res.nodes.find((n) => n.terminals.some((t) => t.componentId === 'R3' && t.terminalId === 'a'));
          const checks = [
            ['V(mid) = 6 V', approxEqual(midNode.voltage, 6, 1e-6), `${midNode.voltage.toFixed(4)} V`],
            ['I(R1) = 6 mA', approxEqual(r1.absCurrent, 0.006, 1e-6), `${(r1.absCurrent * 1e3).toFixed(4)} mA`],
            ['I(R2) = 0 mA', approxEqual(r2.absCurrent, 0, 1e-6), `${(r2.absCurrent * 1e3).toFixed(4)} mA`],
            ['I(R3) = 6 mA', approxEqual(r3.absCurrent, 0.006, 1e-6), `${(r3.absCurrent * 1e3).toFixed(4)} mA`],
            ['Power Balance Error ≈ 0', res.summary.powerBalanceError < 1e-9, `${res.summary.powerBalanceError.toExponential(2)} W`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      },
      {
        name: 'TEST 8: Current Source Current Divider',
        description: 'I1 = 15 mA feeding parallel R1 = 1 kΩ and R2 = 2 kΩ. Verifies V_node = 10 V, I(R1) = 10 mA, I(R2) = 5 mA.',
        build() {
          // I1 at (2,4): pos(2,2), neg(2,6) -> pushes 15mA into top node (2,2)
          // R1 at (6,4) rot 90: a(6,2), b(6,6)
          // R2 at (10,4) rot 90: a(10,2), b(10,6)
          // GND at (2,7): gnd(2,6)
          return {
            components: [
              Comp.createComponent('current_source', 2, 4, { id: 'I1', value: 15, unit: 'mA' }),
              Comp.createComponent('resistor', 6, 4, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('resistor', 10, 4, { id: 'R2', value: 2, unit: 'kΩ', rotation: 90 }),
              Comp.createComponent('ground', 2, 7, { id: 'GND1' })
            ],
            wires: [
              wire('W1', 2, 2, 6, 2),
              wire('W2', 6, 2, 10, 2),
              wire('W3', 10, 6, 6, 6),
              wire('W4', 6, 6, 2, 6)
            ]
          };
        },
        verify(res) {
          if (!res.ok) return { pass: false, details: `Solver failed: ${res.error}` };
          const r1 = res.branches.find((b) => b.id === 'R1');
          const r2 = res.branches.find((b) => b.id === 'R2');
          const topNode = res.nodes.find((n) => !n.isGround);
          const checks = [
            ['V_top = 10 V', approxEqual(topNode.voltage, 10, 1e-6), `${topNode.voltage.toFixed(4)} V`],
            ['I(R1) = 10 mA', approxEqual(r1.absCurrent, 0.010, 1e-6), `${(r1.absCurrent * 1e3).toFixed(4)} mA`],
            ['I(R2) = 5 mA', approxEqual(r2.absCurrent, 0.005, 1e-6), `${(r2.absCurrent * 1e3).toFixed(4)} mA`],
            ['Power Balance Error ≈ 0', res.summary.powerBalanceError < 1e-9, `${res.summary.powerBalanceError.toExponential(2)} W`]
          ];
          const failed = checks.filter((c) => !c[1]);
          return {
            pass: failed.length === 0,
            details: checks.map((c) => `${c[1] ? 'PASS' : 'FAIL'} ${c[0]} (got ${c[2]})`).join('; ')
          };
        }
      }
    ];

    function runAllTests() {
      const results = [];
      let passed = 0;
      for (const tc of cases) {
        const circuit = tc.build();
        const solverRes = Solver.solveCircuit(circuit);
        const outcome = tc.verify(solverRes);
        if (outcome.pass) passed += 1;
        results.push({
          name: tc.name,
          description: tc.description,
          pass: outcome.pass,
          details: outcome.details,
          circuit
        });
      }
      return {
        total: cases.length,
        passed,
        failed: cases.length - passed,
        results
      };
    }

    return { cases, runAllTests };
  }

  CircuitSim.Tests = makeTestHarness();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CircuitSim.Tests;
  }
})(typeof window !== 'undefined' ? window : globalThis);
