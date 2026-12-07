/**
 * animation.js
 * Real-time conventional current flow visualization along wires and components.
 * Uses actual MNA solver currents (direction, speed proportional to magnitude, zero dots when I = 0).
 */
(function (global) {
  'use strict';

  const CircuitSim = (global.CircuitSim = global.CircuitSim || {});

  const SVG_NS = 'http://www.w3.org/2000/svg';

  class CurrentAnimator {
    constructor(layerElement) {
      this.layer = layerElement;
      this.paths = [];
      this.running = false;
      this.paused = false;
      this.speedMultiplier = 1.0;
      this.rafId = null;
      this.lastTime = null;
      this.phase = 0;
    }

    /**
     * Converts current (Amperes) into visual dot velocity in pixels/sec.
     * Returns 0 when current is effectively zero.
     */
    static currentToSpeed(amps) {
      const mag = Math.abs(amps);
      if (mag < 1e-9) return 0;
      // Logarithmic mapping so 0.1 mA, 10 mA, and 2 A are all legible and smooth
      const mA = mag * 1000;
      const speed = 24 + 42 * Math.log10(1 + mA);
      return Math.min(220, Math.max(18, speed));
    }

    /**
     * Rebuilds animated flow tracks from a solved circuit result.
     */
    setSolution(solution) {
      this.clear();
      if (!solution || !solution.ok) return;

      const gridSize = CircuitSim.Components.GRID_SIZE;
      const tracks = [];

      // 1. Wire segment tracks using exact local-KCL wire currents
      if (solution.wireCurrents) {
        for (const wc of solution.wireCurrents.values()) {
          const speed = CurrentAnimator.currentToSpeed(wc.current);
          if (speed <= 0) continue;
          const forward = wc.current > 0;
          const x1 = (forward ? wc.x1 : wc.x2) * gridSize;
          const y1 = (forward ? wc.y1 : wc.y2) * gridSize;
          const x2 = (forward ? wc.x2 : wc.x1) * gridSize;
          const y2 = (forward ? wc.y2 : wc.y1) * gridSize;
          const len = Math.hypot(x2 - x1, y2 - y1);
          if (len < 6) continue;
          tracks.push({ x1, y1, x2, y2, len, speed, current: Math.abs(wc.current) });
        }
      }

      // 2. Active component branch tracks (through component leads/body)
      for (const br of solution.branches) {
        if (br.type === 'voltmeter' || (br.type === 'switch' && br.state === 'open')) continue;
        const speed = CurrentAnimator.currentToSpeed(br.current);
        if (speed <= 0) continue;
        const t0 = br.terminals[0];
        const t1 = br.terminals[1];
        const forward = br.current > 0; // positive means t0 -> t1
        const x1 = (forward ? t0.x : t1.x) * gridSize;
        const y1 = (forward ? t0.y : t1.y) * gridSize;
        const x2 = (forward ? t1.x : t0.x) * gridSize;
        const y2 = (forward ? t1.y : t0.y) * gridSize;
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len < 6) continue;
        tracks.push({ x1, y1, x2, y2, len, speed, current: Math.abs(br.current), isBranch: true });
      }

      const spacing = 30;
      for (const tr of tracks) {
        const count = Math.max(1, Math.floor(tr.len / spacing));
        const dots = [];
        for (let i = 0; i < count; i += 1) {
          const circle = document.createElementNS(SVG_NS, 'circle');
          circle.setAttribute('r', tr.isBranch ? '2.8' : '3.3');
          circle.setAttribute('class', 'current-dot');
          this.layer.appendChild(circle);
          dots.push({ el: circle, offset: (i / count) * tr.len });
        }
        this.paths.push({ ...tr, dots });
      }

      this.renderFrame(0);
    }

    clear() {
      this.paths = [];
      if (this.layer) {
        while (this.layer.firstChild) {
          this.layer.removeChild(this.layer.firstChild);
        }
      }
    }

    start() {
      if (this.running) return;
      this.running = true;
      this.paused = false;
      this.lastTime = null;
      const step = (ts) => {
        if (!this.running) return;
        if (this.lastTime === null) this.lastTime = ts;
        const dt = Math.min(0.05, (ts - this.lastTime) / 1000);
        this.lastTime = ts;
        if (!this.paused) {
          this.renderFrame(dt);
        }
        this.rafId = global.requestAnimationFrame(step);
      };
      this.rafId = global.requestAnimationFrame(step);
    }

    stop() {
      this.running = false;
      this.paused = false;
      if (this.rafId !== null) {
        global.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.clear();
    }

    pause() {
      this.paused = true;
    }

    resume() {
      this.paused = false;
      this.lastTime = null;
    }

    setSpeed(mult) {
      this.speedMultiplier = Math.max(0.1, Math.min(5, Number(mult) || 1));
    }

    renderFrame(dt) {
      for (const tr of this.paths) {
        const dx = (tr.x2 - tr.x1) / tr.len;
        const dy = (tr.y2 - tr.y1) / tr.len;
        const delta = tr.speed * this.speedMultiplier * dt;
        for (const d of tr.dots) {
          d.offset = (d.offset + delta) % tr.len;
          const px = tr.x1 + dx * d.offset;
          const py = tr.y1 + dy * d.offset;
          d.el.setAttribute('cx', px.toFixed(2));
          d.el.setAttribute('cy', py.toFixed(2));
        }
      }
    }
  }

  CircuitSim.Animation = { CurrentAnimator };
})(typeof window !== 'undefined' ? window : globalThis);
