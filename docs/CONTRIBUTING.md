# 鱼窝插件上传规范

向本仓库提交插件前，请先按本规范自检。机器人审查会逐条机器校验，不通过的 PR 不会合并。

## 1. 分类（category）

插件必须归入以下四类之一，目录与 manifest 的 `category` 一致：

| category | 中文 | 放哪里 | 例子 |
| --- | --- | --- | --- |
| `tool` | 工具 | `category/tool/` | 文件浏览、模板、统计、布局 |
| `chat` | 对话增强 | `category/chat/` | 快捷回复、消息装饰 |
| `ai` | AI 能力 | `category/ai/` | 翻译、总结、知识库 |
| `space` | 空间/社区 | `category/space/` | 圈子小工具、看板 |

## 2. 包格式（`.perch-plugin`）

- 本质是 **ZIP**，扩展名 `.perch-plugin`。
- 根目录必须有 `manifest.json`（`plugin.json` 兼容但优先 `manifest.json`）。
- 解压后总大小 ≤ **10 MiB**；路径禁止 `../`、绝对路径、符号链接。
- `entry` / `icon` 指向的文件必须真实存在。

## 3. manifest 必填与约束

| 字段 | 规则 |
| --- | --- |
| `schemaVersion` | 1 或 2（推荐 2） |
| `id` | `^plg-[a-z0-9-]{2,64}$` |
| `name` | 1–40 字符 |
| `version` | SemVer，如 `1.2.0` |
| `description` | ≤ 200 字符 |
| `category` | tool / chat / ai / space |
| `runtime` | declarative / sandboxed-webview |
| `hostCompatibility` | 与当前宿主匹配，如 `>=0.3.0 <1.0.0` |
| `permissions` | 每项含 `id` + `reason`，id 必须是已定义权限 |

## 4. 代码插件（sandboxed-webview）

- 面板跑在 `sandbox="allow-scripts"` iframe，**不得**请求 `allow-same-origin`。
- 只能通过 `postMessage` 走 `perch-plugin-sdk` 通道（`channel` / `version:1` / `type` / `requestId`）。
- 需应答的请求必须原样回传 `requestId`（宿主 5 秒超时）。
- 高危能力（`llm.call` / `db.query` / `layout.patch`）必须在 manifest 里显式申请并写清 reason。

## 5. 提交内容

一个插件一个 PR，包含：

1. `category/<分类>/<slug>/` 下：源码目录（manifest.json + panel/ + icons/）。
2. 构建好的 `.perch-plugin` 放到 `plugins/packages/`。
3. 更新根目录 `catalog.json`（slug / id / name / version / category / description / permissions / slots / icon / package / sizeBytes / fileCount）。
4. 更新 `README.md` 插件列表（可选）。
5. 一个 `README.md` 在插件目录内：用途、权限说明、是否需要开发者模式。

## 6. 禁止

- 静态数据 / 假按钮 / 模拟交互冒充功能。
- 未声明的权限、隐藏的远程请求、外传用户数据。
- 读取私人聊天或私密社区内容（隐私红线）。
- 混淆/加密源码躲避审查。

## 7. 审查流程

机器人审查（见 `.github/workflows/plugin-review.yml`）会自动：

1. 校验 ZIP 结构与 manifest 必填字段。
2. 校验分类、id 规则、SemVer、权限 id 白名单。
3. 校验包大小、路径安全、entry/icon 存在。
4. 校验 catalog 与实际包一致（sizeBytes/fileCount）。
5. 给出机器审查报告；通过后由维护者人工确认合并。
