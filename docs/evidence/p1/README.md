# Phase 1 证据目录

- `p1/skeleton-red.txt`：P1-A 骨架测试在实现前运行（失败，exit 1）。
- `p1/skeleton-green.txt`：实现后运行（6/6 pass，exit 0）。
- `p1/pack-dry.json`：`npm pack --dry-run --json`（exit 0）。
- `p1/doctor.json`：`node scripts/doctor.mjs --json`（exit 0）。
- `p1/bundle-add.txt` / `dump-config.txt` / `p1-help.txt`：临时 profile `agy-p1` 安装、装配、插件加载。
- `p1/bundle-remove.txt` / `dump-config-removed.txt`：卸载后 provider/preset 不再出现（0 匹配）。

约束：本目录只记录命令/产物；不保存 token/key/prompt 正文。P1-A 只验证骨架/静态装配，**不证明 e2e**；e2e 需 DSH 模型凭据与 P1-B 只读闭环。
