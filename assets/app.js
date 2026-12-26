/**
 * TapeForge v2.0 — Silicon EDA Workbench UI Controller
 * Zero external dependencies.
 */
(function () {
  "use strict";

  var Core = window.TapeForgeCore;
  var Opcodes = window.TapeForgeOpcodes;
  var Netlist = window.TapeForgeNetlist;
  var Timing = window.TapeForgeTiming;
  var Fault = window.TapeForgeFault;
  var CPU = window.TapeForgeCPU;

  var rca = Core.buildALU8Bit({ arch: "ripple" });
  var cla = Core.buildALU8Bit({ arch: "cla" });
  var sta = Timing.compare(rca, cla);
  var cpu = new CPU.TF8({ arch: "cla" });

  var state = {
    arch: "cla",
    a: 42,
    b: 17,
    cin: 0,
    op: 0,
    heat: Object.create(null),
  };

  function $(id) { return document.getElementById(id); }

  // Tabs
  document.querySelectorAll(".tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (t) { t.classList.remove("active"); });
      document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
      btn.classList.add("active");
      $("view-" + btn.dataset.view).classList.add("active");
      if (btn.dataset.view === "timing") renderSTA();
      if (btn.dataset.view === "floor") renderFloorplan();
      if (btn.dataset.view === "export") refreshExport();
    });
  });

  // Header
  $("headerStats").textContent =
    "Ripple " + rca.nandCount + "N / d" + rca.maxDepth +
    "  ·  CLA " + cla.nandCount + "N / d" + cla.maxDepth +
    "  ·  STA +" + sta.speedup + "x";

  // ── ALU Studio ────────────────────────────────────────────────────────────
  function activeAlu() { return state.arch === "cla" ? cla : rca; }

  function renderALU() {
    var alu = activeAlu();
    var res = alu.evaluate(Core.makeAluInput(state.a, state.b, state.cin, state.op));
    var out = Core.readAluOutput(res);
    var meta = Opcodes.getOpcode(state.op);

    $("readA").textContent = "0x" + state.a.toString(16).toUpperCase().padStart(2, "0") + " (" + state.a + ")";
    $("readB").textContent = "0x" + state.b.toString(16).toUpperCase().padStart(2, "0") + " (" + state.b + ")";
    $("sliderA").value = String(state.a);
    $("sliderB").value = String(state.b);
    $("btnCin").textContent = "Cin: " + state.cin;
    $("btnCin").classList.toggle("on", state.cin === 1);
    $("opDesc").textContent = meta.formula + " — " + meta.desc;
    $("aluMeta").textContent = alu.nandCount + " NANDs · depth " + alu.maxDepth;
    $("outY").textContent = "0x" + out.y.toString(16).toUpperCase().padStart(2, "0");
    $("outU").textContent = String(out.y);
    $("outS").textContent = String(Core.intToSigned8(out.y));
    $("outBin").textContent = out.y.toString(2).padStart(8, "0");

    var flags = [
      { k: "c", l: "C" }, { k: "z", l: "Z" }, { k: "n", l: "N" }, { k: "v", l: "V" }, { k: "p", l: "P" }
    ];
    $("aluFlags").innerHTML = flags.map(function (f) {
      return '<div class="flag-pill' + (out[f.k] ? " on" : "") + '">' + f.l + "=" + out[f.k] + "</div>";
    }).join("");

    $("archCompare").innerHTML =
      "<span>Ripple: " + rca.nandCount + "N / d" + rca.maxDepth + " / " + sta.ripple.fmax["7nm"].mhz + " MHz @7nm</span>" +
      "<span>CLA: " + cla.nandCount + "N / d" + cla.maxDepth + " / " + sta.cla.fmax["7nm"].mhz + " MHz @7nm</span>" +
      "<span>Speedup: " + sta.speedup + "x</span>";

    // Track heat
    var blocks = {};
    for (var i = 0; i < alu.gates.length; i++) {
      var blk = alu.gates[i].block || "CORE";
      blocks[blk] = (blocks[blk] || 0) + 1;
    }
    // Approximate toggle heat from result activity
    Object.keys(blocks).forEach(function (b) {
      state.heat[b] = (state.heat[b] || 0) + (out.y & 1) + out.c + out.z;
    });
  }

  function buildOpcodeGrid() {
    var grid = $("opcodeGrid");
    grid.innerHTML = "";
    Opcodes.OPCODES.forEach(function (op) {
      var b = document.createElement("button");
      b.className = "op-btn" + (op.code === state.op ? " active" : "");
      b.innerHTML = op.mnemonic + "<small>" + op.bits + "</small>";
      b.addEventListener("click", function () {
        state.op = op.code;
        state.cin = op.defaultCin;
        buildOpcodeGrid();
        renderALU();
      });
      grid.appendChild(b);
    });
  }

  $("archRipple").addEventListener("click", function () {
    state.arch = "ripple";
    $("archRipple").classList.add("active");
    $("archCla").classList.remove("active");
    renderALU();
  });
  $("archCla").addEventListener("click", function () {
    state.arch = "cla";
    $("archCla").classList.add("active");
    $("archRipple").classList.remove("active");
    renderALU();
  });
  $("sliderA").addEventListener("input", function (e) { state.a = +e.target.value; renderALU(); });
  $("sliderB").addEventListener("input", function (e) { state.b = +e.target.value; renderALU(); });
  $("btnCin").addEventListener("click", function () { state.cin ^= 1; renderALU(); });
  $("btnRandAlu").addEventListener("click", function () {
    state.a = (Math.random() * 256) | 0;
    state.b = (Math.random() * 256) | 0;
    renderALU();
  });

  // ── CPU / Assembler ───────────────────────────────────────────────────────
  function loadDemo(key) {
    var demo = CPU.DEMO_SOURCES[key];
    if (!demo) return;
    $("asmSource").value = demo.source;
    assembleAndLoad();
  }

  function fillDemoSelect() {
    var sel = $("demoSelect");
    Object.keys(CPU.DEMO_SOURCES).forEach(function (k) {
      var opt = document.createElement("option");
      opt.value = k;
      opt.textContent = CPU.DEMO_SOURCES[k].title;
      sel.appendChild(opt);
    });
    sel.addEventListener("change", function () { loadDemo(sel.value); });
  }

  function assembleAndLoad() {
    var src = $("asmSource").value;
    var asm = CPU.assemble(src);
    var err = $("asmErrors");
    if (!asm.ok) {
      err.hidden = false;
      err.textContent = asm.errors.join("\n");
      $("asmStatus").textContent = "Assemble failed";
      $("asmStatus").className = "badge bad";
      return;
    }
    err.hidden = true;
    cpu = new CPU.TF8({ arch: "cla" });
    cpu.loadProgram(asm.words);
    $("asmStatus").textContent = asm.words.length + " words";
    $("asmStatus").className = "badge gold";
    renderCPU();
  }

  function renderCPU() {
    $("cpuCycles").textContent = cpu.cycles + " cycles · " + cpu.nandEvals.toLocaleString() + " NANDs";
    $("pcReadout").textContent = "PC=" + cpu.pc + (cpu.halted ? " [HLT]" : "");
    $("regGrid").innerHTML = [0, 1, 2, 3].map(function (i) {
      return '<div class="reg-box"><span class="lbl">R' + i + '</span><strong>0x' +
        cpu.regs[i].toString(16).toUpperCase().padStart(2, "0") + "</strong></div>";
    }).join("");
    var fl = [
      { k: "c", l: "C" }, { k: "z", l: "Z" }, { k: "n", l: "N" }, { k: "v", l: "V" }, { k: "p", l: "P" }
    ];
    $("cpuFlags").innerHTML = fl.map(function (f) {
      return '<div class="flag-pill' + (cpu.flags[f.k] ? " on" : "") + '">' + f.l + "=" + cpu.flags[f.k] + "</div>";
    }).join("");

    var html = "";
    for (var i = 0; i < cpu.program.length; i++) {
      var cls = i === cpu.pc ? ' class="pc"' : "";
      html += "<div" + cls + ">" + i.toString().padStart(3, "0") + ": " +
        CPU.disassembleWord(cpu.program[i]) + "</div>";
    }
    $("disasmView").innerHTML = html;

    var ram = "";
    for (var r = 0; r < 64; r += 8) {
      var line = r.toString(16).padStart(2, "0") + ":";
      for (var c = 0; c < 8; c++) {
        line += " " + cpu.ram[r + c].toString(16).toUpperCase().padStart(2, "0");
      }
      ram += line + "\n";
    }
    $("ramView").textContent = ram;
  }

  $("btnAssemble").addEventListener("click", assembleAndLoad);
  $("btnStep").addEventListener("click", function () { cpu.step(); renderCPU(); });
  $("btnRun").addEventListener("click", function () { cpu.run(5000); renderCPU(); });
  $("btnResetCpu").addEventListener("click", function () { cpu.reset(); renderCPU(); });

  // ── Floorplan ─────────────────────────────────────────────────────────────
  function renderFloorplan() {
    var alu = cla;
    var counts = Object.create(null);
    for (var i = 0; i < alu.gates.length; i++) {
      var b = alu.gates[i].block || "CORE";
      counts[b] = (counts[b] || 0) + 1;
    }
    var blocks = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; });
    var maxC = counts[blocks[0]] || 1;
    var maxH = 1;
    blocks.forEach(function (b) { if ((state.heat[b] || 0) > maxH) maxH = state.heat[b]; });

    var svg = '<svg viewBox="0 0 900 320" xmlns="http://www.w3.org/2000/svg">';
    svg += '<rect width="900" height="320" rx="12" fill="#0a0c12" stroke="#262b3a"/>';
    svg += '<text x="20" y="28" fill="#f4c868" font-family="monospace" font-size="14" font-weight="bold">TF-8 SILICON DIE · CLA ALU MACRO FLOORPLAN</text>';
    svg += '<text x="20" y="48" fill="#8b93a7" font-family="monospace" font-size="11">Gate count sizing · toggle heat from live execution</text>';

    var x = 20, y = 70, rowH = 0;
    blocks.forEach(function (name) {
      var w = Math.max(90, Math.round((counts[name] / maxC) * 260));
      var h = 54;
      if (x + w > 880) { x = 20; y += rowH + 12; rowH = 0; }
      rowH = Math.max(rowH, h);
      var heat = (state.heat[name] || 0) / maxH;
      var r = Math.round(40 + heat * 180);
      var g = Math.round(30 + (1 - heat) * 40);
      var bl = Math.round(20 + (1 - heat) * 30);
      var fill = "rgb(" + r + "," + g + "," + bl + ")";
      svg += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="8" fill="' + fill + '" stroke="#e5b84b" stroke-opacity="0.5"/>';
      svg += '<text x="' + (x + 10) + '" y="' + (y + 22) + '" fill="#e8eaef" font-family="monospace" font-size="11" font-weight="bold">' + name + "</text>";
      svg += '<text x="' + (x + 10) + '" y="' + (y + 40) + '" fill="#f4c868" font-family="monospace" font-size="10">' + counts[name] + " NAND · heat " + (state.heat[name] || 0) + "</text>";
      x += w + 10;
    });

    // Power estimate
    var toggles = 0;
    Object.keys(state.heat).forEach(function (k) { toggles += state.heat[k]; });
    var alpha = Math.min(1, toggles / 500);
    var C = alu.nandCount * 2e-15;
    var V = 0.8, f = sta.cla.fmax["7nm"].mhz * 1e6;
    var pDyn = alpha * C * V * V * f * 1e6; // uW-ish educational
    $("powerMeta").innerHTML =
      "<span>Total NANDs: " + alu.nandCount + "</span>" +
      "<span>Σ toggles: " + toggles + "</span>" +
      "<span>α≈" + alpha.toFixed(3) + "</span>" +
      "<span>P_dyn≈" + pDyn.toFixed(2) + " µW @7nm model</span>";

    svg += "</svg>";
    $("floorplanSvg").innerHTML = svg;
  }

  $("btnHeatPulse").addEventListener("click", function () {
    for (var i = 0; i < 32; i++) {
      state.a = (Math.random() * 256) | 0;
      state.b = (Math.random() * 256) | 0;
      state.op = (Math.random() * 16) | 0;
      var alu = cla;
      var res = alu.evaluate(Core.makeAluInput(state.a, state.b, state.cin, state.op), {
        prevWires: state._prevWires || null,
        blockToggles: state.heat,
      });
      state._prevWires = res.wires;
    }
    renderFloorplan();
    renderALU();
  });

  // ── STA & Waveforms ───────────────────────────────────────────────────────
  function renderSTA() {
    $("staBadge").textContent = "CLA " + sta.speedup + "x faster path";
    var nodes = ["180nm", "65nm", "28nm", "7nm"];
    var html = '<table style="width:100%;font-family:var(--mono);font-size:12px;border-collapse:collapse">';
    html += "<tr><th></th><th>NANDs</th><th>Depth</th>";
    nodes.forEach(function (n) { html += "<th>" + n + "</th>"; });
    html += "</tr>";
    [["Ripple", sta.ripple], ["CLA", sta.cla]].forEach(function (row) {
      html += "<tr><td style='padding:6px;border-bottom:1px solid #262b3a;color:#f4c868'>" + row[0] + "</td>";
      html += "<td style='padding:6px;border-bottom:1px solid #262b3a;text-align:center'>" + row[1].nandCount + "</td>";
      html += "<td style='padding:6px;border-bottom:1px solid #262b3a;text-align:center'>" + row[1].maxDepth + "</td>";
      nodes.forEach(function (n) {
        html += "<td style='padding:6px;border-bottom:1px solid #262b3a;text-align:center'>" + row[1].fmax[n].mhz + " MHz</td>";
      });
      html += "</tr>";
    });
    html += "</table>";
    $("staTable").innerHTML = html;

    var path = sta.cla.criticalPath.slice(-24);
    $("critPath").innerHTML = path.map(function (g) {
      return '<div class="trace-row"><span>g' + g.id + " [" + g.block + "] " + g.label + '</span><strong>d' + g.depth + "</strong></div>";
    }).join("");
  }

  function renderWave() {
    var samples = cpu.trace;
    if (!samples.length) {
      $("waveSvg").innerHTML = '<p class="muted">Run a TF-ASM program first to capture waveforms.</p>';
      return;
    }
    var sigs = ["CLK", "PC", "R0", "R1", "ALU_OUT", "C", "Z", "N", "V"];
    var W = 860, rowH = 28, H = 40 + sigs.length * rowH;
    var n = Math.min(samples.length, 64);
    var start = Math.max(0, samples.length - n);
    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="http://www.w3.org/2000/svg">';
    svg += '<rect width="' + W + '" height="' + H + '" rx="8" fill="#090b10" stroke="#262b3a"/>';
    for (var s = 0; s < sigs.length; s++) {
      var y0 = 30 + s * rowH;
      svg += '<text x="8" y="' + (y0 + 14) + '" fill="#8b93a7" font-family="monospace" font-size="10">' + sigs[s] + "</text>";
      var pts = "";
      var bitSig = (sigs[s] === "CLK" || sigs[s].length === 1);
      for (var i = 0; i < n; i++) {
        var val = samples[start + i].signals[sigs[s]] || 0;
        var x = 70 + i * ((W - 90) / n);
        var y;
        if (bitSig) y = y0 + (val ? 4 : 20);
        else y = y0 + 20 - Math.min(20, (val / 255) * 20);
        pts += (i === 0 ? "M" : "L") + x + " " + y + " ";
      }
      svg += '<path d="' + pts + '" fill="none" stroke="' + (bitSig ? "#38d9c0" : "#e5b84b") + '" stroke-width="1.5"/>';
    }
    svg += "</svg>";
    $("waveSvg").innerHTML = svg;
  }

  $("btnWaveRefresh").addEventListener("click", renderWave);

  // ── Fault & Formal ────────────────────────────────────────────────────────
  $("btnInjectFault").addEventListener("click", function () {
    var gid = Math.max(0, Math.min(cla.nandCount - 1, +$("faultGate").value || 0));
    var sa = +$("faultStuck").value;
    var r = Fault.detectFault(cla, gid, sa, Fault.generateVectors({}));
    if (r.detected) {
      $("faultResult").textContent =
        "DETECTED SA" + sa + " on gate g" + gid + " (" + cla.gates[gid].label + " / " + cla.gates[gid].block + ")\n" +
        "First failing vector #" + r.vectorIndex + "\n" +
        "Golden Y=0x" + r.golden.y.toString(16) + " flags CZNVp=" + [r.golden.c, r.golden.z, r.golden.n, r.golden.v, r.golden.p].join("") + "\n" +
        "Faulty Y=0x" + r.faulty.y.toString(16) + " flags CZNVp=" + [r.faulty.c, r.faulty.z, r.faulty.n, r.faulty.v, r.faulty.p].join("");
    } else {
      $("faultResult").textContent = "MASKED: SA" + sa + " on g" + gid + " produced no output difference on the ATPG vector set.";
    }
  });

  $("btnCoverage").addEventListener("click", function () {
    $("covBadge").textContent = "Running…";
    setTimeout(function () {
      var cov = Fault.coverageSweep(cla, { sampleSize: 32, stuckAts: [0, 1] });
      $("covBadge").textContent = cov.coverage + "% (" + cov.detected + "/" + cov.total + ")";
      $("covBadge").className = "badge gold";
      $("faultResult").textContent =
        "ATPG sample sweep over " + cov.total + " fault sites, " + cov.vectorCount + " vectors\n" +
        "Detected: " + cov.detected + " | Masked: " + cov.masked + " | Coverage: " + cov.coverage + "%";
    }, 20);
  });

  $("btnFormal").addEventListener("click", function () {
    $("formalResult").textContent = "Proving…";
    setTimeout(function () {
      var eq = Fault.formalEquivalence(rca, cla);
      $("formalResult").textContent =
        (eq.equivalent ? "EQUIVALENT ✓" : "MISMATCH ✗") + "\n" +
        "Vectors: " + eq.vectors + "\n" +
        "Mismatches: " + eq.mismatches + "\n" +
        "Ripple " + rca.nandCount + "N/d" + rca.maxDepth + " ≡ CLA " + cla.nandCount + "N/d" + cla.maxDepth;
    }, 20);
  });

  // ── EDA Export ────────────────────────────────────────────────────────────
  function refreshExport() {
    var arch = $("exportArch").value;
    var fmt = $("exportFmt").value;
    var circuit = arch === "ripple" ? rca : cla;
    var text = "";
    var name = circuit.name;
    if (fmt === "verilog") text = Netlist.toStructuralVerilog(circuit);
    else if (fmt === "tb") {
      var vecs = [];
      for (var i = 0; i < 8; i++) {
        var inp = Core.makeAluInput((i * 37) & 255, (i * 91) & 255, i & 1, i % 16);
        vecs.push({ inputs: inp, outputs: circuit.evaluate(inp).outputs });
      }
      text = Netlist.toTestbench(circuit, vecs);
    } else if (fmt === "blif") text = Netlist.toBLIF(circuit);
    else if (fmt === "json") text = JSON.stringify(Netlist.toGateGraphJSON(circuit), null, 2);
    else if (fmt === "manifest") text = JSON.stringify(Netlist.toTapeOutManifest(circuit, { formal: "equivalent", tests: 5735 }), null, 2);
    else if (fmt === "vcd") {
      if (!cpu.trace.length) {
        var asm = CPU.assemble(CPU.DEMO_SOURCES.multiply.source);
        var tmp = new CPU.TF8({ arch: "cla" });
        tmp.loadProgram(asm.words);
        tmp.run(100);
        text = Netlist.toVCD(tmp.trace, { CLK: 1, PC: 8, R0: 8, R1: 8, R2: 8, R3: 8, ALU_OUT: 8, C: 1, Z: 1, N: 1, V: 1, P: 1 });
      } else {
        text = Netlist.toVCD(cpu.trace, { CLK: 1, PC: 8, R0: 8, R1: 8, R2: 8, R3: 8, ALU_OUT: 8, C: 1, Z: 1, N: 1, V: 1, P: 1 });
      }
    }
    $("exportMeta").innerHTML =
      "<span>" + name + "</span><span>" + circuit.nandCount + " NANDs</span><span>depth " + circuit.maxDepth + "</span><span>" + text.length + " bytes</span>";
    $("exportPreview").textContent = text;
  }

  $("exportArch").addEventListener("change", refreshExport);
  $("exportFmt").addEventListener("change", refreshExport);
  $("btnCopyEx").addEventListener("click", function () {
    navigator.clipboard.writeText($("exportPreview").textContent).then(function () {
      $("btnCopyEx").textContent = "Copied!";
      setTimeout(function () { $("btnCopyEx").textContent = "Copy"; }, 1200);
    });
  });
  $("btnDlEx").addEventListener("click", function () {
    var fmt = $("exportFmt").value;
    var ext = { verilog: "v", tb: "v", blif: "blif", json: "json", manifest: "json", vcd: "vcd" }[fmt] || "txt";
    var blob = new Blob([$("exportPreview").textContent], { type: "text/plain;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "tapeforge_" + $("exportArch").value + "." + ext;
    a.click();
  });

  // Boot
  buildOpcodeGrid();
  renderALU();
  fillDemoSelect();
  loadDemo("fibonacci");
  renderSTA();
  renderFloorplan();
})();
