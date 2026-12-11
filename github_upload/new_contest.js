#!/usr/bin/env node
// AHC のコンテスト用フォルダを 1 コマンドで準備するスクリプト
//
// 使い方 (ahc フォルダで実行):
//   node new_contest.js ahc075 max 配布ツールのzip
//   node new_contest.js ahc075 min 配布ツールのzip      (スコアが小さいほど良い問題)
//   node new_contest.js ahc075 max 配布ツールのzip -i   (インタラクティブ問題)
//   node new_contest.js ahc075 max                      (zip は後で自分で展開する場合)
//
// 最初に 1 回だけ (pahcer-studio のひな形を作る):
//   node new_contest.js --make-template ahc074\pahcer-studio
//
// やること:
//   1. ahc075\ フォルダと tools\ を作る
//   2. zip を tools\ に展開して (1 段深くても直す)、cargo build --release する
//   3. main.cpp を用意する (template\main.cpp があればそれをコピー、なければ空)
//   4. pahcer init を実行して、ビルド設定を COMPILE_ARGS に書き換える
//   5. template\optuna があれば ahc075\optuna にコピーする
//   6. template\pahcer-studio を ahc075\pahcer-studio にコピーする
//
// このスクリプトは Node.js だけで動きます (pahcer-studio 用に入れたもの)。

"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

// ===== 設定 (必要に応じて書き換える) =====================================

// 使う g++ (WinLibs の UCRT 版)。PATH の先頭にある C:\tools\mingw64 の g++ は
// exp や log が古い x87 命令の実装で遅い (AtCoder の約 6 倍) ので、こちらをフルパスで使う
const GXX_UCRT = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WinGet", "Packages",
  "BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe", "mingw64", "bin", "g++.exe");
const GXX = (fs.existsSync(GXX_UCRT) ? GXX_UCRT : "g++").replace(/\\/g, "/");

// ACL (atcoder/) と Boost (boost/) が入っているフォルダ
const LIB_DIR = path.join(os.homedir(), "CLionProjects", "clion_cpp").replace(/\\/g, "/");

// pahcer の並列数と、手元での制限時間の倍率 (bench.js で測った値、2026-12-06)
//   4 本同時で AtCoder の約 1.18 倍遅い → 1.2 倍
//   8 本にするなら THREADS = 8, LOCAL_TIME_SCALE = 1.8 (8 本同時で約 1.77 倍)
const THREADS = 4;
const LOCAL_TIME_SCALE = 1.2;

// g++ に渡す引数
//   -std=gnu++23         : AtCoder と同じ C++23
//   -DLOCAL_TIME_SCALE   : 手元のときだけ制限時間を伸ばすための値 (コード側で使う場合のみ効く)
//   -static              : 別の MinGW の DLL を拾って動かなくなるのを防ぐ (必須)
//   --stack              : スタックを 256MB に広げる (深い再帰対策)
const COMPILE_ARGS = ["-std=gnu++23", "-O2", `-DLOCAL_TIME_SCALE=${LOCAL_TIME_SCALE}`, "-static",
                      "-Wl,--stack,268435456", "-I", LIB_DIR, "main.cpp"];

// pahcer-studio をコピーするときに除外するもの (コンテストごとのデータ)
const STUDIO_EXCLUDES = ["data", "analysis_data", "dist", "out", path.join("public", "visualizer")];

// ========================================================================

const ROOT = __dirname; // ahc フォルダ
const TEMPLATE_DIR = path.join(ROOT, "template");
const TEMPLATE_STUDIO = path.join(TEMPLATE_DIR, "pahcer-studio");
const IS_WIN = process.platform === "win32";

let createdDest = null; // 途中で失敗したときに案内するため

function fail(msg) {
  console.error(`\n[エラー] ${msg}`);
  if (createdDest) {
    console.error(`\n途中まで作った ${createdDest} を削除してから、もう一度実行してください。`);
  }
  process.exit(1);
}

function step(msg) {
  console.log(`\n== ${msg}`);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) return { ok: false, code: null, error: r.error };
  return { ok: r.status === 0, code: r.status };
}

