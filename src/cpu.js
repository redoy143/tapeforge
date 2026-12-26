/**
 * TapeForge v2.0 — TF-8 Pure-NAND 8-Bit Microprocessor + TF-ASM Assembler
 * Zero external dependencies.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./nand-core.js"), require("./opcodes.js"));
  } else {
    root.TapeForgeCPU = factory(root.TapeForgeCore, root.TapeForgeOpcodes);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core, Opcodes) {
  "use strict";

  const CTRL = {
    LOAD: 0x0, STORE: 0x1, LDI: 0x2, MOV: 0x3,
    JMP: 0x4, JZ: 0x5, JNZ: 0x6, JC: 0x7, JN: 0x8,
    ALU: 0x9, ALU_I: 0xa, HLT: 0xf,
  };
  const CTRL_NAMES = {};
  Object.keys(CTRL).forEach((k) => { CTRL_NAMES[CTRL[k]] = k; });

  function encode(ctrl, rd, rs, imm) {
    return ((ctrl & 0xf) << 12) | ((rd & 3) << 10) | ((rs & 3) << 8) | (imm & 0xff);
  }
  function decode(word) {
    return { ctrl: (word >> 12) & 0xf, rd: (word >> 10) & 3, rs: (word >> 8) & 3, imm: word & 0xff };
  }

  function assemble(source) {
    const lines = String(source).replace(/\r\n?/g, "\n").split("\n");
    const labels = Object.create(null);
    const errors = [];
    const raw = [];
    let pc = 0;
    for (let li = 0; li < lines.length; li++) {
      let line = lines[li];
      const cmt = line.indexOf(";");
      if (cmt >= 0) line = line.slice(0, cmt);
      line = line.trim();
      if (!line) continue;
      const lm = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(line);
      if (lm) {
        labels[lm[1].toUpperCase()] = pc;
        line = lm[2].trim();
        if (!line) continue;
      }
      raw.push({ line: line, li: li, pc: pc });
      pc++;
    }

    function parseReg(tok) {
      const m = /^R([0-3])$/i.exec(tok);
      if (!m) throw new Error("Expected R0-R3, got " + tok);
      return parseInt(m[1], 10);
    }
    function parseImm(tok) {
      const up = String(tok).toUpperCase();
      if (Object.prototype.hasOwnProperty.call(labels, up)) return labels[up];
      if (/^0X[0-9A-F]+$/i.test(tok)) return parseInt(tok, 16) & 0xff;
      if (/^0B[01]+$/i.test(tok)) return parseInt(tok.slice(2), 2) & 0xff;
      if (/^-?\d+$/.test(tok)) return parseInt(tok, 10) & 0xff;
      throw new Error("Unknown immediate/label: " + tok);
    }
    function parseMem(tok) {
      const m = /^\[(.+)\]$/.exec(tok);
      if (!m) throw new Error("Expected [addr], got " + tok);
      return parseImm(m[1].trim());
    }

    const words = [];
    const listing = [];
    for (let i = 0; i < raw.length; i++) {
      const item = raw[i];
      try {
        const parts = item.line.replace(/,/g, " ").trim().split(/\s+/);
        const mnem = parts[0].toUpperCase();
        let word = 0;
        let note = mnem;

        if (mnem === "HLT") {
          word = encode(CTRL.HLT, 0, 0, 0);
        } else if (mnem === "NOP") {
          word = encode(CTRL.MOV, 0, 0, 0);
        } else if (mnem === "LOAD") {
          word = encode(CTRL.LOAD, parseReg(parts[1]), 0, parseMem(parts[2]));
          note = "LOAD R" + ((word >> 10) & 3) + ", [" + (word & 0xff) + "]";
        } else if (mnem === "STORE") {
          word = encode(CTRL.STORE, 0, parseReg(parts[2]), parseMem(parts[1]));
          note = "STORE [" + (word & 0xff) + "], R" + ((word >> 8) & 3);
        } else if (mnem === "LDI" || mnem === "LI") {
          word = encode(CTRL.LDI, parseReg(parts[1]), 0, parseImm(parts[2]));
          note = "LDI R" + ((word >> 10) & 3) + ", " + (word & 0xff);
        } else if (mnem === "MOV") {
          word = encode(CTRL.MOV, parseReg(parts[1]), parseReg(parts[2]), 0);
          note = "MOV R" + ((word >> 10) & 3) + ", R" + ((word >> 8) & 3);
        } else if (mnem === "JMP" || mnem === "JZ" || mnem === "JNZ" || mnem === "JC" || mnem === "JN") {
          word = encode(CTRL[mnem], 0, 0, parseImm(parts[1]));
          note = mnem + " " + (word & 0xff);
        } else if (Opcodes.BY_MNEMONIC[mnem]) {
          const op = Opcodes.BY_MNEMONIC[mnem];
          const rd = parseReg(parts[1]);
          if (!parts[2] || !/^R[0-3]$/i.test(parts[2])) {
            throw new Error(mnem + " requires register form: " + mnem + " Rd, Rs");
          }
          const rs = parseReg(parts[2]);
          word = encode(CTRL.ALU, rd, rs, op.code);
          note = mnem + " R" + rd + ", R" + rs;
        } else if (mnem.endsWith("I") && Opcodes.BY_MNEMONIC[mnem.slice(0, -1)]) {
          const op = Opcodes.BY_MNEMONIC[mnem.slice(0, -1)];
          const rd = parseReg(parts[1]);
          const imm = parseImm(parts[2]);
          // ALU_I packing: [15:12]=0xA, [11:10]=rd, [9:6]=alu_op, [5:0]=imm6
          if ((imm & 0xff) > 63) throw new Error(mnem + " immediate must be 0..63 (use LDI + " + mnem.slice(0, -1) + " for larger)");
          word = ((CTRL.ALU_I & 0xf) << 12) | ((rd & 3) << 10) | ((op.code & 0xf) << 6) | (imm & 0x3f);
          note = mnem + " R" + rd + ", " + (imm & 0x3f);
        } else {
          throw new Error("Unknown mnemonic: " + mnem);
        }
        words.push(word);
        listing.push({ addr: item.pc, word: word, note: note, source: item.line, line: item.li + 1 });
      } catch (e) {
        errors.push("Line " + (item.li + 1) + ": " + e.message);
      }
    }
    return { words: words, listing: listing, labels: labels, errors: errors, ok: errors.length === 0 };
  }

  function disassembleWord(word) {
    const ctrl = (word >> 12) & 0xf;
    if (ctrl === CTRL.ALU_I) {
      const rd = (word >> 10) & 3;
      const op = (word >> 6) & 0xf;
      const imm = word & 0x3f;
      const m = (Opcodes.OPCODES[op] && Opcodes.OPCODES[op].mnemonic) || ("OP" + op);
      return m + "I R" + rd + ", " + imm;
    }
    const d = decode(word);
    if (d.ctrl === CTRL.HLT) return "HLT";
    if (d.ctrl === CTRL.LOAD) return "LOAD R" + d.rd + ", [" + d.imm + "]";
    if (d.ctrl === CTRL.STORE) return "STORE [" + d.imm + "], R" + d.rs;
    if (d.ctrl === CTRL.LDI) return "LDI R" + d.rd + ", " + d.imm;
    if (d.ctrl === CTRL.MOV) return d.rd === d.rs ? "NOP" : ("MOV R" + d.rd + ", R" + d.rs);
    if (d.ctrl === CTRL.JMP) return "JMP " + d.imm;
    if (d.ctrl === CTRL.JZ) return "JZ " + d.imm;
    if (d.ctrl === CTRL.JNZ) return "JNZ " + d.imm;
    if (d.ctrl === CTRL.JC) return "JC " + d.imm;
    if (d.ctrl === CTRL.JN) return "JN " + d.imm;
    if (d.ctrl === CTRL.ALU) {
      const op = Opcodes.OPCODES[d.imm & 0xf];
      return (op ? op.mnemonic : "ALU") + " R" + d.rd + ", R" + d.rs;
    }
    return "?" + d.ctrl;
  }

  class TF8 {
    constructor(options) {
      this.arch = (options && options.arch) || "cla";
      this.alu = Core.buildALU8Bit({ arch: this.arch });
      this.regs = [0, 0, 0, 0];
      this.regLatch = [0, 1, 2, 3].map(function () { return new Core.RegisterNBit(8); });
      this.pc = 0;
      this.pcLatch = new Core.RegisterNBit(8);
      this.flags = { c: 0, z: 0, n: 0, v: 0, p: 0 };
      this.ram = new Uint8Array(64);
      this.program = [];
      this.halted = false;
      this.cycles = 0;
      this.nandEvals = 0;
      this.breakpoints = new Set();
      this.trace = [];
      this.toggleCounts = new Uint32Array(this.alu.nandCount);
      this.blockToggles = Object.create(null);
      this.prevWires = null;
      this.maxTrace = 512;
    }

    loadProgram(words) {
      this.program = words.slice();
      this.reset();
    }

    reset() {
      this.regs = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) this.regLatch[i].reset();
      this.pc = 0;
      this.pcLatch.reset();
      this.flags = { c: 0, z: 0, n: 0, v: 0, p: 0 };
      this.ram.fill(0);
      this.halted = false;
      this.cycles = 0;
      this.nandEvals = 0;
      this.trace = [];
      this.toggleCounts.fill(0);
      this.blockToggles = Object.create(null);
      this.prevWires = null;
    }

    setBreakpoint(addr, on) {
      if (on) this.breakpoints.add(addr & 0xff);
      else this.breakpoints.delete(addr & 0xff);
    }

    _runAlu(a, b, cin, op) {
      const inp = Core.makeAluInput(a, b, cin, op);
      const res = this.alu.evaluate(inp, {
        prevWires: this.prevWires,
        toggleCounts: this.toggleCounts,
        blockToggles: this.blockToggles,
      });
      this.prevWires = res.wires;
      this.nandEvals += res.nandEvaluations;
      const out = Core.readAluOutput(res);
      this.flags = { c: out.c, z: out.z, n: out.n, v: out.v, p: out.p };
      return out.y;
    }

    _writeReg(i, val) {
      const v = val & 0xff;
      this.regs[i] = v;
      this.nandEvals += this.regLatch[i].writeInt(v, 1).nandEvaluations;
    }

    _setPC(val) {
      this.pc = val & 0xff;
      this.nandEvals += this.pcLatch.writeInt(this.pc, 1).nandEvaluations;
    }

    step() {
      if (this.halted) return { halted: true };
      if (this.pc >= this.program.length) {
        this.halted = true;
        return { halted: true, reason: "PC out of program" };
      }
      const word = this.program[this.pc];
      const ctrl = (word >> 12) & 0xf;
      const snap = {
        time: this.cycles,
        signals: {
          CLK: this.cycles & 1, PC: this.pc,
          R0: this.regs[0], R1: this.regs[1], R2: this.regs[2], R3: this.regs[3],
          ALU_OUT: 0, C: this.flags.c, Z: this.flags.z, N: this.flags.n, V: this.flags.v, P: this.flags.p,
        },
      };
      let nextPC = (this.pc + 1) & 0xff;
      let aluOut = 0;

      if (ctrl === CTRL.ALU_I) {
        const rd = (word >> 10) & 3;
        const op = (word >> 6) & 0xf;
        const imm = word & 0x3f;
        const cin = (op === 0x1 || op === 0xc) ? 1 : 0;
        aluOut = this._runAlu(this.regs[rd], imm, cin, op);
        if (op !== 0xc) this._writeReg(rd, aluOut);
      } else {
        const d = decode(word);
        switch (d.ctrl) {
          case CTRL.LOAD: this._writeReg(d.rd, this.ram[d.imm & 63]); break;
          case CTRL.STORE: this.ram[d.imm & 63] = this.regs[d.rs] & 0xff; break;
          case CTRL.LDI: this._writeReg(d.rd, d.imm); break;
          case CTRL.MOV: this._writeReg(d.rd, this.regs[d.rs]); break;
          case CTRL.JMP: nextPC = d.imm; break;
          case CTRL.JZ: if (this.flags.z) nextPC = d.imm; break;
          case CTRL.JNZ: if (!this.flags.z) nextPC = d.imm; break;
          case CTRL.JC: if (this.flags.c) nextPC = d.imm; break;
          case CTRL.JN: if (this.flags.n) nextPC = d.imm; break;
          case CTRL.ALU: {
            const op = d.imm & 0xf;
            const cin = (op === 0x1 || op === 0xc) ? 1 : 0;
            aluOut = this._runAlu(this.regs[d.rd], this.regs[d.rs], cin, op);
            if (op !== 0xc) this._writeReg(d.rd, aluOut);
            break;
          }
          case CTRL.HLT: this.halted = true; break;
        }
      }

      snap.signals.ALU_OUT = aluOut;
      snap.signals.C = this.flags.c;
      snap.signals.Z = this.flags.z;
      snap.signals.N = this.flags.n;
      snap.signals.V = this.flags.v;
      snap.signals.P = this.flags.p;
      this.trace.push(snap);
      if (this.trace.length > this.maxTrace) this.trace.shift();
      this._setPC(nextPC);
      this.cycles++;
      return { halted: this.halted, pc: this.pc, word: word, disasm: disassembleWord(word), regs: this.regs.slice(), flags: Object.assign({}, this.flags) };
    }

    run(maxCycles) {
      const limit = maxCycles || 10000;
      let steps = 0;
      while (!this.halted && steps < limit) {
        if (this.breakpoints.has(this.pc) && steps > 0) break;
        this.step();
        steps++;
      }
      return { steps: steps, halted: this.halted, cycles: this.cycles, pc: this.pc };
    }
  }

  const DEMO_SOURCES = {
    fibonacci: {
      title: "Fibonacci Sequence",
      desc: "Writes Fib(0..7) into RAM[0..7] using pure-NAND ADD.",
      source: [
        "LDI R0, 0",
        "LDI R1, 1",
        "STORE [0], R0",
        "STORE [1], R1",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [2], R3",
        "MOV R0, R1",
        "MOV R1, R3",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [3], R3",
        "MOV R0, R1",
        "MOV R1, R3",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [4], R3",
        "MOV R0, R1",
        "MOV R1, R3",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [5], R3",
        "MOV R0, R1",
        "MOV R1, R3",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [6], R3",
        "MOV R0, R1",
        "MOV R1, R3",
        "MOV R3, R0",
        "ADD R3, R1",
        "STORE [7], R3",
        "HLT",
      ].join("\n"),
      expectRam: [0, 1, 1, 2, 3, 5, 8, 13],
    },
    multiply: {
      title: "Hardware Multiply (4x4->8)",
      desc: "Uses pure-NAND MUL4 array multiplier: 7 * 9 = 63.",
      source: ["LDI R0, 7", "LDI R1, 9", "MOV R2, R0", "MUL4 R2, R1", "STORE [0], R2", "HLT"].join("\n"),
      expectRegs: { 2: 63 },
      expectRam: { 0: 63 },
    },
    gcd: {
      title: "Euclid GCD",
      desc: "Computes GCD(48, 18) = 6 into R0.",
      source: [
        "LDI R0, 48",
        "LDI R1, 18",
        "loop:",
        "CMP R0, R1",
        "JZ done",
        "JN swap",
        "SUB R0, R1",
        "JMP loop",
        "swap:",
        "MOV R2, R1",
        "MOV R1, R0",
        "MOV R0, R2",
        "JMP loop",
        "done:",
        "STORE [0], R0",
        "HLT",
      ].join("\n"),
      expectRegs: { 0: 6 },
      expectRam: { 0: 6 },
    },
    bubblesort: {
      title: "Bubble Sort",
      desc: "Sorts RAM[0..3] = [5,2,9,1] ascending.",
      source: [
        "LDI R0, 5", "STORE [0], R0",
        "LDI R0, 2", "STORE [1], R0",
        "LDI R0, 9", "STORE [2], R0",
        "LDI R0, 1", "STORE [3], R0",
        "LOAD R0, [0]", "LOAD R1, [1]", "CMP R0, R1", "JN s1", "STORE [0], R1", "STORE [1], R0", "s1:",
        "LOAD R0, [1]", "LOAD R1, [2]", "CMP R0, R1", "JN s2", "STORE [1], R1", "STORE [2], R0", "s2:",
        "LOAD R0, [2]", "LOAD R1, [3]", "CMP R0, R1", "JN s3", "STORE [2], R1", "STORE [3], R0", "s3:",
        "LOAD R0, [0]", "LOAD R1, [1]", "CMP R0, R1", "JN s4", "STORE [0], R1", "STORE [1], R0", "s4:",
        "LOAD R0, [1]", "LOAD R1, [2]", "CMP R0, R1", "JN s5", "STORE [1], R1", "STORE [2], R0", "s5:",
        "LOAD R0, [0]", "LOAD R1, [1]", "CMP R0, R1", "JN s6", "STORE [0], R1", "STORE [1], R0", "s6:",
        "HLT",
      ].join("\n"),
      expectRam: [1, 2, 5, 9],
    },
    popcount: {
      title: "Popcount / Bit-Count",
      desc: "Counts set bits in 0xB5 (10110101b) -> R3 = 5.",
      source: [
        "LDI R0, 0xB5",
        "LDI R3, 0",
        "LDI R1, 8",
        "loop:",
        "MOV R2, R0",
        "ANDI R2, 1",
        "ADD R3, R2",
        "SHR R0, R0",
        "DEC R1, R1",
        "JNZ loop",
        "STORE [0], R3",
        "HLT",
      ].join("\n"),
      expectRegs: { 3: 5 },
      expectRam: { 0: 5 },
    },
    crc4: {
      title: "CRC-4 / Parity Checksum",
      desc: "XOR+ROL integrity fold over {0x12,0x34,0x56,0x78}.",
      source: [
        "LDI R0, 0x12", "STORE [0], R0",
        "LDI R0, 0x34", "STORE [1], R0",
        "LDI R0, 0x56", "STORE [2], R0",
        "LDI R0, 0x78", "STORE [3], R0",
        "LDI R0, 0",
        "LOAD R1, [0]", "XOR R0, R1", "ROL R0, R0",
        "LOAD R1, [1]", "XOR R0, R1", "ROL R0, R0",
        "LOAD R1, [2]", "XOR R0, R1", "ROL R0, R0",
        "LOAD R1, [3]", "XOR R0, R1",
        "STORE [4], R0",
        "HLT",
      ].join("\n"),
      // expect computed in tests dynamically
    },
  };

  return { CTRL: CTRL, encode: encode, decode: decode, assemble: assemble, disassembleWord: disassembleWord, TF8: TF8, DEMO_SOURCES: DEMO_SOURCES };
});
