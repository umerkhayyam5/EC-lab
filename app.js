/**
 * app.js
 * Main application controller binding Editor, MNA Solver, Current Animator,
 * Storage, Automated Tests, Power Analysis, Check My Answer, and Learning Center.
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function initApp() {
    const Comp = CircuitSim.Components;
    const Solver = CircuitSim.Solver;
    const Storage = CircuitSim.Storage;
    const { CurrentAnimator } = CircuitSim.Animation;
    const { SchematicEditor } = CircuitSim.Editor;

    // DOM refs
    const els = {
      circuitNameBadge: document.getElementById('circuit-name-badge'),
      palette: document.getElementById('component-palette'),
      modeIndicator: document.getElementById('mode-indicator'),
      zoomDisplay: document.getElementById('zoom-display'),
      btnNew: document.getElementById('btn-new'),
      btnSave: document.getElementById('btn-save'),
      btnLoad: document.getElementById('btn-load'),
      btnUndo: document.getElementById('btn-undo'),
      btnRedo: document.getElementById('btn-redo'),
      btnRun: document.getElementById('btn-run'),
      btnStop: document.getElementById('btn-stop'),
      btnReset: document.getElementById('btn-reset'),
      btnSamples: document.getElementById('btn-samples'),
      btnTests: document.getElementById('btn-tests'),
      btnLearn: document.getElementById('btn-learn'),
      btnZoomIn: document.getElementById('btn-zoom-in'),
      btnZoomOut: document.getElementById('btn-zoom-out'),
      btnZoomFit: document.getElementById('btn-zoom-fit'),
      animSpeed: document.getElementById('anim-speed-slider'),
      btnAnimPause: document.getElementById('btn-anim-pause'),
      toggleLabels: document.getElementById('toggle-labels'),
      propertiesContent: document.getElementById('properties-content'),
      selectionBadge: document.getElementById('selection-badge'),
      resultsDrawer: document.getElementById('results-drawer'),
      btnToggleDrawer: document.getElementById('btn-toggle-drawer'),
      drawerBody: document.getElementById('drawer-body'),
      statusSimBadge: document.getElementById('status-sim-badge'),
      statusNodes: document.getElementById('status-nodes'),
      statusBranches: document.getElementById('status-branches'),
      statusGround: document.getElementById('status-ground'),
      statusPower: document.getElementById('status-power'),
      statusMessage: document.getElementById('status-message'),
      modalBackdrop: document.getElementById('modal-backdrop'),
      modalTitle: document.getElementById('modal-title'),
      modalBody: document.getElementById('modal-body'),
      modalClose: document.getElementById('modal-close')
    };

    const state = {
      circuitName: 'Simple Series Circuit',
      savedId: null,
      simRunning: false,
      lastSolution: null,
      activeTab: 'summary',
      studentChecks: {
        nodeEntries: {},   // nodeId -> { val, unit }
        branchEntries: {}  // branchId -> { val, unit }
      },
      checkResults: null
    };

    const animator = new CurrentAnimator(document.getElementById('animations-layer'));

    const editor = new SchematicEditor({
      svg: document.getElementById('circuit-svg'),
      viewport: document.getElementById('canvas-viewport'),
      worldGroup: document.getElementById('world-group'),
      wiresLayer: document.getElementById('wires-layer'),
      componentsLayer: document.getElementById('components-layer'),
      junctionsLayer: document.getElementById('junctions-layer'),
      terminalsLayer: document.getElementById('terminals-layer'),
      annotationsLayer: document.getElementById('annotations-layer'),
      previewLayer: document.getElementById('preview-layer'),
      onCircuitChange: (info) => {
        Storage.saveAutoRestore(state.circuitName, editor.circuit);
        if (state.simRunning) {
          runSimulation({ keepDrawerState: true });
        } else {
          updateTopologyStatusOnly();
        }
        if (info && info.reason === 'toggle-switch' && !state.simRunning) {
          // Clicking a switch runs or updates immediately for intuitive feedback
          runSimulation({ keepDrawerState: false });
        }
      },
      onSelectionChange: (sel) => renderPropertiesPanel(sel),
      onModeChange: (toolName) => updateToolbarActiveState(toolName),
      onZoomChange: (z) => {
        els.zoomDisplay.textContent = `${Math.round(z * 100)}%`;
      },
      onHistoryChange: (canUndo, canRedo) => {
        els.btnUndo.disabled = !canUndo;
        els.btnRedo.disabled = !canRedo;
      }
    });

    // Build Left Component Palette
    function buildComponentPalette() {
      const defs = Object.values(Comp.COMPONENT_DEFS).sort((a, b) => a.toolbarOrder - b.toolbarOrder);
      els.palette.innerHTML = '';
      for (const def of defs) {
        const btn = document.createElement('button');
        btn.className = 'tool-btn';
        btn.setAttribute('data-tool', def.type);
        btn.setAttribute('draggable', def.isWireTool ? 'false' : 'true');
        btn.title = def.isWireTool
          ? 'Draw Electrical Wires (Click start & end; Space flips corner)'
          : `Place ${def.name} (Click grid or drag onto canvas)`;
        btn.innerHTML = `${Comp.getToolbarIconSVG(def.type)}<span>${escapeHtml(def.shortName)}</span>`;
        if (!def.isWireTool) {
          btn.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData('text/component-type', def.type);
          });
        }
        els.palette.appendChild(btn);
      }

      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => {
          editor.setTool(btn.getAttribute('data-tool'));
        });
      });
    }

    function updateToolbarActiveState(toolName) {
      document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-tool') === toolName);
      });
      const def = Comp.COMPONENT_DEFS[toolName];
      if (toolName === 'select') {
        els.modeIndicator.textContent = 'Mode: Select (Drag components, click switches to toggle)';
      } else if (toolName === 'pan') {
        els.modeIndicator.textContent = 'Mode: Pan (Drag canvas to move view)';
      } else if (toolName === 'wire') {
        els.modeIndicator.textContent = 'Mode: Wire (Click start & end points; Space flips bend)';
      } else if (def) {
        els.modeIndicator.textContent = `Mode: Place ${def.name} (Click grid; R rotates)`;
      }
    }

    function updateTopologyStatusOnly() {
      const graph = Solver.buildCircuitGraph(editor.circuit);
      const branchCount = editor.circuit.components.filter((c) => c.type !== 'ground').length;
      els.statusNodes.textContent = String(graph.nodes.length);
      els.statusBranches.textContent = String(branchCount);
      els.statusGround.textContent = graph.hasGround ? 'GND (0 V)' : 'Not set';
      if (!state.simRunning) {
        els.statusSimBadge.className = 'badge badge-idle';
        els.statusSimBadge.textContent = 'Edited';
        els.statusPower.textContent = '0.00 W';
        els.statusMessage.classList.remove('is-error');
        els.statusMessage.textContent = 'Click "Run Simulation" to compute node voltages & branch currents.';
      }
    }

    // Run DC Simulation
    function runSimulation(options) {
      const opts = options || {};
      const res = Solver.solveCircuit(editor.circuit);
      state.lastSolution = res;
      state.checkResults = null;

      els.statusNodes.textContent = String(res.summary.totalNodes);
      els.statusBranches.textContent = String(res.summary.totalBranches);
      els.statusGround.textContent = res.summary.hasGround ? 'GND (0 V)' : 'Missing';

      if (res.ok) {
        state.simRunning = true;
        editor.setSolution(res);
        animator.setSolution(res);
        animator.start();

        els.btnStop.disabled = false;
        els.btnAnimPause.disabled = false;
        els.btnAnimPause.textContent = animator.paused ? 'Resume' : 'Pause';

        els.statusSimBadge.className = 'badge badge-ok';
        els.statusSimBadge.textContent = 'Converged';
        els.statusPower.textContent = Comp.formatSI(res.summary.totalPowerAbsorbed, 'W', 3);
        els.statusMessage.classList.remove('is-error');
        els.statusMessage.textContent = `Solved ${res.summary.totalNodes} nodes & ${res.summary.totalBranches} branches (KCL residual: ${res.summary.maxKclResidual.toExponential(1)} A).`;

        if (!opts.keepDrawerState) {
          els.resultsDrawer.classList.remove('collapsed');
        }
      } else {
        state.simRunning = false;
        animator.stop();
        editor.setSolution(null);

        els.btnStop.disabled = true;
        els.btnAnimPause.disabled = true;
        els.statusSimBadge.className = 'badge badge-err';
        els.statusSimBadge.textContent = 'Error';
        els.statusPower.textContent = '0.00 W';
        els.statusMessage.classList.add('is-error');
        els.statusMessage.textContent = res.error;
      }

      renderDrawer();
    }

    function stopSimulation() {
      state.simRunning = false;
      animator.stop();
      els.btnStop.disabled = true;
      els.btnAnimPause.disabled = true;
      els.btnAnimPause.textContent = 'Pause';
      els.statusSimBadge.className = 'badge badge-warn';
      els.statusSimBadge.textContent = 'Stopped';
      els.statusMessage.classList.remove('is-error');
      els.statusMessage.textContent = 'Simulation animation stopped. Last calculated values remain in Results.';
    }

    function resetSimulation() {
      state.simRunning = false;
      state.lastSolution = null;
      state.checkResults = null;
      animator.stop();
      editor.setSolution(null);
      els.btnStop.disabled = true;
      els.btnAnimPause.disabled = true;
      els.btnAnimPause.textContent = 'Pause';
      updateTopologyStatusOnly();
      els.statusSimBadge.className = 'badge badge-idle';
      els.statusSimBadge.textContent = 'Ready';
      renderDrawer();
    }

    // Properties Panel
    function renderPropertiesPanel(sel) {
      if (!sel) {
        els.selectionBadge.textContent = 'None selected';
        els.propertiesContent.innerHTML = `
          <div class="empty-state">
            <p>Select a component or wire on the grid to inspect or edit its parameters.</p>
            <ul>
              <li>Click a <strong>Switch</strong> to toggle ON / OFF.</li>
              <li>Use <strong>Rotate</strong> or press <kbd>R</kbd> to orient terminals.</li>
              <li>Connect pins with the <strong>Wire</strong> tool.</li>
            </ul>
          </div>
        `;
        return;
      }

      if (sel.kind === 'wire') {
        const w = sel.data;
        els.selectionBadge.textContent = w.id;
        const wc =
          state.lastSolution &&
          state.lastSolution.ok &&
          state.lastSolution.wireCurrents &&
          state.lastSolution.wireCurrents.get(w.id);

        els.propertiesContent.innerHTML = `
          <div class="prop-meta">
            <div><span>Type</span><br><strong>Wire</strong></div>
            <div><span>Wire ID</span><br><strong>${escapeHtml(w.id)}</strong></div>
            <div><span>Start</span><br><strong>(${w.x1}, ${w.y1})</strong></div>
            <div><span>End</span><br><strong>(${w.x2}, ${w.y2})</strong></div>
          </div>
          ${
            wc
              ? `<div class="formula-box">Current: ${Comp.formatSI(Math.abs(wc.current), 'A', 3)}</div>`
              : ''
          }
          <button id="prop-delete" class="btn btn-danger">Delete Wire</button>
        `;
        document.getElementById('prop-delete').addEventListener('click', () => editor.deleteSelected());
        return;
      }

      const comp = sel.data;
      const def = Comp.COMPONENT_DEFS[comp.type];
      els.selectionBadge.textContent = comp.id;

      const hasEditableValue =
        comp.type === 'resistor' || comp.type === 'voltage_source' || comp.type === 'current_source';

      const branchRes =
        state.lastSolution &&
        state.lastSolution.ok &&
        state.lastSolution.branches.find((b) => b.id === comp.id);

      els.propertiesContent.innerHTML = `
        <div class="prop-meta">
          <div><span>Component</span><br><strong>${escapeHtml(def.name)}</strong></div>
          <div><span>ID</span><br><strong>${escapeHtml(comp.id)}</strong></div>
          <div><span>Grid Pos</span><br><strong>(${comp.x}, ${comp.y})</strong></div>
          <div><span>Rotation</span><br><strong>${comp.rotation || 0}&deg;</strong></div>
        </div>

        ${
          hasEditableValue
            ? `
          <div class="prop-group">
            <label for="prop-value">${escapeHtml(def.valueLabel)}</label>
            <div class="prop-row">
              <input id="prop-value" class="prop-input" type="number" step="any" value="${comp.value}" />
              <select id="prop-unit" class="prop-select">
                ${def.units
                  .map((u) => `<option value="${escapeHtml(u)}" ${u === comp.unit ? 'selected' : ''}>${escapeHtml(u)}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
        `
            : ''
        }

        ${
          comp.type === 'switch'
            ? `
          <div class="prop-group">
            <label for="prop-switch-state">Switch State</label>
            <select id="prop-switch-state" class="prop-select">
              <option value="closed" ${comp.state !== 'open' ? 'selected' : ''}>CLOSED (ON)</option>
              <option value="open" ${comp.state === 'open' ? 'selected' : ''}>OPEN (OFF)</option>
            </select>
          </div>
        `
            : ''
        }

        <div class="prop-group">
          <label for="prop-rotation">Orientation</label>
          <div class="prop-row">
            <select id="prop-rotation" class="prop-select">
              ${[0, 90, 180, 270]
                .map((deg) => `<option value="${deg}" ${(comp.rotation || 0) === deg ? 'selected' : ''}>${deg}&deg;</option>`)
                .join('')}
            </select>
            <button id="prop-rotate-btn" class="btn btn-ghost">Rotate 90&deg;</button>
          </div>
        </div>

        <div class="prop-row">
          <button id="prop-apply" class="btn btn-primary">Apply Changes</button>
          <button id="prop-delete" class="btn btn-danger">Delete</button>
        </div>

        ${
          branchRes
            ? `
          <div class="info-card">
            <h3>Live Measurement</h3>
            <p>Voltage Drop: <strong>${Comp.formatSI(branchRes.absVDrop, 'V', 3)}</strong></p>
            <p>Current: <strong>${Comp.formatSI(branchRes.absCurrent, 'A', 3)}</strong></p>
            <p>Power: <strong>${Comp.formatSI(branchRes.absPower, 'W', 3)} (${branchRes.powerRole})</strong></p>
          </div>
        `
            : ''
        }
      `;

      document.getElementById('prop-rotate-btn').addEventListener('click', () => editor.rotateSelected());
      document.getElementById('prop-delete').addEventListener('click', () => editor.deleteSelected());
      document.getElementById('prop-apply').addEventListener('click', () => {
        const patch = {
          rotation: Number(document.getElementById('prop-rotation').value) || 0
        };
        if (hasEditableValue) {
          const val = Number(document.getElementById('prop-value').value);
          const unit = document.getElementById('prop-unit').value;
          if (!Number.isFinite(val) || (comp.type === 'resistor' && val <= 0)) {
            alert(
              comp.type === 'resistor'
                ? 'Resistance must be a positive number greater than 0.'
                : 'Please enter a valid finite number.'
            );
            return;
          }
          patch.value = val;
          patch.unit = unit;
        }
        if (comp.type === 'switch') {
          patch.state = document.getElementById('prop-switch-state').value;
        }
        editor.updateComponent(comp.id, patch);
      });
    }

    // Results Dashboard Drawer
    function renderDrawer() {
      const sol = state.lastSolution;
      const tab = state.activeTab;

      document.querySelectorAll('.drawer-tab').forEach((t) => {
        t.classList.toggle('active', t.getAttribute('data-tab') === tab);
      });
      els.btnToggleDrawer.innerHTML = els.resultsDrawer.classList.contains('collapsed')
        ? '&#9650; Results'
        : '&#9660; Hide';

      if (!sol) {
        els.drawerBody.innerHTML = `<p class="empty-state">Run a simulation to view node voltages, branch currents, power analysis, MNA matrices, and Check My Answer feedback.</p>`;
        return;
      }

      if (!sol.ok) {
        els.drawerBody.innerHTML = `
          <div class="info-card" style="border-color: rgba(239,68,68,0.5);">
            <h3 style="color:#f87171;">Simulation Diagnostic Error</h3>
            <p>${escapeHtml(sol.error)}</p>
          </div>
        `;
        return;
      }

      if (tab === 'summary') {
        const s = sol.summary;
        const reqText =
          s.equivalentResistance === null
            ? 'N/A (Multi-source / I-source)'
            : s.equivalentResistance === Infinity
            ? '∞ Ω (Open Circuit)'
            : Comp.formatSI(s.equivalentResistance, 'Ω', 2);
        const isrcText =
          s.totalSourceCurrent === null ? 'N/A' : Comp.formatSI(Math.abs(s.totalSourceCurrent), 'A', 3);

        els.drawerBody.innerHTML = `
          <div class="summary-grid">
            <div class="summary-card"><div class="label">Solver Status</div><div class="value">${escapeHtml(s.statusText)}</div></div>
            <div class="summary-card"><div class="label">Total Nodes</div><div class="value">${s.totalNodes} (1 GND + ${s.nonGroundNodes})</div></div>
            <div class="summary-card"><div class="label">Total Branches</div><div class="value">${s.totalBranches}</div></div>
            <div class="summary-card"><div class="label">Equivalent Resistance</div><div class="value">${escapeHtml(reqText)}</div></div>
            <div class="summary-card"><div class="label">Total Source Current</div><div class="value">${escapeHtml(isrcText)}</div></div>
            <div class="summary-card"><div class="label">Power Delivered / Absorbed</div><div class="value">${Comp.formatSI(s.totalPowerDelivered, 'W', 3)}</div></div>
          </div>
        `;
      } else if (tab === 'nodes') {
        els.drawerBody.innerHTML = `
          <table class="data-table">
            <thead>
              <tr><th>Node ID</th><th>Voltage</th><th>Reference Status</th><th>Connected Terminals</th></tr>
            </thead>
            <tbody>
              ${sol.nodes
                .map(
                  (n) => `
                <tr>
                  <td class="mono">${escapeHtml(n.id)}</td>
                  <td class="mono">${Comp.formatSI(n.voltage, 'V', 4)}</td>
                  <td>${n.isGround ? '<span class="badge badge-ok">Ground Reference (0 V)</span>' : '<span class="badge badge-info">Solved Node</span>'}</td>
                  <td class="mono">${n.terminals.map((t) => `${t.componentId}.${t.label}`).join(', ')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      } else if (tab === 'branches') {
        els.drawerBody.innerHTML = `
          <table class="data-table">
            <thead>
              <tr><th>Component</th><th>Current</th><th>Direction</th><th>Voltage Drop</th></tr>
            </thead>
            <tbody>
              ${sol.branches
                .map(
                  (b) => `
                <tr>
                  <td class="mono">${escapeHtml(b.id)} <span style="color:var(--text-muted)">(${escapeHtml(b.name)})</span></td>
                  <td class="mono">${Comp.formatSI(b.absCurrent, 'A', 4)}</td>
                  <td>${escapeHtml(b.directionText)}</td>
                  <td class="mono">${Comp.formatSI(b.absVDrop, 'V', 4)}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        `;
      } else if (tab === 'power') {
        const s = sol.summary;
        els.drawerBody.innerHTML = `
          <table class="data-table">
            <thead>
              <tr><th>Component</th><th>Voltage</th><th>Current</th><th>Resistance</th><th>Power (P = VI)</th><th>Role</th></tr>
            </thead>
            <tbody>
              ${sol.branches
                .map((b) => {
                  const badgeCls =
                    b.powerRole === 'Delivered'
                      ? 'badge-ok'
                      : b.powerRole === 'Absorbed'
                      ? 'badge-warn'
                      : 'badge-idle';
                  return `
                  <tr>
                    <td class="mono">${escapeHtml(b.id)} (${escapeHtml(b.name)})</td>
                    <td class="mono">${Comp.formatSI(b.absVDrop, 'V', 3)}</td>
                    <td class="mono">${Comp.formatSI(b.absCurrent, 'A', 3)}</td>
                    <td class="mono">${b.resistance !== null ? Comp.formatSI(b.resistance, 'Ω', 2) : '—'}</td>
                    <td class="mono">${Comp.formatSI(b.absPower, 'W', 4)}</td>
                    <td><span class="badge ${badgeCls}">${b.powerRole}</span></td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
          </table>
          <div class="formula-box" style="margin-top:10px;">
            Power Conservation Check: Total Delivered = ${Comp.formatSI(s.totalPowerDelivered, 'W', 4)} | Total Absorbed = ${Comp.formatSI(s.totalPowerAbsorbed, 'W', 4)} | Balance Error (&Delta;P) = ${s.powerBalanceError.toExponential(2)} W
          </div>
        `;
      } else if (tab === 'check') {
        renderCheckMyAnswerTab(sol);
      } else if (tab === 'matrix') {
        renderMatrixTab(sol);
      }
    }

    function renderCheckMyAnswerTab(sol) {
      const nonGround = sol.nodes.filter((n) => !n.isGround);
      const branches = sol.branches;

      els.drawerBody.innerHTML = `
        <p style="color:var(--text-secondary); margin-bottom:10px;">
          Enter your hand-calculated values (using Nodal Analysis / Ohm's Law / KCL) and compare them against the solver (&plusmn;2% or 0.01 tolerance).
        </p>
        <div class="matrix-grid">
          <div class="matrix-box">
            <h4>Node Voltages</h4>
            ${
              nonGround.length === 0
                ? '<p>No non-ground nodes.</p>'
                : nonGround
                    .map((n) => {
                      const saved = state.studentChecks.nodeEntries[n.id] || { val: '', unit: 'V' };
                      return `
                  <div class="check-form-row">
                    <label class="mono" style="width:45px;">${escapeHtml(n.id)}</label>
                    <input class="prop-input check-node-val" data-node="${escapeHtml(n.id)}" type="number" step="any" placeholder="Expected V" value="${escapeHtml(saved.val)}" style="flex:1;" />
                    <select class="prop-select check-node-unit" data-node="${escapeHtml(n.id)}" style="width:72px;">
                      <option value="V" ${saved.unit === 'V' ? 'selected' : ''}>V</option>
                      <option value="mV" ${saved.unit === 'mV' ? 'selected' : ''}>mV</option>
                    </select>
                  </div>`;
                    })
                    .join('')
            }
          </div>
          <div class="matrix-box">
            <h4>Branch Current Magnitudes</h4>
            ${branches
              .map((b) => {
                const saved = state.studentChecks.branchEntries[b.id] || { val: '', unit: 'mA' };
                return `
                  <div class="check-form-row">
                    <label class="mono" style="width:55px;">I(${escapeHtml(b.id)})</label>
                    <input class="prop-input check-branch-val" data-branch="${escapeHtml(b.id)}" type="number" step="any" placeholder="Expected I" value="${escapeHtml(saved.val)}" style="flex:1;" />
                    <select class="prop-select check-branch-unit" data-branch="${escapeHtml(b.id)}" style="width:72px;">
                      <option value="mA" ${saved.unit === 'mA' ? 'selected' : ''}>mA</option>
                      <option value="A" ${saved.unit === 'A' ? 'selected' : ''}>A</option>
                      <option value="µA" ${saved.unit === 'µA' ? 'selected' : ''}>&micro;A</option>
                    </select>
                  </div>`;
              })
              .join('')}
          </div>
        </div>
        <div style="margin-top:10px; display:flex; gap:8px;">
          <button id="btn-verify-answers" class="btn btn-primary">Check My Answer</button>
          <button id="btn-clear-checks" class="btn btn-ghost">Clear Inputs</button>
        </div>
        <div id="check-feedback-area" style="margin-top:10px;">
          ${state.checkResults ? renderCheckFeedbackHTML(state.checkResults) : ''}
        </div>
      `;

      document.getElementById('btn-clear-checks').addEventListener('click', () => {
        state.studentChecks = { nodeEntries: {}, branchEntries: {} };
        state.checkResults = null;
        renderDrawer();
      });

      document.getElementById('btn-verify-answers').addEventListener('click', () => {
        const results = [];
        document.querySelectorAll('.check-node-val').forEach((inp) => {
          const id = inp.getAttribute('data-node');
          const unit = document.querySelector(`.check-node-unit[data-node="${id}"]`).value;
          state.studentChecks.nodeEntries[id] = { val: inp.value, unit };
          if (inp.value.trim() !== '') {
            const submittedSI = Comp.toSI(Number(inp.value), unit);
            const nodeObj = sol.nodes.find((n) => n.id === id);
            const actualSI = nodeObj.voltage;
            const diff = Math.abs(submittedSI - actualSI);
            const tol = Math.max(0.01, Math.abs(actualSI) * 0.02);
            const correct = diff <= tol;
            results.push({
              target: `Node ${id} Voltage`,
              submitted: `${inp.value} ${unit}`,
              calculated: Comp.formatSI(actualSI, 'V', 4),
              diff: Comp.formatSI(diff, 'V', 4),
              correct,
              explanation: correct
                ? `Matches KCL nodal equation solution for ${id} within tolerance.`
                : `Check KCL at ${id}: sum of currents leaving ${id} equals 0. Calculated potential relative to GND is ${Comp.formatSI(actualSI, 'V', 4)}.`
            });
          }
        });

        document.querySelectorAll('.check-branch-val').forEach((inp) => {
          const id = inp.getAttribute('data-branch');
          const unit = document.querySelector(`.check-branch-unit[data-branch="${id}"]`).value;
          state.studentChecks.branchEntries[id] = { val: inp.value, unit };
          if (inp.value.trim() !== '') {
            const submittedSI = Math.abs(Comp.toSI(Number(inp.value), unit));
            const br = sol.branches.find((b) => b.id === id);
            const actualSI = br.absCurrent;
            const diff = Math.abs(submittedSI - actualSI);
            const tol = Math.max(1e-4, actualSI * 0.02);
            const correct = diff <= tol;
            let explanation = '';
            if (br.type === 'switch' && br.state === 'open') {
              explanation = 'An open switch breaks the conducting path, so branch current is 0 A.';
            } else if (br.type === 'resistor') {
              explanation = `By Ohm's Law I = V/R: ${Comp.formatSI(br.absVDrop, 'V', 3)} / ${Comp.formatSI(br.resistance, 'Ω', 2)} = ${Comp.formatSI(actualSI, 'A', 4)}.`;
            } else {
              explanation = `By KCL at the connected node, the branch carries ${Comp.formatSI(actualSI, 'A', 4)}.`;
            }
            results.push({
              target: `Branch ${id} Current`,
              submitted: `${inp.value} ${unit}`,
              calculated: Comp.formatSI(actualSI, 'A', 4),
              diff: Comp.formatSI(diff, 'A', 4),
              correct,
              explanation
            });
          }
        });

        state.checkResults = results;
        document.getElementById('check-feedback-area').innerHTML = renderCheckFeedbackHTML(results);
      });
    }

    function renderCheckFeedbackHTML(results) {
      if (results.length === 0) {
        return '<p class="empty-state">Enter at least one voltage or current value above, then click Check My Answer.</p>';
      }
      return `
        <table class="data-table">
          <thead>
            <tr><th>Item</th><th>Status</th><th>Your Answer</th><th>Calculated</th><th>Difference</th><th>Explanation</th></tr>
          </thead>
          <tbody>
            ${results
              .map(
                (r) => `
              <tr>
                <td class="mono">${escapeHtml(r.target)}</td>
                <td><span class="badge ${r.correct ? 'badge-ok' : 'badge-err'}">${r.correct ? 'Correct' : 'Incorrect'}</span></td>
                <td class="mono">${escapeHtml(r.submitted)}</td>
                <td class="mono">${escapeHtml(r.calculated)}</td>
                <td class="mono">${escapeHtml(r.diff)}</td>
                <td>${escapeHtml(r.explanation)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;
    }

    function renderMatrixTab(sol) {
      const m = sol.matrices;
      if (!m || m.A.length === 0) {
        els.drawerBody.innerHTML = '<p class="empty-state">No unknown node variables to display.</p>';
        return;
      }
      const labels = [...m.nodeIds, ...m.mnaBranchIds.map((id) => `I(${id})`)];
      els.drawerBody.innerHTML = `
        <p style="color:var(--text-secondary); margin-bottom:8px;">
          Modified Nodal Analysis system <code>A &times; x = z</code> solved via Gaussian elimination with scaled partial pivoting:
        </p>
        <div class="matrix-box">
          <table class="data-table">
            <thead>
              <tr>
                <th>Unknown</th>
                ${labels.map((l) => `<th>${escapeHtml(l)}</th>`).join('')}
                <th>RHS (z)</th>
                <th>Solution (x)</th>
              </tr>
            </thead>
            <tbody>
              ${m.A
                .map(
                  (row, i) => `
                <tr>
                  <td class="mono"><strong>${escapeHtml(labels[i])}</strong></td>
                  ${row.map((val) => `<td class="mono">${Number(val.toPrecision(4))}</td>`).join('')}
                  <td class="mono">${Number(m.z[i].toPrecision(4))}</td>
                  <td class="mono" style="color:var(--accent-blue);">${Number(m.x[i].toPrecision(5))}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    // Modals
    function openModal(title, html) {
      els.modalTitle.textContent = title;
      els.modalBody.innerHTML = html;
      els.modalBackdrop.classList.remove('hidden');
    }

    function closeModal() {
      els.modalBackdrop.classList.add('hidden');
    }

    function openSaveModal() {
      openModal(
        'Save & Export Circuit',
        `
        <div class="prop-group">
          <label for="save-name-input">Circuit Name</label>
          <input id="save-name-input" class="prop-input" type="text" value="${escapeHtml(state.circuitName)}" />
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <button id="modal-save-browser" class="btn btn-primary">Save to Browser Storage</button>
          <button id="modal-save-new" class="btn btn-ghost">Save as New Copy</button>
          <button id="modal-export-json" class="btn btn-ghost">Export JSON File</button>
        </div>
        `
      );
      document.getElementById('modal-save-browser').addEventListener('click', () => {
        const name = document.getElementById('save-name-input').value.trim() || 'Untitled Circuit';
        const rec = Storage.saveCircuit(name, editor.circuit, state.savedId);
        state.circuitName = rec.name;
        state.savedId = rec.id;
        els.circuitNameBadge.textContent = rec.name;
        Storage.saveAutoRestore(rec.name, editor.circuit);
        closeModal();
      });
      document.getElementById('modal-save-new').addEventListener('click', () => {
        const name = document.getElementById('save-name-input').value.trim() || 'Untitled Circuit';
        const rec = Storage.saveCircuit(name, editor.circuit, null);
        state.circuitName = rec.name;
        state.savedId = rec.id;
        els.circuitNameBadge.textContent = rec.name;
        Storage.saveAutoRestore(rec.name, editor.circuit);
        closeModal();
      });
      document.getElementById('modal-export-json').addEventListener('click', () => {
        const name = document.getElementById('save-name-input').value.trim() || state.circuitName;
        Storage.exportCircuitJSON(name, editor.circuit);
      });
    }

    function openLoadModal() {
      const saved = Storage.listSavedCircuits();
      openModal(
        'Load Saved Circuit or Import JSON',
        `
        <div class="info-card">
          <h3>Import Circuit JSON</h3>
          <input id="import-json-input" type="file" accept=".json,application/json" />
        </div>
        <div class="section-label">Saved Circuits in Browser Storage (${saved.length})</div>
        ${
          saved.length === 0
            ? '<p class="empty-state">No saved circuits yet. Save your current circuit or load an Example circuit.</p>'
            : `<div class="card-list">
                ${saved
                  .map(
                    (s) => `
                  <div class="info-card">
                    <h3>${escapeHtml(s.name)}</h3>
                    <p>${s.circuit.components.length} components, ${s.circuit.wires.length} wires</p>
                    <p style="font-size:11px; color:var(--text-muted);">${new Date(s.updatedAt).toLocaleString()}</p>
                    <div style="display:flex; gap:6px; flex-wrap:wrap;">
                      <button class="btn btn-sm btn-primary saved-load-btn" data-id="${escapeHtml(s.id)}">Load</button>
                      <button class="btn btn-sm btn-ghost saved-rename-btn" data-id="${escapeHtml(s.id)}">Rename</button>
                      <button class="btn btn-sm btn-danger saved-del-btn" data-id="${escapeHtml(s.id)}">Delete</button>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>`
        }
        `
      );

      document.getElementById('import-json-input').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            const validated = Storage.validateImportedData(parsed);
            loadIntoEditor(validated.name, validated.circuit, null);
            closeModal();
          } catch (err) {
            alert(`Import failed: ${err.message}`);
          }
        };
        reader.readAsText(file);
      });

      els.modalBody.querySelectorAll('.saved-load-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const rec = Storage.loadCircuit(b.getAttribute('data-id'));
          if (rec) {
            loadIntoEditor(rec.name, rec.circuit, rec.id);
            closeModal();
          }
        });
      });

      els.modalBody.querySelectorAll('.saved-rename-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.getAttribute('data-id');
          const nextName = prompt('Enter new circuit name:');
          if (nextName && nextName.trim()) {
            Storage.renameCircuit(id, nextName.trim());
            if (state.savedId === id) {
              state.circuitName = nextName.trim();
              els.circuitNameBadge.textContent = state.circuitName;
            }
            openLoadModal();
          }
        });
      });

      els.modalBody.querySelectorAll('.saved-del-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const id = b.getAttribute('data-id');
          Storage.deleteCircuit(id);
          if (state.savedId === id) state.savedId = null;
          openLoadModal();
        });
      });
    }

    function openSamplesModal() {
      const samples = Storage.getSampleCircuits();
      openModal(
        'Sample Circuit Library',
        `<div class="card-list">
          ${samples
            .map(
              (s) => `
            <div class="info-card">
              <h3>${escapeHtml(s.name)}</h3>
              <p>${escapeHtml(s.description)}</p>
              <button class="btn btn-sm btn-primary sample-load-btn" data-sample="${escapeHtml(s.id)}">Load into Editor</button>
            </div>
          `
            )
            .join('')}
        </div>`
      );
      els.modalBody.querySelectorAll('.sample-load-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const found = samples.find((s) => s.id === b.getAttribute('data-sample'));
          if (found) {
            loadIntoEditor(found.name, Storage.cloneCircuit(found.circuit), null);
            closeModal();
            runSimulation({ keepDrawerState: false });
          }
        });
      });
    }

    function openTestsModal() {
      const report = CircuitSim.Tests.runAllTests();
      openModal(
        'Automated Solver Validation Test Suite',
        `
        <div class="summary-grid">
          <div class="summary-card"><div class="label">Total Tests</div><div class="value">${report.total}</div></div>
          <div class="summary-card"><div class="label">Passed</div><div class="value" style="color:#4ade80;">${report.passed}</div></div>
          <div class="summary-card"><div class="label">Failed</div><div class="value" style="color:${report.failed > 0 ? '#f87171' : '#4ade80'};">${report.failed}</div></div>
        </div>
        <table class="data-table">
          <thead>
            <tr><th>Test Case</th><th>Status</th><th>Verified Metrics</th><th>Action</th></tr>
          </thead>
          <tbody>
            ${report.results
              .map(
                (r, idx) => `
              <tr>
                <td><strong>${escapeHtml(r.name)}</strong><br><span style="color:var(--text-secondary);font-size:11px;">${escapeHtml(r.description)}</span></td>
                <td><span class="badge ${r.pass ? 'badge-ok' : 'badge-err'}">${r.pass ? 'PASS' : 'FAIL'}</span></td>
                <td class="mono" style="font-size:11px;">${escapeHtml(r.details)}</td>
                <td><button class="btn btn-sm btn-ghost test-load-btn" data-idx="${idx}">Inspect</button></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
        `
      );
      els.modalBody.querySelectorAll('.test-load-btn').forEach((b) => {
        b.addEventListener('click', () => {
          const idx = Number(b.getAttribute('data-idx'));
          const item = report.results[idx];
          if (item) {
            loadIntoEditor(item.name, Storage.cloneCircuit(item.circuit), null);
            closeModal();
            runSimulation({ keepDrawerState: false });
          }
        });
      });
    }

    function openLearnModal() {
      openModal(
        'Electrical Engineering & Nodal Analysis Learning Guide',
        `
        <div class="card-list">
          <div class="info-card">
            <h3>1. Ohm's Law</h3>
            <p>Relates voltage drop <strong>V</strong> across a resistor <strong>R</strong> to the current <strong>I</strong> flowing through it.</p>
            <div class="formula-box">V = I &times; R &nbsp;|&nbsp; I = V / R &nbsp;|&nbsp; R = V / I</div>
          </div>
          <div class="info-card">
            <h3>2. Kirchhoff's Current Law (KCL)</h3>
            <p>Conservation of electric charge: at any electrical node, total current entering equals total current leaving.</p>
            <div class="formula-box">&Sigma; I<sub>in</sub> = &Sigma; I<sub>out</sub> &nbsp;(&Sigma; I = 0)</div>
          </div>
          <div class="info-card">
            <h3>3. Kirchhoff's Voltage Law (KVL)</h3>
            <p>Conservation of energy: the algebraic sum of all voltage rises and drops around any closed loop is zero.</p>
            <div class="formula-box">&Sigma; V<sub>loop</sub> = 0</div>
          </div>
          <div class="info-card">
            <h3>4. Ground Reference Node</h3>
            <p>Voltage is always a potential difference. Choosing a Ground (GND) node sets its reference potential to 0 V so every other node has a unique voltage.</p>
            <div class="formula-box">V<sub>GND</sub> = 0 V</div>
          </div>
          <div class="info-card">
            <h3>5. Nodal Analysis &amp; Conductance Matrix</h3>
            <p>Conductance is <code>G = 1/R</code> (Siemens). Applying KCL at every non-ground node produces a linear matrix equation:</p>
            <div class="formula-box">G &times; V = I</div>
          </div>
          <div class="info-card">
            <h3>6. Modified Nodal Analysis (MNA)</h3>
            <p>Ideal voltage sources have zero resistance, so their branch currents are added as extra unknowns alongside node voltages:</p>
            <div class="formula-box">[ G &nbsp; B ; B<sup>T</sup> &nbsp; 0 ] [ V ; J ] = [ I ; E ]</div>
          </div>
          <div class="info-card">
            <h3>7. Series &amp; Parallel Circuits</h3>
            <p>Series resistors share the same current; parallel resistors share the same node voltage.</p>
            <div class="formula-box">R<sub>series</sub> = R<sub>1</sub> + R<sub>2</sub> &nbsp;|&nbsp; 1/R<sub>parallel</sub> = 1/R<sub>1</sub> + 1/R<sub>2</sub></div>
          </div>
          <div class="info-card">
            <h3>8. Electric Power &amp; Conservation</h3>
            <p>Power equals voltage times current. In any valid circuit, total power delivered by sources equals total power absorbed by loads.</p>
            <div class="formula-box">P = V &times; I = I<sup>2</sup>R = V<sup>2</sup>/R</div>
          </div>
        </div>
        `
      );
    }

    function loadIntoEditor(name, circuit, savedId) {
      resetSimulation();
      state.circuitName = name;
      state.savedId = savedId || null;
      els.circuitNameBadge.textContent = name;
      editor.setCircuit(circuit, { skipHistory: false, fit: true });
      Storage.saveAutoRestore(name, editor.circuit);
      updateTopologyStatusOnly();
    }

    // Bind UI Controls
    els.btnNew.addEventListener('click', () => {
      resetSimulation();
      state.circuitName = 'Untitled Circuit';
      state.savedId = null;
      els.circuitNameBadge.textContent = state.circuitName;
      editor.clearCircuit();
      Storage.saveAutoRestore(state.circuitName, editor.circuit);
    });
    els.btnSave.addEventListener('click', openSaveModal);
    els.btnLoad.addEventListener('click', openLoadModal);
    els.btnUndo.addEventListener('click', () => editor.undo());
    els.btnRedo.addEventListener('click', () => editor.redo());
    els.btnRun.addEventListener('click', () => runSimulation({ keepDrawerState: false }));
    els.btnStop.addEventListener('click', stopSimulation);
    els.btnReset.addEventListener('click', resetSimulation);
    els.btnSamples.addEventListener('click', openSamplesModal);
    els.btnTests.addEventListener('click', openTestsModal);
    els.btnLearn.addEventListener('click', openLearnModal);

    els.btnZoomIn.addEventListener('click', () => editor.setZoom(editor.zoom * 1.15));
    els.btnZoomOut.addEventListener('click', () => editor.setZoom(editor.zoom * 0.87));
    els.btnZoomFit.addEventListener('click', () => editor.fitToView());

    els.animSpeed.addEventListener('input', (e) => {
      animator.setSpeed(e.target.value);
    });
    els.btnAnimPause.addEventListener('click', () => {
      if (!state.simRunning) return;
      if (animator.paused) {
        animator.resume();
        els.btnAnimPause.textContent = 'Pause';
      } else {
        animator.pause();
        els.btnAnimPause.textContent = 'Resume';
      }
    });
    els.toggleLabels.addEventListener('change', (e) => {
      editor.setShowLabels(e.target.checked);
    });

    els.btnToggleDrawer.addEventListener('click', () => {
      els.resultsDrawer.classList.toggle('collapsed');
      renderDrawer();
    });
    document.querySelectorAll('.drawer-tab').forEach((t) => {
      t.addEventListener('click', () => {
        state.activeTab = t.getAttribute('data-tab');
        els.resultsDrawer.classList.remove('collapsed');
        renderDrawer();
      });
    });

    els.modalClose.addEventListener('click', closeModal);
    els.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === els.modalBackdrop) closeModal();
    });

    global.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        openSaveModal();
      } else if (e.key === 'F5') {
        e.preventDefault();
        runSimulation({ keepDrawerState: false });
      }
    });

    // Initialize Palette & Restore Circuit
    buildComponentPalette();
    updateToolbarActiveState('select');

    const restored = Storage.loadAutoRestore();
    if (restored && restored.circuit && restored.circuit.components.length > 0) {
      state.circuitName = restored.name || 'Restored Circuit';
      els.circuitNameBadge.textContent = state.circuitName;
      editor.setCircuit(restored.circuit, { skipHistory: true, resetHistory: true, fit: true });
    } else {
      const firstSample = Storage.getSampleCircuits()[0];
      state.circuitName = firstSample.name;
      els.circuitNameBadge.textContent = firstSample.name;
      editor.setCircuit(Storage.cloneCircuit(firstSample.circuit), {
        skipHistory: true,
        resetHistory: true,
        fit: true
      });
    }
    updateTopologyStatusOnly();
    renderDrawer();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})(typeof window !== 'undefined' ? window : globalThis);
