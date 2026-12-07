/**
 * editor.js
 * Interactive SVG Schematic Editor:
 * - Grid & snap-to-grid placement
 * - Pan & zoom (wheel, buttons, Space+drag, Fit-to-view)
 * - Orthogonal wire drawing with explicit T-junction splitting (crossing wires stay isolated)
 * - Component dragging, rotation, deletion, and switch click toggling
 * - Undo / Redo snapshot history
 * - Live node voltage & branch current annotations
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});
  const SVG_NS = 'http://www.w3.org/2000/svg';

  class SchematicEditor {
    constructor(options) {
      this.svg = options.svg;
      this.viewport = options.viewport;
      this.worldGroup = options.worldGroup;
      this.wiresLayer = options.wiresLayer;
      this.componentsLayer = options.componentsLayer;
      this.junctionsLayer = options.junctionsLayer;
      this.terminalsLayer = options.terminalsLayer;
      this.annotationsLayer = options.annotationsLayer;
      this.previewLayer = options.previewLayer;

      this.onCircuitChange = options.onCircuitChange || (() => {});
      this.onSelectionChange = options.onSelectionChange || (() => {});
      this.onModeChange = options.onModeChange || (() => {});
      this.onZoomChange = options.onZoomChange || (() => {});
      this.onSwitchToggle = options.onSwitchToggle || (() => {});
      this.onHistoryChange = options.onHistoryChange || (() => {});

      this.circuit = { components: [], wires: [] };
      this.undoStack = [];
      this.redoStack = [];
      this.maxHistory = 60;

      this.tool = 'select';
      this.placementRotation = 0;
      this.wireCornerFlip = false;
      this.wireDraftStart = null;
      this.hoverGrid = null;
      this.showLabels = true;

      this.selection = null; // { kind: 'component'|'wire', id }
      this.lastSolution = null;

      this.panX = 60;
      this.panY = 40;
      this.zoom = 1.0;

      this.dragState = null;
      this.spacePressed = false;

      this._bindEvents();
      this._applyTransform();
    }

    get gridSize() {
      return CircuitSim.Components.GRID_SIZE;
    }

    _clone(ckt) {
      return JSON.parse(JSON.stringify(ckt || this.circuit));
    }

    _pushUndo(snapshot) {
      this.undoStack.push(this._clone(snapshot));
      if (this.undoStack.length > this.maxHistory) {
        this.undoStack.shift();
      }
      this.redoStack = [];
      this.onHistoryChange(this.canUndo(), this.canRedo());
    }

    canUndo() {
      return this.undoStack.length > 0;
    }

    canRedo() {
      return this.redoStack.length > 0;
    }

    undo() {
      if (!this.canUndo()) return false;
      this.redoStack.push(this._clone(this.circuit));
      this.circuit = this.undoStack.pop();
      this.selection = null;
      this.wireDraftStart = null;
      this.render();
      this.onSelectionChange(null);
      this.onHistoryChange(this.canUndo(), this.canRedo());
      this.onCircuitChange({ reason: 'undo' });
      return true;
    }

    redo() {
      if (!this.canRedo()) return false;
      this.undoStack.push(this._clone(this.circuit));
      this.circuit = this.redoStack.pop();
      this.selection = null;
      this.wireDraftStart = null;
      this.render();
      this.onSelectionChange(null);
      this.onHistoryChange(this.canUndo(), this.canRedo());
      this.onCircuitChange({ reason: 'redo' });
      return true;
    }

    setCircuit(newCircuit, options) {
      const opts = options || {};
      if (!opts.skipHistory) {
        this._pushUndo(this.circuit);
      } else if (opts.resetHistory) {
        this.undoStack = [];
        this.redoStack = [];
        this.onHistoryChange(false, false);
      }
      this.circuit = this._clone({
        components: newCircuit.components || [],
        wires: newCircuit.wires || []
      });
      this.selection = null;
      this.wireDraftStart = null;
      this.lastSolution = null;
      this.render();
      this.onSelectionChange(null);
      if (opts.fit) this.fitToView();
    }

    clearCircuit() {
      if (this.circuit.components.length === 0 && this.circuit.wires.length === 0) return;
      this._pushUndo(this.circuit);
      this.circuit = { components: [], wires: [] };
      this.selection = null;
      this.wireDraftStart = null;
      this.lastSolution = null;
      this.render();
      this.onSelectionChange(null);
      this.onCircuitChange({ reason: 'clear' });
    }

    setTool(toolName) {
      this.tool = toolName;
      this.wireDraftStart = null;
      this._renderPreview();
      this._updateCursor();
      this.onModeChange(toolName);
    }

    setShowLabels(val) {
      this.showLabels = Boolean(val);
      this._renderAnnotations();
    }

    setSolution(sol) {
      this.lastSolution = sol;
      this.render();
    }

    _updateCursor() {
      if (this.tool === 'pan' || this.spacePressed) {
        this.viewport.style.cursor = this.dragState && this.dragState.type === 'pan' ? 'grabbing' : 'grab';
      } else if (this.tool === 'wire') {
        this.viewport.style.cursor = 'crosshair';
      } else if (this.tool !== 'select') {
        this.viewport.style.cursor = 'copy';
      } else {
        this.viewport.style.cursor = 'default';
      }
    }

    screenToWorld(clientX, clientY) {
      const rect = this.svg.getBoundingClientRect();
      return {
        x: (clientX - rect.left - this.panX) / this.zoom,
        y: (clientY - rect.top - this.panY) / this.zoom
      };
    }

    screenToGrid(clientX, clientY) {
      const w = this.screenToWorld(clientX, clientY);
      return {
        x: Math.round(w.x / this.gridSize),
        y: Math.round(w.y / this.gridSize)
      };
    }

    _applyTransform() {
      this.worldGroup.setAttribute(
        'transform',
        `translate(${this.panX.toFixed(2)}, ${this.panY.toFixed(2)}) scale(${this.zoom.toFixed(4)})`
      );
      this.onZoomChange(this.zoom);
    }

    setZoom(newZoom, anchorClientX, anchorClientY) {
      const clamped = Math.max(0.35, Math.min(2.5, newZoom));
      if (anchorClientX !== undefined && anchorClientY !== undefined) {
        const rect = this.svg.getBoundingClientRect();
        const sx = anchorClientX - rect.left;
        const sy = anchorClientY - rect.top;
        const wx = (sx - this.panX) / this.zoom;
        const wy = (sy - this.panY) / this.zoom;
        this.zoom = clamped;
        this.panX = sx - wx * this.zoom;
        this.panY = sy - wy * this.zoom;
      } else {
        const rect = this.svg.getBoundingClientRect();
        const cx = rect.width / 2;
        const cy = rect.height / 2;
        const wx = (cx - this.panX) / this.zoom;
        const wy = (cy - this.panY) / this.zoom;
        this.zoom = clamped;
        this.panX = cx - wx * this.zoom;
        this.panY = cy - wy * this.zoom;
      }
      this._applyTransform();
    }

    fitToView() {
      const Comp = CircuitSim.Components;
      const pts = [];
      for (const c of this.circuit.components) {
        pts.push({ x: c.x * this.gridSize, y: c.y * this.gridSize });
        for (const t of Comp.getComponentTerminals(c)) {
          pts.push({ x: t.x * this.gridSize, y: t.y * this.gridSize });
        }
      }
      for (const w of this.circuit.wires) {
        pts.push({ x: w.x1 * this.gridSize, y: w.y1 * this.gridSize });
        pts.push({ x: w.x2 * this.gridSize, y: w.y2 * this.gridSize });
      }
      const rect = this.svg.getBoundingClientRect();
      if (pts.length === 0 || rect.width === 0 || rect.height === 0) {
        this.zoom = 1;
        this.panX = 80;
        this.panY = 60;
        this._applyTransform();
        return;
      }

      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = 90;
      const w = Math.max(120, maxX - minX + pad * 2);
      const h = Math.max(120, maxY - minY + pad * 2);
      this.zoom = Math.max(0.45, Math.min(1.6, Math.min(rect.width / w, rect.height / h)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      this.panX = rect.width / 2 - cx * this.zoom;
      this.panY = rect.height / 2 - cy * this.zoom;
      this._applyTransform();
    }

    _nextWireId() {
      let idx = 1;
      const used = new Set(this.circuit.wires.map((w) => w.id));
      while (used.has(`W${idx}`)) idx += 1;
      return `W${idx}`;
    }

    /**
     * Checks if point (px, py) lies strictly on the interior of axis-aligned segment (x1,y1)-(x2,y2).
     */
    _pointStrictlyOnWire(px, py, w) {
      if (w.x1 === w.x2 && px === w.x1) {
        const minY = Math.min(w.y1, w.y2);
        const maxY = Math.max(w.y1, w.y2);
        return py > minY && py < maxY;
      }
      if (w.y1 === w.y2 && py === w.y1) {
        const minX = Math.min(w.x1, w.x2);
        const maxX = Math.max(w.x1, w.x2);
        return px > minX && px < maxX;
      }
      return false;
    }

    /**
     * Splits any existing wire segment at (px, py) when a new wire endpoint intentionally
     * lands as a T-junction on that wire. Crossing wires without shared endpoints stay isolated.
     */
    _splitWiresAtPoint(px, py) {
      const nextWires = [];
      for (const w of this.circuit.wires) {
        if (this._pointStrictlyOnWire(px, py, w)) {
          nextWires.push({ id: w.id, x1: w.x1, y1: w.y1, x2: px, y2: py });
          nextWires.push({ id: this._nextWireIdFrom(nextWires), x1: px, y1: py, x2: w.x2, y2: w.y2 });
        } else {
          nextWires.push(w);
        }
      }
      this.circuit.wires = nextWires;
    }

    _nextWireIdFrom(list) {
      let idx = 1;
      const used = new Set([...this.circuit.wires, ...list].map((w) => w.id));
      while (used.has(`W${idx}`)) idx += 1;
      return `W${idx}`;
    }

    _addWireSegment(x1, y1, x2, y2) {
      if (x1 === x2 && y1 === y2) return;
      this._splitWiresAtPoint(x1, y1);
      this._splitWiresAtPoint(x2, y2);

      // Avoid duplicate segment
      const exists = this.circuit.wires.some(
        (w) =>
          (w.x1 === x1 && w.y1 === y1 && w.x2 === x2 && w.y2 === y2) ||
          (w.x1 === x2 && w.y1 === y2 && w.x2 === x1 && w.y2 === y1)
      );
      if (!exists) {
        this.circuit.wires.push({ id: this._nextWireId(), x1, y1, x2, y2 });
      }
    }

    addComponentAt(type, gx, gy) {
      const Comp = CircuitSim.Components;
      this._pushUndo(this.circuit);
      const comp = Comp.createComponent(type, gx, gy, {
        existing: this.circuit.components,
        rotation: this.placementRotation
      });
      this.circuit.components.push(comp);
      // If a component terminal lands on an existing wire interior, split the wire to connect cleanly
      for (const t of Comp.getComponentTerminals(comp)) {
        this._splitWiresAtPoint(t.x, t.y);
      }
      this.selection = { kind: 'component', id: comp.id };
      this.render();
      this.onSelectionChange(this.getSelectedEntity());
      this.onCircuitChange({ reason: 'add-component', component: comp });
      return comp;
    }

    getSelectedEntity() {
      if (!this.selection) return null;
      if (this.selection.kind === 'component') {
        const comp = this.circuit.components.find((c) => c.id === this.selection.id);
        return comp ? { kind: 'component', data: comp } : null;
      }
      if (this.selection.kind === 'wire') {
        const wire = this.circuit.wires.find((w) => w.id === this.selection.id);
        return wire ? { kind: 'wire', data: wire } : null;
      }
      return null;
    }

    updateComponent(id, patch) {
      const comp = this.circuit.components.find((c) => c.id === id);
      if (!comp) return;
      this._pushUndo(this.circuit);
      Object.assign(comp, patch);
      this.render();
      this.onSelectionChange(this.getSelectedEntity());
      this.onCircuitChange({ reason: 'update-component', component: comp });
    }

    rotateSelected() {
      if (!this.selection) {
        if (this.tool !== 'select' && this.tool !== 'pan' && this.tool !== 'wire') {
          this.placementRotation = (this.placementRotation + 90) % 360;
          this._renderPreview();
        }
        return;
      }
      if (this.selection.kind === 'component') {
        const comp = this.circuit.components.find((c) => c.id === this.selection.id);
        if (!comp) return;
        this._pushUndo(this.circuit);
        comp.rotation = ((comp.rotation || 0) + 90) % 360;
        this.render();
        this.onSelectionChange(this.getSelectedEntity());
        this.onCircuitChange({ reason: 'rotate-component', component: comp });
      }
    }

    deleteSelected() {
      if (!this.selection) return;
      this._pushUndo(this.circuit);
      if (this.selection.kind === 'component') {
        this.circuit.components = this.circuit.components.filter((c) => c.id !== this.selection.id);
      } else if (this.selection.kind === 'wire') {
        this.circuit.wires = this.circuit.wires.filter((w) => w.id !== this.selection.id);
      }
      this.selection = null;
      this.render();
      this.onSelectionChange(null);
      this.onCircuitChange({ reason: 'delete' });
    }

    toggleSwitch(id) {
      const comp = this.circuit.components.find((c) => c.id === id && c.type === 'switch');
      if (!comp) return;
      this._pushUndo(this.circuit);
      comp.state = comp.state === 'open' ? 'closed' : 'open';
      this.render();
      this.onSelectionChange(this.getSelectedEntity());
      this.onSwitchToggle(comp);
      this.onCircuitChange({ reason: 'toggle-switch', component: comp });
    }

    _getOrthogonalPath(x1, y1, x2, y2) {
      if (x1 === x2 || y1 === y2) {
        return [{ x1, y1, x2, y2 }];
      }
      if (this.wireCornerFlip) {
        return [
          { x1, y1, x2: x1, y2 },
          { x1, y1: y2, x2, y2 }
        ];
      }
      return [
        { x1, y1, x2, y2: y1 },
        { x1: x2, y1, x2, y2 }
      ];
    }

    _bindEvents() {
      // Mouse / Pointer events on SVG
      this.svg.addEventListener('mousedown', (e) => this._onMouseDown(e));
      global.addEventListener('mousemove', (e) => this._onMouseMove(e));
      global.addEventListener('mouseup', (e) => this._onMouseUp(e));

      // Wheel zoom
      this.svg.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          this.setZoom(this.zoom * factor, e.clientX, e.clientY);
        },
        { passive: false }
      );

      // Drag and drop from toolbar
      this.viewport.addEventListener('dragover', (e) => {
        e.preventDefault();
        const g = this.screenToGrid(e.clientX, e.clientY);
        this.hoverGrid = g;
        this._renderPreview();
      });
      this.viewport.addEventListener('drop', (e) => {
        e.preventDefault();
        const type = e.dataTransfer.getData('text/component-type');
        if (type && CircuitSim.Components.COMPONENT_DEFS[type] && !CircuitSim.Components.COMPONENT_DEFS[type].isWireTool) {
          const g = this.screenToGrid(e.clientX, e.clientY);
          this.addComponentAt(type, g.x, g.y);
          this.setTool('select');
        }
      });

      // Keyboard shortcuts
      global.addEventListener('keydown', (e) => {
        const tag = (e.target && e.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        if (e.code === 'Space') {
          if (this.tool === 'wire' && this.wireDraftStart) {
            e.preventDefault();
            this.wireCornerFlip = !this.wireCornerFlip;
            this._renderPreview();
            return;
          }
          if (!this.spacePressed) {
            this.spacePressed = true;
            this._updateCursor();
          }
        } else if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          this.rotateSelected();
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
          if (this.selection) {
            e.preventDefault();
            this.deleteSelected();
          }
        } else if (e.key === 'Escape') {
          this.wireDraftStart = null;
          this.setTool('select');
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          if (e.shiftKey) this.redo();
          else this.undo();
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          this.redo();
        }
      });

      global.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
          this.spacePressed = false;
          this._updateCursor();
        }
      });
    }

    _onMouseDown(e) {
      this.viewport.focus();
      const isMiddle = e.button === 1;
      if (isMiddle || this.tool === 'pan' || this.spacePressed) {
        e.preventDefault();
        this.dragState = {
          type: 'pan',
          startClientX: e.clientX,
          startClientY: e.clientY,
          startPanX: this.panX,
          startPanY: this.panY
        };
        this._updateCursor();
        return;
      }

      if (e.button !== 0) return;

      const g = this.screenToGrid(e.clientX, e.clientY);

      // Placement tool
      if (this.tool !== 'select' && this.tool !== 'wire') {
        this.addComponentAt(this.tool, g.x, g.y);
        return;
      }

      // Wire tool
      if (this.tool === 'wire') {
        if (!this.wireDraftStart) {
          this.wireDraftStart = { x: g.x, y: g.y };
          this._renderPreview();
        } else {
          if (this.wireDraftStart.x !== g.x || this.wireDraftStart.y !== g.y) {
            this._pushUndo(this.circuit);
            const segs = this._getOrthogonalPath(this.wireDraftStart.x, this.wireDraftStart.y, g.x, g.y);
            for (const s of segs) {
              this._addWireSegment(s.x1, s.y1, s.x2, s.y2);
            }
            this.wireDraftStart = null;
            this.render();
            this.onCircuitChange({ reason: 'add-wire' });
          } else {
            this.wireDraftStart = null;
            this._renderPreview();
          }
        }
        return;
      }

      // Select mode
      const targetCompEl = e.target.closest('[data-component-id]');
      if (targetCompEl) {
        const id = targetCompEl.getAttribute('data-component-id');
        const comp = this.circuit.components.find((c) => c.id === id);
        if (comp) {
          this.selection = { kind: 'component', id };
          this.render();
          this.onSelectionChange(this.getSelectedEntity());
          this.dragState = {
            type: 'move-component',
            id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            startGrid: g,
            origX: comp.x,
            origY: comp.y,
            snapshotBeforeDrag: this._clone(this.circuit),
            moved: false
          };
          return;
        }
      }

      const targetWireEl = e.target.closest('[data-wire-id]');
      if (targetWireEl) {
        const id = targetWireEl.getAttribute('data-wire-id');
        this.selection = { kind: 'wire', id };
        this.render();
        this.onSelectionChange(this.getSelectedEntity());
        return;
      }

      // Clicked empty canvas
      this.selection = null;
      this.render();
      this.onSelectionChange(null);
    }

    _onMouseMove(e) {
      const rect = this.svg.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom
      ) {
        this.hoverGrid = this.screenToGrid(e.clientX, e.clientY);
      }

      if (this.dragState) {
        if (this.dragState.type === 'pan') {
          this.panX = this.dragState.startPanX + (e.clientX - this.dragState.startClientX);
          this.panY = this.dragState.startPanY + (e.clientY - this.dragState.startClientY);
          this._applyTransform();
          return;
        }
        if (this.dragState.type === 'move-component') {
          const g = this.screenToGrid(e.clientX, e.clientY);
          const dx = g.x - this.dragState.startGrid.x;
          const dy = g.y - this.dragState.startGrid.y;
          const comp = this.circuit.components.find((c) => c.id === this.dragState.id);
          if (comp && (dx !== 0 || dy !== 0 || this.dragState.moved)) {
            const newX = this.dragState.origX + dx;
            const newY = this.dragState.origY + dy;
            if (newX !== comp.x || newY !== comp.y) {
              comp.x = newX;
              comp.y = newY;
              this.dragState.moved = true;
              this.render();
            }
          }
          return;
        }
      }

      if (this.tool !== 'select' && this.tool !== 'pan') {
        this._renderPreview();
      }
    }

    _onMouseUp(e) {
      if (!this.dragState) return;
      const ds = this.dragState;
      this.dragState = null;
      this._updateCursor();

      if (ds.type === 'move-component') {
        const dist = Math.hypot(e.clientX - ds.startClientX, e.clientY - ds.startClientY);
        const comp = this.circuit.components.find((c) => c.id === ds.id);
        if (ds.moved && comp) {
          this._pushUndo(ds.snapshotBeforeDrag);
          for (const t of CircuitSim.Components.getComponentTerminals(comp)) {
            this._splitWiresAtPoint(t.x, t.y);
          }
          this.render();
          this.onSelectionChange(this.getSelectedEntity());
          this.onCircuitChange({ reason: 'move-component', component: comp });
        } else if (dist < 5 && comp && comp.type === 'switch') {
          // Click on a switch toggles ON / OFF
          this.toggleSwitch(comp.id);
        }
      }
    }

    _clearLayer(el) {
      while (el.firstChild) el.removeChild(el.firstChild);
    }

    render() {
      const Comp = CircuitSim.Components;
      const Solver = CircuitSim.Solver;
      const gSize = this.gridSize;
      const graph = Solver.buildCircuitGraph(this.circuit);

      // 1. Wires
      this._clearLayer(this.wiresLayer);
      for (const w of this.circuit.wires) {
        const x1 = w.x1 * gSize;
        const y1 = w.y1 * gSize;
        const x2 = w.x2 * gSize;
        const y2 = w.y2 * gSize;

        const grp = document.createElementNS(SVG_NS, 'g');
        grp.setAttribute('data-wire-id', w.id);

        const hit = document.createElementNS(SVG_NS, 'line');
        hit.setAttribute('x1', x1);
        hit.setAttribute('y1', y1);
        hit.setAttribute('x2', x2);
        hit.setAttribute('y2', y2);
        hit.setAttribute('class', 'wire-hit');

        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', x1);
        line.setAttribute('y1', y1);
        line.setAttribute('x2', x2);
        line.setAttribute('y2', y2);

        let cls = 'wire-line';
        if (this.selection && this.selection.kind === 'wire' && this.selection.id === w.id) {
          cls += ' selected';
        } else if (this.lastSolution && this.lastSolution.ok) {
          const wc = this.lastSolution.wireCurrents && this.lastSolution.wireCurrents.get(w.id);
          cls += wc && Math.abs(wc.current) > 1e-9 ? ' energized' : ' zero-current';
        }
        line.setAttribute('class', cls);

        grp.appendChild(hit);
        grp.appendChild(line);
        this.wiresLayer.appendChild(grp);
      }

      // 2. Components
      this._clearLayer(this.componentsLayer);
      for (const c of this.circuit.components) {
        const grp = document.createElementNS(SVG_NS, 'g');
        const isSelected =
          this.selection && this.selection.kind === 'component' && this.selection.id === c.id;
        grp.setAttribute('class', `component-group${isSelected ? ' selected' : ''}`);
        grp.setAttribute('data-component-id', c.id);

        const px = c.x * gSize;
        const py = c.y * gSize;
        const rot = c.rotation || 0;

        const symGroup = document.createElementNS(SVG_NS, 'g');
        symGroup.setAttribute('transform', `translate(${px}, ${py}) rotate(${rot})`);
        symGroup.innerHTML = Comp.getSymbolSVG(c);
        grp.appendChild(symGroup);

        // Upright labels (not rotated upside down)
        const isVertical = rot === 90 || rot === 270;
        const lx = c.type === 'ground' ? px : isVertical ? px : px + (c.type === 'voltage_source' || c.type === 'current_source' || c.type === 'voltmeter' ? -36 : 0);
        const ly = c.type === 'ground' ? py + 28 : isVertical ? py - 32 : py - 24;

        const idLabel = document.createElementNS(SVG_NS, 'text');
        idLabel.setAttribute('class', 'component-label');
        idLabel.setAttribute('x', lx);
        idLabel.setAttribute('y', ly);
        idLabel.textContent = c.id;
        grp.appendChild(idLabel);

        if (c.type !== 'ground') {
          const valLabel = document.createElementNS(SVG_NS, 'text');
          valLabel.setAttribute('class', 'component-value-label');
          valLabel.setAttribute('x', lx);
          valLabel.setAttribute('y', ly + 13);
          valLabel.textContent = Comp.formatComponentValue(c);
          grp.appendChild(valLabel);
        }

        this.componentsLayer.appendChild(grp);
      }

      // 3. Junction Dots
      this._clearLayer(this.junctionsLayer);
      for (const j of graph.junctions) {
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('cx', j.x * gSize);
        dot.setAttribute('cy', j.y * gSize);
        dot.setAttribute('r', '4.2');
        dot.setAttribute('class', 'junction-dot');
        this.junctionsLayer.appendChild(dot);
      }

      // 4. Component Terminals (clear connected vs disconnected distinction)
      this._clearLayer(this.terminalsLayer);
      for (const c of this.circuit.components) {
        const terms = graph.compTerminals.get(c.id) || [];
        for (const t of terms) {
          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('cx', t.x * gSize);
          dot.setAttribute('cy', t.y * gSize);
          dot.setAttribute('r', t.connected ? '3.5' : '4.5');
          dot.setAttribute(
            'class',
            `terminal-dot ${t.connected ? 'terminal-connected' : 'terminal-disconnected'}`
          );
          dot.setAttribute(
            'title',
            `${c.id}.${t.label} (${t.nodeId}) — ${t.connected ? 'Connected' : 'Disconnected'}`
          );
          this.terminalsLayer.appendChild(dot);
        }
      }

      // 5. Annotations & Preview
      this._renderAnnotations(graph);
      this._renderPreview();
    }

    _renderAnnotations(existingGraph) {
      this._clearLayer(this.annotationsLayer);
      if (!this.showLabels || !this.lastSolution || !this.lastSolution.ok) return;

      const Comp = CircuitSim.Components;
      const gSize = this.gridSize;
      const sol = this.lastSolution;
      const graph = existingGraph || sol.graph;

      // Node voltage pills
      for (const n of sol.nodes) {
        const gNode = graph.nodeMap.get(n.index);
        if (!gNode || gNode.terminals.length === 0) continue;
        // Pick first terminal location offset slightly
        const anchor = gNode.terminals[0];
        const px = anchor.x * gSize;
        const py = anchor.y * gSize - 16;
        const textStr = `${n.id}: ${Comp.formatSI(n.voltage, 'V', 2)}`;
        const width = Math.max(56, textStr.length * 6.5 + 12);

        const pill = document.createElementNS(SVG_NS, 'g');
        pill.setAttribute('class', `node-voltage-pill${n.isGround ? ' is-ground' : ''}`);
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', px - width / 2);
        rect.setAttribute('y', py - 9);
        rect.setAttribute('width', width);
        rect.setAttribute('height', 18);
        const txt = document.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', px);
        txt.setAttribute('y', py);
        txt.textContent = textStr;
        pill.appendChild(rect);
        pill.appendChild(txt);
        this.annotationsLayer.appendChild(pill);
      }

      // Live branch current & meter reading labels
      for (const br of sol.branches) {
        const comp = this.circuit.components.find((c) => c.id === br.id);
        if (!comp) continue;
        const px = comp.x * gSize;
        const py = comp.y * gSize + 34;

        let labelText = '';
        if (br.type === 'voltmeter') {
          labelText = `V = ${Comp.formatSI(br.vDrop, 'V', 2)}`;
        } else if (br.type === 'ammeter') {
          labelText = `I = ${Comp.formatSI(br.absCurrent, 'A', 2)}`;
        } else {
          const arrow = br.absCurrent < 1e-9 ? '•' : br.current > 0 ? '→' : '←';
          labelText = `${Comp.formatSI(br.absCurrent, 'A', 2)} ${arrow}`;
        }

        const width = Math.max(60, labelText.length * 6.4 + 12);
        const badge = document.createElementNS(SVG_NS, 'g');
        badge.setAttribute('class', 'branch-current-badge');
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', px - width / 2);
        rect.setAttribute('y', py - 9);
        rect.setAttribute('width', width);
        rect.setAttribute('height', 18);
        const txt = document.createElementNS(SVG_NS, 'text');
        txt.setAttribute('x', px);
        txt.setAttribute('y', py);
        txt.textContent = labelText;
        badge.appendChild(rect);
        badge.appendChild(txt);
        this.annotationsLayer.appendChild(badge);
      }
    }

    _renderPreview() {
      this._clearLayer(this.previewLayer);
      const Comp = CircuitSim.Components;
      const gSize = this.gridSize;
      if (!this.hoverGrid) return;

      if (this.tool === 'wire') {
        const cursor = document.createElementNS(SVG_NS, 'circle');
        cursor.setAttribute('cx', this.hoverGrid.x * gSize);
        cursor.setAttribute('cy', this.hoverGrid.y * gSize);
        cursor.setAttribute('r', '5');
        cursor.setAttribute('fill', 'rgba(56, 189, 248, 0.35)');
        cursor.setAttribute('stroke', '#38bdf8');
        cursor.setAttribute('stroke-width', '1.5');
        this.previewLayer.appendChild(cursor);

        if (this.wireDraftStart) {
          const segs = this._getOrthogonalPath(
            this.wireDraftStart.x,
            this.wireDraftStart.y,
            this.hoverGrid.x,
            this.hoverGrid.y
          );
          for (const s of segs) {
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('x1', s.x1 * gSize);
            line.setAttribute('y1', s.y1 * gSize);
            line.setAttribute('x2', s.x2 * gSize);
            line.setAttribute('y2', s.y2 * gSize);
            line.setAttribute('stroke', '#38bdf8');
            line.setAttribute('stroke-width', '2.5');
            line.setAttribute('stroke-dasharray', '5 4');
            line.setAttribute('opacity', '0.85');
            this.previewLayer.appendChild(line);
          }
        }
        return;
      }

      if (this.tool !== 'select' && this.tool !== 'pan' && Comp.COMPONENT_DEFS[this.tool]) {
        const ghostComp = {
          id: 'PREVIEW',
          type: this.tool,
          x: this.hoverGrid.x,
          y: this.hoverGrid.y,
          rotation: this.placementRotation,
          state: 'closed'
        };
        const grp = document.createElementNS(SVG_NS, 'g');
        grp.setAttribute(
          'transform',
          `translate(${this.hoverGrid.x * gSize}, ${this.hoverGrid.y * gSize}) rotate(${this.placementRotation})`
        );
        grp.setAttribute('opacity', '0.55');
        grp.innerHTML = Comp.getSymbolSVG(ghostComp);
        this.previewLayer.appendChild(grp);
      }
    }
  }

  CircuitSim.Editor = { SchematicEditor };
})(typeof window !== 'undefined' ? window : globalThis);
