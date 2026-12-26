/**
 * TapeForge v2.0 — Hardware Fault-Injection & ATPG Reliability Lab
 * Injects Stuck-at-0 / Stuck-at-1 faults into any pure-NAND gate and
 * measures detection coverage against a golden (fault-free) circuit.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      typeof require !== "undefined" ? require("./nand-core.js") : null
    );
  } else {
    root.TapeForgeFault = factory(root.TapeForgeCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  function outputsEqual(a, b) {
    for (const k of Object.keys(a)) {
      if (a[k] !== b[k]) return false;
    }
    return true;
  }

  /**
   * Generate a compact ATPG vector set covering:
   * - All 16 opcodes with several (A,B,Cin) corner cases
   * - Exhaustive MUL4 4x4 pairs (sampled or full)
   * - Walking-ones / walking-zeros / alternating patterns
   */
  function generateVectors(options) {
    const fullMul = options && options.fullMul;
    const vectors = [];
    const corners = [0, 1, 0x7f, 0x80, 0xff, 0xaa, 0x55, 0x0f, 0xf0];
    for (let op = 0; op < 16; op++) {
      for (let i = 0; i < corners.length; i++) {
        for (let j = 0; j < corners.length; j++) {
          const cin = (op === 1 || op === 0xc) ? 1 : (i & 1);
          vectors.push(Core.makeAluInput(corners[i], corners[j], cin, op));
        }
      }
    }
    // Walking ones
    for (let i = 0; i < 8; i++) {
      vectors.push(Core.makeAluInput(1 << i, 0, 0, 0));
      vectors.push(Core.makeAluInput(0xff, 1 << i, 1, 1));
    }
    if (fullMul) {
      for (let a = 0; a < 16; a++) {
        for (let b = 0; b < 16; b++) {
          vectors.push(Core.makeAluInput(a, b, 0, 0xd));
        }
      }
    } else {
      for (let a = 0; a < 16; a += 3) {
        for (let b = 0; b < 16; b += 3) {
          vectors.push(Core.makeAluInput(a, b, 0, 0xd));
        }
      }
    }
    return vectors;
  }

  /**
   * Inject a stuck-at fault into gateId and return first detecting vector (or null).
   */
  function detectFault(circuit, gateId, stuckAt, vectors) {
    for (let i = 0; i < vectors.length; i++) {
      const golden = circuit.evaluate(vectors[i]);
      const faulty = circuit.evaluate(vectors[i], { fault: { gateId: gateId, stuckAt: stuckAt } });
      if (!outputsEqual(golden.outputs, faulty.outputs)) {
        return {
          detected: true,
          vectorIndex: i,
          vector: vectors[i],
          golden: Core.readAluOutput(golden),
          faulty: Core.readAluOutput(faulty),
        };
      }
    }
    return { detected: false };
  }

  /**
   * Fault coverage sweep over a sample of gates (or a functional block).
   */
  function coverageSweep(circuit, options) {
    const opts = options || {};
    const vectors = opts.vectors || generateVectors({ fullMul: !!opts.fullMul });
    const stuckAts = opts.stuckAts || [0, 1];
    let gateIds = opts.gateIds;
    if (!gateIds) {
      if (opts.block) {
        gateIds = circuit.gates.filter((g) => g.block === opts.block).map((g) => g.id);
      } else {
        // Sample evenly across the netlist for interactive speed
        const step = Math.max(1, Math.floor(circuit.gates.length / (opts.sampleSize || 48)));
        gateIds = [];
        for (let i = 0; i < circuit.gates.length; i += step) gateIds.push(i);
      }
    }

    let detected = 0;
    let total = 0;
    const results = [];
    for (let i = 0; i < gateIds.length; i++) {
      const gid = gateIds[i];
      for (let s = 0; s < stuckAts.length; s++) {
        total++;
        const r = detectFault(circuit, gid, stuckAts[s], vectors);
        if (r.detected) detected++;
        results.push({
          gateId: gid,
          label: circuit.gates[gid].label,
          block: circuit.gates[gid].block,
          stuckAt: stuckAts[s],
          detected: r.detected,
          vectorIndex: r.vectorIndex,
          golden: r.golden,
          faulty: r.faulty,
        });
      }
    }
    return {
      total: total,
      detected: detected,
      masked: total - detected,
      coverage: total ? Math.round((detected / total) * 10000) / 100 : 0,
      results: results,
      vectorCount: vectors.length,
    };
  }

  /**
   * Formal equivalence: compare two circuits over a vector set. Returns mismatch count.
   */
  function formalEquivalence(circuitA, circuitB, vectors) {
    const vecs = vectors || generateVectors({ fullMul: true });
    let mismatches = 0;
    const first = [];
    for (let i = 0; i < vecs.length; i++) {
      const a = Core.readAluOutput(circuitA.evaluate(vecs[i]));
      const b = Core.readAluOutput(circuitB.evaluate(vecs[i]));
      if (a.y !== b.y || a.c !== b.c || a.z !== b.z || a.n !== b.n || a.v !== b.v || a.p !== b.p) {
        mismatches++;
        if (first.length < 5) first.push({ index: i, vector: vecs[i], a: a, b: b });
      }
    }
    return {
      vectors: vecs.length,
      mismatches: mismatches,
      equivalent: mismatches === 0,
      firstMismatches: first,
    };
  }

  return {
    generateVectors: generateVectors,
    detectFault: detectFault,
    coverageSweep: coverageSweep,
    formalEquivalence: formalEquivalence,
  };
});
