# TapeForge v2.0

Zero-dependency **pure-NAND 8-bit microprocessor (TF-8)** and **silicon EDA workbench** built for TapeOut and TapeGit. Every ALU bit flip is computed by primitive `NAND(a, b)` gates — no JavaScript arithmetic shortcuts inside the gate engine.

![TapeForge v2.0 Architecture](docs/architecture.svg)

## Why TapeForge?

In the **TapeOut** protocol, computation starts from two primitives: the **2-input NAND gate (Transistor)** and the **Latch**. Browser demos often cheat with `+` / `&` / `^`.

**TapeForge does not cheat.** It compiles a real dual-architecture 8-bit ALU (Ripple-Carry **and** Carry-Lookahead), a 4×4→8-bit Carry-Save array multiplier, status flags, and a cycle-accurate TF-8 CPU — then verifies everything with thousands of pure-NAND evaluations.

- **Dual ALU silicon:** live switch between Ripple-Carry (913 NANDs / depth 50) and Carry-Lookahead (955 NANDs / depth 46) with formal equivalence proof (0 mismatches).
- **16 hardware opcodes** including real `MUL4` array multiply, rotates, compare, and even parity flag `P`.
- **TF-8 CPU + TF-ASM:** 4×8-bit register file, PC, flags, 64-byte RAM, assembler, debugger, and 6 built-in programs.
- **Silicon EDA suite:** Static Timing Analysis, die floorplan heatmap, stuck-at ATPG fault lab, VCD waveforms, Structural Verilog / BLIF / Testbench / TapeOut Manifest export.
- **Zero dependencies** — open `index.html` offline; lives forever on TapeGit (X Layer).

## Benchmarks (verified by `node test.js`)

| Architecture | Primitive NANDs | Logic Depth | Est. f_max @7nm |
| --- | ---: | ---: | ---: |
| 8-bit Ripple-Carry ALU | **913** | **50** | ~5.71 MHz |
| 8-bit Carry-Lookahead ALU | **955** | **46** | ~6.21 MHz |
| CLA vs Ripple speedup | +42 gates | **−4 levels** | **1.087×** |

```mermaid
flowchart LR
  A[A/B + Cin + OP] --> B[Pure NAND Fabric]
  B --> C[RCA8 or CLA8]
  B --> D[Logic / Shifter / MUL4]
  C --> E[16:1 NAND MUX]
  D --> E
  E --> F[Y + Flags C Z N V P]
  F --> G[TF-8 CPU · RAM · TF-ASM]
  B --> H[STA · ATPG · Verilog · BLIF · VCD]
```

## Feature Map

| Workbench Tab | What you get |
| --- | --- |
| **CPU & Assembler** | TF-ASM editor, 6 demos (Fibonacci, MUL4, Euclid GCD, Bubble Sort, Popcount, CRC/Parity), step/run/reset, register+flag+RAM+disasm views |
| **ALU Studio** | Live Ripple ↔ CLA switch, 16 opcodes, 5 flags, signed/unsigned/hex/bin readouts |
| **Silicon Floorplan** | Macro blocks sized by real NAND counts + live toggle heatmap + α·C·V²·f power model |
| **Timing & Waveforms** | STA table across 180/65/28/7nm, critical-path list, multi-channel SVG logic analyzer |
| **Fault Lab & Formal Proof** | SA0/SA1 injection by gate ID, ATPG coverage sweep, Ripple≡CLA formal proof |
| **EDA Export** | `.v`, `_tb.v`, `.blif`, Gate Graph JSON, TapeOut Manifest, `.vcd` (GTKWave) |

## Quick Start

```bash
# Interactive studio (no install)
open index.html

# Exhaustive verification (Node 18+)
node test.js
```

Expected summary:
```text
Ripple ALU: 913 NANDs, depth 50
CLA    ALU: 955 NANDs, depth 46
PASSED: 5735 checks
TOTAL PRIMITIVE NAND EVALUATIONS: 8,321,653
STATUS: 100% PASS (0 failures)
```

## Repository Layout

```text
tapeforge/
├── index.html              # Silicon EDA workbench UI
├── test.js                 # 5,735-check verification suite
├── src/
│   ├── nand-core.js        # Pure NAND NetlistBuilder, RCA/CLA ALU, MUL4, latches
│   ├── opcodes.js          # 16-opcode registry
│   ├── cpu.js              # TF-8 CPU + TF-ASM assembler + 6 demos
│   ├── timing.js           # Static Timing Analysis
│   ├── fault.js            # ATPG fault injection + formal equivalence
│   └── netlist.js          # Verilog / BLIF / VCD / JSON / Manifest exporters
├── assets/app.js           # Workbench controller
├── assets/style.css        # Obsidian + gold + cyan EDA theme
├── docs/architecture.svg   # Vector stack diagram (TapeGit-native)
├── CONTRIBUTING.md
└── LICENSE                 # MIT
```

## Fork on TapeGit

1. Fork this repo onto your TapeGit circuit NFT at [tapegit.com](https://tapegit.com).
2. Extend opcodes / CLA blocks / TF-ASM programs under `src/`.
3. Keep the **no-cheat rule**: only `NetlistBuilder.nand(a,b)` inside the gate engine.
4. Run `node test.js`, then `git push` to X Layer. Upstream maintainers receive 20% of fork donations.

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Author & License

Created by **Sazid** (`@sazidonx`) for the TapeOut & TapeGit builder community.  
Released under the [MIT License](LICENSE).
