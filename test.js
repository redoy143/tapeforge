#!/usr/bin/env node
/**
 * TapeForge — Exhaustive Zero-Dependency Verification Suite
 * Run: node test.js
 */
"use strict";

const assert = require("assert");
const Core = require("./src/nand-core.js");
const { OPCODES } = require("./src/opcodes.js");
const Netlist = require("./src/netlist.js");

let passed = 0;
let totalNandEvals = 0;

function check(name, fn) {
  fn();
  passed++;
}

console.log("TapeForge Exhaustive Pure-NAND Verification Suite");
console.log("==================================================");

// 1. Primitive & Composite Gates (100% of input combinations)
const gateSpecs = {
  NOT: (i) => ({ Y: i.A ^ 1 }),
  AND: (i) => ({ Y: i.A & i.B }),
  OR: (i) => ({ Y: i.A | i.B }),
  NOR: (i) => ({ Y: (i.A | i.B) ^ 1 }),
  XOR: (i) => ({ Y: i.A ^ i.B }),
  XNOR: (i) => ({ Y: (i.A ^ i.B) ^ 1 }),
  MUX2: (i) => ({ Y: i.SEL ? i.D1 : i.D0 }),
  HALF_ADDER: (i) => ({ SUM: i.A ^ i.B, COUT: i.A & i.B }),
  FULL_ADDER: (i) => ({
    SUM: i.A ^ i.B ^ i.CIN,
    COUT: (i.A & i.B) | (i.CIN & (i.A ^ i.B)),
  }),
};

const expectedNandCounts = {
  NOT: 1,
  AND: 2,
  OR: 3,
  NOR: 4,
  XOR: 4,
  XNOR: 5,
  MUX2: 4,
  HALF_ADDER: 5,
  FULL_ADDER: 9,
};

for (const [gateName, oracle] of Object.entries(gateSpecs)) {
  const circuit = Core.buildGateCircuit(gateName);
  check(gateName + " optimal NAND count (" + expectedNandCounts[gateName] + ")", () => {
    assert.strictEqual(circuit.nandCount, expectedNandCounts[gateName]);
  });
  const rows = Netlist.generateTruthTable(circuit);
  for (const row of rows) {
    const res = circuit.evaluate(row.inputs);
    totalNandEvals += res.nandEvaluations;
    const expected = oracle(row.inputs);
    check(gateName + " " + JSON.stringify(row.inputs), () => {
      for (const [k, v] of Object.entries(expected)) {
        assert.strictEqual(res.outputs[k], v, gateName + " mismatch on " + k);
      }
    });
  }
}

// 2. D-Latch & 4-Bit Accumulator Register (Stateful TapeOut LATCH primitive)
check("D-Latch holds state when CLK=0 and captures D when CLK=1", () => {
  const latch = new Core.DLatch(0);
  assert.strictEqual(latch.step(1, 0).q, 0); // CLK=0 -> holds 0
  assert.strictEqual(latch.step(1, 1).q, 1); // CLK=1 -> captures 1
  assert.strictEqual(latch.step(0, 0).q, 1); // CLK=0 -> holds 1
  assert.strictEqual(latch.step(0, 1).q, 0); // CLK=1 -> captures 0
  totalNandEvals += 20;
});

check("4-Bit Accumulator Register stores & resets all 16 4-bit patterns", () => {
  const reg = new Core.Register4Bit();
  for (let v = 0; v < 16; v++) {
    const bits = Core.intToBits4(v);
    const p1 = reg.pulse(bits, 1);
    totalNandEvals += p1.nandEvaluations;
    assert.strictEqual(Core.bits4ToInt(reg.read()), v);
    // Changing data while CLK=0 must not alter stored register
    const p2 = reg.pulse(Core.intToBits4(v ^ 15), 0);
    totalNandEvals += p2.nandEvaluations;
    assert.strictEqual(Core.bits4ToInt(reg.read()), v);
  }
  reg.reset();
  assert.strictEqual(Core.bits4ToInt(reg.read()), 0);
});

// 3. Exhaustive 4-Bit 8-Opcode ALU Verification
// Tests ALL 16 x 16 = 256 (A, B) pairs for all 8 opcodes, and BOTH Cin=0 & Cin=1 for ADD, SUB, SHL
const alu = Core.buildALU4Bit();
console.log("Compiled 4-Bit ALU: " + alu.nandCount + " primitive NAND gates, critical depth = " + alu.maxDepth);

