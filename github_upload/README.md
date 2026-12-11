# AHC ローカル環境 (Windows 11)

AtCoder Heuristic Contest 用に、自分の Windows PC に用意したローカル環境のスクリプト一式です。
HACK TO THE FUTURE 2027 本戦 (2026-12-12) の前に、生成 AI (Claude) の支援を受けて作成しました。
短期 AHC の生成 AI ルールに従い、コンテスト前に公開しています。

## 中身

| ファイル | 内容 |
|---|---|
| `new_contest.js` | コンテスト用フォルダを 1 コマンドで準備する (配布ツールの展開とビルド、`pahcer init`、ビルド設定の書き換え、pahcer-studio と Optuna のコピー) |
| `template/main.cpp` | 解答のテンプレート (タイマー、乱数、デバッグ出力、Optuna 用パラメータ、焼きなましとビームサーチの骨組み。`main()` の `USE_BEAM_SEARCH` で切り替え。ビームサーチは候補を評価して上位だけ残す形、ハッシュでの重複除去、手順の復元) |
| `template/optuna/` | Optuna でパラメータを調整するスクリプト (pahcer の optuna-sample を Windows 対応に改変) |
| `bench.js` / `bench.cpp` | 手元と AtCoder (コードテスト) の実行速度を比べるベンチマーク |
| `stack_test.cpp` | スタック拡張 (深い再帰対策) が効いているかの確認用 |
| `使い方.txt` | 当日の手順、困ったときの対処、本戦のチェックリスト |

## 使っているもの

- [pahcer](https://github.com/terry-u16/pahcer) 0.4.0 (テスト実行)
- [pahcer-studio](https://github.com/yunix-kyopro/pahcer-studio) (結果の閲覧とビジュアライザ)
  - Node.js 24.16 以降 / 26.1 以降で Electron 25 のインストールが途中で止まる問題への対策として、
    `package.json` に `"resolutions": { "yauzl": "^3.3.1" }` を追加して使用
- WinLibs の GCC 16.2 (UCRT 版)。msvcrt 版の MinGW は `exp` などが遅いため
- uv + Optuna

## ライセンス

`template/optuna/optimize.py` は pahcer の optuna-sample をもとにしています
(MIT License, Copyright (c) 2024 terry_u16。`template/optuna/LICENSE-pahcer-MIT.txt` を参照)。
