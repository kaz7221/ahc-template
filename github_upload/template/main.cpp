// AHC 用テンプレート (焼きなまし・ビームサーチの両方入り)
// コンテスト前に生成 AI の支援で作成し、次の場所で公開しています (提出コードでもこの行を残す):
// 公開先: https://github.com/kaz7221/ahc-template
//
// 使い方: main() の USE_BEAM_SEARCH で、焼きなまし (false) とビームサーチ (true) を切り替える
// 書き換えるのは ★ の付いたところ。使わない方の関数は消さなくてよい (呼ばれないだけ)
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

// ===== ★ 制限時間 (問題に合わせて変える。実行時間制限より 0.1 秒ほど短く) =====
// 手元では LOCAL_TIME_SCALE 倍 (4 並列で AtCoder と同じくらいの反復回数になる)
const double TIME_LIMIT = 1.9 * LOCAL_TIME_SCALE;

// ===== デバッグ出力 (手元だけ。tools\err\0000.txt で見られる) =====
template <class... T>
void debug_print(const char* names, const T&... values)
{
    cerr << "[" << names << "] =";
    ((cerr << ' ' << values), ...);
    cerr << '\n';
}

#define dbg(...)                                                        \
    do {                                                                \
        if constexpr (IS_LOCAL) debug_print(#__VA_ARGS__, __VA_ARGS__); \
    } while (0)

// ===== Optuna 用のパラメータ =====
// 環境変数があればその値、なければ既定値。提出したコードでは既定値になる
// ループの中で毎回呼ばず、関数の最初で 1 回だけ読んで const に入れる
double param(const char* name, double default_value)
{
    const char* s = getenv(name);
    return s ? atof(s) : default_value;
}

// ===== タイマー (プログラム開始からの経過秒) =====
struct Timer
{
    chrono::steady_clock::time_point start = chrono::steady_clock::now();

    double elapsed() const
    {
        return chrono::duration<double>(chrono::steady_clock::now() - start).count();
    }
} timer;

// ===== 乱数 (xorshift。シード固定なので毎回同じ結果になる) =====
struct Rng
{
    uint64_t x = 88172645463325252ULL;

    uint64_t next()
    {
        x ^= x << 7;
        x ^= x >> 9;
        return x;
    }

    int next_int(int n) { return (int)(next() % (uint64_t)n); }                     // [0, n)
    int next_int(int l, int r) { return l + next_int(r - l + 1); }                  // [l, r]
    double next_double() { return (double)(next() >> 11) * (1.0 / (1ULL << 53)); } // [0, 1)
} rng;

// ===== ★ 入力 (グローバル変数で持つ) =====
int N;

void read_input()
{
    cin >> N;
}

// ===== ★ 状態 =====
// 焼きなまし: 今の解
// ビームサーチ: ビームに入れる状態。候補を作るたびにコピーするので、小さく持つほど速い
//   (個数が決まっているなら vector より array。出力する操作の記録は持たない: 最後に step を再実行して作る)
struct State
{
    // ★ 問題に合わせて変数を足す (例: 今いる場所、ここまでの操作回数など)

    // --- 焼きなまし用 ---
    ll score = 0; // 大きいほど良い (最小化の問題なら符号を反転して持つと楽)

    // --- ビームサーチ用 ---
    double eval = 0;   // 評価値。小さいほど良い (evaluate で計算する)
    uint64_t hash = 0; // 同じ状態を 1 つにまとめるための値。0 ならまとめない (evaluate で計算する)
    int id = -1;       // 手順の記録での番号 (beam_search が使うので触らない)

    // ★ 焼きなまし用: 初期解を作る (ルール上正しい答えにしておく)
    void init()
    {
    }
};

// =====================================================================
// 焼きなまし
// =====================================================================
void annealing(State& state)
{
    const double T0 = param("AHC_T0", 100.0); // 開始温度
    const double T1 = param("AHC_T1", 1.0);   // 終了温度
    const double start = timer.elapsed();
    const double duration = TIME_LIMIT - start;

    State best = state;
    ll iter = 0;
    double temp = T0;
    while (true)
    {
        // 時間の確認は 256 回に 1 回 (毎回だと遅い)
        if ((iter & 255) == 0)
        {
            const double progress = (timer.elapsed() - start) / duration;
            if (progress >= 1.0) break;
            temp = T0 * pow(T1 / T0, progress); // 指数的に下げる
        }
        iter++;

        // ★ 1. 近傍を選ぶ
        // ★ 2. スコアの差分 delta を計算する (大きいほど良い)
        ll delta = 0;

        // 3. 良くなるなら必ず、悪くなるなら確率 exp(delta / temp) で採用する
        if (delta >= 0 || rng.next_double() < exp((double)delta / temp))
        {
            // ★ 4. 近傍を適用する
            state.score += delta;
            if (state.score > best.score) best = state;
        }
    }
    state = best;
    dbg(iter, best.score);
}

// =====================================================================
// ビームサーチ
// =====================================================================
// 毎ターン、ビームの全部の状態から全部の選択肢を試し、評価値の小さい順に BEAM_WIDTH 個を残す。
// 手順は「親の番号」と「選択肢」を木の形で記録し、最後に一番良い状態からさかのぼって復元する。
// 戻り値: 出力する操作の行 (最後に一番良い手順をもう一度実行して書き出す)
vector<string> beam_search(const State& init_state)
{
    // ----- ★ パラメータ -----
    // ビーム幅は時間内で一番大きく (手元の最大実行時間で決める)。Optuna で探す間だけ $env:AHC_BEAM_WIDTH で小さくできる
    const int BEAM_WIDTH = (int)param("AHC_BEAM_WIDTH", 1000);
    // 何ターン進めるか。入力で決まるならここで書く (グローバルに書くと、入力を読む前に計算されて 0 になる)
    const int MAX_TURN = 100;
    // Optuna で調整する値もここに足す (例: const double PENALTY = param("AHC_PENALTY", 1.0);)

    // ----- ★ 1 ターンの選択肢 (小さく持つ。手順の記録に保存される) -----
    // 座標ではなく「どれを選んだか」の番号を持つ (座標は step の中で計算できる)
    struct Option
    {
        int type = 0;
    };

    // (void)x; は「まだ使っていない」という警告を消すだけ。使うようになったら消してよい

    // ----- ★ 状態 s から選べる選択肢を options に入れる -----
    // ルール違反になるものも全部入れてよい (step が false を返せば捨てられる)
    auto list_options = [&](const State& s, int turn, vector<Option>& options)
    {
        (void)s;
        (void)turn;
        options.clear();
    };

    // ----- ★ 選択肢を実行して s を書き換える -----
    // ops が nullptr でなければ、出力する操作を書き足す (最後の書き出しのときだけ使われる)
    // ルール違反になる (盤面の外に出るなど) なら false を返す
    // 同じ状態・同じ選択肢なら毎回同じ結果になるように書く (乱数を使わない)
    auto step = [&](State& s, int turn, const Option& option, vector<string>* ops) -> bool
    {
        (void)s;
        (void)turn;
        (void)option;
        (void)ops;
        return true;
    };

    // ----- ★ s の評価値 (小さいほど良い) とハッシュを計算する -----
    // hash: その先の動きが同じになる状態に同じ値を付ける。順番が違うだけで同じものは、並べ替えてから計算する
    auto evaluate = [&](State& s, int turn)
    {
        (void)turn;
        s.eval = 0;
        s.hash = 0;
    };

    // ----- ★ 最後に一番良い状態を選ぶ基準 (小さいほど良い。ペナルティを除いた本当のコストなど) -----
    auto final_cost = [&](const State& s) -> double
    {
        return s.eval;
    };

    // ===== ここから下は基本そのまま =====
    struct Candidate
    {
        State state;
        int from; // ビームの何番目の状態から来たか
        Option option;
    };

    vector<int> parent;     // 手順の記録: 親の番号
    vector<Option> history; // 手順の記録: そのターンの選択肢

    vector<State> beam{init_state};
    beam[0].id = -1;
    vector<State> next_beam;
    vector<Candidate> candidates;
    vector<int> order;
    vector<Option> options;
    unordered_set<uint64_t> seen;

    int turn = 0;
    for (; turn < MAX_TURN; turn++)
    {
        // 1. 候補を全部作る (状態をコピーして選択肢を実行し、評価する)
        candidates.clear();
        rep(i, beam.size())
        {
            list_options(beam[i], turn, options);
            for (const Option& option : options)
            {
                State next = beam[i];
                if (!step(next, turn, option, nullptr)) continue;
                evaluate(next, turn);
                candidates.push_back({next, i, option});
            }
        }
        if (candidates.empty()) break; // どの状態からも進めない

        // 2. 評価値の小さい順に並べる (候補そのものではなく番号を並べ替えるので速い)
        order.resize(candidates.size());
        iota(order.begin(), order.end(), 0);
        sort(order.begin(), order.end(), [&](int a, int b)
        {
            return candidates[a].state.eval < candidates[b].state.eval;
        });

        // 3. 上から BEAM_WIDTH 個を残す (ハッシュが同じものは 1 つだけ)
        next_beam.clear();
        seen.clear();
        for (int c : order)
        {
            if ((int)next_beam.size() >= BEAM_WIDTH) break;
            Candidate& cand = candidates[c];
            if (cand.state.hash != 0 && !seen.insert(cand.state.hash).second) continue;
            cand.state.id = (int)parent.size();
            parent.push_back(beam[cand.from].id);
            history.push_back(cand.option);
            next_beam.push_back(cand.state);
        }
        swap(beam, next_beam);

        // 時間切れなら、ここまでで止める (途中までの手順になるので、問題によってはほぼ 0 点)
        // tools\err の dbg で turn が MAX_TURN まで行っているか、「時間切れ」が出ていないかを確認する
        if (timer.elapsed() > TIME_LIMIT)
        {
            dbg("時間切れ", turn);
            turn++;
            break;
        }
    }

    // 4. 一番良い状態から手順を復元する
    const State& best = *min_element(beam.begin(), beam.end(), [&](const State& a, const State& b)
    {
        return final_cost(a) < final_cost(b);
    });
    vector<Option> path;
    for (int id = best.id; id != -1; id = parent[id]) path.push_back(history[id]);
    reverse(path.begin(), path.end());

    // 5. 手順をもう一度実行して、出力する操作を書き出す
    vector<string> ops;
    State s = init_state;
    rep(t, path.size()) step(s, t, path[t], &ops);

    dbg(turn, BEAM_WIDTH, final_cost(best), history.size());
    return ops;
}

// =====================================================================
// ★ 出力
// =====================================================================
// 改行は '\n' (endl は毎回送り出すので遅い)
// インタラクティブ問題だけは、出力のたびに cout << endl; (または cout.flush();) で送る

// 焼きなまし用
void output(const State& state)
{
    (void)state; // state を使うようになったら消す
}

// ビームサーチ用 (最初に出すもの (初期配置など) があれば、ops より先に出す)
void output(const vector<string>& ops)
{
    for (const string& op : ops) cout << op << '\n';
}

int main()
{
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    read_input();

    // ★ 使う方を選ぶ (false: 焼きなまし / true: ビームサーチ)
    constexpr bool USE_BEAM_SEARCH = false;

    if constexpr (USE_BEAM_SEARCH)
    {
        State init_state; // ★ 最初の状態を作る
        vector<string> ops = beam_search(init_state);
        output(ops);
    }
    else
    {
        State state;
        state.init();
        annealing(state);
        output(state);
    }

    dbg(timer.elapsed());
}