let aluVectors = 0;
for (let op = 0; op < OPCODES.length; op++) {
  const cins = op === 0 || op === 1 || op === 6 ? [0, 1] : [0];
  const opBits = [op & 1, (op >> 1) & 1, (op >> 2) & 1];

  for (const cin of cins) {
    for (let a = 0; a < 16; a++) {
      const aBits = Core.intToBits4(a);
      for (let b = 0; b < 16; b++) {
        const bBits = Core.intToBits4(b);
        const inp = {
          A0: aBits[0], A1: aBits[1], A2: aBits[2], A3: aBits[3],
          B0: bBits[0], B1: bBits[1], B2: bBits[2], B3: bBits[3],
          CIN: cin,
          OP0: opBits[0], OP1: opBits[1], OP2: opBits[2],
        };
        const res = alu.evaluate(inp);
        totalNandEvals += res.nandEvaluations;
        const y = Core.bits4ToInt([res.outputs.Y0, res.outputs.Y1, res.outputs.Y2, res.outputs.Y3]);

        let expY = 0;
        let expC = 0;
        let expV = 0;

        switch (op) {
          case 0: { // ADD
            const sum = a + b + cin;
            expY = sum & 15;
            expC = sum > 15 ? 1 : 0;
            const sa = Core.intToSigned4(a);
            const sb = Core.intToSigned4(b);
            const sy = Core.intToSigned4(expY);
            expV = ((sa >= 0 && sb >= 0 && sy < 0) || (sa < 0 && sb < 0 && sy >= 0)) ? 1 : 0;
            // Exact carry-into-MSB XOR carry-out check for arbitrary Cin
            const c3 = ((a & 7) + (b & 7) + cin) >> 3;
            expV = c3 ^ expC;
            break;
          }
          case 1: { // SUB: A + (~B & 15) + Cin
            const nb = (~b) & 15;
            const sum = a + nb + cin;
            expY = sum & 15;
            expC = sum > 15 ? 1 : 0;
            const c3 = ((a & 7) + (nb & 7) + cin) >> 3;
            expV = c3 ^ expC;
            break;
          }
          case 2: expY = a & b; break;
          case 3: expY = a | b; break;
          case 4: expY = a ^ b; break;
          case 5: expY = (~a) & 15; break;
          case 6: { // SHL
            expY = ((a << 1) | cin) & 15;
            expC = (a >> 3) & 1;
            expV = ((a >> 3) & 1) ^ ((a >> 2) & 1);
            break;
          }
          case 7: { // INC
            const sum = a + 1;
            expY = sum & 15;
            expC = sum > 15 ? 1 : 0;
            const c3 = ((a & 7) + 1) >> 3;
            expV = c3 ^ expC;
            break;
          }
        }

        const expZ = expY === 0 ? 1 : 0;
        const expN = (expY >> 3) & 1;

        assert.strictEqual(y, expY, "ALU Y mismatch op=" + op + " a=" + a + " b=" + b + " cin=" + cin);
        assert.strictEqual(res.outputs.FLAG_C, expC, "ALU C mismatch op=" + op + " a=" + a + " b=" + b + " cin=" + cin);
        assert.strictEqual(res.outputs.FLAG_Z, expZ, "ALU Z mismatch op=" + op + " a=" + a + " b=" + b + " cin=" + cin);
        assert.strictEqual(res.outputs.FLAG_N, expN, "ALU N mismatch op=" + op + " a=" + a + " b=" + b + " cin=" + cin);
        assert.strictEqual(res.outputs.FLAG_V, expV, "ALU V mismatch op=" + op + " a=" + a + " b=" + b + " cin=" + cin);
        aluVectors++;
      }
    }
  }
}
passed += aluVectors;

// 4. Netlist Compiler, DAG Acyclicity & Structural Verilog Verification
check("ALU netlist is a valid acyclic DAG of pure 2-input NANDs", () => {
  const seen = new Set();
  for (const w of alu.wires) {
    if (w.kind === "input" || w.kind === "const") seen.add(w.id);
  }
  for (const g of alu.gates) {
    assert.ok(seen.has(g.a), "Gate " + g.id + " input A not topologically ready");
    assert.ok(seen.has(g.b), "Gate " + g.id + " input B not topologically ready");
    seen.add(g.out);
  }
  assert.strictEqual(seen.size, alu.wires.length);
});

check("TapeOut JSON export & deterministic checksum", () => {
  const j1 = Netlist.toTapeOutJSON(alu);
  const j2 = Netlist.toTapeOutJSON(alu);
  assert.strictEqual(j1.checksum, j2.checksum);
  assert.strictEqual(j1.stats.nandCount, alu.nandCount);
  assert.strictEqual(j1.gates.length, alu.nandCount);
});

check("Structural Verilog export contains exact NAND gate count and valid module syntax", () => {
  const v = Netlist.toStructuralVerilog(alu);
  assert.ok(v.includes("module TapeForge_ALU_4Bit"));
  assert.ok(v.includes("endmodule"));
  const nandLines = v.split("\n").filter((l) => l.trim().startsWith("nand g"));
  assert.strictEqual(nandLines.length, alu.nandCount);
});

console.log("--------------------------------------------------");
console.log("PASSED: " + passed + " exhaustive checks (" + aluVectors + " ALU vectors + gates + latches + netlist)");
console.log("TOTAL PRIMITIVE NAND EVALUATIONS: " + totalNandEvals.toLocaleString());
console.log("STATUS: 100% PASS (0 failures)");
