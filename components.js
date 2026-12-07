/**
 * components.js
 * Electrical component definitions, terminal geometry, unit scaling, and SVG symbol builders.
 * All coordinates are expressed in integer grid units (1 grid unit = GRID_SIZE px).
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  const GRID_SIZE = 24;

  const UNIT_MULTIPLIERS = {
    'mΩ': 1e-3,
    'Ω': 1,
    'kΩ': 1e3,
    'MΩ': 1e6,
    'mV': 1e-3,
    'V': 1,
    'kV': 1e3,
    'µA': 1e-6,
    'mA': 1e-3,
    'A': 1
  };

  /**
   * Component catalog defining electrical metadata and default terminal offsets.
   * Terminal offsets are relative to the component anchor (x, y) at rotation 0 deg.
   * Length is 4 grid units between terminals for 2-terminal parts so labels fit cleanly.
   */
  const COMPONENT_DEFS = {
    voltage_source: {
      type: 'voltage_source',
      name: 'DC Voltage Source',
      shortName: 'DC Source',
      prefix: 'V',
      defaultValue: 12,
      defaultUnit: 'V',
      units: ['mV', 'V', 'kV'],
      valueLabel: 'Voltage',
      terminals: [
        { id: 'pos', label: '+', dx: 0, dy: -2 },
        { id: 'neg', label: '-', dx: 0, dy: 2 }
      ],
      toolbarOrder: 1
    },
    resistor: {
      type: 'resistor',
      name: 'Resistor',
      shortName: 'Resistor',
      prefix: 'R',
      defaultValue: 1,
      defaultUnit: 'kΩ',
      units: ['mΩ', 'Ω', 'kΩ', 'MΩ'],
      valueLabel: 'Resistance',
      terminals: [
        { id: 'a', label: '1', dx: -2, dy: 0 },
        { id: 'b', label: '2', dx: 2, dy: 0 }
      ],
      toolbarOrder: 2
    },
    ground: {
      type: 'ground',
      name: 'Ground',
      shortName: 'Ground',
      prefix: 'GND',
      defaultValue: 0,
      defaultUnit: 'V',
      units: ['V'],
      valueLabel: 'Reference',
      terminals: [
        { id: 'gnd', label: '0', dx: 0, dy: -1 }
      ],
      toolbarOrder: 3
    },
    wire: {
      type: 'wire',
      name: 'Wire',
      shortName: 'Wire',
      prefix: 'W',
      isWireTool: true,
      toolbarOrder: 4
    },
    switch: {
      type: 'switch',
      name: 'Switch',
      shortName: 'Switch',
      prefix: 'SW',
      defaultValue: 0,
      defaultUnit: 'Ω',
      units: ['Ω'],
      valueLabel: 'State',
      defaultState: 'closed',
      terminals: [
        { id: 'a', label: '1', dx: -2, dy: 0 },
        { id: 'b', label: '2', dx: 2, dy: 0 }
      ],
      toolbarOrder: 5
    },
    current_source: {
      type: 'current_source',
      name: 'Current Source',
      shortName: 'I Source',
      prefix: 'I',
      defaultValue: 10,
      defaultUnit: 'mA',
      units: ['µA', 'mA', 'A'],
      valueLabel: 'Current',
      terminals: [
        { id: 'pos', label: '+', dx: 0, dy: -2 },
        { id: 'neg', label: '-', dx: 0, dy: 2 }
      ],
      toolbarOrder: 6
    },
    ammeter: {
      type: 'ammeter',
      name: 'Ammeter',
      shortName: 'Ammeter',
      prefix: 'AM',
      defaultValue: 0,
      defaultUnit: 'A',
      units: ['A'],
      valueLabel: 'Ideal Shunt',
      terminals: [
        { id: 'pos', label: '+', dx: -2, dy: 0 },
        { id: 'neg', label: '-', dx: 2, dy: 0 }
      ],
      toolbarOrder: 7
    },
    voltmeter: {
      type: 'voltmeter',
      name: 'Voltmeter',
      shortName: 'Voltmeter',
      prefix: 'VM',
      defaultValue: 0,
      defaultUnit: 'V',
      units: ['V'],
      valueLabel: 'Ideal Probe',
      terminals: [
        { id: 'pos', label: '+', dx: 0, dy: -2 },
        { id: 'neg', label: '-', dx: 0, dy: 2 }
      ],
      toolbarOrder: 8
    }
  };

  function rotateOffset(dx, dy, rotationDeg) {
    const r = ((rotationDeg % 360) + 360) % 360;
    if (r === 90) return { dx: -dy, dy: dx };
    if (r === 180) return { dx: -dx, dy: -dy };
    if (r === 270) return { dx: dy, dy: -dx };
    return { dx, dy };
  }

  function getComponentTerminals(comp) {
    const def = COMPONENT_DEFS[comp.type];
    if (!def || !def.terminals) return [];
    const rot = comp.rotation || 0;
    return def.terminals.map((t) => {
      const off = rotateOffset(t.dx, t.dy, rot);
      return {
        id: t.id,
        label: t.label,
        x: comp.x + off.dx,
        y: comp.y + off.dy,
        key: `${comp.x + off.dx},${comp.y + off.dy}`
      };
    });
  }

  function toSI(value, unit) {
    const mult = UNIT_MULTIPLIERS[unit] || 1;
    return Number(value) * mult;
  }

  function formatSI(value, baseUnit, decimals) {
    if (!Number.isFinite(value)) return 'Undefined';
    const d = decimals !== undefined ? decimals : 2;
    const abs = Math.abs(value);
    if (abs === 0) return `0.00 ${baseUnit}`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(d)} M${baseUnit}`;
    if (abs >= 1e3) return `${(value / 1e3).toFixed(d)} k${baseUnit}`;
    if (abs >= 1) return `${value.toFixed(d)} ${baseUnit}`;
    if (abs >= 1e-3) return `${(value * 1e3).toFixed(d)} m${baseUnit}`;
    if (abs >= 1e-6) return `${(value * 1e6).toFixed(d)} µ${baseUnit}`;
    return `${value.toExponential(2)} ${baseUnit}`;
  }

  function formatComponentValue(comp) {
    if (comp.type === 'ground') return '0 V';
    if (comp.type === 'switch') return comp.state === 'open' ? 'OPEN' : 'CLOSED';
    if (comp.type === 'ammeter') return '0 Ω (Ideal)';
    if (comp.type === 'voltmeter') return '∞ Ω (Ideal)';
    return `${comp.value} ${comp.unit}`;
  }

  function nextComponentId(type, existingComponents) {
    const def = COMPONENT_DEFS[type];
    const prefix = def ? def.prefix : 'C';
    let idx = 1;
    const used = new Set((existingComponents || []).map((c) => c.id));
    while (used.has(`${prefix}${idx}`)) {
      idx += 1;
    }
    return `${prefix}${idx}`;
  }

  function createComponent(type, x, y, options) {
    const opts = options || {};
    const def = COMPONENT_DEFS[type];
    if (!def || def.isWireTool) {
      throw new Error(`Unsupported component type: ${type}`);
    }
    return {
      id: opts.id || nextComponentId(type, opts.existing || []),
      type: type,
      x: Math.round(x),
      y: Math.round(y),
      rotation: opts.rotation || 0,
      value: opts.value !== undefined ? opts.value : def.defaultValue,
      unit: opts.unit || def.defaultUnit,
      state: type === 'switch' ? (opts.state || def.defaultState) : undefined
    };
  }

  /**
   * Returns SVG markup (centered at 0,0 in pixel coordinates where 1 grid unit = GRID_SIZE)
   * for a schematic component at 0-degree orientation.
   */
  function getSymbolSVG(comp) {
    const g = GRID_SIZE; // 24px
    const span = 2 * g;  // 48px
    switch (comp.type) {
      case 'voltage_source':
        return `
          <rect class="component-selection-ring" x="-26" y="-48" width="52" height="96" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="0" y1="${-span}" x2="0" y2="-18" />
          <line class="component-body" x1="0" y1="18" x2="0" y2="${span}" />
          <circle class="component-fill" cx="0" cy="0" r="18" />
          <line class="component-body" x1="-5" y1="-7" x2="5" y2="-7" stroke="#f87171" />
          <line class="component-body" x1="0" y1="-12" x2="0" y2="-2" stroke="#f87171" />
          <line class="component-body" x1="-5" y1="8" x2="5" y2="8" stroke="#38bdf8" />
        `;
      case 'current_source':
        return `
          <rect class="component-selection-ring" x="-26" y="-48" width="52" height="96" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="0" y1="${-span}" x2="0" y2="-18" />
          <line class="component-body" x1="0" y1="18" x2="0" y2="${span}" />
          <circle class="component-fill" cx="0" cy="0" r="18" />
          <line class="component-body" x1="0" y1="11" x2="0" y2="-9" />
          <polyline class="component-body" points="-5,-4 0,-11 5,-4" />
        `;
      case 'resistor':
        return `
          <rect class="component-selection-ring" x="-48" y="-20" width="96" height="40" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="${-span}" y1="0" x2="-24" y2="0" />
          <polyline class="component-body" points="-24,0 -20,-9 -12,9 -4,-9 4,9 12,-9 20,9 24,0" />
          <line class="component-body" x1="24" y1="0" x2="${span}" y2="0" />
        `;
      case 'ground':
        return `
          <rect class="component-selection-ring" x="-20" y="-26" width="40" height="44" rx="6" fill="none" stroke="none" />
          <line class="component-body" x1="0" y1="${-g}" x2="0" y2="-2" />
          <line class="component-body" x1="-14" y1="-2" x2="14" y2="-2" stroke="#22c55e" />
          <line class="component-body" x1="-9" y1="4" x2="9" y2="4" stroke="#22c55e" />
          <line class="component-body" x1="-4" y1="10" x2="4" y2="10" stroke="#22c55e" />
        `;
      case 'switch': {
        const isOpen = comp.state === 'open';
        const leverY = isOpen ? -14 : 0;
        const leverColor = isOpen ? '#f59e0b' : '#22c55e';
        return `
          <rect class="component-selection-ring" x="-48" y="-24" width="96" height="44" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="${-span}" y1="0" x2="-16" y2="0" />
          <line class="component-body" x1="16" y1="0" x2="${span}" y2="0" />
          <circle cx="-16" cy="0" r="3.5" fill="#e2e8f0" />
          <circle cx="16" cy="0" r="3.5" fill="#e2e8f0" />
          <line x1="-16" y1="0" x2="15" y2="${leverY}" stroke="${leverColor}" stroke-width="3" stroke-linecap="round" />
        `;
      }
      case 'ammeter':
        return `
          <rect class="component-selection-ring" x="-48" y="-24" width="96" height="48" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="${-span}" y1="0" x2="-16" y2="0" />
          <line class="component-body" x1="16" y1="0" x2="${span}" y2="0" />
          <circle class="component-fill" cx="0" cy="0" r="16" stroke="#38bdf8" />
          <text x="0" y="5" text-anchor="middle" fill="#38bdf8" font-family="monospace" font-size="14" font-weight="bold">A</text>
        `;
      case 'voltmeter':
        return `
          <rect class="component-selection-ring" x="-26" y="-48" width="52" height="96" rx="8" fill="none" stroke="none" />
          <line class="component-body" x1="0" y1="${-span}" x2="0" y2="-16" />
          <line class="component-body" x1="0" y1="16" x2="0" y2="${span}" />
          <circle class="component-fill" cx="0" cy="0" r="16" stroke="#a78bfa" />
          <text x="0" y="5" text-anchor="middle" fill="#a78bfa" font-family="monospace" font-size="14" font-weight="bold">V</text>
        `;
      default:
        return '';
    }
  }

  function getToolbarIconSVG(type) {
    switch (type) {
      case 'voltage_source':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M10 9.5h4M12 7.5v4M10 15h4"/></svg>';
      case 'resistor':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 12h3l2-5 2.5 10 2.5-10 2.5 10 2.5-10 2 5h3"/></svg>';
      case 'ground':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 4v8M5 12h14M7.5 16h9M10 20h4"/></svg>';
      case 'wire':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="5" cy="17" r="2.2"/><circle cx="19" cy="7" r="2.2"/><path d="M7 17h5V7h5"/></svg>';
      case 'switch':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 15h5M17 15h5"/><circle cx="7" cy="15" r="1.8"/><circle cx="17" cy="15" r="1.8"/><path d="M8.5 14L16 8"/></svg>';
      case 'current_source':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M12 15V9M9.5 11.5L12 9l2.5 2.5"/></svg>';
      case 'ammeter':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M2 12h3M19 12h3M9.5 15l2.5-6 2.5 6M10.4 13.2h3.2"/></svg>';
      case 'voltmeter':
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M9.5 9l2.5 6 2.5-6"/></svg>';
      default:
        return '';
    }
  }

  CircuitSim.Components = {
    GRID_SIZE,
    COMPONENT_DEFS,
    UNIT_MULTIPLIERS,
    rotateOffset,
    getComponentTerminals,
    toSI,
    formatSI,
    formatComponentValue,
    nextComponentId,
    createComponent,
    getSymbolSVG,
    getToolbarIconSVG
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CircuitSim.Components;
  }
})(typeof window !== 'undefined' ? window : globalThis);
