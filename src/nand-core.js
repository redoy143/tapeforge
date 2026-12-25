/**
 * TapeForge — Pure NAND-Gate & D-Latch Netlist Engine
 * Zero external dependencies. Works in Node.js (CommonJS) and browsers (window.TapeForgeCore).
 *
 * Every logic gate, adder, mux, flag, and 4-bit ALU operation in this engine is
 * constructed strictly from 2-input primitive NAND gates (and 4-NAND gated D-Latches
 * for sequential memory), mirroring the TapeOut protocol's NAND + LATCH foundation.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TapeForgeCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // The sole boolean primitive in the entire engine: 2-input NAND.
  function nandPrim(a, b) {
    return a === 1 && b === 1 ? 0 : 1;
  }

  /**
   * NetlistBuilder constructs a directed acyclic graph (DAG) of 2-input NAND gates.
   * Each wire is an integer index; constants 0 and 1 are synthesized from a reference wire
   * or held on dedicated rail wires (const0, const1) so every gate stays pure 2-input NAND.
   */
  class NetlistBuilder {
    constructor(name) {
      this.name = name || "circuit";
      this.wires = []; // { id, name, depth, kind: "input"|"const"|"gate" }
      this.gates = []; // { id, a, b, out, label, depth }
      this.inputs = [];
      this.outputs = [];
      this._const0 = null;
      this._const1 = null;
    }

    addInput(name) {
      const id = this.wires.length;
      this.wires.push({ id, name, depth: 0, kind: "input" });
      this.inputs.push({ name, wire: id });
      return id;
    }

    addInputBus(prefix, width) {
      const bus = [];
      for (let i = 0; i < width; i++) {
        bus.push(this.addInput(prefix + i));
      }
      return bus;
    }

    const0() {
      if (this._const0 === null) {
        const id = this.wires.length;
        this.wires.push({ id, name: "GND", depth: 0, kind: "const", value: 0 });
        this._const0 = id;
      }
      return this._const0;
    }

    const1() {
      if (this._const1 === null) {
        const id = this.wires.length;
        this.wires.push({ id, name: "VDD", depth: 0, kind: "const", value: 1 });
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
      this.wires.push({ id: out, name: label ? label + "_" + gid : "w" + out, depth, kind: "gate" });
      this.gates.push({ id: gid, a, b, out, label: label || "NAND", depth });
      return out;
    }

    markOutput(name, wire) {
      this.outputs.push({ name, wire });
      return wire;
    }

    markOutputBus(prefix, wires) {
      for (let i = 0; i < wires.length; i++) {
        this.markOutput(prefix + i, wires[i]);
      }
    }

    // ── Fundamental Gates (strictly from NAND) ──────────────────────────────

    // NOT(a) = NAND(a, a) — 1 NAND
    not(a, tag) {
      return this.nand(a, a, tag || "NOT");
    }

    // AND(a, b) = NOT(NAND(a, b)) — 2 NANDs
    and(a, b, tag) {
      const n = this.nand(a, b, (tag || "AND") + "_n");
      return this.nand(n, n, tag || "AND");
    }

    // OR(a, b) = NAND(NOT(a), NOT(b)) — 3 NANDs
    or(a, b, tag) {
      const na = this.not(a, (tag || "OR") + "_na");
      const nb = this.not(b, (tag || "OR") + "_nb");
      return this.nand(na, nb, tag || "OR");
    }

    // NOR(a, b) = NOT(OR(a, b)) — 4 NANDs
    nor(a, b, tag) {
      return this.not(this.or(a, b, (tag || "NOR") + "_o"), tag || "NOR");
    }

    // XOR(a, b) — optimal 4-NAND topology
    xor(a, b, tag) {
      const p = tag || "XOR";
      const n1 = this.nand(a, b, p + "_1");
      const n2 = this.nand(a, n1, p + "_2");
      const n3 = this.nand(b, n1, p + "_3");
      return this.nand(n2, n3, p);
    }

    // XNOR(a, b) = NOT(XOR(a, b)) — 5 NANDs
    xnor(a, b, tag) {
      return this.not(this.xor(a, b, (tag || "XNOR") + "_x"), tag || "XNOR");
    }

    // 2-to-1 Multiplexer: sel=0 -> d0, sel=1 -> d1 — 4 NANDs
    mux2(d0, d1, sel, tag) {
      const p = tag || "MUX";
      const nsel = this.not(sel, p + "_ns");
      const a = this.nand(d0, nsel, p + "_a");
      const b = this.nand(d1, sel, p + "_b");
      return this.nand(a, b, p);
    }

    // 4-to-1 Multiplexer using three 2-to-1 MUXes
    mux4(d0, d1, d2, d3, s0, s1, tag) {
      const p = tag || "MUX4";
      const m0 = this.mux2(d0, d1, s0, p + "_0");
      const m1 = this.mux2(d2, d3, s0, p + "_1");
      return this.mux2(m0, m1, s1, p + "_out");
    }

    // 8-to-1 Multiplexer using two 4-to-1 MUXes + one 2-to-1 MUX
    mux8(ds, s0, s1, s2, tag) {
      const p = tag || "MUX8";
      const lo = this.mux4(ds[0], ds[1], ds[2], ds[3], s0, s1, p + "_lo");
      const hi = this.mux4(ds[4], ds[5], ds[6], ds[7], s0, s1, p + "_hi");
      return this.mux2(lo, hi, s2, p + "_out");
    }

    // ── Arithmetic Building Blocks (strictly from NAND) ─────────────────────

    // Half Adder — 5 NANDs (shares NAND(a, b) between XOR and Carry)
    halfAdder(a, b, tag) {
      const p = tag || "HA";
      const n1 = this.nand(a, b, p + "_1");
      const n2 = this.nand(a, n1, p + "_2");
      const n3 = this.nand(b, n1, p + "_3");
      const sum = this.nand(n2, n3, p + "_SUM");
      const carry = this.nand(n1, n1, p + "_COUT");
      return { sum, carry };
    }

    // Full Adder — 9 NANDs (two shared-NAND stages + final carry NAND)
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

    // 4-Bit Ripple-Carry Adder (returns sum[0..3], cout, carryIntoMSB for signed overflow)
    adder4(aBus, bBus, cin, tag) {
      const p = tag || "ADD4";
      const sum = [];
      let c = cin;
      let carryIntoMSB = cin;
      for (let i = 0; i < 4; i++) {
        if (i === 3) carryIntoMSB = c;
        const fa = this.fullAdder(aBus[i], bBus[i], c, p + "_b" + i);
        sum.push(fa.sum);
        c = fa.carry;
      }
      return { sum, cout: c, carryIntoMSB };
    }

    // Compile the builder into an executable immutable circuit object
    build() {
      let maxDepth = 0;
      for (let i = 0; i < this.gates.length; i++) {
        if (this.gates[i].depth > maxDepth) maxDepth = this.gates[i].depth;
      }
      const wires = this.wires.slice();
      const gates = this.gates.slice();
      const inputs = this.inputs.slice();
      const outputs = this.outputs.slice();
      const inputMap = Object.create(null);
      for (let i = 0; i < inputs.length; i++) inputMap[inputs[i].name] = inputs[i].wire;

      return {
        name: this.name,
        wires,
        gates,
        inputs,
        outputs,
        nandCount: gates.length,
        maxDepth,
        evaluate(inputValues) {
          const state = new Uint8Array(wires.length);
          for (let i = 0; i < wires.length; i++) {
            if (wires[i].kind === "const") state[i] = wires[i].value;
          }
          for (let i = 0; i < inputs.length; i++) {
            const inp = inputs[i];
            const v = inputValues[inp.name];
            state[inp.wire] = v ? 1 : 0;
          }
          // Evaluate strictly gate-by-gate using only nandPrim
          for (let i = 0; i < gates.length; i++) {
            const g = gates[i];
            state[g.out] = nandPrim(state[g.a], state[g.b]);
          }
          const outObj = Object.create(null);
          for (let i = 0; i < outputs.length; i++) {
            outObj[outputs[i].name] = state[outputs[i].wire];
          }
          return {
            outputs: outObj,
            wires: state,
            nandEvaluations: gates.length,
          };
        },
      };
    }
  }

  /**
   * Gated D-Latch (4 primitive NAND gates + 1 inverter = 5 NANDs)
   * Models TapeOut's stateful LATCH primitive with feedback relaxation.
   */
  class DLatch {
    constructor(initialQ) {
      this.q = initialQ ? 1 : 0;
      this.qn = nandPrim(this.q, this.q);
    }

    /**
     * Evaluate one latch step with data d (0|1) and enable/clock clk (0|1).
     * Uses strictly primitive nandPrim gates in cross-coupled SR configuration.
     */
    step(d, clk) {
      const bitD = d ? 1 : 0;
      const bitClk = clk ? 1 : 0;
      const nd = nandPrim(bitD, bitD);
      const s = nandPrim(bitD, bitClk);
      const r = nandPrim(nd, bitClk);
      // Settle cross-coupled NAND SR latch (converges in <= 2 passes)
      let q = this.q;
      let qn = this.qn;
      for (let i = 0; i < 3; i++) {
        q = nandPrim(s, qn);
        qn = nandPrim(r, q);
      }
      this.q = q;
      this.qn = qn;
      return { q: this.q, qn: this.qn, nandEvaluations: 5 };
    }
  }

  /** 4-Bit Accumulator Register built from four 5-NAND D-Latches (20 NANDs total) */
  class Register4Bit {
    constructor() {
      this.latches = [new DLatch(0), new DLatch(0), new DLatch(0), new DLatch(0)];
    }

    pulse(bits4, clk) {
      const out = [];
      let evals = 0;
      for (let i = 0; i < 4; i++) {
        const res = this.latches[i].step(bits4[i], clk);
        out.push(res.q);
        evals += res.nandEvaluations;
      }
      return { bits: out, nandEvaluations: evals };
    }

    read() {
      return this.latches.map((l) => l.q);
    }

    reset() {
      return this.pulse([0, 0, 0, 0], 1);
    }
  }

  // ── Pre-built Standard Gate & Block Library ───────────────────────────────

  function buildGateCircuit(kind) {
    const b = new NetlistBuilder(kind);
    switch (kind) {
      case "NOT": {
        const a = b.addInput("A");
        b.markOutput("Y", b.not(a, "NOT"));
        break;
      }
      case "AND": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        b.markOutput("Y", b.and(a, x, "AND"));
        break;
      }
      case "OR": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        b.markOutput("Y", b.or(a, x, "OR"));
        break;
      }
      case "NOR": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        b.markOutput("Y", b.nor(a, x, "NOR"));
        break;
      }
      case "XOR": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        b.markOutput("Y", b.xor(a, x, "XOR"));
        break;
      }
      case "XNOR": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        b.markOutput("Y", b.xnor(a, x, "XNOR"));
        break;
      }
      case "MUX2": {
        const d0 = b.addInput("D0");
        const d1 = b.addInput("D1");
        const sel = b.addInput("SEL");
        b.markOutput("Y", b.mux2(d0, d1, sel, "MUX2"));
        break;
      }
      case "HALF_ADDER": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        const ha = b.halfAdder(a, x, "HA");
        b.markOutput("SUM", ha.sum);
        b.markOutput("COUT", ha.carry);
        break;
      }
      case "FULL_ADDER": {
        const a = b.addInput("A");
        const x = b.addInput("B");
        const cin = b.addInput("CIN");
        const fa = b.fullAdder(a, x, cin, "FA");
        b.markOutput("SUM", fa.sum);
        b.markOutput("COUT", fa.carry);
        break;
      }
      default:
        throw new Error("Unknown gate circuit: " + kind);
    }
    return b.build();
  }

  /**
   * Build the complete 4-Bit 8-Opcode ALU strictly from primitive NAND gates.
   *
   * Inputs:
   *   A0..A3, B0..B3, CIN, OP0..OP2
   * Outputs:
   *   Y0..Y3, FLAG_C (Carry), FLAG_Z (Zero), FLAG_N (Negative/MSB), FLAG_V (Signed Overflow)
   *
   * Opcodes (OP2 OP1 OP0):
   *   000 (0): ADD   — A + B + CIN
   *   001 (1): SUB   — A - B - (1 - CIN)  [with CIN=1: standard two's complement A - B]
   *   010 (2): AND   — A & B
   *   011 (3): OR    — A | B
   *   100 (4): XOR   — A ^ B
   *   101 (5): NOT   — ~A
   *   110 (6): SHL   — A << 1 (with CIN shifted into bit 0, A3 shifted into Carry)
   *   111 (7): INC   — A + 1
   */
  function buildALU4Bit(customOpcodes) {
    const b = new NetlistBuilder("TapeForge_ALU_4Bit");
    const A = b.addInputBus("A", 4);
    const B = b.addInputBus("B", 4);
    const CIN = b.addInput("CIN");
    const OP = b.addInputBus("OP", 3);
    const GND = b.const0();
    const VDD = b.const1();

    // 0: ADD (A + B + CIN)
    const addRes = b.adder4(A, B, CIN, "OP_ADD");

    // 1: SUB (A + ~B + CIN; when CIN=1 this is exact two's-complement A - B)
    const notB = B.map((w, i) => b.not(w, "SUB_nB" + i));
    const subRes = b.adder4(A, notB, CIN, "OP_SUB");

    // 2: AND
    const andBus = A.map((w, i) => b.and(w, B[i], "OP_AND" + i));

    // 3: OR
    const orBus = A.map((w, i) => b.or(w, B[i], "OP_OR" + i));

    // 4: XOR
    const xorBus = A.map((w, i) => b.xor(w, B[i], "OP_XOR" + i));

    // 5: NOT A
    const notBus = A.map((w, i) => b.not(w, "OP_NOT" + i));

    // 6: SHL (shift left 1 bit: bit 0 receives CIN, Carry receives A3)
    const shlBus = [CIN, A[0], A[1], A[2]];
    const shlCarry = A[3];

    // 7: INC (A + 1)
    const incRes = b.adder4(A, [GND, GND, GND, GND], VDD, "OP_INC");

    // Allow forkers to override/inject custom opcode builders if passed
    const opResults = [
      { bits: addRes.sum, carry: addRes.cout, overflow: b.xor(addRes.carryIntoMSB, addRes.cout, "V_ADD") },
      { bits: subRes.sum, carry: subRes.cout, overflow: b.xor(subRes.carryIntoMSB, subRes.cout, "V_SUB") },
      { bits: andBus, carry: GND, overflow: GND },
      { bits: orBus, carry: GND, overflow: GND },
      { bits: xorBus, carry: GND, overflow: GND },
      { bits: notBus, carry: GND, overflow: GND },
      { bits: shlBus, carry: shlCarry, overflow: b.xor(A[3], A[2], "V_SHL") },
      { bits: incRes.sum, carry: incRes.cout, overflow: b.xor(incRes.carryIntoMSB, incRes.cout, "V_INC") },
    ];

    if (Array.isArray(customOpcodes)) {
      for (let i = 0; i < customOpcodes.length; i++) {
        const entry = customOpcodes[i];
        if (entry && typeof entry.build === "function" && entry.code >= 0 && entry.code < 8) {
          opResults[entry.code] = entry.build(b, { A, B, CIN, GND, VDD });
        }
      }
    }

    // 8-to-1 MUX for each of the 4 output bits
    const Y = [];
    for (let bit = 0; bit < 4; bit++) {
      const candidates = opResults.map((r) => r.bits[bit]);
      Y.push(b.mux8(candidates, OP[0], OP[1], OP[2], "ALU_Y" + bit));
    }

    // 8-to-1 MUX for Carry and Overflow flags
    const flagC = b.mux8(opResults.map((r) => r.carry), OP[0], OP[1], OP[2], "FLAG_C");
    const flagV = b.mux8(opResults.map((r) => r.overflow), OP[0], OP[1], OP[2], "FLAG_V");

    // Zero flag: NOR4(Y0, Y1, Y2, Y3) = NOT(OR(OR(Y0,Y1), OR(Y2,Y3)))
    const or01 = b.or(Y[0], Y[1], "Z_01");
    const or23 = b.or(Y[2], Y[3], "Z_23");
    const flagZ = b.nor(or01, or23, "FLAG_Z");

    // Negative flag: MSB (Y3)
    const flagN = Y[3];

    b.markOutputBus("Y", Y);
    b.markOutput("FLAG_C", flagC);
    b.markOutput("FLAG_Z", flagZ);
    b.markOutput("FLAG_N", flagN);
    b.markOutput("FLAG_V", flagV);

    return b.build();
  }

  // Helper conversions (UI/test utilities — never used inside gate evaluation)
  function intToBits4(n) {
    return [n & 1, (n >> 1) & 1, (n >> 2) & 1, (n >> 3) & 1];
  }

  function bits4ToInt(bits) {
    return (bits[0] ? 1 : 0) + (bits[1] ? 2 : 0) + (bits[2] ? 4 : 0) + (bits[3] ? 8 : 0);
  }

  function intToSigned4(n) {
    const u = n & 15;
    return u >= 8 ? u - 16 : u;
  }

  return {
    nandPrim,
    NetlistBuilder,
    DLatch,
    Register4Bit,
    buildGateCircuit,
    buildALU4Bit,
    intToBits4,
    bits4ToInt,
    intToSigned4,
  };
});
