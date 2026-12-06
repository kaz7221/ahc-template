// 実行速度の比較用ベンチマーク (手元と AtCoder のコードテストで同じものを動かして比べる)
// ヒューリスティックでよくある処理を 3 種類、決まった回数だけ実行して時間を測る。
//   rng_small : 乱数 + 小さい配列のランダムアクセス (焼きなましの近傍操作っぽい処理)
//   mem_large : 大きい配列のランダムアクセス (キャッシュに乗らないメモリアクセス)
//   exp_float : exp を使う浮動小数点計算 (焼きなましの遷移確率っぽい処理)
#include <bits/stdc++.h>
using namespace std;

static uint64_t rng_state = 88172645463325252ULL;
static inline uint64_t xorshift() {
    rng_state ^= rng_state << 7;
    rng_state ^= rng_state >> 9;
    return rng_state;
}

static double elapsed_ms(chrono::steady_clock::time_point from) {
    return chrono::duration<double, milli>(chrono::steady_clock::now() - from).count();
}

int main() {
    const auto t_all = chrono::steady_clock::now();
    long long check = 0;

    // 1. 乱数 + 小さい配列 (4096 要素) のランダムアクセスと交換
    auto t = chrono::steady_clock::now();
    {
        vector<int> a(1 << 12);
        iota(a.begin(), a.end(), 0);
        long long s = 0;
        for (int i = 0; i < 150'000'000; i++) {
            uint64_t r = xorshift();
            int p = r & 4095, q = (r >> 12) & 4095;
            s += a[p] - a[q];
            if (((r >> 24) & 1023) < 8) swap(a[p], a[q]);
        }
        check += s;
    }
    const double ms1 = elapsed_ms(t);

    // 2. 大きい配列 (32M 要素 = 128MB) のランダムアクセス
    t = chrono::steady_clock::now();
    {
        vector<uint32_t> b(1 << 25);
        for (size_t i = 0; i < b.size(); i++) b[i] = (uint32_t)(i * 2654435761u);
        uint64_t s = 0;
        for (int i = 0; i < 20'000'000; i++) {
            s += b[xorshift() & ((1 << 25) - 1)];
        }
        check += (long long)(s & 0xffff);
    }
    const double ms2 = elapsed_ms(t);

    // 3. exp を使う浮動小数点計算
    t = chrono::steady_clock::now();
    {
        double acc = 0;
        for (int i = 0; i < 40'000'000; i++) {
            acc += exp(-(double)(xorshift() & 1023) / 100.0);
        }
        check += (long long)acc;
    }
    const double ms3 = elapsed_ms(t);

    printf("rng_small %8.1f ms\n", ms1);
    printf("mem_large %8.1f ms\n", ms2);
    printf("exp_float %8.1f ms\n", ms3);
    printf("TOTAL     %8.1f ms\n", elapsed_ms(t_all));
    printf("(check %lld)\n", check);
}
