# Contributing & Forking TapeForge on TapeGit

TapeForge v2.0 is built to be forked into larger on-chain CPU / EDA experiments.

## Rules of the Fabric

1. **Zero cheating:** every new gate/ALU/multiplier block in `src/nand-core.js` must use `NetlistBuilder.prototype.nand(a, b, label)` only (no JS `+`, `&`, `|`, `^`, `~` inside circuit evaluation).
2. **Zero external dependencies:** keep the repo fully self-contained for TapeGit on-chain storage.
3. **100% verification:** extend `test.js` and confirm `node test.js` exits 0.

## Extension Ideas

- Add a barrel shifter / comparator unit as a new opcode channel.
- Widen TF-8 to 16-bit with hierarchical CLA.
- Export Yosys synthesis scripts that consume the generated `.blif`.
- Add more TF-ASM demos (e.g. Bresenham line, LFSR).

## Fork Workflow on TapeGit

1. Click **Fork** on the TapeForge page at `tapegit.com`.
2. Clone, edit, verify with `node test.js`.
3. Push to your circuit:
   ```bash
   git add .
   git commit -m "feat: extend TapeForge"
   git push origin main
   ```
4. Open a TapeGit merge request if you want it upstreamed.
