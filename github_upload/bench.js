#!/usr/bin/env node
// bench.cpp をビルドして、1 本だけ動かした場合と、何本か同時に動かした場合の時間を測る
//
// 使い方 (ahc フォルダで):
//   node bench.js            1 本ずつ 5 回 + 4 本同時 + 8 本同時
//   node bench.js 2 4 6      同時に動かす本数を指定
//   node bench.js --gxx g++  PATH の g++ (C:\tools\mingw64) で測る (比較用)
//
// 同時に動かしたときの値は、pahcer が並列でテストするときの状況に近い
// (pahcer_config.toml の threads = 0 は物理コア数 = このPCでは 8 本同時)

"use strict";
const fs = require("fs");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const DIR = __dirname;
const SRC = path.join(DIR, "bench.cpp");
const EXE = path.join(DIR, process.platform === "win32" ? "bench.exe" : "bench");
const SEQ_RUNS = 5;

// AtCoder のコードテスト (C++23 GCC 15.2.0) で測った値 (2026-12-06、3 回の中央値)
const ATCODER = { rng_small: 269.8, mem_large: 266.3, exp_float: 246.8, TOTAL: 783.7 };
const KEYS = ["rng_small", "mem_large", "exp_float", "TOTAL"];
const PAR_ROUNDS = 2;

const argv = process.argv.slice(2);
// 既定は new_contest.js と同じ WinLibs (UCRT 版) の g++。--gxx g++ で PATH の g++ と比べられる
const GXX_UCRT = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages",
  "BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe", "mingw64", "bin", "g++.exe");
let GXX = fs.existsSync(GXX_UCRT) ? GXX_UCRT : "g++";
const gi = argv.indexOf("--gxx");
if (gi >= 0) {
  GXX = argv[gi + 1];
  argv.splice(gi, 2);
}
const parallels = argv.map(Number).filter((n) => n >= 2);
if (parallels.length === 0) parallels.push(4, 8);

function runOnce() {
  return new Promise((resolve, reject) => {
    const p = spawn(EXE, [], { stdio: ["ignore", "pipe", "inherit"] });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", () => {
      const r = {};
      for (const k of KEYS) {
        const m = out.match(new RegExp(k + "\\s+([\\d.]+)"));
        if (!m) return reject(new Error("bench の出力を読めませんでした:\n" + out));
        r[k] = Number(m[1]);
      }
      resolve(r);
    });
  });
}

function stats(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return { med: mid, min: s[0], max: s[s.length - 1] };
}

const f = (v) => v.toFixed(0).padStart(6);
const ratio = (v, k) => (v / ATCODER[k]).toFixed(2) + " 倍";

function row(label, results) {
  const xs = results.map((r) => r.TOTAL);
  const { med, min, max } = stats(xs);
  console.log(`${label.padEnd(10)} TOTAL 中央値 ${f(med)} ms (AtCoder の ${ratio(med, "TOTAL")})` +
              `   最小 ${f(min)}  最大 ${f(max)}  (${xs.length} 回)`);
}

async function main() {
  if (!fs.existsSync(SRC)) throw new Error(`${SRC} が見つかりません`);
  const v = spawnSync(GXX, ["--version"], { encoding: "utf-8" });
  if (v.error) throw new Error(`コンパイラが見つかりません: ${GXX}`);
  console.log(`コンパイラ: ${GXX}\n  ${v.stdout.split(/\r?\n/)[0]}`);
  console.log("ビルド中: g++ -std=gnu++23 -O2 -static bench.cpp");
  // -static: 別の MinGW の DLL を拾って混ざらないように、必要なものを exe に埋め込む
  const b = spawnSync(GXX, ["-std=gnu++23", "-O2", "-static", "-o", EXE, SRC], { stdio: "inherit" });
  if (b.error || b.status !== 0) throw new Error("ビルドに失敗しました");

  console.log("準備運転 (初回はウイルス対策のスキャンで遅くなるので捨てる)...");
  await runOnce();

  console.log(`1 本ずつ ${SEQ_RUNS} 回...`);
  const seq = [];
  for (let i = 0; i < SEQ_RUNS; i++) seq.push(await runOnce());

  const par = {};
  for (const n of parallels) {
    console.log(`${n} 本同時 x ${PAR_ROUNDS} 回...`);
    par[n] = [];
    for (let r = 0; r < PAR_ROUNDS; r++) {
      const ts = await Promise.all(Array.from({ length: n }, runOnce));
      par[n].push(...ts);
    }
  }

  console.log("\n===== 1 本ずつの内訳 (中央値) =====");
  for (const k of KEYS) {
    const med = stats(seq.map((r) => r[k])).med;
    console.log(`  ${k.padEnd(10)} ${f(med)} ms   AtCoder ${f(ATCODER[k])} ms   → ${ratio(med, k)}`);
  }
  console.log("\n===== 並列で動かしたとき =====");
  row("1 本ずつ", seq);
  for (const n of parallels) row(`${n} 本同時`, par[n]);
  console.log("\n(「〇倍」は AtCoder より何倍時間がかかるか。1 より大きいと手元のほうが遅い)");
}

main().catch((e) => {
  console.error("[エラー] " + e.message);
  process.exit(1);
});
