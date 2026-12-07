# 鱼窝官方插件仓库

鱼窝（Perch）官方插件源，供客户端「插件市场 → 官方精选」拉取。

## 给客户端用

客户端读取 `registry.json` 里的 `sources`，按顺序尝试：

1. **GitHub 主源**：`https://raw.githubusercontent.com/1-20182/yuwo-plugins/main`
2. **国内镜像（jsDelivr）**：`https://cdn.jsdelivr.net/gh/1-20182/yuwo-plugins@main`

主源超时或失败时自动切镜像（策略见 `registry.json.fallbackPolicy`）。插件清单在 `catalog.json`，包在 `plugins/packages/`，图标在 `plugins/<slug>/icons/`。

## 目录结构

```
registry.json              源清单（双源 + 切换策略）
catalog.json               插件目录（8 个内置官方插件）
plugins/packages/*.perch-plugin   插件包（ZIP）
plugins/<slug>/icons/icon.svg     图标
```

## 发布新插件

1. 按 `apps/web/src/plugins/pluginManifest.ts` 的规范做包（见源码仓库 `docs/插件制作规范.md`）。
2. 把 `.perch-plugin` 放进 `plugins/packages/`，图标放进 `plugins/<slug>/icons/`。
3. 更新 `catalog.json`（slug / id / version / permissions / sizeBytes / fileCount）。
4. 提交推送；客户端下次拉取即可见。

## 插件分类

| 分类 | 目录 | 当前插件 |
| --- | --- | --- |
| 工具 tool | `category/tool/` | 本地文件、你好鱼窝、会话存档、主题皮肤、数据面板、布局实验 |
| 对话 chat | `category/chat/` | 快捷模板 |
| AI ai | `category/ai/` | 翻译 |
| 空间 space | `category/space/` | （空，待收录） |

## 提交与审查

- 上传格式、分类、manifest 约束见 [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)。
- 每个 PR 由机器人自动审查（结构/清单/安全/一致性），见 [docs/REVIEW.md](docs/REVIEW.md)；本地可先跑 `node scripts/review-plugins.mjs`。
- 机器审查通过后仍需维护者人工过目语义与源码。

## 说明

- 所有官方插件与手动导入走同一条安装链路：解包校验 + 权限卡，无特权通道。
- 本仓库只存插件分发文件，不含用户数据。
