// スタック拡張の確認用: 深さ 100 万の再帰 (DFS) をする
#include <bits/stdc++.h>
using namespace std;
const int N = 1000000;
vector<int> g[N];
int dep[N];
void dfs(int v, int d) {
    dep[v] = d;
    for (int u : g[v]) dfs(u, d + 1);
}
int main() {
    for (int i = 0; i + 1 < N; i++) g[i].push_back(i + 1);
    dfs(0, 0);
    printf("OK depth = %d\n", dep[N - 1]);
}
