/**
 * TapeForge — Forkable ALU Opcode Registry
 *
 * Developers forking TapeForge on TapeGit can customize or extend ALU operations here.
 * Every opcode runs strictly through the primitive NAND NetlistBuilder.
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
    {
      code: 0,
      bits: "000",
      mnemonic: "ADD",
      name: "4-Bit Ripple Add",
      formula: "Y = A + B + Cin",
      defaultCin: 0,
      description: "Adds two 4-bit numbers with carry-in using four chained 9-NAND Full Adders.",
    },
    {
      code: 1,
      bits: "001",
      mnemonic: "SUB",
      name: "Two's-Complement Subtract",
      formula: "Y = A + ~B + Cin (Cin=1 => A - B)",
      defaultCin: 1,
      description: "Inverts B via 4 NAND inverters and adds with Cin=1 for exact two's-complement subtraction.",
    },
    {
      code: 2,
      bits: "010",
      mnemonic: "AND",
      name: "Bitwise AND",
      formula: "Y = A & B",
      defaultCin: 0,
      description: "Four parallel 2-NAND AND gates across bits 0..3.",
    },
    {
      code: 3,
      bits: "011",
      mnemonic: "OR",
      name: "Bitwise OR",
      formula: "Y = A | B",
      defaultCin: 0,
      description: "Four parallel 3-NAND OR gates (De Morgan NAND of inverted inputs).",
    },
    {
      code: 4,
      bits: "100",
      mnemonic: "XOR",
      name: "Bitwise XOR",
      formula: "Y = A ^ B",
      defaultCin: 0,
      description: "Four optimal 4-NAND XOR blocks.",
    },
    {
      code: 5,
      bits: "101",
      mnemonic: "NOT",
      name: "Bitwise Invert A",
      formula: "Y = ~A",
      defaultCin: 0,
      description: "Four 1-NAND inverters flipping every bit of operand A.",
    },
    {
      code: 6,
      bits: "110",
      mnemonic: "SHL",
      name: "Shift Left Through Carry",
      formula: "Y = {A[2:0], Cin}, C = A[3]",
      defaultCin: 0,
      description: "Shifts A left by 1 bit, shifting Cin into bit 0 and A[3] out to Flag C.",
    },
    {
      code: 7,
      bits: "111",
      mnemonic: "INC",
      name: "Increment A",
      formula: "Y = A + 1",
      defaultCin: 0,
      description: "Dedicated 4-bit incrementer adding constant 1 to A via pure NAND full adders.",
    },
  ];

  function getOpcode(code) {
    return OPCODES[code] || OPCODES[0];
  }

  return { OPCODES, getOpcode };
});
