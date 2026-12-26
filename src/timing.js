/**
 * TapeForge v2.0 — Static Timing Analysis (STA) & Process-Node f_max Estimator
 * Zero external dependencies. Pure topological DAG traversal over NAND netlists.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TapeForgeTiming = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Approximate FO1 NAND2 delay (ps) across process nodes for educational STA
  const PROCESS_NODES = [
    { name: "180nm", delayPs: 45 },
    { name: "65nm", delayPs: 18 },
    { name: "28nm", delayPs: 8 },
    { name: "7nm", delayPs: 3.5 },
  ];

  function analyze(circuit) {
    const gates = circuit.gates;
    const wires = circuit.wires;
    const n = gates.length;

    // Fanout of each wire
    const fanout = new Uint32Array(wires.length);
    for (let i = 0; i < n; i++) {
      fanout[gates[i].a]++;
      fanout[gates[i].b]++;
    }

    // Critical path reconstruction: walk back from deepest gate
    let deepest = 0;
    for (let i = 1; i < n; i++) {
      if (gates[i].depth > gates[deepest].depth) deepest = i;
    }

    const path = [];
    let cur = deepest;
    const visited = new Set();
    while (cur !== undefined && cur !== null && !visited.has(cur)) {
      visited.add(cur);
      const g = gates[cur];
      path.push({ id: g.id, label: g.label, block: g.block, depth: g.depth });
      // Prefer the deeper input for the backtrace
      const da = wires[g.a].depth;
      const db = wires[g.b].depth;
      const nextWire = da >= db ? g.a : g.b;
      if (wires[nextWire].kind !== "gate") break;
      // Find the gate that drives nextWire
      let found = -1;
      for (let i = 0; i < n; i++) {
        if (gates[i].out === nextWire) { found = i; break; }
      }
      if (found < 0) break;
      cur = found;
    }
    path.reverse();

    // Block histogram
    const blockCounts = Object.create(null);
    for (let i = 0; i < n; i++) {
      const blk = gates[i].block || "CORE";
      blockCounts[blk] = (blockCounts[blk] || 0) + 1;
    }

    // Fanout distribution histogram (0..7+)
    const fanoutHist = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < wires.length; i++) {
      if (wires[i].kind === "const") continue;
      const f = fanout[i];
      fanoutHist[Math.min(7, f)]++;
    }

    const depth = circuit.maxDepth;
    const fmax = {};
    for (let i = 0; i < PROCESS_NODES.length; i++) {
      const pn = PROCESS_NODES[i];
      const periodPs = depth * pn.delayPs;
      fmax[pn.name] = {
        delayPs: pn.delayPs,
        periodPs: Math.round(periodPs * 100) / 100,
        mhz: Math.round((1e6 / periodPs) * 100) / 100,
      };
    }

    return {
      nandCount: n,
      maxDepth: depth,
      criticalPath: path,
      blockCounts,
      fanoutHist,
      fmax,
      processNodes: PROCESS_NODES,
    };
  }

  /**
   * Compare Ripple-Carry vs. Carry-Lookahead STA side-by-side.
   */
  function compare(rippleCircuit, claCircuit) {
    const r = analyze(rippleCircuit);
    const c = analyze(claCircuit);
    return {
      ripple: r,
      cla: c,
      depthDelta: r.maxDepth - c.maxDepth,
      gateDelta: c.nandCount - r.nandCount,
      speedup: Math.round((r.maxDepth / c.maxDepth) * 1000) / 1000,
    };
  }

  return { PROCESS_NODES, analyze, compare };
});