function hasCommand(cmd) {
  const r = spawnSync(cmd, ["--version"], { stdio: "ignore" });
  return !r.error;
}

// ---- pahcer-studio のコピー ---------------------------------------------

function copyStudio(src, dst) {
  if (!fs.existsSync(path.join(src, "package.json"))) {
    fail(`${src} に pahcer-studio が見つかりません`);
  }
  const excludes = STUDIO_EXCLUDES.map((e) => path.join(src, e));
  if (IS_WIN) {
    // robocopy は Windows 標準。終了コード 0〜7 は成功
    const r = run("robocopy", [src, dst, "/E", "/MT:16", "/NFL", "/NDL", "/NJH", "/NJS", "/NP",
                               "/XD", ...excludes]);
    if (r.code === null || r.code >= 8) fail(`pahcer-studio のコピーに失敗しました (robocopy 終了コード ${r.code})`);
  } else {
    fs.cpSync(src, dst, {
      recursive: true,
      filter: (p) => !excludes.includes(path.resolve(p)),
    });
  }
  const electronOk = fs.existsSync(path.join(dst, "node_modules", "electron", "path.txt"));
  if (!electronOk) {
    console.log("  [注意] Electron が入っていません。pahcer-studio フォルダで次を実行してください:");
    console.log("         node node_modules\\electron\\install.js");
  }
}

function makeTemplate(srcArg) {
  if (!srcArg) fail("コピー元の pahcer-studio フォルダを指定してください (例: ahc074\\pahcer-studio)");
  const src = path.resolve(srcArg);
  if (fs.existsSync(TEMPLATE_STUDIO)) {
    fail(`${TEMPLATE_STUDIO} はすでにあります。作り直す場合は先にそのフォルダを削除してください`);
  }
  fs.mkdirSync(TEMPLATE_DIR, { recursive: true });
  step(`pahcer-studio のひな形を作成中 (1〜3分かかります)`);
  console.log(`  ${src}\n  -> ${TEMPLATE_STUDIO}`);
  copyStudio(src, TEMPLATE_STUDIO);
  console.log("\n完了しました。次からは node new_contest.js <名前> <max|min> <zip> でコンテストを準備できます。");
}

// ---- 配布ツールの展開 ----------------------------------------------------

function findCargoDir(dir, depth = 0) {
  if (fs.existsSync(path.join(dir, "Cargo.toml"))) return dir;
  if (depth >= 3) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && e.name !== "__MACOSX") {
      const found = findCargoDir(path.join(dir, e.name), depth + 1);
      if (found) return found;
    }
  }
  return null;
}

