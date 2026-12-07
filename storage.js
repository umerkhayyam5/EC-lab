/**
 * storage.js
 * LocalStorage persistence, JSON import/export, auto-restore, and Sample Circuit Library.
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  const SAVED_KEY = 'voltlab_dc_saved_circuits_v1';
  const AUTO_KEY = 'voltlab_dc_last_circuit_v1';

  function cloneCircuit(circuit) {
    return JSON.parse(
      JSON.stringify({
        components: circuit.components || [],
        wires: circuit.wires || []
      })
    );
  }

  function makeWire(id, x1, y1, x2, y2) {
    return { id, x1, y1, x2, y2 };
  }

  function getSampleCircuits() {
    const Comp = CircuitSim.Components;
    return [
      {
        id: 'sample-series',
        name: 'Simple Series Circuit (12 V, 1 kΩ + 1 kΩ)',
        description: 'Classic voltage divider: 12 V split equally across two 1 kΩ resistors (I = 6 mA, Vmid = 6 V).',
        circuit: {
          components: [
            Comp.createComponent('voltage_source', 4, 6, { id: 'V1', value: 12, unit: 'V' }),
            Comp.createComponent('resistor', 8, 4, { id: 'R1', value: 1, unit: 'kΩ' }),
            Comp.createComponent('resistor', 12, 6, { id: 'R2', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('ground', 4, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 6, 4),
            makeWire('W2', 10, 4, 12, 4),
            makeWire('W3', 12, 8, 4, 8)
          ]
        }
      },
      {
        id: 'sample-parallel',
        name: 'Parallel Circuit (12 V, 1 kΩ || 2 kΩ)',
        description: 'Demonstrates KCL current division: 12 mA through R1 and 6 mA through R2 (18 mA total, Req ≈ 666.67 Ω).',
        circuit: {
          components: [
            Comp.createComponent('voltage_source', 4, 6, { id: 'V1', value: 12, unit: 'V' }),
            Comp.createComponent('resistor', 8, 6, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('resistor', 12, 6, { id: 'R2', value: 2, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('ground', 4, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 8, 4),
            makeWire('W2', 8, 4, 12, 4),
            makeWire('W3', 12, 8, 8, 8),
            makeWire('W4', 8, 8, 4, 8)
          ]
        }
      },
      {
        id: 'sample-mixed',
        name: 'Mixed Series-Parallel Circuit (12 V)',
        description: 'R1 (1 kΩ) in series with parallel R2 (1 kΩ) || R3 (1 kΩ). Total I = 8 mA, 4 mA in each branch.',
        circuit: {
          components: [
            Comp.createComponent('voltage_source', 4, 6, { id: 'V1', value: 12, unit: 'V' }),
            Comp.createComponent('resistor', 8, 4, { id: 'R1', value: 1, unit: 'kΩ' }),
            Comp.createComponent('resistor', 12, 6, { id: 'R2', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('resistor', 16, 6, { id: 'R3', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('ground', 4, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 6, 4),
            makeWire('W2', 10, 4, 12, 4),
            makeWire('W3', 12, 4, 16, 4),
            makeWire('W4', 16, 8, 12, 8),
            makeWire('W5', 12, 8, 4, 8)
          ]
        }
      },
      {
        id: 'sample-multi-source',
        name: 'Multiple Voltage Sources (12 V & 6 V)',
        description: 'Two independent DC sources feeding a 3-resistor T-network. Great for nodal analysis & superposition practice.',
        circuit: {
          components: [
            Comp.createComponent('voltage_source', 4, 6, { id: 'V1', value: 12, unit: 'V' }),
            Comp.createComponent('resistor', 8, 4, { id: 'R1', value: 1, unit: 'kΩ' }),
            Comp.createComponent('resistor', 10, 6, { id: 'R3', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('resistor', 12, 4, { id: 'R2', value: 1, unit: 'kΩ' }),
            Comp.createComponent('voltage_source', 16, 6, { id: 'V2', value: 6, unit: 'V' }),
            Comp.createComponent('ground', 10, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 6, 4),
            makeWire('W2', 14, 4, 16, 4),
            makeWire('W3', 4, 8, 10, 8),
            makeWire('W4', 10, 8, 16, 8)
          ]
        }
      },
      {
        id: 'sample-switch',
        name: 'Circuit with Interactive Switch & Ammeter',
        description: 'Click SW1 directly on the schematic to toggle OPEN / CLOSED and watch currents & ammeter reading update live.',
        circuit: {
          components: [
            Comp.createComponent('voltage_source', 4, 6, { id: 'V1', value: 12, unit: 'V' }),
            Comp.createComponent('switch', 8, 4, { id: 'SW1', state: 'open' }),
            Comp.createComponent('ammeter', 12, 4, { id: 'AM1' }),
            Comp.createComponent('resistor', 16, 6, { id: 'R1', value: 500, unit: 'Ω', rotation: 90 }),
            Comp.createComponent('ground', 4, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 6, 4),
            makeWire('W2', 14, 4, 16, 4),
            makeWire('W3', 16, 8, 4, 8)
          ]
        }
      },
      {
        id: 'sample-current-source',
        name: 'Current Source Divider (15 mA)',
        description: '15 mA independent DC current source splitting between 1 kΩ and 2 kΩ parallel resistors.',
        circuit: {
          components: [
            Comp.createComponent('current_source', 4, 6, { id: 'I1', value: 15, unit: 'mA' }),
            Comp.createComponent('resistor', 8, 6, { id: 'R1', value: 1, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('resistor', 12, 6, { id: 'R2', value: 2, unit: 'kΩ', rotation: 90 }),
            Comp.createComponent('ground', 4, 9, { id: 'GND1' })
          ],
          wires: [
            makeWire('W1', 4, 4, 8, 4),
            makeWire('W2', 8, 4, 12, 4),
            makeWire('W3', 12, 8, 8, 8),
            makeWire('W4', 8, 8, 4, 8)
          ]
        }
      }
    ];
  }

  function readSavedMap() {
    try {
      const raw = global.localStorage.getItem(SAVED_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeSavedMap(map) {
    try {
      global.localStorage.setItem(SAVED_KEY, JSON.stringify(map));
      return true;
    } catch (_) {
      return false;
    }
  }

  function listSavedCircuits() {
    const map = readSavedMap();
    return Object.values(map).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function saveCircuit(name, circuit, existingId) {
    const cleanName = (name || 'Untitled Circuit').trim() || 'Untitled Circuit';
    const map = readSavedMap();
    const id = existingId || `ckt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const record = {
      id,
      name: cleanName,
      updatedAt: Date.now(),
      circuit: cloneCircuit(circuit)
    };
    map[id] = record;
    writeSavedMap(map);
    return record;
  }

  function loadCircuit(id) {
    const map = readSavedMap();
    return map[id] ? { ...map[id], circuit: cloneCircuit(map[id].circuit) } : null;
  }

  function renameCircuit(id, newName) {
    const map = readSavedMap();
    if (!map[id]) return false;
    map[id].name = (newName || '').trim() || map[id].name;
    map[id].updatedAt = Date.now();
    return writeSavedMap(map);
  }

  function deleteCircuit(id) {
    const map = readSavedMap();
    if (!map[id]) return false;
    delete map[id];
    return writeSavedMap(map);
  }

  function saveAutoRestore(name, circuit) {
    try {
      global.localStorage.setItem(
        AUTO_KEY,
        JSON.stringify({
          name: name || 'Untitled Circuit',
          updatedAt: Date.now(),
          circuit: cloneCircuit(circuit)
        })
      );
    } catch (_) {
      // Ignore storage quota issues silently
    }
  }

  function loadAutoRestore() {
    try {
      const raw = global.localStorage.getItem(AUTO_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.circuit && Array.isArray(parsed.circuit.components)) {
        return parsed;
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  function exportCircuitJSON(name, circuit) {
    const payload = {
      app: 'VoltLab DC Circuit Simulator',
      version: 1,
      name: name || 'Untitled Circuit',
      exportedAt: new Date().toISOString(),
      circuit: cloneCircuit(circuit)
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(name || 'circuit').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function validateImportedData(data) {
    const Comp = CircuitSim.Components;
    const ckt = data && data.circuit ? data.circuit : data;
    if (!ckt || !Array.isArray(ckt.components) || !Array.isArray(ckt.wires)) {
      throw new Error('Invalid JSON schema: expected "components" and "wires" arrays.');
    }
    const cleanComponents = ckt.components.map((c) => {
      if (!c || !Comp.COMPONENT_DEFS[c.type] || Comp.COMPONENT_DEFS[c.type].isWireTool) {
        throw new Error(`Unsupported component type in JSON: ${c && c.type}`);
      }
      return {
        id: String(c.id),
        type: c.type,
        x: Math.round(Number(c.x)),
        y: Math.round(Number(c.y)),
        rotation: ((Math.round(Number(c.rotation || 0) / 90) * 90) % 360 + 360) % 360,
        value: Number(c.value !== undefined ? c.value : Comp.COMPONENT_DEFS[c.type].defaultValue),
        unit: c.unit || Comp.COMPONENT_DEFS[c.type].defaultUnit,
        state: c.type === 'switch' ? (c.state === 'open' ? 'open' : 'closed') : undefined
      };
    });
    const cleanWires = ckt.wires.map((w, idx) => ({
      id: String(w.id || `W${idx + 1}`),
      x1: Math.round(Number(w.x1)),
      y1: Math.round(Number(w.y1)),
      x2: Math.round(Number(w.x2)),
      y2: Math.round(Number(w.y2))
    }));
    return {
      name: (data && data.name) || 'Imported Circuit',
      circuit: { components: cleanComponents, wires: cleanWires }
    };
  }

  CircuitSim.Storage = {
    cloneCircuit,
    getSampleCircuits,
    listSavedCircuits,
    saveCircuit,
    loadCircuit,
    renameCircuit,
    deleteCircuit,
    saveAutoRestore,
    loadAutoRestore,
    exportCircuitJSON,
    validateImportedData
  };
})(typeof window !== 'undefined' ? window : globalThis);
