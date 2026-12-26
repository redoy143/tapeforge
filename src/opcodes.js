/**
 * TapeForge v2.0 — 16-Opcode 8-Bit Hardware ALU Registry
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.TapeForgeOpcodes = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const OPCODES = [
    { code: 0x0, bits: "0000", mnemonic: "ADD",    cat: "ARITH", formula: "Y = A + B + Cin",           defaultCin: 0, desc: "8-bit addition via Ripple-Carry or Carry-Lookahead NAND core." },
    { code: 0x1, bits: "0001", mnemonic: "SUB",    cat: "ARITH", formula: "Y = A + ~B + Cin (Cin=1)",  defaultCin: 1, desc: "Two's-complement 8-bit subtraction (Cin=1 for A - B)." },
    { code: 0x2, bits: "0010", mnemonic: "AND",    cat: "LOGIC", formula: "Y = A & B",                 defaultCin: 0, desc: "8-bit parallel NAND-derived bitwise AND." },
    { code: 0x3, bits: "0011", mnemonic: "OR",     cat: "LOGIC", formula: "Y = A | B",                 defaultCin: 0, desc: "8-bit parallel De Morgan NAND bitwise OR." },
    { code: 0x4, bits: "0100", mnemonic: "XOR",    cat: "LOGIC", formula: "Y = A ^ B",                 defaultCin: 0, desc: "8-bit optimal 4-NAND-per-bit bitwise XOR." },
    { code: 0x5, bits: "0101", mnemonic: "NOT",    cat: "LOGIC", formula: "Y = ~A",                    defaultCin: 0, desc: "8-bit 1-NAND-per-bit bitwise inversion of A." },
    { code: 0x6, bits: "0110", mnemonic: "SHL",    cat: "SHIFT", formula: "Y = A << 1, C = A[7]",      defaultCin: 0, desc: "Logical shift left by 1 bit; MSB shifts into Carry." },
    { code: 0x7, bits: "0111", mnemonic: "SHR",    cat: "SHIFT", formula: "Y = A >> 1, C = A[0]",      defaultCin: 0, desc: "Logical shift right by 1 bit; LSB shifts into Carry." },
    { code: 0x8, bits: "1000", mnemonic: "ROL",    cat: "SHIFT", formula: "Y = {A[6:0], A[7]}",        defaultCin: 0, desc: "Rotate left 1 bit; A[7] wraps to bit 0 and Carry." },
    { code: 0x9, bits: "1001", mnemonic: "ROR",    cat: "SHIFT", formula: "Y = {A[0], A[7:1]}",        defaultCin: 0, desc: "Rotate right 1 bit; A[0] wraps to bit 7 and Carry." },
    { code: 0xA, bits: "1010", mnemonic: "INC",    cat: "ARITH", formula: "Y = A + 1",                 defaultCin: 0, desc: "8-bit hardware increment through the main adder core." },
    { code: 0xB, bits: "1011", mnemonic: "DEC",    cat: "ARITH", formula: "Y = A - 1",                 defaultCin: 0, desc: "8-bit hardware decrement (A + 0xFF) through adder core." },
    { code: 0xC, bits: "1100", mnemonic: "CMP",    cat: "ARITH", formula: "Flags(A - B)",              defaultCin: 1, desc: "Compare A and B via pure-NAND subtraction to set C/Z/N/V/P." },
    { code: 0xD, bits: "1101", mnemonic: "MUL4",   cat: "MUL",   formula: "Y = A[3:0] * B[3:0]",       defaultCin: 0, desc: "Pure-NAND 4x4->8-bit Carry-Save hardware array multiplier." },
    { code: 0xE, bits: "1110", mnemonic: "PASS_A", cat: "MISC",  formula: "Y = A",                     defaultCin: 0, desc: "Pass operand A straight to output & flag evaluation." },
    { code: 0xF, bits: "1111", mnemonic: "ZERO",   cat: "MISC",  formula: "Y = 0x00",                  defaultCin: 0, desc: "Drive zero bus (Z=1, P=1)." },
  ];

  const BY_MNEMONIC = Object.create(null);
  for (let i = 0; i < OPCODES.length; i++) BY_MNEMONIC[OPCODES[i].mnemonic] = OPCODES[i];

  function getOpcode(code) {
    return OPCODES[code & 0xf] || OPCODES[0];
  }

  return { OPCODES, BY_MNEMONIC, getOpcode };
});
