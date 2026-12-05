[English](README_EN.md)

# Antigravity Codex Orchestrator

在 Antigravity 的编排器模式中自动调度本机 Codex CLI。Planner 拆分任务，Executor 按当前设置选择执行器，派单后运行验收。你可以从嵌入式设置面板随时切换执行器、协作模式、模型和推理强度。

## 核心特性

- **四态配置路由**。在 Antigravity 默认执行器、Codex 自动派单、仅审查和遇阻救援之间切换。
- **原生 MCP App**。在 Antigravity App 内打开图形设置面板，保存后即时更新本地配置，并可实时查看 Codex 5 小时/周限额、刷新时间与可用重置卡。
- **低噪声同步**。`PreInvocation` 在会话首次调用和配置变更时注入设置，配置相同时静默返回。
- **单行调用白名单**。`PreToolUse` 仅自动放行指向本插件 runner 的受支持子命令。命令需为单行，且不含 `;`、`&`、`|`、`<`、`>`、反引号或 `$(`。
- **Windows 原生兼容**。支持 PowerShell 主目录路径、带空格的路径和 npm 安装的 Codex 命令入口。长任务可通过 `--prompt-file` 从文件读取提示词。

```mermaid
flowchart LR
    UI["MCP App 设置面板"] --> CFG["orchestrator-config.json"]
    CLI["Runner config 命令"] --> CFG
    CFG --> SYNC["PreInvocation 配置同步"]
    SYNC --> PLAN["Planner (规划器)"]
    PLAN --> EX["Executor (执行器)"]
    EX -->|default| NATIVE["Antigravity 默认执行器"]
    EX -->|delegate / review-only / rescue| HOOK["PreToolUse 白名单"]
    HOOK --> RUN["codex-runner.mjs"]
    RUN --> CODEX["本地 Codex CLI"]
    CODEX --> EX
```

## 环境要求

