# 机器人智能审查

每个 PR 触发 `.github/workflows/plugin-review.yml`，由 `scripts/review-plugins.mjs` 逐条机器校验。**任一错误（❌）退出码 1，PR 拦截**；警告（⚠️）不拦截但会显示。

## 审查项（机器可判定的硬规则）

| # | 检查 | 不通过示例 |
| --- | --- | --- |
| 1 | catalog 必填字段 | 缺 `id` / `version` / `package` |
| 2 | `id` 规则 | `BAD_ID`（非 `plg-` 前缀） |
| 3 | `version` SemVer | `not-semver` |
| 4 | `category` ∈ tool/chat/ai/space | 其它值 |
| 5 | `runtime` 合法 | 未知 runtime |
| 6 | `description` ≤ 200 | 超长 |
| 7 | `id` 唯一 | 两个插件同 id |
| 8 | 权限 `id` 格式 + `reason` | `badperm` 或缺 reason |
| 9 | 包存在 / ≤ 10 MiB / 合法 ZIP | 缺包 / 超大 / 非 ZIP |
| 10 | ZIP 路径安全 | 文件名含 `../`、绝对路径、反斜杠 |
| 11 | `sizeBytes` 与包一致（警告） | catalog 数值对不上 |
| 12 | 分类目录源码 manifest 与 catalog 一致 | id/category 不符 |

## 「智能」的边界（如实说明）

机器人审查是**确定性规则校验**，不是语义理解 AI——它能可靠抓出格式、结构、安全红线问题，但**不能**判断"这个插件功能是否真实、有没有隐藏恶意逻辑"。后者仍需维护者人工过目 README 与源码。不要把它当成万能审核。

## 自测（证明审查有效）

```bash
cd yuwo-plugins
node scripts/review-plugins.mjs          # 应 8 通过 / 0 错误
# 注入坏 id 后应报 5 错误、退出码 1；恢复后再全绿
```

## PR 清单

- [ ] 插件放进正确 `category/<分类>/<slug>/`
- [ ] `.perch-plugin` 放进 `plugins/packages/`
- [ ] `catalog.json` 已更新（sizeBytes/fileCount 用真实值）
- [ ] 插件目录内有 README（用途 + 权限 + 是否需开发者模式）
- [ ] 本地 `node scripts/review-plugins.mjs` 全绿后再提 PR
