"""
Optuna でパラメータを自動調整するスクリプト (pahcer と連携)

pahcer リポジトリの optuna-sample をもとに、Windows でも動くように直したもの。
(元のサンプルは、見込みのない試行を打ち切るときに SIGINT を送るが、Windows では送れずに止まる)

使い方 (コンテストのフォルダの中の optuna フォルダで):
    uv run optimize.py

準備:
  1. 解答プログラムで、調整したい値を環境変数 (例: AHC_T0) から読み、無ければ既定値を使うようにする
  2. 下の「設定」の PARAMS に、その環境変数の名前と探す範囲を書く
  3. 終わったら、表示された値を解答プログラムの既定値に書き込んでから提出する

途中で止めたいときは Ctrl+C (それまでで一番良かった値が表示される)
"""

import csv
import json
import math
import os
import signal
import statistics
import subprocess
import sys
import warnings
from pathlib import Path

import optuna

# WilcoxonPruner は「試験的な機能」という警告が毎回出るので消す
warnings.filterwarnings("ignore", category=optuna.exceptions.ExperimentalWarning)

try:
    import tomllib
except ModuleNotFoundError:  # Python 3.10 以前
    import tomli as tomllib


# ===== 設定 (問題ごとに書き換える) ========================================

# 調整するパラメータ:
#   (環境変数名, 種類 "int" か "float", 最小, 最大, 対数スケールで探すか, 今の値)
# 対数スケール (True) は、温度のように「桁」で効く値に使う。今の値は最初の試行に使われ、比較の基準になる
PARAMS = [
    ("AHC_T0", "float", 1.0, 1000.0, True, 100.0),
    ("AHC_T1", "float", 0.01, 10.0, True, 1.0),
]

# Optuna が良し悪しを判断するスコア
#   "absolute": 実スコアの平均 (絶対評価の問題)
#   "log"     : 実スコアの log10 の平均 (相対評価の問題で、ケースによってスコアの桁が違うとき)
#   "relative": pahcer の相対スコアの平均 (相対評価の問題)
SCORE_MODE = "absolute"

# 探す時間 (秒)。回数で止めたいときは N_TRIALS に数字を入れる
TIMEOUT_SECONDS = 30 * 60
N_TRIALS = None

# ========================================================================

PROJECT_DIR = Path(__file__).resolve().parent.parent  # コンテストのフォルダ (pahcer_config.toml がある所)
LOG_FILE = Path(__file__).resolve().parent / "optuna_log.csv"


def get_direction() -> str:
    """スコアを大きくしたいか小さくしたいか (pahcer_config.toml の objective から決める)"""
    if SCORE_MODE == "relative":
        return "maximize"  # 相対スコアは常に大きいほど良い
    config = tomllib.loads((PROJECT_DIR / "pahcer_config.toml").read_text(encoding="utf-8"))
    objective = str(config["problem"]["objective"]).lower()
    return "maximize" if objective == "max" else "minimize"


def suggest_params(trial: optuna.trial.Trial) -> dict[str, str]:
    env = {}
    for name, kind, low, high, log, _default in PARAMS:
        if kind == "int":
            value = trial.suggest_int(name, int(low), int(high), log=log)
        else:
            value = trial.suggest_float(name, float(low), float(high), log=log)
        env[name] = str(value)
    return env


def extract_score(result: dict) -> float:
    score = float(result["score"])
    if SCORE_MODE == "log":
        return math.log10(score) if score > 0 else 0.0
    if SCORE_MODE == "relative":
        return float(result["relative_score"])
    return score


def stop_process(process: subprocess.Popen) -> None:
    """pahcer を止める。Windows では pahcer が起動した解答プログラムごと止める"""
    if process.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    else:
        process.send_signal(signal.SIGINT)
    try:
        process.wait(timeout=30)
    except subprocess.TimeoutExpired:
        process.kill()
        process.wait()


def best_value_or_none(study: optuna.study.Study):
    try:
        return study.best_value
    except ValueError:  # まだ完了した試行がない
        return None


