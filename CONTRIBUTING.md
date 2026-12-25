# Contributing & Forking TapeForge on TapeGit

TapeForge is built to be forked, extended, and composed into larger on-chain CPU designs.

## Rules of the Fabric

1. **Zero cheating**: Every new gate or arithmetic block in `src/nand-core.js` must be constructed strictly using `NetlistBuilder.prototype.nand(a, b, label)` (no JavaScript `+`, `&`, `|`, `^`, or `~` inside circuit evaluation).
2. **Zero external dependencies**: Keep the repository 100% self-contained so it runs forever from TapeGit's on-chain storage.
3. **100% verification**: Add exhaustive truth-table or input-vector checks in `test.js` and confirm `node test.js` exits with `0`.

## Adding a Custom Opcode

You can pass custom opcode overrides directly into `Core.buildALU4Bit(customOpcodes)`:

```js
const Core = require("./src/nand-core.js");

// Example: Replace opcode 7 with a custom 4-bit Bitwise NAND (A NAND B)
const customAlu = Core.buildALU4Bit([
  {
    code: 7,
    build(b, { A, B, GND }) {
      const bits = A.map((w, i) => b.nand(w, B[i], "OP_NAND" + i));
      return { bits, carry: GND, overflow: GND };
    },
  },
]);
```

## Fork Workflow on TapeGit

1. Click **Fork** on the TapeForge repository page at `tapegit.com`.
2. Clone your fork, make your changes, and verify with `node test.js`.
3. Push to your TapeGit circuit:
   ```bash
   git add .
   git commit -m "feat: add custom NAND opcode"
   git push origin main
   ```
4. Open a Pull Request on TapeGit if you'd like your improvement merged upstream!
