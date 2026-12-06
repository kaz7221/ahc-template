// AHC 用テンプレート
// コンテスト前に生成 AI の支援で作成し、次の場所で公開しています (提出コードでもこの行を残す):
// 公開先: https://github.com/kaz7221/ahc-template
#include <bits/stdc++.h>
using namespace std;
using ll = long long;
#define rep(i, n) for (int i = 0; i < (int)(n); i++)

// ===== 手元かどうか =====
// pahcer のビルド設定で -DLOCAL_TIME_SCALE=1.2 が付くので、付いていれば手元とみなす
#ifdef LOCAL_TIME_SCALE
constexpr bool IS_LOCAL = true;
#else
#define LOCAL_TIME_SCALE 1.0
constexpr bool IS_LOCAL = false;
#endif

// ===== 制限時間 (問題に合わせて変える。実行時間制限より 0.1 秒ほど短く) =====
// 手元では LOCAL_TIME_SCALE 倍 (4 並列で AtCoder と同じくらいの反復回数になる)
const double TIME_LIMIT = 1.9 * LOCAL_TIME_SCALE;

// ===== デバッグ出力 (手元だけ。tools\err\0000.txt で見られる) =====
template <class... T>
void debug_print(const char* names, const T&... values) {
    cerr << "[" << names << "] =";
    ((cerr << ' ' << values), ...);
    cerr << '\n';
}
#define dbg(...)                                                  \
    do {                                                          \
        if constexpr (IS_LOCAL) debug_print(#__VA_ARGS__, __VA_ARGS__); \
    } while (0)

// ===== Optuna 用のパラメータ =====
// 環境変数があればその値、なければ既定値。提出したコードでは既定値になる
double param(const char* name, double default_value) {
    const char* s = getenv(name);
    return s ? atof(s) : default_value;
}

// ===== タイマー (プログラム開始からの経過秒) =====
struct Timer {
    chrono::steady_clock::time_point start = chrono::steady_clock::now();
    double elapsed() const {
        return chrono::duration<double>(chrono::steady_clock::now() - start).count();
    }
} timer;

// ===== 乱数 (xorshift。シード固定なので毎回同じ結果になる) =====
struct Rng {
    uint64_t x = 88172645463325252ULL;
    uint64_t next() {
        x ^= x << 7;
        x ^= x >> 9;
        return x;
    }
    int next_int(int n) { return (int)(next() % (uint64_t)n); }                // [0, n)
    int next_int(int l, int r) { return l + next_int(r - l + 1); }             // [l, r]
    double next_double() { return (double)(next() >> 11) * (1.0 / (1ULL << 53)); }  // [0, 1)
} rng;

// ===== 入力 =====
struct Input {
    int n = 0;
};

Input read_input() {
    Input in;
    cin >> in.n;
    return in;
}

// ===== 解 =====
struct State {
    ll score = 0;  // 大きいほど良い (最小化の問題なら符号を反転して持つと楽)

    void init(const Input& in) {
        (void)in;
        // 初期解を作る
    }
};

// ===== 焼きなまし =====
void annealing(const Input& in, State& state) {
    (void)in;
    const double T0 = param("AHC_T0", 100.0);  // 開始温度
    const double T1 = param("AHC_T1", 1.0);    // 終了温度
    const double start = timer.elapsed();
    const double duration = TIME_LIMIT - start;

    State best = state;
    ll iter = 0;
    double temp = T0;
    while (true) {
        // 時間の確認は 256 回に 1 回 (毎回だと遅い)
        if ((iter & 255) == 0) {
            const double progress = (timer.elapsed() - start) / duration;
            if (progress >= 1.0) break;
            temp = T0 * pow(T1 / T0, progress);  // 指数的に下げる
        }
        iter++;

        // 1. 近傍を選ぶ
        // 2. スコアの差分 delta を計算する (大きいほど良い)
        ll delta = 0;

        // 3. 良くなるなら必ず、悪くなるなら確率 exp(delta / temp) で採用する
        if (delta >= 0 || rng.next_double() < exp((double)delta / temp)) {
            // 4. 近傍を適用する
            state.score += delta;
            if (state.score > best.score) best = state;
        }
    }
    state = best;
    dbg(iter, best.score);
}

// ===== 出力 =====
void output(const State& state) {
    (void)state;
    // インタラクティブ問題では、出力のたびに cout << endl; (または cout.flush();) で送る
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    const Input in = read_input();
    State state;
    state.init(in);
    annealing(in, state);
    output(state);

    dbg(timer.elapsed());
}