class Objective:
    def __init__(self) -> None:
        self.compiled = False

    def __call__(self, trial: optuna.trial.Trial) -> float:
        env = os.environ.copy()
        env.update(suggest_params(trial))

        cmd = ["pahcer", "run", "--json", "--shuffle", "--no-result-file", "--freeze-best-scores"]
        if self.compiled:
            cmd.append("--no-compile")

        process = subprocess.Popen(cmd, stdout=subprocess.PIPE, cwd=PROJECT_DIR, env=env,
                                   text=True, encoding="utf-8", errors="replace")
        scores = []
        try:
            for line in process.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    result = json.loads(line)
                except json.JSONDecodeError:
                    print(line)
                    continue

                if result.get("error_message"):
                    raise RuntimeError(f"seed {result.get('seed')}: {result['error_message']}")

                score = extract_score(result)
                scores.append(score)
                trial.report(score, int(result["seed"]))

                # 見込みのない試行は途中で打ち切る (WilcoxonPruner)
                if trial.should_prune():
                    stop_process(process)
                    value = statistics.fmean(scores)
                    best = best_value_or_none(trial.study)
                    better = best is not None and (
                        (trial.study.direction == optuna.study.StudyDirection.MINIMIZE and value < best)
                        or (trial.study.direction == optuna.study.StudyDirection.MAXIMIZE and value > best)
                    )
                    print(f"Trial {trial.number}: {len(scores)} ケースで打ち切り")
                    trial.set_user_attr("pruned_at", len(scores))
                    if better:
                        # 途中までの平均で一番良い値を更新しないようにする
                        raise optuna.TrialPruned()
                    return value
        finally:
            stop_process(process)

        if not scores:
            raise RuntimeError("pahcer の実行に失敗しました (コンパイルエラーなど)。上のメッセージを確認してください")
        self.compiled = True
        return statistics.fmean(scores)


def write_log(study: optuna.study.Study) -> None:
    names = [p[0] for p in PARAMS]
    with open(LOG_FILE, "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["trial", "state", "value", "pruned_at"] + names)
        for t in study.trials:
            w.writerow([t.number, t.state.name, "" if t.value is None else t.value, t.user_attrs.get("pruned_at", "")]
                       + [t.params.get(n, "") for n in names])


def report(study: optuna.study.Study) -> None:
    is_pruned = [t.state == optuna.trial.TrialState.PRUNED or "pruned_at" in t.user_attrs for t in study.trials]
    is_done = [t.state == optuna.trial.TrialState.COMPLETE for t in study.trials]
    pruned = sum(is_pruned)
    full = sum(d and not p for d, p in zip(is_done, is_pruned))
    other = len(study.trials) - pruned - full
    print(f"\n試行 {len(study.trials)} 回 (全ケース実行 {full} / 途中で打ち切り {pruned} / 失敗など {other})")
    best = best_value_or_none(study)
    if best is None:
        print("完了した試行がないので、結果はありません")
        return
    base = study.trials[0]
    if base.state == optuna.trial.TrialState.COMPLETE:
        print(f"今の値 (Trial 0) のスコア: {base.value:.4f}")
    print(f"一番良いスコア            : {best:.4f}  (Trial {study.best_trial.number})")
    print("\n解答プログラムの既定値に書き込む値:")
    for name, kind, *_ in PARAMS:
        v = study.best_params[name]
        print(f"  {name} = {v if kind == 'int' else f'{v:.6g}'}")
    print(f"\n全試行の記録: {LOG_FILE}")


def main() -> None:
    if not (PROJECT_DIR / "pahcer_config.toml").exists():
        sys.exit(f"{PROJECT_DIR} に pahcer_config.toml がありません。optuna フォルダはコンテストのフォルダの中に置いてください")

    direction = get_direction()
    print(f"コンテストのフォルダ: {PROJECT_DIR}")
    print(f"スコア: {SCORE_MODE} を{'大きく' if direction == 'maximize' else '小さく'}する方向で探します")
    limit = f"{TIMEOUT_SECONDS} 秒" if N_TRIALS is None else f"{N_TRIALS} 回"
    print(f"探す量: {limit} (途中で止めるときは Ctrl+C)\n")

    study = optuna.create_study(
        direction=direction,
        study_name="ahc",
        pruner=optuna.pruners.WilcoxonPruner(),
        sampler=optuna.samplers.TPESampler(),
    )
    # 最初は今の値で試して、比較の基準にする
    study.enqueue_trial({name: default for name, _k, _lo, _hi, _log, default in PARAMS})

    try:
        if N_TRIALS is None:
            study.optimize(Objective(), timeout=TIMEOUT_SECONDS)
        else:
            study.optimize(Objective(), n_trials=N_TRIALS)
    except KeyboardInterrupt:
        print("\n中断しました")
    except RuntimeError as e:
        print(f"\n[エラー] {e}")
    finally:
        write_log(study)
        report(study)


if __name__ == "__main__":
    main()