// zip を一時フォルダに展開して、Cargo.toml のあるフォルダを返す
// (コンテスト用フォルダを作る前に確認するため、ahc フォルダ直下に展開する)
function extractTools(zipArg, tmp) {
  const zip = path.resolve(zipArg);
  if (!fs.existsSync(zip)) fail(`zip が見つかりません: ${zip}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });

  // Windows 10 以降は tar.exe が標準で入っていて zip も展開できる
  let r = IS_WIN ? run("tar", ["-xf", zip, "-C", tmp]) : run("unzip", ["-q", zip, "-d", tmp]);
  if (!r.ok && IS_WIN) {
    const q = (s) => s.replace(/'/g, "''");
    r = run("powershell", ["-NoProfile", "-NonInteractive", "-Command",
      `Expand-Archive -LiteralPath '${q(zip)}' -DestinationPath '${q(tmp)}' -Force`]);
  }
  if (!r.ok) {
    fs.rmSync(tmp, { recursive: true, force: true });
    fail("zip の展開に失敗しました。zip を指定せずに実行して、手で tools フォルダに展開してください");
  }

  const cargoDir = findCargoDir(tmp);
  if (!cargoDir) {
    fs.rmSync(tmp, { recursive: true, force: true });
    fail("zip の中に Cargo.toml が見つかりません。「ローカル版」の zip か確認してください\n" +
         "  (Windows 用のコンパイル済みバイナリの zip ではなく、src と Cargo.toml が入っているほう)");
  }
  return cargoDir;
}

function moveTools(cargoDir, toolsDir, tmp) {
  for (const name of fs.readdirSync(cargoDir)) {
    fs.renameSync(path.join(cargoDir, name), path.join(toolsDir, name));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const nIn = fs.existsSync(path.join(toolsDir, "in")) ? fs.readdirSync(path.join(toolsDir, "in")).length : 0;
  console.log(`  tools に展開しました (入力ファイル ${nIn} 個)`);
}

// ---- pahcer_config.toml の書き換え --------------------------------------

function patchConfig(configPath) {
  let s = fs.readFileSync(configPath, "utf-8");
  const re = /(\[\[test\.compile_steps\]\]\s*\r?\n)program\s*=\s*"g\+\+"(\s*\r?\n)args\s*=\s*\[[^\]]*\]/;
  if (!re.test(s)) return false;
  const argsToml = "args = [" + COMPILE_ARGS.map((a) => JSON.stringify(a)).join(", ") + "]";
  s = s.replace(re, (_, head, nl) => head + "program = " + JSON.stringify(GXX) + nl + argsToml);
  s = s.replace(/^threads\s*=\s*\d+/m, `threads = ${THREADS}`);
  fs.writeFileSync(configPath, s, "utf-8");
  return true;
}

// ---- メイン --------------------------------------------------------------

function usage() {
  console.log(`使い方:
  node new_contest.js <名前> <max|min> [配布ツールのzip] [-i]
    例: node new_contest.js ahc075 max $HOME\\Downloads\\xxxx.zip
    -i : インタラクティブ問題のとき

  最初に 1 回だけ:
  node new_contest.js --make-template ahc074\\pahcer-studio`);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes("-h") || argv.includes("--help")) {
    usage();
    return;
  }
  if (argv[0] === "--make-template") {
    makeTemplate(argv[1]);
    return;
  }

  const interactive = argv.includes("-i") || argv.includes("--interactive");
  const pos = argv.filter((a) => a !== "-i" && a !== "--interactive");
  const [name, objective, zipArg] = pos;

  if (!name || !/^[A-Za-z0-9_-]+$/.test(name)) fail("名前は英数字で指定してください (例: ahc075)");
  if (objective !== "max" && objective !== "min") {
    fail("2 つ目には max (大きいほど良い) か min (小さいほど良い) を指定してください");
  }
  const dest = path.join(ROOT, name);
  if (fs.existsSync(dest)) fail(`${dest} はすでにあります`);

  // 先に道具がそろっているか確認する
  const missing = ["pahcer", GXX, "cargo"].filter((c) => !hasCommand(c));
  if (missing.length) fail(`次のコマンドが見つかりません: ${missing.join(", ")}\n  (ターミナルを開き直すと直ることがあります)`);
  if (!fs.existsSync(TEMPLATE_STUDIO)) {
    fail("pahcer-studio のひな形がありません。最初に 1 回だけ次を実行してください:\n" +
         "  node new_contest.js --make-template ahc074\\pahcer-studio");
  }
  if (GXX === "g++") {
    console.log("[注意] WinLibs (UCRT 版) の g++ が見つからないので、PATH の g++ を使います (exp などが遅い可能性あり)");
  }
  if (!fs.existsSync(path.join(LIB_DIR, "atcoder"))) {
    console.log(`[注意] ${path.join(LIB_DIR, "atcoder")} が見つかりません。ACL を使うとビルドに失敗します`);
  }

  console.log(`${name} を準備します (${objective === "max" ? "大きいほど良い" : "小さいほど良い"}` +
              `${interactive ? "、インタラクティブ" : ""})`);

  // 0. zip を先に確認 (間違った zip ならフォルダを作る前に止める)
  const tmp = path.join(ROOT, `_extract_${name}`);
  let cargoDir = null;
  if (zipArg) {
    step("配布ツールを展開");
    cargoDir = extractTools(zipArg, tmp);
  }

  const toolsDir = path.join(dest, "tools");
  fs.mkdirSync(toolsDir, { recursive: true });
  createdDest = dest;

  // 1. 配布ツール
  if (cargoDir) {
    moveTools(cargoDir, toolsDir, tmp);
    step("配布ツールをビルド (cargo build --release)");
    const r = run("cargo", ["build", "--release"], { cwd: toolsDir });
    if (!r.ok) console.log("  [注意] ビルドに失敗しました。tools フォルダで cargo build --release を試してください");
  }

  // 2. main.cpp
  step("main.cpp を用意");
  const mainCpp = path.join(dest, "main.cpp");
  const tmplCpp = path.join(TEMPLATE_DIR, "main.cpp");
  if (fs.existsSync(tmplCpp)) {
    fs.copyFileSync(tmplCpp, mainCpp);
    console.log("  template\\main.cpp をコピーしました (焼きなまし・ビームサーチの両方入り。main() の USE_BEAM_SEARCH で切り替え)");
  } else {
    fs.writeFileSync(mainCpp, "");
    console.log("  空の main.cpp を作りました");
  }

  // 3. pahcer init + ビルド設定
  step("pahcer init");
  const initArgs = ["init", "-p", name, "-o", objective, "-l", "cpp"];
  if (interactive) initArgs.push("-i");
  const ri = run("pahcer", initArgs, { cwd: dest });
  const configPath = path.join(dest, "pahcer_config.toml");
  if (!ri.ok || !fs.existsSync(configPath)) fail("pahcer init に失敗しました");
  if (patchConfig(configPath)) {
    console.log("  ビルド設定を書き換えました:");
    console.log("    " + GXX);
    console.log("    " + COMPILE_ARGS.join(" "));
    console.log(`  並列数: threads = ${THREADS}`);
  } else {
    console.log("  [注意] pahcer_config.toml のビルド設定を自動で書き換えられませんでした。");
    console.log("         [[test.compile_steps]] の program と args を次のように直してください:");
    console.log("         program = " + JSON.stringify(GXX));
    console.log("         args = [" + COMPILE_ARGS.map((a) => JSON.stringify(a)).join(", ") + "]");
  }

  // 4. Optuna (template\optuna があれば)
  const tmplOptuna = path.join(TEMPLATE_DIR, "optuna");
  if (fs.existsSync(path.join(tmplOptuna, "optimize.py"))) {
    step("Optuna 用のファイルをコピー");
    fs.cpSync(tmplOptuna, path.join(dest, "optuna"), {
      recursive: true,
      // 前に使ったときの環境や記録はコピーしない
      filter: (p) => ![".venv", "optuna_log.csv", "uv.lock", "__pycache__"].includes(path.basename(p)),
    });
    console.log(`  ${name}\\optuna に置きました (使うときは optimize.py の PARAMS を書き換えて uv run optimize.py)`);
  }

  // 5. pahcer-studio
  step("pahcer-studio をコピー (1〜3分かかります)");
  copyStudio(TEMPLATE_STUDIO, path.join(dest, "pahcer-studio"));

  // 終わり
  const studioDir = path.join(dest, "pahcer-studio");
  const bar = "=".repeat(64);
  console.log(`\n${bar}`);
  console.log(`準備できました: ${dest}`);
  console.log(bar);
  let n = 1;
  if (!zipArg) {
    console.log(`\n${n++}. 配布ツール (ローカル版) の zip を ${name}\\tools に展開して、tools で cargo build --release`);
  }
  console.log(`\n${n++}. 別のターミナルで pahcer-studio を起動する (次の 1 行をコピーして貼る):`);
  console.log(`\n    cd "${studioDir}"; yarn.cmd start\n`);
  console.log(`   初回は画面で Web 版ビジュアライザの URL を入力する`);
  console.log(`\n${n++}. CLion で ${name} フォルダを開いて main.cpp を書く`);
  console.log(`   TIME_LIMIT を問題の実行時間制限より 0.1 秒ほど短くする`);
  console.log(`\n${n++}. テストは pahcer-studio の画面から実行する`);
}

main();
