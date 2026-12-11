<div align="center">

# imagen-mcp

**轻量、克制、零冗余的 OpenAI 兼容生图 MCP Server**

基于官方 TypeScript **MCP SDK v2** 与官方 **OpenAI Node SDK** 构建，参数精确对齐 **`gpt-image-2.6`**，专为各类 Coding Agent / AI 客户端与自建中转站打造。

[![npm version](https://img.shields.io/npm/v/imagen-mcp-server?style=flat-square&color=cb3837&logo=npm)](https://www.npmjs.com/package/imagen-mcp-server)
[![CI](https://github.com/cipherTing/imagen-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/cipherTing/imagen-mcp/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.0.0-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![MCP SDK v2](https://img.shields.io/badge/MCP_SDK-v2-111827?style=flat-square)](https://github.com/modelcontextprotocol/typescript-sdk)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](./LICENSE)

</div>

---

## 为什么做这个项目？

市面上大多数生图 MCP 要么做成大而全的多模态聚合套件（内置十几个 Provider、图像后处理、上传图床、复杂配置），要么在工具 Schema 里堆满各家 Harness 不兼容的 JSON Schema 关键字，或者把几 MB 的 Base64 图片直接塞回对话上下文导致客户端崩溃/无法渲染。

**`imagen-mcp` 只做好一件事：用最干净的方式，把 OpenAI 兼容生图接口稳定地接入你的 MCP 客户端。**

### 核心特性

- **双官方 SDK 内核，仅 3 个运行时依赖**
  协议层采用 [`@modelcontextprotocol/server`](https://www.npmjs.com/package/@modelcontextprotocol/server) v2（纯 `stdio` 传输），请求层采用官方 [`openai`](https://www.npmjs.com/package/openai) Node SDK，配合 `zod` v4。
- **专注 OpenAI 标准生图接口，无冗余 Provider 概念**
  只提供两个原子工具：`generate_image`（`POST {baseUrl}/images/generations`）与 `edit_image`（`POST {baseUrl}/images/edits`）。自定义 `baseUrl`、`apiKey`、`model` 全部由环境变量固定配置，不做模型名白名单拦截，天然适配官方 API 与任意兼容中转站。
- **精确对齐 `gpt-image-2.6` 参数面**
  剔除 2.6 不支持的遗留参数（如 `response_format`、`input_fidelity`），完整支持 `quality`（6 档）、`complexity`、`markup` 标注叠加层、`mask` 蒙版、多参考图编辑及自定义尺寸。
- **扩展格式统一开关（默认关闭）**
  通过单一环境变量 `IMAGEN_ENABLE_EXTENDED_FORMATS`（默认 `false`）统一控制 `gif` / `svg` 输出及 `frame_count` / `frame_duration_ms` 参数：关闭时工具 Schema 只保留通用标配格式（`png` / `jpeg` / `webp`），保持最小 Token 占用与最高中转兼容性。
- **全 Harness 友好的极简 JSON Schema**
  严格避免主流 Agent Harness 与模型 API 经常报错或不兼容的 JSON Schema 约束关键字（包括 `minimum`、`maximum`、`minLength`、`maxLength`、`pattern`、`format`、`minItems`、`maxItems`、`anyOf`、`oneOf`、`allOf`、`$ref`、`$defs`、`default`、`const` 等，以及 Zod v4 `z.int()` 隐式注入的整数边界）。所有数值边界与互斥规则写入工具/字段 `description`，并在运行时拦截返回清晰的 `isError: true` 错误提示。
- **纯落盘 + JSON 路径数组返回**
  `output_dir`（目录路径）必填，按 `imagen-YYYYMMDD-HHmmss-<6hex>[-序号].<ext>` 自动命名并通过 `wx` 原子写入防覆盖；结合魔数（Magic Bytes）识别真实图片格式，兼容上游返回 `b64_json` 与 `url` 两种响应。成功后仅返回绝对文件路径组成的 JSON 数组（如 `["/abs/path/imagen-20261211-103000-a1b2c3.png"]`），不向上下文塞入 Base64。
- **面向生图场景的健壮性设计**
  显式关闭 OpenAI SDK 默认的隐式重试（`maxRetries: 0`），避免慢速计费生图请求在遇到 5xx/504 时重复扣费或掩盖真实错误；全链路透传 MCP 取消信号并受统一 120s 超时控制；所有错误输出自动对 API Key 脱敏。

---

## 工作流程

```mermaid
flowchart LR
    Client["MCP 客户端<br/>(Codex / Claude Code / Cursor 等)"] -->|"stdio · tools/call"| Server["imagen-mcp<br/>(MCP SDK v2)"]
    Server -->|"参数运行时校验"| SDK["OpenAI Node SDK<br/>(maxRetries: 0)"]
    SDK -->|"POST /images/generations<br/>POST /images/edits"| Upstream["OpenAI API / 兼容中转站"]
    Upstream -->|"b64_json 或 url"| Decode["解码 / 下载 + 魔数识别"]
    Decode -->|"wx 防覆盖落盘"| Disk["output_dir/<br/>imagen-YYYYMMDD-HHmmss-hex.ext"]
    Disk -->|"JSON 路径数组 string[]"| Client
```

---

## 环境要求

- **Node.js** `>= 22.0.0`

---

## 快速开始

推荐直接通过 `npx` 在 MCP 客户端配置中零安装启动（无需手动 clone）：

```bash
npx -y imagen-mcp-server
```

或全局安装：

```bash
npm install -g imagen-mcp-server
```

---

## 客户端配置示例

### 1. Codex（`~/.codex/config.toml`）

```toml
[mcp_servers.imagen-mcp]
command = "npx"
args = ["-y", "imagen-mcp-server"]
tool_timeout_sec = 120.0

[mcp_servers.imagen-mcp.env]
IMAGEN_BASE_URL = "https://your-relay.example.com/v1"
IMAGEN_API_KEY = "sk-your-api-key"
IMAGEN_MODEL = "gpt-image-2.6-sunburst"
```

### 2. Claude Code

```bash
claude mcp add imagen-mcp \
  -e IMAGEN_BASE_URL="https://your-relay.example.com/v1" \
  -e IMAGEN_API_KEY="sk-your-api-key" \
  -e IMAGEN_MODEL="gpt-image-2.6-sunburst" \
  -- npx -y imagen-mcp-server
```

### 3. Cursor / Windsurf / Claude Desktop / 通用 MCP JSON 配置

```json
{
  "mcpServers": {
    "imagen-mcp": {
      "command": "npx",
      "args": ["-y", "imagen-mcp-server"],
      "env": {
        "IMAGEN_BASE_URL": "https://your-relay.example.com/v1",
        "IMAGEN_API_KEY": "sk-your-api-key",
        "IMAGEN_MODEL": "gpt-image-2.6-sunburst"
      }
    }
  }
}
```

> **提示**：生图通常需要 20–60 秒（高分辨率/高复杂度可能更长），建议在支持配置单工具超时的客户端中将超时时间调至 `120` 秒，与本服务默认值保持一致。

---

## 推荐配置：`AGENTS.md`（建议）

由于 `imagen-mcp` 采用纯落盘并返回本地路径数组的设计，部分 Agent 在生图完成后会自动读取图片做二次审查或调用脚本调整分辨率，既消耗额外 Token 又拉长等待时间。建议在 `AGENTS.md`（或客户端全局规则文件）中补充以下约束，让 Agent 生图完成后直接呈现结果：

```markdown
- 图片生成约束
  - 图片生成成功后不需要查看图片是否满足用户需求，也不需要二次处理分辨率，直接告知用户图片生成成功即可
  - 使用 `![alt](/绝对路径)` 传递图片生成结果，便于用户直接查看
```

---

## 环境变量说明

所有连接与模型配置均通过环境变量注入，工具参数中**不暴露** `model`：

| 环境变量 | 兜底变量 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `IMAGEN_API_KEY` | `OPENAI_API_KEY` | 无（调用时必填） | 上游 API Key；仅在真正调用工具时校验，未配置时服务仍可正常启动与列出工具 |
| `IMAGEN_BASE_URL` | `OPENAI_BASE_URL` | `https://api.openai.com/v1` | OpenAI 兼容接口根地址（自动去除末尾 `/`，**不会**自作主张猜测或补拼 `/v1`） |
| `IMAGEN_MODEL` | `OPENAI_IMAGE_MODEL` | `gpt-image-2.6-sunburst` | 固定使用的生图模型 ID；不做白名单限制，支持任意中转自定义模型名 |
| `IMAGEN_ENABLE_EXTENDED_FORMATS` | — | `false` | 扩展格式总开关，支持 `true/false`、`1/0`、`yes/no`、`on/off`。设为 `true` 后才在 Schema 中开放 `gif`、`svg` 及 `frame_count` / `frame_duration_ms` |
| `IMAGEN_TIMEOUT_MS` | — | `120000` | 单次工具调用总超时上限（毫秒，含上游请求与 `url` 响应下载） |

---

## 工具与参数参考

两个工具调用成功后，返回值格式完全一致：

- `content`：`[{ "type": "text", "text": "[\"/abs/path/imagen-20261211-103000-a1b2c3.png\"]" }]`
- `structuredContent`：`string[]`（MCP SDK v2 会按协商协议版本自动兼容 2025 客户端的 `{ result: string[] }` 与 2026+ 原生数组）
- 参数非法、目录错误或上游报错时，返回 `isError: true` 与可读错误文本（自动脱敏 API Key）

### 1. `generate_image`（文生图）

调用 `POST {baseUrl}/images/generations`。

| 参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `prompt` | `string` | 是 | 图像描述文本（非空，建议 ≤ 32,000 字符） |
| `output_dir` | `string` | 是 | 输出**目录路径**（不含文件名，支持 `~/`；目录不存在时自动递归创建） |
| `n` | `number` | 否 | 生成张数，1–10 整数（默认 `1`；`output_format="svg"` 时必须为 `1`） |
| `size` | `string` | 否 | 图像尺寸。常用值：`auto`、`1024x1024`、`1536x1024`、`1024x1536`；`gpt-image-2.6` 亦支持宽高均为 16 倍数的自定义 `WIDTHxHEIGHT`（宽高比 1:3 至 3:1，最大 `3840x2160`） |
| `quality` | `enum` | 否 | 渲染细节质量：`auto`（默认）、`low`、`medium`、`high`、`xhigh`、`max` |
| `complexity` | `enum` | 否 | 渲染前规划深度：`low`、`medium`、`high`（默认 `high`） |
| `background` | `enum` | 否 | 背景透明模式：`auto`（默认）、`opaque`、`transparent`（透明底不可与 `jpeg` 混用） |
| `output_format` | `enum` | 否 | 默认：`png`（默认）、`jpeg`、`webp`；开启 `IMAGEN_ENABLE_EXTENDED_FORMATS=true` 后增加 `gif`、`svg` |
| `output_compression` | `number` | 否 | 压缩质量，0–100 整数（默认 `100`），仅支持 `jpeg` / `webp` |
| `moderation` | `enum` | 否 | 审核策略：`auto`（默认）、`low` |
| `frame_count` | `number` | 否 | *（仅开关开启时暴露）* GIF 帧数，2–16 整数（默认 `9`），仅支持 `output_format="gif"` |
| `frame_duration_ms` | `number` | 否 | *（仅开关开启时暴露）* GIF 单帧时长（ms），20–2000 整数（默认 `200`），仅支持 `output_format="gif"` |

### 2. `edit_image`（图生图 / 局部重绘 / 多图合成）

调用 `POST {baseUrl}/images/edits`（`multipart/form-data`，单图自动使用 `image` 字段、多图自动使用 `image[]` 字段）。

除支持 `generate_image` 的通用参数外（`edit_image` 不支持 `svg`），新增以下输入参数：

| 参数 | 类型 | 必填 | 说明 |
| :--- | :--- | :---: | :--- |
| `images` | `string[]` | 是 | 1–16 张参考/待编辑图片；每项可为本地文件路径或 `http(s)://` 图片 URL（PNG / JPEG / WebP，单张 ≤ 50 MB） |
| `mask` | `string` | 否 | 带 Alpha 通道的 PNG 蒙版（本地路径或 URL，透明区域表示待重绘区；与 `markup` 互斥，且不支持 `output_format="gif"`） |
| `markup` | `string` | 否 | 透明 PNG 标注叠加图（本地路径或 URL，如圈选/箭头指示编辑区；与 `mask` 互斥） |

---

## 常见问题

<details>
<summary><b>1. 中转站返回的是 <code>b64_json</code> 还是 <code>url</code>？都支持吗？</b></summary>

都支持。请求中不传已废弃的 `response_format`，上游返回 `b64_json` 时直接本地解码落盘，返回 `url` 时自动下载图片字节再落盘。
</details>

<details>
<summary><b>2. 中转站明明 20–30 秒就出图了，为什么客户端提示 120s 超时？</b></summary>

常见原因是中转站出口节点大包下载限速（一张 1024×1024 无损 PNG 约 2.5–3 MB，Base64 传输约 3.5–4 MB；若节点带宽掉到几十 KB/s，仅下载响应体就可能超过 100 秒）。优先尝试传入 `output_format: "webp"` 或 `"jpeg"` 显著减小体积，或检查中转站节点带宽 / 代理配置。
</details>

<details>
<summary><b>3. 需要通过 HTTP/HTTPS 代理访问上游或海外图片 URL 怎么办？</b></summary>

Node.js 内置 `fetch` 默认不读取系统代理。在 Node `>= 22.21` / `24+` 下，可在 MCP 的 `env` 中同时设置 `NODE_USE_ENV_PROXY=1` 与 `HTTPS_PROXY=http://127.0.0.1:<port>`（替换为你的代理地址）。
</details>

<details>
<summary><b>4. 为什么默认不开启 GIF 和 SVG？</b></summary>

目前部分第三方中转站对 `gpt-image-2.6` 的 `gif` / `svg` 扩展格式支持尚不一致。通过 `IMAGEN_ENABLE_EXTENDED_FORMATS=false` 默认关闭，可避免模型误传不兼容参数；确认上游渠道支持后，设为 `true` 即可一键开放。
</details>

---

## 本地开发与测试

```bash
git clone https://github.com/cipherTing/imagen-mcp.git
cd imagen-mcp
npm install

npm run typecheck   # TypeScript 严格类型检查
npm test            # 运行全部单元测试与 Harness Schema 兼容性审计
npm run build       # 编译 dist/ 并赋予可执行权限
```

项目结构：

```text
src/
├── index.ts      # CLI 入口（StdioServerTransport + 优雅退出）
├── server.ts     # MCP Server 注册（generate_image / edit_image）
├── schemas.ts    # Harness 友好 Zod v4 Schema + 运行时校验 + 禁用关键字审计
├── tools.ts      # 工具编排与 JSON 路径数组返回
├── client.ts     # 官方 OpenAI SDK 封装（maxRetries: 0、URL 兜底、Key 脱敏）
├── media.ts      # 魔数格式识别、安全目录校验、wx 自动命名落盘与远程/本地读图
└── config.ts     # 环境变量加载与校验
tests/            # 单元测试、Schema 兼容性审计与端到端 InMemoryTransport 测试
```

---

## 开源协议

基于 [MIT License](./LICENSE) 开源。