- Node.js 18.18+ 和 npm。构建面板建议使用 Node.js 20+，部分 UI 依赖声明了这个版本下限。
- Antigravity 2.0 App、IDE 或 CLI。图形设置面板在 App 中打开，IDE 或 CLI 中可使用配置命令。参见 [Antigravity 插件文档](https://antigravity.google/docs/plugins)与 [MCP Apps 文档](https://antigravity.google/docs/mcp-apps)。
- 使用 Codex 执行任务需要安装并登录 `@openai/codex`。可以在安装插件前后运行以下命令。

```sh
npm install -g @openai/codex
codex login
```

## 安装、升级与卸载

在下载或克隆后的仓库根目录运行对应脚本。

**Windows PowerShell**

```powershell
.\install.ps1
```

如果 PowerShell 的执行策略阻止运行本地脚本，可为这次安装启动一个使用 `RemoteSigned` 的进程。

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\install.ps1
```

**macOS / Linux Bash**

```bash
bash ./install.sh
```

脚本将插件安装到 `~/.gemini/config/plugins/codex`，在依赖缺失或变更时安装 MCP 依赖，并构建设置面板。缺少 Codex CLI 时会提示安装方法，插件安装会继续。重启 Antigravity，打开 **Codex Orchestrator**，确认面板显示当前执行器和模式。也可以运行下文的 `config get --json` 验证配置，或用 `setup` 检查 Codex CLI 和登录状态。

升级时，在新版仓库中再次运行同一脚本。脚本保留目标目录中已有的 `orchestrator-config.json`。

卸载时，先退出 Antigravity。若要保留设置，先将已安装的 `orchestrator-config.json` 复制到其他位置，再删除插件目录。

```powershell
Remove-Item -LiteralPath "$HOME\.gemini\config\plugins\codex" -Recurse
```

```bash
rm -r -- "$HOME/.gemini/config/plugins/codex"
```

## 图形设置面板

在 Antigravity 2.0 App 中有三种打开方式。

1. 从右侧辅助面板的 `+` 菜单选择 **Codex Orchestrator**。
2. 从左侧全局栏的插件入口选择 **Codex Orchestrator**。
3. 在对话中让 Antigravity 调用 `open_codex_settings`，在当前会话旁打开面板。

界面语言默认为 **Auto**，跟随 Antigravity 的语言设置。中文环境显示中文，其余环境显示英文。可在面板右上角通过 **Auto / 中 / EN** 随时切换。面板的「恢复默认」会保留语言偏好。

| 执行器 | 模式 | 行为 |
| --- | --- | --- |
| Antigravity 默认执行器 | — | 由 Antigravity 实现、调试和检查。本轮明确点名 Codex 时仍可调用它。 |
| Codex | `delegate`（默认） | 将新功能、多文件改动和复杂调试派给 Codex，Antigravity 负责规划和验收。纯问答和极小改动由 Antigravity 处理。 |
| Codex | `review-only` | Antigravity 实现并自测，Codex 对实质改动做只读审查。 |
| Codex | `rescue` | Antigravity 先执行。测试或构建连续失败两次，或遇到复杂根因时，调用 Codex 诊断或修复。 |

模型和推理强度可以分别指定，也可以分别选择「继承默认」，沿用 Codex CLI 的 `~/.codex/config.toml` 或其内置默认值。面板使用本机缓存的模型目录，无需发起模型请求。保存后，会话在下次调用时读取新配置。恢复默认值会切换回 `codex` + `delegate`，并让模型和推理强度恢复继承。

面板顶部同时提供 **Codex 额度与重置卡** 只读监视器：通过本地 `codex app-server` 获取当前 5 小时限额与周限额的剩余百分比与刷新倒计时，自动列出可用重置卡（按最先过期排序），并提供内联二次防误触确认与幂等防重扣保护，确认后即可使用重置卡并刷新额度。

## CLI 配置与调试

从待操作的工作区运行当前平台的命令。用表格中的命令参数替换 `config get --json` 即可执行其他操作。

```powershell
node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" config get --json
```

```bash
node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" config get --json
```

| 命令参数 | 用途 |
| --- | --- |
| `setup` | 检查 Codex CLI 版本和登录状态。 |
| `config get --json` | 查看已保存的配置、CLI 默认值和实际生效值。 |
| `config set --executor default` | 切换到 Antigravity 默认执行器。 |
| `config set --executor codex --mode review-only --model gpt-5.3-codex --effort medium` | 切换到 Codex 只读审查，并指定示例模型和推理强度。 |
| `config set --model default --effort default` | 让模型与推理强度继承 CLI 默认值。 |
| `config set --language auto\|zh\|en` | 切换面板语言，可跟随 Antigravity 或固定使用中文、英文。 |
| `config reset` | 恢复插件默认配置，面板语言恢复为 Auto。 |
| `task --cwd . --write --background --prompt-file .codex-tasks/task.md` | 读取准备好的任务文件，后台启动可写任务，并返回任务 ID。省略 `--write` 以只读运行。 |
| `status` / `status JOB_ID` | 列出任务或查看指定后台任务进度。 |
| `result JOB_ID` | 查看指定后台任务结果。 |
| `cancel JOB_ID` | 停止指定后台任务。 |

## 仓库结构与本地验证

```text
install.ps1 / install.sh             全局安装与升级
plugins/codex/
  rules/AGENTS.md                    Planner 与 Executor 的路由规则
  skills/                            Codex 调用指南
  scripts/                           Runner、后台任务与生命周期 Hook
  hooks.json / mcp_config.json        Antigravity 注册配置
  orchestrator-config.json           插件默认配置
  mcp/                               Stdio 服务与设置面板源码
tests/verify.mjs                      六组零费用验证
```

从仓库根目录运行以下命令。

```sh
npm --prefix plugins/codex/mcp install
npm run build:ui
npm test
```

测试覆盖隐私扫描、Runner 参数、配置 CLI、两个 Hook 及 MCP Stdio 协议。测试使用临时插件目录和模型缓存，退出后清理临时文件，保留工作区设置，全程无需 Codex 登录或调用付费模型。

## 致谢与许可

感谢上游 Antigravity 移植项目 [vacuityv/codex-plugin-antigravity](https://github.com/vacuityv/codex-plugin-antigravity)，以及最初提供 Codex 插件设计的 [openai/codex-plugin-cc](https://github.com/openai/codex-plugin-cc)。

本项目采用 [MIT License](LICENSE)。
