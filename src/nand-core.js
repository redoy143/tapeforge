/**
 * TapeForge v2.0 — Pure 2-Input NAND & D-Latch Silicon Engine
 * Zero external dependencies. Works in Node.js (CommonJS) and browsers (window.TapeForgeCore).
 *
 * Every gate, adder (Ripple-Carry & Carry-Lookahead), 4x4->8 array multiplier,
 * barrel shifter, status flag (C, Z, N, V, P), and D-Latch register cell is built
 * strictly from primitive 2-input NAND gates: nandPrim(a, b).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TapeForgeCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // The sole boolean primitive in the entire silicon engine: 2-input NAND.
  function nandPrim(a, b) {
    return a === 1 && b === 1 ? 0 : 1;
  }

  class NetlistBuilder {
    constructor(name) {
      this.name = name || "circuit";
      this.wires = []; // { id, name, depth, kind, value?, block? }
      this.gates = []; // { id, a, b, out, label, block, depth }
      this.inputs = [];
      this.outputs = [];
      this._const0 = null;
      this._const1 = null;
      this._blockStack = ["CORE"];
    }

    pushBlock(name) {
      this._blockStack.push(name);
    }

    popBlock() {
      if (this._blockStack.length > 1) this._blockStack.pop();
    }

    currentBlock() {
      return this._blockStack[this._blockStack.length - 1];
    }

    addInput(name) {
      const id = this.wires.length;
      this.wires.push({ id, name, depth: 0, kind: "input", block: "IO" });
      this.inputs.push({ name, wire: id });
      return id;
    }

    addInputBus(prefix, width) {
      const bus = [];
      for (let i = 0; i < width; i++) bus.push(this.addInput(prefix + i));
      return bus;
    }

    const0() {
      if (this._const0 === null) {
        const id = this.wires.length;
        this.wires.push({ id, name: "GND", depth: 0, kind: "const", value: 0, block: "RAIL" });
        this._const0 = id;
      }
      return this._const0;
    }

    const1() {
      if (this._const1 === null) {
        const id = this.wires.length;
        this.wires.push({ id, name: "VDD", depth: 0, kind: "const", value: 1, block: "RAIL" });
        this._const1 = id;
      }
      return this._const1;
    }

    /** Emit one primitive 2-input NAND gate */
    nand(a, b, label) {
      const depthA = this.wires[a].depth;
      const depthB = this.wires[b].depth;
      const depth = (depthA > depthB ? depthA : depthB) + 1;
      const out = this.wires.length;
      const gid = this.gates.length;
      const block = this.currentBlock();
      this.wires.push({ id: out, name: label ? label + "_" + gid : "w" + out, depth, kind: "gate", block });
      this.gates.push({ id: gid, a, b, out, label: label || "NAND", block, depth });
      return out;
    }

    markOutput(name, wire) {
      this.outputs.push({ name, wire });
      return wire;
    }

    markOutputBus(prefix, wires) {
      for (let i = 0; i < wires.length; i++) this.markOutput(prefix + i, wires[i]);
    }

    // ── Fundamental Gates (strictly from 2-input NAND) ──────────────────────

    not(a, tag) {
      return this.nand(a, a, tag || "NOT");
    }

    and(a, b, tag) {
      const n = this.nand(a, b, (tag || "AND") + "_n");
      return this.nand(n, n, tag || "AND");
    }

    or(a, b, tag) {
      const na = this.not(a, (tag || "OR") + "_na");
      const nb = this.not(b, (tag || "OR") + "_nb");
      return this.nand(na, nb, tag || "OR");
    }

    nor(a, b, tag) {
      return this.not(this.or(a, b, (tag || "NOR") + "_o"), tag || "NOR");
    }

    xor(a, b, tag) {
      const p = tag || "XOR";
      const n1 = this.nand(a, b, p + "_1");
      const n2 = this.nand(a, n1, p + "_2");
      const n3 = this.nand(b, n1, p + "_3");
      return this.nand(n2, n3, p);
    }

    xnor(a, b, tag) {
      return this.not(this.xor(a, b, (tag || "XNOR") + "_x"), tag || "XNOR");
    }

    // Balanced tree AND over an array of wires (minimizes depth)
    andTree(ws, tag) {
      if (ws.length === 1) return ws[0];
      let cur = ws.slice();
      let step = 0;
      while (cur.length > 1) {
        const next = [];
        for (let i = 0; i < cur.length; i += 2) {
          if (i + 1 < cur.length) next.push(this.and(cur[i], cur[i + 1], (tag || "ANDT") + "_" + step + "_" + i));
          else next.push(cur[i]);
        }
        cur = next;
        step++;
      }
      return cur[0];
    }

    // Balanced tree OR over an array of wires (minimizes depth)
    orTree(ws, tag) {
      if (ws.length === 1) return ws[0];
      let cur = ws.slice();
      let step = 0;
      while (cur.length > 1) {
        const next = [];
        for (let i = 0; i < cur.length; i += 2) {
          if (i + 1 < cur.length) next.push(this.or(cur[i], cur[i + 1], (tag || "ORT") + "_" + step + "_" + i));
          else next.push(cur[i]);
        }
        cur = next;
        step++;
      }
      return cur[0];
    }

    // 2-to-1 Multiplexer: sel=0 -> d0, sel=1 -> d1 (4 NANDs, depth 3)
    mux2(d0, d1, sel, tag) {
      const p = tag || "MUX";
      const nsel = this.not(sel, p + "_ns");
      const a = this.nand(d0, nsel, p + "_a");
      const b = this.nand(d1, sel, p + "_b");
      return this.nand(a, b, p);
    }

    // 2-to-1 MUX using pre-inverted nsel (saves 1 NAND & 1 depth level in buses)
    mux2Fast(d0, d1, sel, nsel, tag) {
      const p = tag || "MUXF";
      const a = this.nand(d0, nsel, p + "_a");
      const b = this.nand(d1, sel, p + "_b");
      return this.nand(a, b, p);
    }

    mux4Fast(d0, d1, d2, d3, s0, ns0, s1, ns1, tag) {
      const p = tag || "M4";
      const m0 = this.mux2Fast(d0, d1, s0, ns0, p + "_0");
      const m1 = this.mux2Fast(d2, d3, s0, ns0, p + "_1");
      return this.mux2Fast(m0, m1, s1, ns1, p + "_o");
    }

    mux16Fast(ds, s, ns, tag) {
      const p = tag || "M16";
      const q0 = this.mux4Fast(ds[0], ds[1], ds[2], ds[3], s[0], ns[0], s[1], ns[1], p + "_q0");
      const q1 = this.mux4Fast(ds[4], ds[5], ds[6], ds[7], s[0], ns[0], s[1], ns[1], p + "_q1");
      const q2 = this.mux4Fast(ds[8], ds[9], ds[10], ds[11], s[0], ns[0], s[1], ns[1], p + "_q2");
      const q3 = this.mux4Fast(ds[12], ds[13], ds[14], ds[15], s[0], ns[0], s[1], ns[1], p + "_q3");
      return this.mux4Fast(q0, q1, q2, q3, s[2], ns[2], s[3], ns[3], p + "_top");
    }

    // ── Arithmetic Primitives ───────────────────────────────────────────────

    halfAdder(a, b, tag) {
      const p = tag || "HA";
      const n1 = this.nand(a, b, p + "_1");
      const n2 = this.nand(a, n1, p + "_2");
      const n3 = this.nand(b, n1, p + "_3");
      const sum = this.nand(n2, n3, p + "_SUM");
      const carry = this.nand(n1, n1, p + "_COUT");
      return { sum, carry };
    }

    fullAdder(a, b, cin, tag) {
      const p = tag || "FA";
      const n1 = this.nand(a, b, p + "_1");
      const n2 = this.nand(a, n1, p + "_2");
      const n3 = this.nand(b, n1, p + "_3");
      const s1 = this.nand(n2, n3, p + "_s1");

      const n5 = this.nand(s1, cin, p + "_5");
      const n6 = this.nand(s1, n5, p + "_6");
      const n7 = this.nand(cin, n5, p + "_7");
      const sum = this.nand(n6, n7, p + "_SUM");
      const carry = this.nand(n5, n1, p + "_COUT");
      return { sum, carry };
    }

    // 8-Bit Ripple-Carry Adder (linear carry chain: depth grows linearly with width)
    rippleAdder8(aBus, bBus, cin, tag) {
      const p = tag || "RCA8";
      const sum = [];
      let c = cin;
      let carryIntoMSB = cin;
      for (let i = 0; i < 8; i++) {
        if (i === 7) carryIntoMSB = c;
        const fa = this.fullAdder(aBus[i], bBus[i], c, p + "_b" + i);
        sum.push(fa.sum);
        c = fa.carry;
      }
      return { sum, cout: c, carryIntoMSB };
    }

    /**
     * 4-Bit Carry-Lookahead (CLA) Block built strictly from 2-input NAND gates.
     * Computes G_i = A_i & B_i, P_i = A_i ^ B_i, and parallel lookahead carries
     * C1, C2, C3, C4 plus Group Generate (GG) and Group Propagate (GP).
     */
    // Fast 2-level NAND-NAND AOI/SOP helper: (x | (y & z)) using inverted x (nx)
    // x | (y & z) = NAND(nx, NAND(y, z)) -> ONLY 2 NAND levels!
    orAndFromNot(nx, y, z, tag) {
      const nyz = this.nand(y, z, (tag || "OA") + "_n");
      return this.nand(nx, nyz, tag || "OA");
    }

    /**
     * 4-Bit Low-Depth NAND-NAND Carry-Lookahead (CLA) Block.
     * Uses De Morgan NAND-NAND sum-of-products (eliminating double inversions)
     * and prefix-parallel carry equations for genuinely lower logic depth than Ripple-Carry.
     */
    claBlock4(a4, b4, cin, tag) {
      const prefix = tag || "CLA4";
      const nG = []; // nG[i] = NAND(a_i, b_i) = ~G_i (1 NAND level!)
      const P = [];  // P[i]  = XOR(a_i, b_i)  (3 NAND levels, reusing nG[i]!)
      for (let i = 0; i < 4; i++) {
        const ng = this.nand(a4[i], b4[i], prefix + "_nG" + i);
        const n2 = this.nand(a4[i], ng, prefix + "_x2_" + i);
        const n3 = this.nand(b4[i], ng, prefix + "_x3_" + i);
        const p = this.nand(n2, n3, prefix + "_P" + i);
        nG.push(ng);
        P.push(p);
      }

      // Compute 2-bit group (G10, P10) and (G32, P32) in parallel!
      // G10 = G1 | (P1 & G0) = NAND(nG1, NAND(P1, G0))
      const G0 = this.not(nG[0], prefix + "_G0");
      const G2 = this.not(nG[2], prefix + "_G2");
      const G10 = this.orAndFromNot(nG[1], P[1], G0, prefix + "_G10");
      const P10 = this.and(P[1], P[0], prefix + "_P10");
      const G32 = this.orAndFromNot(nG[3], P[3], G2, prefix + "_G32");
      const P32 = this.and(P[3], P[2], prefix + "_P32");

      // Group Generate GG = G32 | (P32 & G10), Group Propagate GP = P32 & P10
      const nG32 = this.not(G32, prefix + "_nG32");
      const gg = this.orAndFromNot(nG32, P32, G10, prefix + "_GG");
      const gp = this.and(P32, P10, prefix + "_GP");

      // Carries directly from cin using 2-level NAND-NAND!
      // C1 = G0 | (P0 & cin)
      const c1 = this.orAndFromNot(nG[0], P[0], cin, prefix + "_C1");
      // C2 = G10 | (P10 & cin)
      const nG10 = this.not(G10, prefix + "_nG10");
      const c2 = this.orAndFromNot(nG10, P10, cin, prefix + "_C2");
      // C3 = G2 | (P2 & C2)
      const c3 = this.orAndFromNot(nG[2], P[2], c2, prefix + "_C3");
      // C4 = GG | (GP & cin)
      const nGG = this.not(gg, prefix + "_nGG");
      const c4 = this.orAndFromNot(nGG, gp, cin, prefix + "_C4");

      const sum = [
        this.xor(P[0], cin, prefix + "_S0"),
        this.xor(P[1], c1, prefix + "_S1"),
        this.xor(P[2], c2, prefix + "_S2"),
        this.xor(P[3], c3, prefix + "_S3"),
      ];
      return { sum, cout: c4, carryIntoMSB: c3, gg, gp };
    }

    // 8-Bit Hierarchical Carry-Lookahead Adder (two 4-bit CLA blocks)
    claAdder8(aBus, bBus, cin, tag) {
      const p = tag || "CLA8";
      const lo = this.claBlock4(aBus.slice(0, 4), bBus.slice(0, 4), cin, p + "_LO");
      const hi = this.claBlock4(aBus.slice(4, 8), bBus.slice(4, 8), lo.cout, p + "_HI");
      return {
        sum: lo.sum.concat(hi.sum),
        cout: hi.cout,
        carryIntoMSB: hi.carryIntoMSB,
      };
    }

    /**
     * Pure-NAND 4x4 -> 8-Bit Carry-Save Hardware Array Multiplier
     * Multiplies A[3:0] * B[3:0] -> P[7:0] strictly using NAND-derived partial products,
     * Carry-Save Adder (CSA) reduction, and a fast 4-bit CLA final merge.
     */
    multiplier4x4(a4, b4, tag) {
      const p = tag || "MUL4";
      // 16 partial product bits pp[i][j] = A[i] & B[j]
      const pp = [];
      for (let i = 0; i < 4; i++) {
        const row = [];
        for (let j = 0; j < 4; j++) {
          row.push(this.and(a4[i], b4[j], p + "_pp" + i + j));
        }
        pp.push(row);
      }

      // Bit 0
      const out0 = pp[0][0];

      // Column 1: pp[1][0] + pp[0][1]
      const h1 = this.halfAdder(pp[1][0], pp[0][1], p + "_c1");
      const out1 = h1.sum;

      // Carry-Save Layer 1 (reduce 3 rows -> 2 rows for columns 2..4)
      const f2a = this.fullAdder(pp[2][0], pp[1][1], pp[0][2], p + "_csa2");
      const f3a = this.fullAdder(pp[3][0], pp[2][1], pp[1][2], p + "_csa3");
      const h4a = this.halfAdder(pp[3][1], pp[2][2], p + "_csa4");

      // Carry-Save Layer 2 (fold in row 3: pp[0][3], pp[1][3], pp[2][3], pp[3][3])
      const h2b = this.halfAdder(f2a.sum, h1.carry, p + "_c2");
      const out2 = h2b.sum;

      const f3b = this.fullAdder(f3a.sum, f2a.carry, pp[0][3], p + "_c3b");
      const f4b = this.fullAdder(h4a.sum, f3a.carry, pp[1][3], p + "_c4b");
      const f5b = this.fullAdder(pp[3][2], h4a.carry, pp[2][3], p + "_c5b");

      // Final 4-bit CLA merge for bits [3..6] + carry out -> bit 7
      // Operand X = [f3b.sum, f4b.sum, f5b.sum, pp[3][3]]
      // Operand Y = [h2b.carry, f3b.carry, f4b.carry, f5b.carry]
      const finalAdd = this.claBlock4(
        [f3b.sum, f4b.sum, f5b.sum, pp[3][3]],
        [h2b.carry, f3b.carry, f4b.carry, f5b.carry],
        this.const0(),
        p + "_FIN"
      );

      return [
        out0,
        out1,
        out2,
        finalAdd.sum[0],
        finalAdd.sum[1],
        finalAdd.sum[2],
        finalAdd.sum[3],
        finalAdd.cout,
      ];
    }

    build(meta) {
      let maxDepth = 0;
      for (let i = 0; i < this.gates.length; i++) {
        if (this.gates[i].depth > maxDepth) maxDepth = this.gates[i].depth;
      }
      const wires = this.wires.slice();
      const gates = this.gates.slice();
      const inputs = this.inputs.slice();
      const outputs = this.outputs.slice();

      return {
        name: this.name,
        meta: meta || {},
        wires,
        gates,
        inputs,
        outputs,
        nandCount: gates.length,
        maxDepth,
        /**
         * Evaluate the netlist strictly via primitive nandPrim(a, b).
         * Optional opts:
         *   - fault: { gateId: number, stuckAt: 0 | 1 }
         *   - prevWires: Uint8Array (to count live switching toggles)
         *   - toggleCounts: Uint32Array (incremented per gate when output toggles)
         *   - blockToggles: Record<string, number> (incremented per block)
         */
        evaluate(inputValues, opts) {
          const state = new Uint8Array(wires.length);
          for (let i = 0; i < wires.length; i++) {
            if (wires[i].kind === "const") state[i] = wires[i].value;
          }
          for (let i = 0; i < inputs.length; i++) {
            const inp = inputs[i];
            state[inp.wire] = inputValues[inp.name] ? 1 : 0;
          }

          const fault = opts && opts.fault ? opts.fault : null;
          const faultId = fault ? fault.gateId : -1;
          const faultVal = fault ? (fault.stuckAt ? 1 : 0) : 0;
          const prevWires = opts && opts.prevWires ? opts.prevWires : null;
          const toggleCounts = opts && opts.toggleCounts ? opts.toggleCounts : null;
          const blockToggles = opts && opts.blockToggles ? opts.blockToggles : null;
          let totalToggles = 0;

          for (let i = 0; i < gates.length; i++) {
            const g = gates[i];
            const val = i === faultId ? faultVal : nandPrim(state[g.a], state[g.b]);
            state[g.out] = val;
            if (prevWires && prevWires[g.out] !== val) {
              totalToggles++;
              if (toggleCounts) toggleCounts[i]++;
              if (blockToggles) blockToggles[g.block] = (blockToggles[g.block] || 0) + 1;
            }
          }

          const outObj = Object.create(null);
          for (let i = 0; i < outputs.length; i++) {
            outObj[outputs[i].name] = state[outputs[i].wire];
          }
          return {
            outputs: outObj,
            wires: state,
            nandEvaluations: gates.length,
            toggles: totalToggles,
          };
        },
      };
    }
  }

  /**
   * Gated D-Latch (5 primitive NAND gates) — TapeOut stateful LATCH primitive.
   */
  class DLatch {
    constructor(initialQ) {
      this.q = initialQ ? 1 : 0;
      this.qn = nandPrim(this.q, this.q);
    }

    step(d, clk) {
      const bitD = d ? 1 : 0;
      const bitClk = clk ? 1 : 0;
      const nd = nandPrim(bitD, bitD);
      const s = nandPrim(bitD, bitClk);
      const r = nandPrim(nd, bitClk);
      let q = this.q;
      let qn = this.qn;
      for (let i = 0; i < 3; i++) {
        q = nandPrim(s, qn);
        qn = nandPrim(r, q);
      }
      const toggled = q !== this.q ? 1 : 0;
      this.q = q;
      this.qn = qn;
      return { q: this.q, qn: this.qn, nandEvaluations: 5, toggled };
    }
  }

  /** N-Bit Register built strictly from N 5-NAND D-Latches */
  class RegisterNBit {
    constructor(width) {
      this.width = width;
      this.latches = [];
      for (let i = 0; i < width; i++) this.latches.push(new DLatch(0));
    }

    writeInt(val, clk) {
      const c = clk === undefined ? 1 : clk ? 1 : 0;
      let evals = 0;
      let toggles = 0;
      for (let i = 0; i < this.width; i++) {
        const bit = (val >> i) & 1;
        const r = this.latches[i].step(bit, c);
        evals += r.nandEvaluations;
        toggles += r.toggled;
      }
      return { value: this.readInt(), nandEvaluations: evals, toggles };
    }

    readInt() {
      let v = 0;
      for (let i = 0; i < this.width; i++) {
        if (this.latches[i].q) v |= 1 << i;
      }
      return v;
    }

    readBits() {
      return this.latches.map((l) => l.q);
    }

    reset() {
      return this.writeInt(0, 1);
    }
  }

  /**
   * Build the Dual-Architecture 8-Bit 16-Opcode Pure-NAND ALU.
   *
   * options.arch: "ripple" | "cla"
   *
   * Inputs:
   *   A0..A7, B0..B7, CIN, OP0..OP3
   * Outputs:
   *   Y0..Y7, FLAG_C, FLAG_Z, FLAG_N, FLAG_V, FLAG_P (Even Parity)
   *
   * Shared 8-Bit Adder/Subtractor Core (realistic silicon datapath):
   *   - OP 0x0 (ADD): B_eff = B,      Cin_eff = CIN
   *   - OP 0x1 (SUB): B_eff = ~B,     Cin_eff = CIN  (CIN=1 -> exact A - B)
   *   - OP 0xA (INC): B_eff = 0x00,   Cin_eff = 1
   *   - OP 0xB (DEC): B_eff = 0xFF,   Cin_eff = 0
   *   - OP 0xC (CMP): B_eff = ~B,     Cin_eff = 1    (always exact A - B)
   */
  function buildALU8Bit(options) {
    const arch = options && options.arch === "ripple" ? "ripple" : "cla";
    const circuitName = arch === "cla" ? "TapeForge_ALU8_CLA" : "TapeForge_ALU8_Ripple";
    const b = new NetlistBuilder(circuitName);

    const A = b.addInputBus("A", 8);
    const B = b.addInputBus("B", 8);
    const CIN = b.addInput("CIN");
    const OP = b.addInputBus("OP", 4);
    const GND = b.const0();
    const VDD = b.const1();

    // Pre-invert OP lines once inside CONTROL block
    b.pushBlock("CONTROL");
    const nOP = OP.map((w, i) => b.not(w, "nOP" + i));
    // Decode adder-mode control signals strictly from OP[3:0]
    // isSUB = 0001, isINC = 1010, isDEC = 1011, isCMP = 1100
    const isSUB = b.andTree([nOP[3], nOP[2], nOP[1], OP[0]], "dec_SUB");
    const isINC = b.andTree([OP[3], nOP[2], OP[1], nOP[0]], "dec_INC");
    const isDEC = b.andTree([OP[3], nOP[2], OP[1], OP[0]], "dec_DEC");
    const isCMP = b.andTree([OP[3], OP[2], nOP[1], nOP[0]], "dec_CMP");

    const useInvB = b.or(isSUB, isCMP, "ctl_invB");
    const useConstB = b.or(isINC, isDEC, "ctl_constB");
    const forceCin1 = b.or(isINC, isCMP, "ctl_cin1");
    const forceCin0 = isDEC;
    const nUseInvB = b.not(useInvB, "n_invB");
    const nUseConstB = b.not(useConstB, "n_constB");
    const nForceCin1 = b.not(forceCin1, "n_cin1");
    const nForceCin0 = b.not(forceCin0, "n_cin0");

    // Prepare Adder B_eff and Cin_eff
    const notB = B.map((w, i) => b.not(w, "nB" + i));
    const bEff = [];
    for (let i = 0; i < 8; i++) {
      const bOrInv = b.mux2Fast(B[i], notB[i], useInvB, nUseInvB, "bSelA_" + i);
      const constBit = isDEC; // DEC -> 0xFF (1), INC -> 0x00 (0)
      bEff.push(b.mux2Fast(bOrInv, constBit, useConstB, nUseConstB, "bEff_" + i));
    }
    const cinStage1 = b.mux2Fast(CIN, VDD, forceCin1, nForceCin1, "cinS1");
    const cinEff = b.mux2Fast(cinStage1, GND, forceCin0, nForceCin0, "cinEff");
    b.popBlock();

    // 1. Primary 8-Bit Adder/Subtractor Core (Ripple-Carry vs. Carry-Lookahead)
    const adderBlock = arch === "cla" ? "ADDER_CLA" : "ADDER_RIPPLE";
    b.pushBlock(adderBlock);
    const arith = arch === "cla"
      ? b.claAdder8(A, bEff, cinEff, "CLA8")
      : b.rippleAdder8(A, bEff, cinEff, "RCA8");
    const arithOvfl = b.xor(arith.carryIntoMSB, arith.cout, "V_ARITH");
    b.popBlock();

    // 2. Bitwise Logic Unit (AND, OR, XOR, NOT)
    b.pushBlock("LOGIC");
    const andBus = A.map((w, i) => b.and(w, B[i], "L_AND" + i));
    const orBus = A.map((w, i) => b.or(w, B[i], "L_OR" + i));
    const xorBus = A.map((w, i) => b.xor(w, B[i], "L_XOR" + i));
    const notBus = A.map((w, i) => b.not(w, "L_NOT" + i));
    b.popBlock();

    // 3. Shifter & Rotator Unit (SHL, SHR, ROL, ROR)
    b.pushBlock("SHIFTER");
    const shlBus = [GND, A[0], A[1], A[2], A[3], A[4], A[5], A[6]];
    const shrBus = [A[1], A[2], A[3], A[4], A[5], A[6], A[7], GND];
    const rolBus = [A[7], A[0], A[1], A[2], A[3], A[4], A[5], A[6]];
    const rorBus = [A[1], A[2], A[3], A[4], A[5], A[6], A[7], A[0]];
    const shlOvfl = b.xor(A[7], A[6], "V_SHL");
    b.popBlock();

    // 4. Pure-NAND 4x4 -> 8-Bit Hardware Array Multiplier (MUL4)
    b.pushBlock("MUL4");
    const mulBus = b.multiplier4x4(A.slice(0, 4), B.slice(0, 4), "MUL4");
    b.popBlock();

    // Zero bus
    const zeroBus = [GND, GND, GND, GND, GND, GND, GND, GND];

    // Assemble 16 opcode result channels
    const channels = [
      { bits: arith.sum, carry: arith.cout, overflow: arithOvfl }, // 0x0 ADD
      { bits: arith.sum, carry: arith.cout, overflow: arithOvfl }, // 0x1 SUB
      { bits: andBus, carry: GND, overflow: GND },                 // 0x2 AND
      { bits: orBus, carry: GND, overflow: GND },                  // 0x3 OR
      { bits: xorBus, carry: GND, overflow: GND },                 // 0x4 XOR
      { bits: notBus, carry: GND, overflow: GND },                 // 0x5 NOT
      { bits: shlBus, carry: A[7], overflow: shlOvfl },            // 0x6 SHL
      { bits: shrBus, carry: A[0], overflow: GND },                // 0x7 SHR
      { bits: rolBus, carry: A[7], overflow: GND },                // 0x8 ROL
      { bits: rorBus, carry: A[0], overflow: GND },                // 0x9 ROR
      { bits: arith.sum, carry: arith.cout, overflow: arithOvfl }, // 0xA INC
      { bits: arith.sum, carry: arith.cout, overflow: arithOvfl }, // 0xB DEC
      { bits: arith.sum, carry: arith.cout, overflow: arithOvfl }, // 0xC CMP
      { bits: mulBus, carry: GND, overflow: GND },                 // 0xD MUL4
      { bits: A, carry: GND, overflow: GND },                      // 0xE PASS_A
      { bits: zeroBus, carry: GND, overflow: GND },                // 0xF ZERO
    ];

    // 5. Output 16-to-1 NAND Multiplexer
    b.pushBlock("MUX");
    const Y = [];
    for (let bit = 0; bit < 8; bit++) {
      const cands = channels.map((ch) => ch.bits[bit]);
      Y.push(b.mux16Fast(cands, OP, nOP, "Y" + bit));
    }
    const flagC = b.mux16Fast(channels.map((ch) => ch.carry), OP, nOP, "FLAG_C");
    const flagV = b.mux16Fast(channels.map((ch) => ch.overflow), OP, nOP, "FLAG_V");
    b.popBlock();

    // 6. Status Flag Unit (Zero, Negative, Even Parity — all strictly pure NAND)
    b.pushBlock("FLAGS");
    const anyBit = b.orTree(Y, "Z_OR");
    const flagZ = b.not(anyBit, "FLAG_Z");
    const flagN = Y[7];
    // Balanced 3-level XOR tree for Even Parity (P = 1 when count of 1-bits is even)
    const px01 = b.xor(Y[0], Y[1], "P_01");
    const px23 = b.xor(Y[2], Y[3], "P_23");
    const px45 = b.xor(Y[4], Y[5], "P_45");
    const px67 = b.xor(Y[6], Y[7], "P_67");
    const px03 = b.xor(px01, px23, "P_03");
    const px47 = b.xor(px45, px67, "P_47");
    const oddParity = b.xor(px03, px47, "P_ODD");
    const flagP = b.not(oddParity, "FLAG_P");
    b.popBlock();

    b.markOutputBus("Y", Y);
    b.markOutput("FLAG_C", flagC);
    b.markOutput("FLAG_Z", flagZ);
    b.markOutput("FLAG_N", flagN);
    b.markOutput("FLAG_V", flagV);
    b.markOutput("FLAG_P", flagP);

    return b.build({ arch, width: 8, opcodes: 16 });
  }

  // Helper conversions (UI/test utilities only — never used inside gate evaluation)
  function intToBits(n, width) {
    const out = [];
    for (let i = 0; i < width; i++) out.push((n >> i) & 1);
    return out;
  }

  function bitsToInt(bits) {
    let v = 0;
    for (let i = 0; i < bits.length; i++) if (bits[i]) v |= 1 << i;
    return v;
  }

  function intToSigned8(n) {
    const u = n & 0xff;
    return u >= 128 ? u - 256 : u;
  }

  function makeAluInput(a, bVal, cin, op) {
    const inp = Object.create(null);
    for (let i = 0; i < 8; i++) {
      inp["A" + i] = (a >> i) & 1;
      inp["B" + i] = (bVal >> i) & 1;
    }
    inp.CIN = cin ? 1 : 0;
    for (let i = 0; i < 4; i++) inp["OP" + i] = (op >> i) & 1;
    return inp;
  }

  function readAluOutput(res) {
    let y = 0;
    for (let i = 0; i < 8; i++) if (res.outputs["Y" + i]) y |= 1 << i;
    return {
      y,
      c: res.outputs.FLAG_C,
      z: res.outputs.FLAG_Z,
      n: res.outputs.FLAG_N,
      v: res.outputs.FLAG_V,
      p: res.outputs.FLAG_P,
    };
  }

  return {
    nandPrim,
    NetlistBuilder,
    DLatch,
    RegisterNBit,
    buildALU8Bit,
    intToBits,
    bitsToInt,
    intToSigned8,
    makeAluInput,
    readAluOutput,
  };
});
