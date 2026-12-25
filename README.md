# TapeForge

Zero-dependency 4-bit NAND-to-ALU simulator, netlist compiler, and structural Verilog exporter built for TapeOut and TapeGit. Every operation runs strictly on primitive NAND gates.

![TapeForge Pure-NAND Architecture](docs/architecture.svg)

## Why TapeForge?

In the **TapeOut** protocol, all computation starts from two primitives: the **2-input NAND gate (Transistor)** and the **Latch** for state. Most browser circuit demos cheat by calling JavaScript `+`, `&`, or `^` under the hood.

**TapeForge does not cheat.** Every gate, multiplexer, ripple-carry adder, two's-complement subtractor, status flag (`C`, `Z`, `N`, `V`), and 4-bit accumulator latch is compiled into a flat directed acyclic graph of primitive 2-input `NAND` gates and evaluated wire-by-wire.

- **Zero external dependencies** — lives 100% on-chain on **TapeGit** (X Layer) forever with no CDNs, no build step, and no broken packages.
- **Real engineering depth** — 346 primitive NAND gates for the 8-opcode 4-bit ALU + 20 NANDs for the 4-bit D-Latch Accumulator.
- **Structural Verilog & Gate Graph Exporter** — export any compiled circuit directly to primitive-only Verilog-2001 (`.v`) or a deterministic TapeOut-style Gate Graph (`.json` with FNV-1a checksum).
- **Exhaustively verified** — `node test.js` runs **2,872 checks** (**975,194 primitive NAND evaluations**) with 0 failures.
- **Built to be forked on TapeGit** — clean opcode registry in `src/opcodes.js` so builders can fork, add custom opcodes or circuits, and share lineage on-chain.

## Architecture Flow

```mermaid
flowchart LR
  A[Input Bus A & B + Cin + OP] --> B[Pure 2-Input NAND Fabric]
  B --> C[8 Functional Units: ADD SUB AND OR XOR NOT SHL INC]
  C --> D[8-to-1 NAND Multiplexer]
  D --> E[Output Y + Flags C Z N V]
  E --> F[4-Bit D-Latch Accumulator]
  B --> G[Netlist Compiler: Verilog .v & JSON]
```

## NAND Transistor Budget

| Circuit Block | Primitive NANDs | Critical Path Depth | Notes |
| --- | ---: | ---: | --- |
| `NOT` | 1 | 1 | `NAND(A, A)` |
| `AND` | 2 | 2 | `NOT(NAND(A, B))` |
| `OR` | 3 | 2 | De Morgan `NAND(NOT(A), NOT(B))` |
| `NOR` | 4 | 3 | `NOT(OR(A, B))` |
| `XOR` | 4 | 3 | Optimal shared-NAND topology |
| `XNOR` | 5 | 4 | `NOT(XOR(A, B))` |
| `MUX2` | 4 | 3 | 2-to-1 selector |
| `HALF_ADDER` | 5 | 3 | Shares `NAND(A, B)` between SUM & COUT |
| `FULL_ADDER` | 9 | 6 | Core arithmetic cell |
| `D-LATCH` (1-bit) | 5 | — | Cross-coupled NAND SR memory cell |
| `Register4Bit` | 20 | — | 4-bit clocked accumulator |
| **`TapeForge_ALU_4Bit`** | **346** | **24** | Full 8-opcode 4-bit ALU + `C / Z / N / V` flags |

## Quick Start

### 1. Open the Interactive Studio
Open `index.html` directly in any modern browser (no server or `npm install` required).

Inside the studio you get four views:
1. **4-Bit ALU Workbench** — interactive bit switches, live glowing SVG datapath schematic, all 8 opcodes, status flags, and a clocked D-Latch Accumulator with `Load ACC -> A` feedback.
2. **Gate Lab & Truth Tables** — inspect all 9 standard NAND-derived blocks with wire-by-wire primitive NAND traces and live highlighted truth tables.
3. **Netlist & Verilog** — inspect, copy, or download compiled Structural Verilog (`.v`) and Gate Graph JSON (`.json`).
4. **Hardware Challenges** — 5 interactive pure-NAND puzzles verified live against the 346-NAND fabric.

### 2. Run the Exhaustive Verification Suite
Requires Node.js 18+ (zero packages):

```bash
node test.js
```

Expected output:
```text
Compiled 4-Bit ALU: 346 primitive NAND gates, critical depth = 24
PASSED: 2872 exhaustive checks (2816 ALU vectors + gates + latches + netlist)
TOTAL PRIMITIVE NAND EVALUATIONS: 975,194
STATUS: 100% PASS (0 failures)
```

## Repository Structure

```text
tapeforge/
├── index.html             # Zero-dependency interactive hardware studio
├── test.js                # Exhaustive 2,872-check verification suite
├── src/
│   ├── nand-core.js       # Pure 2-input NAND NetlistBuilder, D-Latch & 4-bit ALU
│   ├── opcodes.js         # Forkable 8-opcode registry & documentation
│   └── netlist.js         # TapeOut Gate Graph JSON, FNV-1a checksum & Verilog exporter
├── assets/
│   ├── app.js             # Interactive studio controller & live SVG schematic
│   └── style.css          # Dark obsidian & brushed-gold TapeOut hardware theme
├── docs/
│   └── architecture.svg   # Vector stack diagram rendered natively on TapeGit
├── CONTRIBUTING.md        # Guide for forking & extending TapeForge on TapeGit
└── LICENSE                # MIT License
```

## Forking & Extending on TapeGit

TapeForge is designed for open-source collaboration on **TapeGit** (`tapegit.com`):
- Fork this repository onto your own TapeGit circuit NFT.
- Add new opcodes or custom NAND modules (such as a 4-bit array multiplier, comparator, barrel shifter, or program counter) using `NetlistBuilder` in `src/nand-core.js` and `src/opcodes.js`.
- Run `node test.js` to verify 100% gate-level accuracy, then push to your circuit on X Layer.
- TapeGit records immutable fork lineage on-chain, automatically sharing 20% of fork donations and fundraising with upstream maintainers.

See [CONTRIBUTING.md](CONTRIBUTING.md) for a step-by-step extension example.

## Author & License

Created by **Sazid** (`@sazidonx`) for the TapeOut & TapeGit builder community.
Released under the [MIT License](LICENSE).
