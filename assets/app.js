/**
 * TapeForge — Interactive Hardware Studio UI
 * Zero external dependencies. Runs 100% locally in any modern browser.
 */
(function () {
  "use strict";

  const Core = window.TapeForgeCore;
  const { OPCODES, getOpcode } = window.TapeForgeOpcodes;
  const Netlist = window.TapeForgeNetlist;

  const alu = Core.buildALU4Bit();
  const accumulator = new Core.Register4Bit();

  // Application state
  const state = {
    a: [0, 1, 0, 1], // 10 (0b1010) -> LSB at index 0
    b: [1, 1, 0, 0], // 3  (0b0011)
    cin: 0,
    op: 0,
    lastResult: null,
    selectedGate: "XOR",
    gateInputs: {},
    solved: new Set(),
  };

  const GATE_LIBRARY = [
    { id: "NOT", desc: "1-NAND inverter: ties both inputs of a single NAND gate together." },
    { id: "AND", desc: "2-NAND conjunction: inverts the output of NAND(A, B)." },
    { id: "OR", desc: "3-NAND disjunction: De Morgan equivalent NAND(NOT(A), NOT(B))." },
    { id: "NOR", desc: "4-NAND negated OR: inverts the 3-NAND OR output." },
    { id: "XOR", desc: "Optimal 4-NAND exclusive-OR topology sharing NAND(A, B)." },
    { id: "XNOR", desc: "5-NAND equality detector: NOT(XOR(A, B))." },
    { id: "MUX2", desc: "4-NAND 2-to-1 multiplexer: routes D0 when SEL=0, D1 when SEL=1." },
    { id: "HALF_ADDER", desc: "5-NAND Half Adder: shares NAND(A, B) between SUM and COUT." },
    { id: "FULL_ADDER", desc: "9-NAND Full Adder: core arithmetic cell of the 4-bit ripple-carry ALU." },
  ];

  const CHALLENGES = [
    {
      id: "zero-sub",
      title: "1. Zero-Flag Equality Check",
      desc: "Use SUB (001) with Cin=1 and two equal non-zero operands (A = B > 0) to trigger Y = 0000 and Flag Z = 1.",
      check: (s, r) => s.op === 1 && s.cin === 1 && Core.bits4ToInt(s.a) > 0 && Core.bits4ToInt(s.a) === Core.bits4ToInt(s.b) && r.outputs.FLAG_Z === 1,
    },
    {
      id: "signed-overflow",
      title: "2. Signed 4-Bit Overflow Trap",
      desc: "Use ADD (000) with two positive signed 4-bit numbers (1..7) so the result wraps negative and triggers Flag V = 1 and Flag N = 1.",
      check: (s, r) => s.op === 0 && Core.intToSigned4(Core.bits4ToInt(s.a)) > 0 && Core.intToSigned4(Core.bits4ToInt(s.b)) > 0 && r.outputs.FLAG_V === 1 && r.outputs.FLAG_N === 1,
    },
    {
      id: "carry-out",
      title: "3. Ripple-Carry Saturation",
      desc: "Make the 4-bit ripple adder propagate a carry across all four full adders: produce Y = 0000 with Flag C = 1 using ADD (000) or INC (111).",
      check: (s, r) => (s.op === 0 || s.op === 7) && r.outputs.FLAG_Z === 1 && r.outputs.FLAG_C === 1,
    },
    {
      id: "xor-invert",
      title: "4. Mask Flip via XOR",
      desc: "Use XOR (100) with B = 1111 (15) and any A > 0 to bitwise-invert A without using the NOT opcode.",
      check: (s, r) => {
        const a = Core.bits4ToInt(s.a);
        const y = Core.bits4ToInt([r.outputs.Y0, r.outputs.Y1, r.outputs.Y2, r.outputs.Y3]);
        return s.op === 4 && Core.bits4ToInt(s.b) === 15 && a > 0 && y === ((~a) & 15);
      },
    },
    {
      id: "latch-nonzero",
      title: "5. Sequential D-Latch Capture",
      desc: "Compute any non-zero result on the ALU and press 'Clock Pulse (Latch Y)' to store it in the 20-NAND D-Latch Accumulator.",
      check: () => Core.bits4ToInt(accumulator.read()) > 0,
    },
  ];

  // ── Tabs ──────────────────────────────────────────────────────────────────
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((t) => {
        t.classList.remove("active");
        t.setAttribute("aria-selected", "false");
      });
      document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");
      document.getElementById("view-" + btn.dataset.view).classList.add("active");
    });
  });

  // ── ALU Evaluation & Rendering ────────────────────────────────────────────
  function evaluateALU() {
    const opBits = [state.op & 1, (state.op >> 1) & 1, (state.op >> 2) & 1];
    const res = alu.evaluate({
      A0: state.a[0], A1: state.a[1], A2: state.a[2], A3: state.a[3],
      B0: state.b[0], B1: state.b[1], B2: state.b[2], B3: state.b[3],
      CIN: state.cin,
      OP0: opBits[0], OP1: opBits[1], OP2: opBits[2],
    });
    state.lastResult = res;
    renderALU();
    renderChallenges();
  }

  function bitsToBinStr(bits4) {
    return "" + bits4[3] + bits4[2] + bits4[1] + bits4[0];
  }

  function renderBitButtons(containerId, bus, prefix) {
    const el = document.getElementById(containerId);
    el.innerHTML = "";
    for (let i = 3; i >= 0; i--) {
      const btn = document.createElement("button");
      btn.className = "bit-btn" + (bus[i] ? " on" : "");
      btn.innerHTML = "<small>" + prefix + i + "</small><strong>" + bus[i] + "</strong>";
      btn.addEventListener("click", () => {
        bus[i] = bus[i] ? 0 : 1;
        evaluateALU();
      });
      el.appendChild(btn);
    }
  }

  function renderALU() {
    const res = state.lastResult;
    const opMeta = getOpcode(state.op);
    const valA = Core.bits4ToInt(state.a);
    const valB = Core.bits4ToInt(state.b);
    const yBits = [res.outputs.Y0, res.outputs.Y1, res.outputs.Y2, res.outputs.Y3];
    const valY = Core.bits4ToInt(yBits);

    renderBitButtons("bitsA", state.a, "A");
    renderBitButtons("bitsB", state.b, "B");

    document.getElementById("readoutA").textContent =
      bitsToBinStr(state.a) + " (" + valA + " / s:" + Core.intToSigned4(valA) + ")";
    document.getElementById("readoutB").textContent =
      bitsToBinStr(state.b) + " (" + valB + " / s:" + Core.intToSigned4(valB) + ")";

    const btnCin = document.getElementById("btnCin");
    btnCin.textContent = "Cin: " + state.cin;
    btnCin.classList.toggle("on", state.cin === 1);

    document.getElementById("aluFormula").textContent = opMeta.formula;
    document.getElementById("opDesc").textContent = opMeta.description;
    document.getElementById("evalBadge").textContent = res.nandEvaluations + " NANDs evaluated";

    // Opcode buttons
    const opGrid = document.getElementById("opcodeGrid");
    opGrid.innerHTML = "";
    OPCODES.forEach((op) => {
      const b = document.createElement("button");
      b.className = "op-btn" + (op.code === state.op ? " active" : "");
      b.innerHTML = op.mnemonic + "<small>" + op.bits + "</small>";
      b.addEventListener("click", () => {
        state.op = op.code;
        if (op.code === 1) state.cin = 1;
        else if (op.code === 0) state.cin = 0;
        evaluateALU();
      });
      opGrid.appendChild(b);
    });

    // Output LEDs
    const outBits = document.getElementById("outBits");
    outBits.innerHTML = "";
    for (let i = 3; i >= 0; i--) {
      const div = document.createElement("div");
      div.className = "led" + (yBits[i] ? " on" : "");
      div.innerHTML = "<small>Y" + i + "</small><strong>" + yBits[i] + "</strong>";
      outBits.appendChild(div);
    }

    document.getElementById("outUnsigned").textContent = String(valY);
    document.getElementById("outSigned").textContent = String(Core.intToSigned4(valY));
    document.getElementById("outHex").textContent = "0x" + valY.toString(16).toUpperCase();

    // Flags
    const flags = [
      { key: "FLAG_C", label: "C · Carry" },
      { key: "FLAG_Z", label: "Z · Zero" },
      { key: "FLAG_N", label: "N · Neg" },
      { key: "FLAG_V", label: "V · Ovfl" },
    ];
    const flagsRow = document.getElementById("flagsRow");
    flagsRow.innerHTML = "";
    flags.forEach((f) => {
      const v = res.outputs[f.key];
      const pill = document.createElement("div");
      pill.className = "flag-pill" + (v ? " on" : "");
      pill.textContent = f.label + " = " + v;
      flagsRow.appendChild(pill);
    });

    // Accumulator
    const accBits = accumulator.read();
    const accVal = Core.bits4ToInt(accBits);
    document.getElementById("accReadout").textContent = bitsToBinStr(accBits) + " (" + accVal + ")";
    const accEl = document.getElementById("accBits");
    accEl.innerHTML = "";
    for (let i = 3; i >= 0; i--) {
      const d = document.createElement("div");
      d.className = "mini-bit" + (accBits[i] ? " on" : "");
      d.textContent = String(accBits[i]);
      accEl.appendChild(d);
    }

    renderSchematicSVG(valA, valB, valY, yBits, res.outputs, accBits);
  }

  function renderSchematicSVG(valA, valB, valY, yBits, outs, accBits) {
    const opMeta = getOpcode(state.op);
    const active = "#f4c868";
    const hi = "#34d399";
    const dim = "#2c3242";
    const strokeA = valA > 0 ? hi : dim;
    const strokeB = valB > 0 ? hi : dim;
    const strokeY = valY > 0 ? active : dim;

    const unitBlocks = OPCODES.map((op, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 230 + col * 108;
      const y = 32 + row * 48;
      const isAct = op.code === state.op;
      return (
        '<rect x="' + x + '" y="' + y + '" width="96" height="36" rx="6" fill="' +
        (isAct ? "rgba(217,167,74,0.22)" : "#141720") +
        '" stroke="' + (isAct ? active : "#2a3040") + '" stroke-width="' + (isAct ? 2 : 1) + '"/>' +
        '<text x="' + (x + 48) + '" y="' + (y + 16) + '" text-anchor="middle" fill="' + (isAct ? active : "#9aa2b4") +
        '" font-family="monospace" font-size="11" font-weight="bold">' + op.mnemonic + "</text>" +
        '<text x="' + (x + 48) + '" y="' + (y + 29) + '" text-anchor="middle" fill="#6b7280" font-family="monospace" font-size="9">' + op.bits + "</text>"
      );
    }).join("");

    const svg =
      '<svg viewBox="0 0 820 245" xmlns="http://www.w3.org/2000/svg">' +
      '<defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill="' + active + '"/></marker></defs>' +
      '<rect x="1" y="1" width="818" height="243" rx="10" fill="#0d0f14" stroke="#232836"/>' +
      // Input Bus A
      '<rect x="20" y="34" width="136" height="58" rx="8" fill="#141720" stroke="' + strokeA + '"/>' +
      '<text x="88" y="55" text-anchor="middle" fill="#9aa2b4" font-family="monospace" font-size="11">BUS A[3:0]</text>' +
      '<text x="88" y="77" text-anchor="middle" fill="' + (valA ? hi : "#6b7280") + '" font-family="monospace" font-size="16" font-weight="bold">' + bitsToBinStr(state.a) + "</text>" +
      // Input Bus B
      '<rect x="20" y="112" width="136" height="58" rx="8" fill="#141720" stroke="' + strokeB + '"/>' +
      '<text x="88" y="133" text-anchor="middle" fill="#9aa2b4" font-family="monospace" font-size="11">BUS B[3:0]</text>' +
      '<text x="88" y="155" text-anchor="middle" fill="' + (valB ? hi : "#6b7280") + '" font-family="monospace" font-size="16" font-weight="bold">' + bitsToBinStr(state.b) + "</text>" +
      // Cin & Opcode
      '<rect x="20" y="186" width="136" height="40" rx="8" fill="#141720" stroke="' + (state.cin ? active : "#2a3040") + '"/>' +
      '<text x="88" y="210" text-anchor="middle" fill="' + active + '" font-family="monospace" font-size="11">CIN=' + state.cin + " · OP=" + opMeta.bits + "</text>" +
      // Wires into NAND Fabric
      '<path d="M156,63 L216,63" stroke="' + strokeA + '" stroke-width="2.5"/>' +
      '<path d="M156,141 L216,141" stroke="' + strokeB + '" stroke-width="2.5"/>' +
      '<path d="M156,206 L514,206 L514,174" fill="none" stroke="' + active + '" stroke-width="1.5" stroke-dasharray="4 3"/>' +
      // NAND Fabric Box
      '<rect x="216" y="16" width="234" height="214" rx="10" fill="#10131a" stroke="#2c3242"/>' +
      '<text x="333" y="220" text-anchor="middle" fill="#7c8599" font-family="monospace" font-size="10">PURE 2-INPUT NAND FABRIC (346 GATES)</text>' +
      unitBlocks +
      // 8-to-1 MUX
      '<polygon points="484,48 548,74 548,166 484,192" fill="rgba(217,167,74,0.12)" stroke="' + active + '" stroke-width="1.5"/>' +
      '<text x="516" y="116" text-anchor="middle" fill="' + active + '" font-family="monospace" font-size="11" font-weight="bold">8:1</text>' +
      '<text x="516" y="132" text-anchor="middle" fill="#9aa2b4" font-family="monospace" font-size="10">NAND MUX</text>' +
      '<path d="M450,120 L484,120" stroke="' + active + '" stroke-width="2.5"/>' +
      // Output Wire
      '<path d="M548,120 L604,120" stroke="' + strokeY + '" stroke-width="3" marker-end="url(#arr)"/>' +
      // Output Register Box
      '<rect x="612" y="34" width="188" height="82" rx="8" fill="#141720" stroke="' + strokeY + '" stroke-width="1.5"/>' +
      '<text x="706" y="55" text-anchor="middle" fill="#9aa2b4" font-family="monospace" font-size="11">OUTPUT Y[3:0] · ' + opMeta.mnemonic + "</text>" +
      '<text x="706" y="81" text-anchor="middle" fill="' + (valY ? active : "#9aa2b4") + '" font-family="monospace" font-size="20" font-weight="bold">' + bitsToBinStr(yBits) + " (0x" + valY.toString(16).toUpperCase() + ")</text>" +
      '<text x="706" y="103" text-anchor="middle" fill="' + hi + '" font-family="monospace" font-size="11">C:' + outs.FLAG_C + "  Z:" + outs.FLAG_Z + "  N:" + outs.FLAG_N + "  V:" + outs.FLAG_V + "</text>" +
      // D-Latch Accumulator Box
      '<rect x="612" y="136" width="188" height="72" rx="8" fill="#141720" stroke="#2c3242"/>' +
      '<text x="706" y="158" text-anchor="middle" fill="#9aa2b4" font-family="monospace" font-size="11">D-LATCH ACCUMULATOR</text>' +
      '<text x="706" y="182" text-anchor="middle" fill="' + active + '" font-family="monospace" font-size="16" font-weight="bold">' + bitsToBinStr(accBits) + " (" + Core.bits4ToInt(accBits) + ")</text>" +
      '<text x="706" y="198" text-anchor="middle" fill="#6b7280" font-family="monospace" font-size="9">4 × 5-NAND GATED LATCHES</text>' +
      '<path d="M706,116 L706,136" stroke="#475569" stroke-width="1.5" stroke-dasharray="3 2"/>' +
      "</svg>";

    document.getElementById("aluSchematic").innerHTML = svg;
  }

  // ALU Buttons
  document.getElementById("btnCin").addEventListener("click", () => {
    state.cin = state.cin ? 0 : 1;
    evaluateALU();
  });
  document.getElementById("btnRandom").addEventListener("click", () => {
    state.a = Core.intToBits4(Math.floor(Math.random() * 16));
    state.b = Core.intToBits4(Math.floor(Math.random() * 16));
    evaluateALU();
  });
  document.getElementById("btnClear").addEventListener("click", () => {
    state.a = [0, 0, 0, 0];
    state.b = [0, 0, 0, 0];
    state.cin = 0;
    evaluateALU();
  });
  document.getElementById("btnClockPulse").addEventListener("click", () => {
    const o = state.lastResult.outputs;
    accumulator.pulse([o.Y0, o.Y1, o.Y2, o.Y3], 1);
    renderALU();
    renderChallenges();
  });
  document.getElementById("btnFeedA").addEventListener("click", () => {
    state.a = accumulator.read().slice();
    evaluateALU();
  });
  document.getElementById("btnResetAcc").addEventListener("click", () => {
    accumulator.reset();
    renderALU();
    renderChallenges();
  });

  // ── Gate Lab ──────────────────────────────────────────────────────────────
  function renderGateLab() {
    const selEl = document.getElementById("gateSelector");
    selEl.innerHTML = "";
    GATE_LIBRARY.forEach((g) => {
      const btn = document.createElement("button");
      btn.className = "gate-chip" + (g.id === state.selectedGate ? " active" : "");
      btn.textContent = g.id;
      btn.addEventListener("click", () => {
        state.selectedGate = g.id;
        state.gateInputs = {};
        renderGateLab();
      });
      selEl.appendChild(btn);
    });

    const meta = GATE_LIBRARY.find((g) => g.id === state.selectedGate);
    const circuit = Core.buildGateCircuit(state.selectedGate);
    circuit.inputs.forEach((inp) => {
      if (state.gateInputs[inp.name] === undefined) state.gateInputs[inp.name] = 0;
    });

    const res = circuit.evaluate(state.gateInputs);
    document.getElementById("gateTitle").textContent = state.selectedGate.replace("_", " ");
    document.getElementById("gateStats").textContent =
      circuit.nandCount + " NANDs · Depth " + circuit.maxDepth;
    document.getElementById("gateExplain").textContent = meta.desc;

    const inEl = document.getElementById("gateInputs");
    inEl.innerHTML = "";
    circuit.inputs.forEach((inp) => {
      const v = state.gateInputs[inp.name];
      const b = document.createElement("button");
      b.className = "bit-btn" + (v ? " on" : "");
      b.innerHTML = "<small>" + inp.name + "</small><strong>" + v + "</strong>";
      b.addEventListener("click", () => {
        state.gateInputs[inp.name] = v ? 0 : 1;
        renderGateLab();
      });
      inEl.appendChild(b);
    });

    const outEl = document.getElementById("gateOutputs");
    outEl.innerHTML = "";
    circuit.outputs.forEach((o) => {
      const v = res.outputs[o.name];
      const d = document.createElement("div");
      d.className = "led" + (v ? " on" : "");
      d.innerHTML = "<small>" + o.name + "</small><strong>" + v + "</strong>";
      outEl.appendChild(d);
    });

    // Gate-by-gate trace
    const traceEl = document.getElementById("gateTrace");
    traceEl.innerHTML = "";
    circuit.gates.forEach((g) => {
      const va = res.wires[g.a];
      const vb = res.wires[g.b];
      const vo = res.wires[g.out];
      const row = document.createElement("div");
      row.className = "trace-row" + (vo ? " hi" : "");
      row.innerHTML =
        "<span>g" + g.id + " (" + g.label + "): NAND(" + circuit.wires[g.a].name + "=" + va + ", " +
        circuit.wires[g.b].name + "=" + vb + ")</span><strong>&rarr; " + vo + "</strong>";
      traceEl.appendChild(row);
    });

    // Truth Table
    const rows = Netlist.generateTruthTable(circuit);
    document.getElementById("ttCount").textContent = rows.length + " rows";
    const table = document.getElementById("truthTable");
    const inCols = circuit.inputs.map((i) => i.name);
    const outCols = circuit.outputs.map((o) => o.name);
    let html = "<thead><tr>" +
      inCols.map((c) => "<th>" + c + "</th>").join("") +
      outCols.map((c) => "<th style='color:#f4c868'>" + c + "</th>").join("") +
      "</tr></thead><tbody>";
    rows.forEach((r) => {
      const match = inCols.every((c) => r.inputs[c] === state.gateInputs[c]);
      html += "<tr class='" + (match ? "active-row" : "") + "'>" +
        inCols.map((c) => "<td>" + r.inputs[c] + "</td>").join("") +
        outCols.map((c) => "<td><strong>" + r.outputs[c] + "</strong></td>").join("") +
        "</tr>";
    });
    html += "</tbody>";
    table.innerHTML = html;
  }

  // ── Netlist & Verilog Exporter ────────────────────────────────────────────
  function initExporter() {
    const sel = document.getElementById("exportCircuitSelect");
    const options = [{ id: "ALU_4BIT", label: "TapeForge 4-Bit ALU (346 NANDs)" }].concat(
      GATE_LIBRARY.map((g) => ({ id: g.id, label: g.id }))
    );
    options.forEach((o) => {
      const opt = document.createElement("option");
      opt.value = o.id;
      opt.textContent = o.label;
      sel.appendChild(opt);
    });

    const refresh = () => {
      const id = sel.value;
      const fmt = document.getElementById("exportFormatSelect").value;
      const circuit = id === "ALU_4BIT" ? alu : Core.buildGateCircuit(id);
      const jsonObj = Netlist.toTapeOutJSON(circuit);
      const text = fmt === "verilog"
        ? Netlist.toStructuralVerilog(circuit)
        : JSON.stringify(jsonObj, null, 2);

      document.getElementById("exportMeta").innerHTML =
        "<span>Circuit: " + circuit.name + "</span>" +
        "<span>NAND Gates: " + circuit.nandCount + "</span>" +
        "<span>Critical Depth: " + circuit.maxDepth + "</span>" +
        "<span>Checksum: " + jsonObj.checksum + "</span>";
      document.getElementById("exportPreview").textContent = text;
    };

    sel.addEventListener("change", refresh);
    document.getElementById("exportFormatSelect").addEventListener("change", refresh);

    document.getElementById("btnCopyExport").addEventListener("click", () => {
      const text = document.getElementById("exportPreview").textContent;
      navigator.clipboard.writeText(text).then(() => {
        const b = document.getElementById("btnCopyExport");
        b.textContent = "Copied!";
        setTimeout(() => { b.textContent = "Copy"; }, 1400);
      });
    });

    document.getElementById("btnDownloadExport").addEventListener("click", () => {
      const id = sel.value.toLowerCase();
      const fmt = document.getElementById("exportFormatSelect").value;
      const text = document.getElementById("exportPreview").textContent;
      const ext = fmt === "verilog" ? "v" : "json";
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tapeforge_" + id + "." + ext;
      a.click();
      URL.revokeObjectURL(url);
    });

    refresh();
  }

  // ── Hardware Challenges ───────────────────────────────────────────────────
  function renderChallenges() {
    CHALLENGES.forEach((c) => {
      if (state.lastResult && c.check(state, state.lastResult)) {
        state.solved.add(c.id);
      }
    });
    document.getElementById("challengeProgress").textContent =
      state.solved.size + " / " + CHALLENGES.length + " Solved";

    const list = document.getElementById("challengeList");
    list.innerHTML = "";
    CHALLENGES.forEach((c) => {
      const ok = state.solved.has(c.id);
      const div = document.createElement("div");
      div.className = "challenge-item" + (ok ? " solved" : "");
      div.innerHTML =
        "<div><h3>" + c.title + "</h3><p>" + c.desc + "</p></div>" +
        "<span class='badge " + (ok ? "gold" : "") + "'>" + (ok ? "VERIFIED ON NAND" : "PENDING") + "</span>";
      list.appendChild(div);
    });
  }

  // Boot
  evaluateALU();
  renderGateLab();
  initExporter();
})();
