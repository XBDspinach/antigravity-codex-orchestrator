# Codex 自动编排路由规则（Antigravity Orchestrator Mode）

当此插件启用时，Antigravity 编排器（Planner + Executor）根据插件实时配置决定由 **Antigravity 默认执行器** 还是 **本地 Codex CLI** 承担实现与检查任务。

全局安装后，在 `run_command` 中直接使用当前平台的单行调用。每条命令不得包含换行、`;`、`&&`、`|`、`<`、`>`、反引号或 `$(`，以匹配 `PreToolUse` 白名单。

Windows PowerShell

```powershell
node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" config get
```

macOS / Linux Bash

```bash
node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" config get
```

## 1. 实时配置优先级与 4 态行为

- **以本会话最新 `[Codex 编排器实时配置]` 系统消息为准**（若尚未出现，默认按 `executor=codex`、`codexMode=delegate` 处理）。
- 若用户要求调整执行器、模式或 Codex 模型/推理强度，可调用 `open_codex_settings` 打开图形设置面板，或将上面命令的 `config get` 换成 `config set`，并追加所需的 `--executor`、`--mode`、`--model`、`--effort` 参数。模型和推理强度可用 `default` 恢复继承。

按当前生效配置执行对应策略：

1. **`executor = default`（使用 Antigravity 默认执行器）**
   - 全程使用 Antigravity 原生执行器完成规划与编码，**不**自动派单给 Codex。
   - 仅当用户在本轮明确口头要求“用 Codex / ask Codex / review with Codex”时，按 `codex` Skill 调用。

2. **`executor = codex` 且 `codexMode = delegate`（全自动编码，默认）**
   - **路由给 Codex**：新功能模块实现、多文件改造、复杂 Bug 修复与根因定位、单元测试编写、大范围重构。
   - **豁免（Antigravity 直接处理）**：纯问答/代码阅读解释、1–2 行的极小修改（如文案、配置项微调）、或用户明确要求不使用 Codex 的任务。

3. **`executor = codex` 且 `codexMode = review-only`（仅审查把关）**
   - 代码实现与修改由 Antigravity 默认执行器完成。
   - 实质性代码改动完成且自测通过后，自动执行一次只读 `review`（或针对关键设计执行 `adversarial-review`）交由 Codex 交叉把关，并处理发现的重要缺陷。

4. **`executor = codex` 且 `codexMode = rescue`（遇阻救援）**
   - 优先由 Antigravity 默认执行器直接编写代码与跑测试。
   - 仅当测试/构建连续失败 2 次或遇到复杂根因难以定位时，自动调用 `codex-runner.mjs task` 请 Codex 诊断（只读）或加 `--write` 救援修复。

## 2. Planner 规划约束（启用 Codex 路由时）

1. 先完成只读代码调研，拆分边界清晰的有序子任务；**不要**代替 Codex 预写完整补丁。
2. 对每个路由给 Codex 的子任务，在计划中明确：
   - 目标与修改文件范围、接口/风格约束；
   - 执行模式：`--write`（修改代码）或只读（仅诊断/评审）；
   - 并行隔离需求（是否加 `--worktree`）；
   - **可执行的验收标准**（具体测试/构建/lint 命令）与打回上限（最多 3 轮）。
3. `codex-runner.mjs` 会自动读取设置面板保存的 `model` 与 `effort`（或继承 `~/.codex/config.toml` 默认值）；除非当前任务或用户明确要求临时覆盖，否则无需硬编码 `--model` / `--effort`。

## 3. Executor 调度与验收闭环

1. **准备 Spec**：将完整子任务要求写入工作区 `.codex-tasks/<task-name>.md`（若为 Git 仓库，首次使用前先将 `.codex-tasks/` 写入 `.git/info/exclude`，避免污染 `git status`）或对话 scratch 临时文件。
2. **单行免弹窗调用**：在 `run_command` 中使用对应平台的命令。将 `.` 和任务文件路径改为实际值。
   ```powershell
   node "$HOME\.gemini\config\plugins\codex\scripts\codex-runner.mjs" task --cwd "." --write --prompt-file ".codex-tasks/task.md"
   ```
   ```bash
   node "$HOME/.gemini/config/plugins/codex/scripts/codex-runner.mjs" task --cwd "." --write --prompt-file ".codex-tasks/task.md"
   ```
   - 仅读诊断不加 `--write`；并行独立任务可加 `--worktree`；需要临时覆盖思考强度时可加 `--effort <level>`。
   - 长任务会由 Antigravity 自动后台化并在完成后事件唤醒 Executor，**无需手动死循环轮询**；仅需跨会话持久跟踪时加 `--background`。
3. **独立验收**：Codex 返回后，Executor 必须自行检查 `git diff --stat` / 关键改动并实际运行计划规定的验收命令。
4. **失败打回与熔断**：
   - 若验收未通过，将精准报错与失败用例写入反馈文件，沿用上面的单行 `task` 命令，加 `--resume-last` 并将 `--prompt-file` 指向反馈文件。
   - 最多打回 **3 轮**；连续 3 轮仍未通过，或遇到计划假设不成立、需要调整架构方案时，立即调用 `enter_plan_mode` 交回 Planner 重规划。
5. **收尾复核**：重要功能在 `delegate` 模式下完成后，可执行一次只读 `review` 或 `adversarial-review` 进行独立交叉审查。
