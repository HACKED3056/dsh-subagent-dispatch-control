# 工位B 审计报告：远程插件 Ayowait/dsh-subagent-dispatcher（v1.1.0）

> 审计对象：GitHub `Ayowait/dsh-subagent-dispatcher` @ `main`（package.json v1.1.0；13 个文件；核心 `lib/index.js` 18,269 B；src/ 另有 TypeScript 双份实现）
> 审计方式：**只读**。经 GitHub contents API 取源码并以 base64 解码阅读；**未 clone、未执行对方代码、未安装插件、未运行对方测试**。
> 写入面：仅本文件 `reports/audit-vs-ayowait-remote.md`。
> 审计时间：2026-12-09（Asia/Shanghai）。
> 证据定位说明：本报告用「文件 + 符号 + 代码片段」定位，不标行号。原因见 0.3：`raw.githubusercontent.com` 及两个 CDN 镜像在本机网络均被拦截（`fetch failed`），审计中途 GitHub 匿名 API 又触发限流（60 次/小时）；行级精确定位不具备条件，代码片段本身即一手证据。

---

## 0. 证据与口径

### 0.1 一手材料（GitHub contents API，base64 解码）

| 文件 | 字节 | 用途 | 取证状态 |
|---|---:|---|---|
| `lib/index.js` | 18,269 | 插件唯一运行时实现 | 全文 |
| `src/verifier.ts` | 2,556 | 验收引擎的 TS 第二份实现 | 全文 |
| `src/types.ts` | 1,129 | 对外类型/契约 | 全文 |
| `src/index.ts` | 173 | 反向 re-export `lib/index.js` | 全文 |
| `cordis.patch.yml` | 463 | bundle 层 patch（insert 形状） | 全文 |
| `package.json` | 990 | manifest | 全文 |
| `README.zh.md` / `README.md` | 9,571 / 9,070 | 宣传口径与流程图 | 全文 |
| `CHANGELOG.md` | 5,134 | 版本史与自述修复记录 | 全文 |
| `install.ps1` | 5,318 | 一键安装/卸载器 | 全文 |
| `test/dispatcher.test.js` | 10,656 | 5 个用例 | 全文 |
| `.gitignore` / `LICENSE` | 126 / 1,056 | MIT 许可证 | 树内确认 |

仓库树（git trees API，`main`）：13 个 blob + `lib/`、`src/`、`test/` 三个目录，与「13 个文件」一说一致。

### 0.2 宿主侧对照证据（用于判断 manifest 与 patch 形状，非对方代码）

- 本机真实 profile：`C:/Users/HACKED/.dsh/profiles/desktop/{package.json, cordis.patch.yml}`，patch 文件首行注释自述为「a top-level YAML array of loader patch entries (id-targeted config overrides, disables, and insert lists; !!js expressions allowed)」，首条是 `- id: llm-pi-ai` 形式的**既有条目覆盖**。
- 本机已装的同宿主 peer 插件 `dsh-subagent-dispatch-control` v1.1.1 的 manifest 作为「成熟形状」对照（见 1.2）。
- 详情页 `awesome-dsh-plugin.com/zh/p/Ayowait/dsh-subagent-dispatcher/`：分类「工具与能力」、收录 **2026-10-31**、★0；安装命令 `dsh plugin --profile web add github:Ayowait/dsh-subagent-dispatcher`；页面自带安全提示「装任何插件都等于在你的机器上跑第三方代码……工具审批管不到它」。

### 0.3 审计局限（诚实声明）

1. **raw.githubusercontent / jsDelivr / githack 在本机网络不可达**，只能走 GitHub contents API；审计后期 API 触发匿名限流，无法再取更多文件或做行号锚定。本报告所引代码均来自限流前取得的全文快照。
2. **宿主 DSH 实现位于 `app.asar`**，Electron 归档对独立只读工具不可读（`ARCHIVE_MEMBER_UNSUPPORTED`），因此凡涉及宿主运行时语义（`waitForChildren` 的等待粒度、`delivery: 'parent'` 的真实行为、`isConcurrencySafe` 的调度语义、patch 的 id 覆盖/insert 语义）的判断，均标注「未核」，只按命名、注释和 changelog 推断。
3. 未核实 npm 上是否真的存在同名包（README/CHANGELOG 声称 npm 包名已归属本项目）。
4. 未做运行时取证：未执行插件、未复现 `exec` 行为、未安装。

### 0.4 任务书「已知要点」核实结论

| # | 任务书要点 | 核实结论 | 证据 / 修正 |
|---|---|---|---|
| 1 | `apply()` 单入口 | 成立 | `lib/index.js`：`export function apply(ctx, rawConfig = {})`，仅此一个导出入口 |
| 2 | systemPrompt 注入「何时必须用 dispatch_task」 | 成立，且更强 | 注入文案含「**必须优先调用**」，order 取 `getSectionOrder('TOOL_SUBAGENT')` ?? 2800；无开关可关 |
| 3 | 注册工具 7 参数 | 成立 | `task / acceptance_criteria / verification_command / expected_files / model / reasoning_effort / max_retries` |
| 4 | `startActivation({provider:'spawn'})` | 成立（provider 可配） | `providerName = config.subagentProvider || 'spawn'`，请求里再带 `{cwd, prompt, parent, agentOptions?}` |
| 5 | `waitForChildren` | 存在，但两处偏软 | 调用后**catch 只 warn 便继续验收**；等待对象是 `parentAgent` 的全部 children（推断，未核） |
| 6 | `verifyExpectedFiles`（existsSync + statSync） | 成立，但判据弱于文案 | 只查「存在 + size>0 仅告警」；**0 字节文件仍判 verified** |
| 7 | `runVerificationCommand`（`node:child_process` exec） | 成立 | 见风险 R1：直接 shell 执行，绕过工具审批与 DSH 沙箱 |
| 8 | 失败回灌 missing/退出码，默认 maxRounds=3 | 部分成立 | 回灌只含缺失文件 + 命令输出（2048 截断）；实际尝试轮次 = `max_retries + 1`，默认 **4 轮**，与 README「默认 3 轮」不符 |
| 9 | 无 subagents 服务直接 throw | 成立，但生产不可达 | `inject = ['tools','systemPrompt','subagents']` 声明为必需依赖，宿主不会在缺服务时装载本插件，该 throw 实际只能被单测触发 |
| 10 | `install.ps1` 直改 `~/.dsh/profiles/desktop` 的 package.json 与 cordis.patch.yml | 成立 | 另有备份/卸载；但脚本追加的 patch 片段与包内 `cordis.patch.yml` **形状、键集均不同**（R8） |

---

## 1. 项目速览

### 1.1 基本信息

| 项 | 值 | 证据 |
|---|---|---|
| 包名 | `dsh-subagent-dispatcher`（v1.1.0 由 `dsh-task-dispatcher` 更名而来） | package.json；CHANGELOG 1.1.0 |
| 定位（自述） | 把「局部/低复杂度/例行」任务交给轻量子 Agent 执行，**自动验收**，只回传浓缩报告，声称省 70%~90% 主会话 token 与推理开销 | README.zh.md 首段；README.md 首段 |
| 版本 / 授权 | 1.1.0 / MIT | package.json；LICENSE |
| 仓库热度 | ★0；创建 2026-10-29T13:54Z；最后推送 2026-10-31T02:12Z；89 KB | GitHub repo API |
| 目录收录 | awesome-dsh-plugin「工具与能力」，收录 2026-10-31 | 详情页 |
| 体量 | 13 blob；唯一运行时文件 18,269 B；零运行时依赖（仅 node 内建） | tree API；lib/index.js import 段 |
| 导出 | `name` / `inject` / `apply` | lib/index.js；src/index.ts 反向 re-export |
| 测试 | `npm test` → `node --test test/dispatcher.test.js`（5 个 it） | package.json scripts；测试文件 |
| 形态 | 单文件、纯函数式注册（apply 内注册 tool + prompt section），无 client 半、无 locale、无 UI | 全仓库 |

一句话：**它不是「管控平面」，而是一个「委派 + 事后验收」的薄封装**——把「派出去」和「查一下」拼成一个工具，本身没有隔离、没有台账、没有叫停。

### 1.2 manifest 形状（与同宿主 peer 插件对照）

远程 `package.json` 的 `dsh` 段只有一项：

```json
"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }
```

| manifest 字段 | 远程 v1.1.0 | 本机 peer v1.1.1（对照） |
|---|---|---|
| `dsh.bundle.patch` | 有 `./cordis.patch.yml` | 同 |
| `dsh.manifestVersion` | 缺 | 1 |
| `dsh.kind` | 缺 | `plugin` |
| `dsh.capabilities` | 缺 | `["tools:register","system-prompt:write"]` |
| `dsh.labels` | 缺 | `["prompt-modification"]` |
| `engines`（宿主/Node 兼容区间） | 缺 | `node >=24.9.0` / `dsh >=0.2.2-0 <0.3.0` |
| `peerDependencies` | 无（CHANGELOG 自述「清理无用 peer 依赖」） | `@deepseek-ai/dsh` optional |
| `repository/homepage/bugs` | 全无 | 有 |

影响：安装器拿不到宿主兼容区间；`capabilities` 缺失使宿主侧「这插件要用哪些能力」的声明为空（是否为硬性要求未核，仅作成熟度差距记录）。`dsh.bundle.patch` 是它唯一符合宿主 bundle 约定的形状。

### 1.3 安装路径（三条，互不一致）

1. **`dsh plugin add github:`**（README）／详情页给的是 `dsh plugin --profile web add github:Ayowait/dsh-subagent-dispatcher`，并提示 git 安装要放行 `allowBuilds`（否则可能停在 `ERR_PNPM_GIT_DEP_PREPARE_NOT_ALLOWED / ERR_PNPM_IGNORED_BUILDS`）——README 完全没提这一步。
2. **npm 名安装**：`dsh plugin add dsh-subagent-dispatcher`（CHANGELOG 称包名已归属；本工位未核 npm 是否存在该包）。
3. **`install.ps1`**（README 称「推荐」）：直接改 `%USERPROFILE%/.dsh/profiles/desktop/package.json`（加 `link:<绝对路径>` 依赖 + `dsh.profile.bundles`）和 `cordis.patch.yml`（追加扁平 `- id:` 条目），带 `.bak-<plugin>-<时间戳>` 备份与 `-Uninstall`。
4. **手动**：README 给 link + bundles + 手动 patch 片段；手动片段用的是扁平 `- id:`，与仓库内 `cordis.patch.yml` 的 `- insert:` 形状不同。

### 1.4 热度与维护信号

★0、无 release/tag 证据、无 CI 配置、单作者、仓库仅存活 2 天（10-29 创建、10-31 更名发 1.1.0）。CHANGELOG 自述 1.0.1 一天内修了 4 个 P0（schema 崩溃、返回 schema 与返回值不一致导致每次成功调用都报错、异步抢跑误判、缺 inject 声明），说明 1.0.0 是「发了就坏」的状态；1.1.0 只是更名 + 文档。

---

## 2. 结构与数据流

### 2.1 文件职责

| 文件 | 体量 | 职责 | 备注 |
|---|---:|---|---|
| `lib/index.js` | 18,269 B | **全部实现**：配置、prompt 注入、工具定义、验收（内联的文件/命令检查）、重试闭环、报告渲染 | 唯一被宿主加载的入口（`main`/`exports["."]`） |
| `src/index.ts` | 173 B | `export { apply, name, inject } from '../lib/index.js'` | **反向依赖 lib 的 JS**，说明 TS 只是影子 |
| `src/verifier.ts` | 2,556 B | 文件/命令检查的 TS 第二份实现 | 与 lib 内联函数逐段重复 |
| `src/types.ts` | 1,129 B | 配置/参数/返回类型 | 有与实现不一致的字段（见 R7/R16） |
| `cordis.patch.yml` | 463 B | bundle 层 patch：`- insert: - id/name/config`，含 8 个配置键 | 与 install.ps1 追加的片段不同 |
| `install.ps1` | 5,318 B | 改 profile manifest + patch | 见 R8 |
| `test/dispatcher.test.js` | 10,656 B | 5 个用例：metadata / schema / 缺服务 / 派发+等待+验收 / 重试回灌 | 见 R15 |

### 2.2 apply() 启动期做三件事

```js
export function apply(ctx, rawConfig = {}) {
  const config = { ...DEFAULT_CONFIG, ...rawConfig };
  const toolName = config.toolName || 'dispatch_task';

  // 1) 无条件注入系统提示词（教模型「什么时候必须用」）
  if (ctx.systemPrompt && typeof ctx.systemPrompt.section === 'function') {
    const order = typeof ctx.systemPrompt.getSectionOrder === 'function'
      ? (ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT') ?? 2800) : 2800;
    ctx.systemPrompt.section({ name: 'tool:' + toolName, order, text: () => '...必须优先调用 dispatch_task...' });
  }

  // 2) 定义 toolDefinition：parameters schema + output.schema + execute + render + presentCall
  // 3) 注册
  if (ctx.tools && typeof ctx.tools.register === 'function') ctx.tools.register(toolDefinition);
}
```

三点观察：

- **配置合并无校验**：`rawConfig` 任意键直接覆盖，未知键静默忽略；无 schema 声明。
- **prompt 注入不可关闭**：没有 `enableSystemPrompt` 之类的开关，装了插件就改变主模型的路由行为（见 R9）。
- **注册无幂等保护**：重复 apply 会重复 `tools.register`（宿主是否报错未核），`ctx.logger` 仅用于日志。

### 2.3 execute() 调用链（单轮与重试）

```text
主模型 tool call: dispatch_task({ task, acceptance_criteria?, verification_command?,
                                 expected_files?, model?, reasoning_effort?, max_retries? })
  │
  ├─ exec.agent 存在性校验（无 → throw）
  ├─ cwd = exec.agent.cwd || exec.agent.session.cwd || process.cwd()
  ├─ task 去空白（空 → throw）
  ├─ 参数归一：acceptanceCriteria / verificationCommand / expectedFiles=[]
  ├─ maxRetries = args.max_retries（Number.isSafeInteger 且 >=0）否则 config.maxRounds 否则 2
  ├─ maxAttempts = maxRetries + 1
  ├─ targetReasoningEffort = args.reasoning_effort || config.defaultReasoningEffort || 'low'
  ├─ targetModel / targetProvider = args.model || config.defaultModel / config.defaultProvider
  ├─ providerName = config.subagentProvider || 'spawn'
  ├─ providerCaps = ctx.subagents.getProvider(providerName)?.capabilities（try/catch 吞）
  ├─ agentOptions =（想要且 provider 未声明 agentOptions:false）? {model?, provider?, reasoningEffort?} : undefined
  │
  ├─ for attempt = 1 .. maxAttempts:
  │    ├─ prompt = basePrompt (+ "第 N 轮验收未通过，请针对以下问题修正" + extraFeedback)
  │    ├─ activation = await ctx.subagents.startActivation({
  │    │      provider: providerName,
  │    │      label: '分发任务: <task 前20字>' (+ 纠错轮次),
  │    │      request: { cwd, prompt: [{type:'text', text: prompt}], parent: parentAgent, agentOptions? },
  │    │      signal: exec.signal,
  │    │      delivery: 'parent' })
  │    ├─ lastChildId = activation.childId
  │    ├─ await ctx.subagents.waitForChildren(parentAgent)   失败仅 logger.warn，继续往下
  │    ├─ fileCheck = config.autoVerifyFiles === false ? {verified:true} : verifyExpectedFiles(expectedFiles, cwd)
  │    ├─ cmdCheck  = await runVerificationCommand(verificationCommand, cwd, config.verificationTimeoutMs)
  │    ├─ if (fileCheck.verified && cmdCheck.success) break
  │    └─ extraFeedback = [缺失文件行, 命令失败行].filter(Boolean).join('换行')
  │
  └─ return { status, summary, deliverables, filesModified, verificationResult,
              criteriaCheck, roundsUsed, tokenSavings }
       → 宿主 validateJsonSchemaValue(output.schema, value)
       → output.render() 生成中文 markdown 报告 → 进入主会话
```

### 2.4 状态机与「轮」的口径

| 变量 | 含义 | 取值 |
|---|---|---|
| `attempt` | 本轮序号，1 起 | 1..maxAttempts |
| `roundsUsed` | 已经跑过的轮数 = attempt | 1..maxAttempts，返回给主模型 |
| `maxAttempts` | 总尝试数 = `maxRetries + 1` | 默认 4（config.maxRounds=3） |
| `status` | 仅两态 | `accepted` / `rejected`（TS 里的 `failed` 不可达） |

口径偏差：README/配置表把 `maxRounds` 解释成「自动修正最大轮次=3」，代码把它当**重试次数**，于是总尝试为 4。任务书里的「默认 maxRounds=3」需按此修正。

### 2.5 数据流与信任边界

| 层 | 发生了什么 | 风险提示 |
|---|---|---|
| 宿主进程 | 插件 `import` `node:child_process`，与宿主同进程同权限 | 插件可执行任意命令，宿主工具审批看不到它 |
| 父会话 | 只收到 8 字段对象 + 一段 markdown 渲染文本 | 见 R12：8 字段里没有子代理真实产出 |
| 子会话 | `startActivation` 新建独立 agent 会话，`provider: 'spawn'` | 子会话确实独立，但工作区不独立 |
| 工作区 | `cwd` 直接取父 agent 的 cwd，子代理与验收命令都在此读写 | 无快照、无回滚、无隔离（R4） |
| 命令执行 | `exec(command, {cwd, timeout: 30000, maxBuffer: 2MB})`，继承宿主环境变量 | 任意 shell、凭据可读、无审批、不可中止（R1） |

### 2.6 配置项真实接线情况

`DEFAULT_CONFIG` 8 个键 + cordis.patch 8 个键，逐个核对是否被真正消费：

| 配置 | 默认 | 代码里是否真的用到 | 备注 |
|---|---|---|---|
| `toolName` | `dispatch_task` | 是（prompt 名、工具名、卡片前缀） | |
| `defaultReasoningEffort` | `low` | 是（进 `agentOptions.reasoningEffort`） | 不校验枚举 |
| `defaultProvider` | `''` | 是（进 `agentOptions.provider`，与 `subagentProvider` 是两个概念） | 命名易混 |
| `defaultModel` | `''` | 是（进 `agentOptions.model`） | 不校验 |
| `maxRounds` | 3 | 是（作为缺省重试次数） | 与 README 的「轮次」口径不一致 |
| `maxResultChars` | 16384 | **否，未接线**（死配置） | 见 R16 |
| `autoVerifyFiles` | true | 是（控制文件检查是否执行） | |
| `subagentProvider` | `spawn` | 是（作为 activation provider） | README 配置表**没列**这一项 |
| `verificationTimeoutMs` | 30000 | 是（传给 `exec`） | patch 里没写，靠默认 |

---

## 3. dispatch_task 参数与返回 schema

### 3.1 输入参数（逐项）

| 参数 | schema | 语义 | 代码消费方式 | 边界与风险 |
|---|---|---|---|---|
| `task` | `string`，required | 委派任务说明 | `trim()` 判空后拼进 `basePrompt『### 任务内容』` | 无长度上限；不要求结构化，长文直接进子提示词 |
| `acceptance_criteria` | `string` | 验收准则清单 | 拼进子提示词『### 验收准则』；最后**原样回显**到 `criteriaCheck` | **从不校验**；见 R10 |
| `verification_command` | `string` | 交付后执行的验证命令 | `exec` 直接跑（shell） | 任意命令、绕过审批、无信号中止；见 R1 |
| `expected_files` | `array<string>` | 预期新增/修改的文件 | `pathResolve(cwd, p)` 后 `existsSync`+`statSync` | 无路径约束；只看存在与大小；见 R2 |
| `model` | `string` | 子 Agent 模型 | `agentOptions.model`（受能力探测门控） | 不校验 provider 归属；不校验是否存在 |
| `reasoning_effort` | `string` | 推理档位 | 默认 `low`，进 `agentOptions.reasoningEffort` | 无 enum；README 写 4 档、types.ts 还含 high/xhigh/max（漂移） |
| `max_retries` | `number` | 失败重试次数 | `maxAttempts = n + 1` | `Number.isSafeInteger` 才认；1.5 被静默忽略回落默认；**无上界**（1e6 会被接受） |

schema 细节：根节点 `type:'object'`、`additionalProperties:false`、`required:['task']`；属性级 `required` 已刻意避开（注释说明宿主 `assertSupportedJsonSchema` 不接受属性级 required）。这是 1.0.1 的 P0 修复点，写法**正确**（见优点 A1）。

### 3.2 返回对象（逐项）

| 字段 | schema | 实际取值 | 问题 |
|---|---|---|---|
| `status` | `string`（无 enum） | 仅 `'accepted'` / `'rejected'` | types.ts 声明了 `'failed'`，实现永不返回（契约漂移） |
| `summary` | `string` | 固定模板：`子Agent任务已分发并执行完毕 (Subagent ID: ..., 共 N 轮)` | **不含子代理任何真实产出**（R12） |
| `deliverables` | `string` | `expectedFiles.join(', ')` 或 `'工作区直接修改'` | 是「期望清单」，不是「实际交付」 |
| `filesModified` | `array<string>` | **恒等于 `expectedFiles`**（无基线、无 diff） | README 示例把它当「已改文件」展示（R3） |
| `verificationResult` | `string` | 「子Agent已完成 (ID)、共 N 轮」+ 命令 message + 每个文件的通过/失败/警告明细 | 失败时**不含命令的真实输出**（输出只回灌给子代理） |
| `criteriaCheck` | `string` | `acceptanceCriteria` 原样回显，缺省 `'根据验收标准完成'` | 不是「符合情况」，是「准则原文」 |
| `roundsUsed` | `number` | 实际尝试轮数 | 唯一有信息量的进度字段 |
| `tokenSavings` | `string` | 固定串：`通过独立子会话沙箱隔离，大幅节省主会话上下文与推理 Token` | **零计量**，纯口号（R6） |

schema 层写法正确（`additionalProperties:false` + 8 个 `required` 与返回值逐字段对齐），CHANGELOG 记录过 1.0.1 因字段名 snake/camel 不一致导致「每次成功调用都报错」，此处已修好，需要肯定。

### 3.3 契约层面的问题

1. `status` 没有 `enum`，宿主与消费方无法从 schema 得知合法值；`failed` 是死值。
2. `required` 全字段必填 + `additionalProperties:false`：任何「加一个字段」都要同步改 schema，否则每次调用都抛 `ToolOutputError`——作者自己在注释里警告过这个坑，说明这是该插件的高频踩雷点。
3. 三个字段（`summary` / `tokenSavings` / `criteriaCheck`）在语义上是**装饰性文案**，不是观测数据；主模型若把它们当证据，会被误导。
4. `render` 输出的 markdown 只拼装上述 8 字段，没有截断上限（`maxResultChars` 未接线），文件清单长时报告可无限膨胀。

### 3.4 render / presentCall

- `render(_args, value)` → `[{type:'text', text: formatDeliveryReport(value)}]`，中文报告：状态 emoji、轮次、摘要、文件列表、验收结果、准则、token 节约。
- `presentCall(callArgs)` → `{ card:'generic', title:'分发任务: <task 前25字>', kind:'other', rawInput: task }`（CHANGELOG 称按官方卡片形状修过）。
- `isConcurrencySafe: () => false`：声明本工具不可与其它工具并发执行——这意味着**主模型无法在同一次调用里并行派发多个任务**，与「轻量子 Agent 并行」的直觉相反（本插件也没有并行编排能力）。

---

## 4. 验收引擎：实现与边界

### 4.1 文件检查 `verifyExpectedFiles(files, cwd)`

实现（lib 内联版本，与 `src/verifier.ts` 同逻辑）：

```js
function verifyExpectedFiles(files, cwd) {
  if (!Array.isArray(files) || files.length === 0) return { verified: true, missing: [], details: [] };
  const missing = [], details = [];
  for (const relativePath of files) {
    const fullPath = pathResolve(cwd || process.cwd(), relativePath);
    if (!existsSync(fullPath)) { missing.push(relativePath); details.push('文件不存在'); }
    else {
      const stat = statSync(fullPath);
      if (stat.size === 0) details.push('文件存在但内容为空 (0 字节)');   // 仅告警，不进 missing
      else details.push('正常存在 (' + stat.size + ' 字节)');
    }
  }
  return { verified: missing.length === 0, missing, details };
}
```

判定表：

| 场景 | 代码行为 | 是否算「通过」 |
|---|---|---|
| 文件不存在 | 进 `missing` | 否 |
| **0 字节文件** | 只记告警，不进 `missing` | **通过**（与 README「存在且非空」矛盾） |
| 路径是目录 | `existsSync` 为真，`stat.size` 非 0（POSIX） | 通过（Windows 上可能 0 字节告警，仍通过） |
| 文件**先于本轮存在**、子代理根本没动 | 无基线无从判断 | 通过（stale 文件即交付） |
| `../../etc/hosts` 之类逃逸路径 | `pathResolve` 直接拼接 | 通过（且可探测任意文件是否存在） |
| `statSync` 抛 EACCES/ENOENT 竞态 | 未 try/catch，异常冒泡 | 工具调用以原始异常失败 |
| `autoVerifyFiles:false` | 直接返回 `{verified:true}` | 全部通过 |
| 未传 `expected_files` | 空数组直接 verified | 通过 |

结论：文件检查是「存在性探针」，不是「交付验收」；它既不确认文件是本轮产物，也不确认内容正确，甚至不确认非空。

### 4.2 命令检查 `runVerificationCommand(command, cwd, timeoutMs)`

```js
const execAsync = promisify(exec);
...
const { stdout, stderr } = await execAsync(command.trim(), {
  cwd: cwd || process.cwd(),
  timeout: timeoutMs || 30000,
  maxBuffer: 2 * 1024 * 1024,
});
const output = (stdout + '换行' + stderr).trim();
return { executed:true, success:true, exitCode:0, output: truncateText(output || '(命令执行成功，无额外输出)', 2048), ... };
} catch (error) {
  const output = ((error.stdout || '') + (error.stderr || '') + error.message).trim();
  return { executed:true, success:false, exitCode: error.code || 1, output: truncateText(output, 2048), ... };
}
```

| 维度 | 实况 | 风险 |
|---|---|---|
| 执行方式 | `node:child_process.exec` → 走系统 shell（Windows cmd.exe） | 完整 shell 语义，命令拼接/管道/重定向均可 |
| 审批/沙箱 | **完全没有**；与插件同进程权限，不经过 DSH 的 bash 工具与工具审批 | 见 R1：模型可借 `verification_command` 直接执行任意命令 |
| 环境 | 继承宿主进程 env（含模型 API Key 等凭据） | 子命令/脚本可读取 |
| 中止 | 未传 `signal`；父会话中断也杀不掉 | 最长拖到 `timeout` 才结束 |
| 超时 | 默认 30s；`exec` 超时错误走 catch，`error.code` 可能是字符串（如 ETIMEDOUT） | 「退出码」展示可能是字符串，语义混乱 |
| 输出 | 截断 2048 字符 | 失败诊断只回灌给子代理；父会话看不到 |
| 判定 | 仅「退出码 0 / promise resolve」 | 不解析 TAP/JUnit 结果，不看「测试是否真跑了」 |
| 副作用 | 每轮都跑，最多 `maxAttempts` 次 | `npm test` 缓存、迁移、格式化等副作用会重复叠加 |
| 未提供命令 | `{executed:false, success:true}` | 不构成任何验收 |

### 4.3 重试回灌

```js
extraFeedback = [
  fileCheck.missing.length > 0 ? '缺失或异常文件：' + fileCheck.missing.join(', ') : '',
  cmdCheck.executed && !cmdCheck.success
    ? '验证命令 ... 执行失败（退出码 ...）：' + cmdCheck.output
    : '',
].filter(Boolean).join('换行');

const prompt = extraFeedback
  ? basePrompt + '第 N 轮验收未通过，请针对以下问题修正后重新交付：' + extraFeedback
  : basePrompt;
```

| 维度 | 行为 | 结论 |
|---|---|---|
| 反馈内容 | 缺失文件清单 + 命令失败（退出码 + 2048 字符输出） | 信息量尚可，但**不含验收准则、不含上轮产物、不含 diff** |
| 重试形态 | **每轮新建一次 `startActivation`**（新子会话、新 childId） | 上一轮子代理的上下文全部丢弃；不是「同一个 worker 反复修」 |
| 上一轮子代理 | 未 kill、未清理、未等待 | 与新一轮并行可能冲突（工作区共享） |
| 轮次上限 | `maxRetries + 1`；`max_retries` 无上界 | 可被模型/注入放大成极长循环（R5） |
| 断点 | `fileCheck.verified && cmdCheck.success` | 二者都通过才 break |
| 全部失败后 | 返回 `rejected`，不抛错 | 主模型需自行判断是否接手；失败命令输出只进了子提示词 |
| 回滚 | 无 | 失败轮的残留文件留在工作区（R4） |

### 4.4 验收矩阵（按参数组合穷举）

| expected_files | verification_command | autoVerifyFiles | 首轮可能结果 | 说明 |
|---|---|---|---|---|
| 空 | 空 | true | **必然 accepted** | 文件检查空转、命令检查空转 → 零证据通过（R10） |
| 空 | 有 | 任意 | 命令决定 | 只看命令 |
| 有 | 空 | true | 存在性决定 | stale/0 字节也可能通过 |
| 有 | 空 | false | **必然 accepted** | 两项都不查 |
| 有 | 有 | true | 二者 AND | 唯一有实际约束的组合 |

也就是说：**只要模型不填写 `expected_files` / `verification_command`（二参都是可选），这个「自动验收插件」就退化成「转发器 + 固定文案」**；而 schema 只要求 `task`，模型完全有动机省略这两个会拖长流程的参数。

### 4.5 README 流程图 vs 代码（逐节点核对）

| README 画的节点 | 代码里是否存在 | 说明 |
|---|---|---|
| 「预期文件是否存在且非空？」 | 部分 | 存在性有；「非空」只告警不拦截 |
| 「验证命令是否通过？」 | 是 | 退出码 0 |
| 「是否满足验收准则？」 | **不存在** | `acceptance_criteria` 只回显，从不判定 |
| 「完全独立的临时沙箱会话」 | **不存在** | `cwd` 继承父 agent 工作区，无隔离/无快照 |
| 「不达标自动在沙箱里打回修复」 | 变形 | 是**新建另一个子会话**重跑，工作区不变、无回滚 |
| 「仅接收几百 Token 的精炼报告」 | 形式有、内容空 | 8 字段模板确实短，但不含子代理真实产出 |
| 「节省 70%~90%」 | 无度量 | 无基准、无对照、无口径（R6） |

---

## 5. 优点（每条给源码证据）

**A1. 工具 schema 主动适配宿主约束，且做了「参数 schema + 返回 schema」双向契约。**
证据：`toolParametersSchema` 使用标准 `object/properties/required` 且刻意不用属性级 `required`（注释写明 `assertSupportedJsonSchema` 的限制）；`toolOutputSchema` 与 `execute()` 返回对象逐字段同名、`additionalProperties:false`，`required` 8 项与返回值一一对应；CHANGELOG 把「返回 schema 与返回值不一致导致每次成功调用都报错」列为已修的 P0。价值：这正是 DSH 工具最容易踩的坑，作者把坑写进注释和测试，方案可复用。保留意见：`status` 缺 `enum`。

**A2. 先等子代理完成、再验收。**
证据：`await ctx.subagents.waitForChildren(parentAgent)` 明确在 `verifyExpectedFiles` / `runVerificationCommand` 之前；CHANGELOG 1.0.1 记录这是修「异步启动未完成即抢跑验收判定」的 P0。价值：异步子代理 + 同步验收必须显式 join，否则验收结果不可信。

**A3. 失败回灌的骨架是成立的。**
证据：`extraFeedback` 由缺失文件与命令失败（含退出码、输出）拼成，下一轮 prompt 追加「第 N 轮验收未通过…」；测试用例 4 断言 `attempt >= 2` 且第二轮 prompt 含「验收未通过」。价值：把机器可读的验收结论转成下一轮的自然语言纠错指令，思路正确，可移植到任何「生成—验收」闭环。

**A4. 上下文隔离的基本形态是对的。**
证据：子任务走独立 agent 会话（`startActivation`），父会话只拿 8 个字段 + 一段渲染文本；没有把子代理的终端日志/文件正文回流父会话。价值：隔离方向正确；问题在「回执内容太少/太假」，而不是「隔离没做」。

**A5. 缺依赖时明确报错，拒绝假装成功。**
证据：无 `ctx.subagents.startActivation` 时 `throw new Error('当前 DSH 环境缺少 subagents 服务，无法分发任务...')`；CHANGELOG 自述「避免假装 accepted 误导主模型」；测试用例 3 断言 rejects 匹配「缺少 subagents 服务」。价值：工具宁失败不撒谎，这个态度在同类插件里不常见。

**A6. 下发 agentOptions 前做 provider 能力探测。**
证据：`ctx.subagents.getProvider(providerName)?.capabilities`，仅当 `agentOptions !== false` 才带 `{model, provider, reasoningEffort}`，注释说明「避免接受后又被忽略的静默失败」。价值：宿主能力异构时，先问再传，比盲传参数更稳；实现上「undefined 视为支持」仍有漏洞（R13）。

**A7. 用 systemPrompt 主动塑造路由行为。**
证据：`ctx.systemPrompt.section({ name: 'tool:' + toolName, order, text: () => ... })`，文案给出三类适用任务 + 原理；order 复用官方 `TOOL_SUBAGENT` 槽位（2800）避免乱序。价值：工具不只靠 description 竞争注意力，还主动写「何时必须用」，这是可借鉴的路由工程手法（需配开关与负面清单，见 R9）。

**A8. 零运行时依赖、单文件、可读可审。**
证据：`import` 只有 `node:child_process` / `node:fs` / `node:path` / `node:util`；18 KB 单文件，无构建产物、无 vendor、无 postinstall。价值：供应链面小、审计成本低——这对「会执行任意命令的插件」尤其重要。

**A9. 报告渲染与卡片形状按宿主规范做。**
证据：`render` 返回 `[{type:'text'}]`；`presentCall` 返回 `{card:'generic', title, kind:'other', rawInput}`；CHANGELOG 记录已删非标 `presentResult` 字段。价值：UI 层不越界，交给宿主默认卡片。

**A10. 有测试骨架，且测的是真契约（schema 合规 + 返回值↔schema 一致 + 重试闭环）。**
证据：`assertHarnessCompatibleSchema`（复刻宿主关键字白名单）、`assertValueMatchesSchema`（复刻 `validateJsonSchemaValue`）、用例 5 测重试回灌。价值：方向对；但复刻校验器与无效断言是硬伤（R15）。

---

## 6. 缺点与风险

### 6.0 风险总表

| # | 级别 | 一句话 | 证据位置 |
|---|---|---|---|
| R1 | **P0** | 用 `node:child_process.exec` 直跑模型给的验证命令，绕过 DSH 沙箱与工具审批 | `runVerificationCommand` |
| R2 | **P0** | `expected_files` 只查存在与大小，0 字节/目录/陈旧文件全算通过 | `verifyExpectedFiles` |
| R3 | P1 | `filesModified` 恒等于 `expected_files`，不是真实 diff | `return` 对象 |
| R4 | P1 | 重试在同一 cwd、同工作区、无快照/回滚；失败轮污染后续轮与主工作区 | 重试循环 |
| R5 | P1 | 无叫停、无整体超时、无速率限制、`max_retries` 无上界、无台账 | 全文件 |
| R6 | P1 | 70%~90% 节省是宣传口径，零实测；`tokenSavings` 是硬编码字符串 | README + 返回对象 |
| R7 | P2 | `src/` TS 与 `lib/index.js` 双实现且已见漂移；无构建链 | src/* vs lib |
| R8 | P1 | `install.ps1` 直改 profile，patch 形状/键集与包内不一致，卸载靠行级正则 | install.ps1 |
| R9 | P1 | systemPrompt 强制「必须优先调用」并宣称「完全独立临时沙箱」，与实现不符且不可关 | prompt 文案 |
| R10 | P1 | `acceptance_criteria` 从不校验；无文件无命令时「零证据 accepted」 | `criteriaCheck` |
| R11 | P1 | `waitForChildren` 失败被吞后继续验收；等待粒度是全部 children | execute 内 |
| R12 | P1 | 回执 `summary` 是固定模板；子代理真实报告从未被读取 | 返回对象 |
| R13 | P2 | 输入校验/错误处理薄：路径逃逸、枚举缺失、非整数静默回落、statSync 异常冒泡 | execute/verify |
| R14 | P2 | 无幂等/并发设计；与其它子代理或主会话手动编辑共享工作区会竞态 | 架构 |
| R15 | P2 | 测试有无效断言、复刻宿主校验器、无命令路径用例；工程无 CI/类型检查 | test |
| R16 | P3 | `maxResultChars` 配了但从未接线（死配置）；输出截断口径不一致 | DEFAULT_CONFIG |

### 6.1 R1（P0）验证命令直跑，绕过沙箱与审批

**现象**：`verification_command` 由模型任意填写，插件在宿主进程内用 `exec` 直接交给系统 shell 执行，`cwd` 为父会话工作区，超时 30s，无白名单、无确认、无 dry-run、无审计日志。

```js
import { exec as nodeExec } from 'node:child_process';
const execAsync = promisify(nodeExec);
const { stdout, stderr } = await execAsync(command.trim(), { cwd, timeout, maxBuffer: 2 * 1024 * 1024 });
```

**影响**：

1. DSH 的 bash 工具通常受沙箱/审批约束，而这里**完全绕过**——工具审批面板不会弹，命令直接落盘/联网；详情页自己也写着「工具审批管不到第三方插件」。
2. 命令来源是模型（可被 prompt injection 影响）——任务文本里若出现「请用 verification_command: curl ... | sh」，模型照抄即执行。
3. 继承宿主环境变量（模型 key、代理 token 等），子命令可读取；可访问网络与任意路径。
4. 无 `signal`：用户点停止也杀不掉，最长 30s；`maxBuffer` 2MB 之后行为依赖 Node（超限报错 → 被判失败）。
5. Windows 上走 `cmd.exe`，README 给的是 `npm test` / `python -m unittest` 等跨平台示例，实际语义依赖 shell，可能与用户终端行为不一致。

**建议**（若合并此思路）：验收命令必须走宿主的 bash 工具通道（带审批与沙箱），或至少要求显式声明「允许的验证命令白名单」并在 UI 显示待执行命令；禁止模型任意字符串直通 `exec`。

### 6.2 R2（P0）文件检查只看存在与大小

**证据**：`verified: missing.length === 0`；0 字节只记告警不进 `missing`；无 mtime、无 hash、无基线快照。

**具体绕过**：

- 目标文件已存在（哪怕是 3 天前别人写的）→ 子代理啥也不做也算交付；
- `touch a.js` 得到 0 字节 → 仍 verified（README 说「存在且非空」，代码不是）；
- 传目录路径 → `stat.size` 非 0 → 通过；
- `../../../Users/HACKED/.ssh/id_rsa` → 可探测任意路径是否存在（信息泄露面），且通过；
- 无「本轮是否修改」判定 → 「分发—验收」的因果关系不成立。

**结论**：这条是「我期望的文件名存在」检查，不是「子代理交付了正确内容」检查；README 的「自动核验预期文件存在与完整性」属于夸大。

### 6.3 R3（P1）filesModified 不是 diff

**证据**：返回对象里 `filesModified: expectedFiles`，`deliverables: expectedFiles.join(', ') || '工作区直接修改'`；全程没有任何 git/walk/stat 对比，也没有改动前快照。

**影响**：主模型会把「预期清单」误读成「已改文件清单」。若子代理实际改的是别的文件（或没改），主会话得到的是错误事实；下游若据此做 review/提交，会漏审。

**建议**：调用前后对工作区做扫描/比对（mtime+hash 或 git status），把 `changed` 与 `expected` 分开返回。

### 6.4 R4（P1）重试共享同一非隔离工作区

**证据**：`request: { cwd, ... }` 中 `cwd` 来自 `parentAgent`；每轮直接对同一目录做验收与命令执行；无 temp dir、无 git worktree、无 `git stash`/回滚。

**影响**：

- 第一轮失败留下半成品文件，第二轮在污染态上继续（可能被上一轮 0 字节文件「满足」验收）；
- 验证命令（如 `npm test`、`npx prisma migrate`）每轮重复执行，副作用叠加；
- 与同一父代理的其它子代理/主会话手动编辑共享文件，产生写入竞态（插件无文件锁，`isConcurrencySafe:false` 只约束本工具自身不被并发调用）；
- 「回滚」只能靠用户/主模型手动补救。

### 6.5 R5（P1）无叫停、无限流、无台账

- 无取消/中断 API：`exec.signal` 只传给 `startActivation`，没传给 `execAsync`；没有任何 kill 子代理的调用。
- 无整体超时：只有单条命令 30s；每轮子代理时长不受控，`maxAttempts` 轮可无限长跑。
- 无限流：`max_retries` 只要求 `Number.isSafeInteger && >= 0`，**无上限**；模型传 `1e6` 即得 100 万轮。
- 无台账/审计：全程只有一条 `logger.info`「启动任务分发」，不记录 activation id 列表、命令原文、退出码、轮次耗时，也没有落盘（对比本机 peer 插件带磁盘台账）。
- 无幂等键：同一任务重复调用会重复执行命令。

### 6.6 R6（P1）70%~90% token 节省：宣传口径，无实测

- README.zh.md / README.md 首段：「节省高达 70% ~ 90% 的主会话 Token 与推理开销」；表格又写「节省 95%+ 上下文」「节省 80%+ 推理费」——**三个数字互不一致**；
- `tokenSavings` 字段是**固定字符串**，不含任何测量值；`roundsUsed` 是唯一真实计数；
- 仓库无 benchmark、无对照实验、无方法论、无测试数据；「例子里的 12,000+ tokens」是手写示例；
- 而且它无法测：插件不统计主会话/子会话 token（也没有 API 拿到用量）。

**影响**：这是仓库最重要的卖点，却是唯一没有证据的结论；用户决策会被误导。**合并时不要照抄任何百分比**，除非我们自己做 A/B 实测。

### 6.7 R7（P2）TypeScript 与 JavaScript 双实现漂移

**证据**：

- `lib/index.js` 内联了 `truncateText` / `runVerificationCommand` / `verifyExpectedFiles` 的**完整副本**；
- `src/verifier.ts` 是同一逻辑的第二份实现（带类型声明）；
- `src/index.ts` 反向 `export ... from '../lib/index.js'`；
- `package.json`：无 `build` 脚本、无 `tsconfig`、无 `types`、无 devDependencies；`files` 却打包 `src`。

**已见的漂移点**：

1. `src/types.ts` 的 `TaskDeliveryOutput.status` 含 `'failed'`，实现永不返回；
2. `TaskArgs.max_retries` 是 `number`，实现只认 safe integer；
3. `TaskDispatcherConfig` 含 `subagentProvider`/`verificationTimeoutMs`，README 配置表缺 `subagentProvider`；
4. `reasoning_effort` 枚举：README 写 `off/minimal/low/medium`，types 的 `defaultReasoningEffort` 还含 `high/xhigh/max`；
5. `cordis.patch.yml` 含 `maxResultChars`（死配置），README 配置表不列。

**影响**：修 bug 时改哪一份？两份都不编译、无人 CI 校验，漂移会继续扩大；npm 包体积里还多一份不可用的 TS。

### 6.8 R8（P1）install.ps1 直改 profile 的风险

**证据**：

- 硬编码 `$ProfileDir = "$env:USERPROFILE/.dsh/profiles/desktop"`（只服务 desktop profile；详情页安装命令用的却是 web profile）；
- 用 `ConvertFrom-Json` → 改 → `ConvertTo-Json -Depth 10` → `Set-Content -Encoding UTF8` **整体重写** profile 的 package.json：格式/键序/单元素数组形态可能改变（PS5.1 的 UTF8 带 BOM，虽 Node 通常能 strip，但其它工具未必）；
- `$pkg.dsh.profile | Add-Member ...` 在 `dsh.profile` 不存在时对 null 调 Add-Member，`$ErrorActionPreference='Stop'` 会中断，且此时 package.json 已被第一步重写——**留下半改状态**；
- 追加到 cordis.patch.yml 的片段是**扁平 `- id: <plugin>`**，而包内 `cordis.patch.yml` 是 `- insert: - id:`，且脚本片段少 `defaultProvider / defaultModel / maxResultChars / subagentProvider / verificationTimeoutMs` 五个键；
- 本机真实 profile 的 patch 注释说明：顶层条目是「id-targeted config overrides, disables, and insert lists」——扁平 `- id:` 的语义是**覆盖既有条目**，新增条目需 `- insert:`。脚本虽然同时把插件名加进 `bundles`（bundle 层理应自行 insert），但两处配置重复、形状不一致；一旦 bundle 注册失败或加载顺序变化，该 patch 段要么静默无效、要么报错——**无任何自检**；
- 卸载用行级正则：跳过以 `- id: <plugin>` 开头的块直到下一个顶格 `- id:`；遇到 insert 嵌套形态（缩进的 `- id:`）匹配不上，可能删漏或一路删到文件尾，连带删掉用户其它配置；
- 无 dry-run、无 diff 展示、无确认（直接改用户全局配置）。

**备注（避免过度断言）**：由于同时写入 `bundles`，扁平 `- id:` 在「bundle 层已 insert 同名条目」的前提下大概率只是冗余覆盖而非必然失败；但「大概率能用」不等于可交付——缺自检、双份配置源、卸载破坏性，三门风险都是真的。

### 6.9 R9（P1）systemPrompt 强制 + 夸大隔离

**证据**（注入文案）：

- 「当你需要执行以下类型任务时，**必须优先调用** `dispatch_task`」——无「不适用/禁止」清单，无开关；
- 「子 Agent 会在**完全独立的临时沙箱会话**中执行」——实现是 `request.cwd = 父 agent 的 cwd`，同工作区、无快照、无隔离；
- 「若有缺漏会在子会话内自动纠错」——实际是**新建另一个子会话**，不是「在子会话内」。

**影响**：主模型被系统性推向「能派就派」，且会误以为工作区被隔离（比如认为子代理的破坏性操作无副作用），可能放大不可逆操作；用户也没有关掉这段提示词的配置项。

### 6.10 R10（P1）验收准则从不校验 + 零证据 accepted

**证据**：`criteriaCheck: acceptanceCriteria || '根据验收标准完成'`；全文没有任何对 `acceptance_criteria` 的解析/判定；验收结果只由「文件存在」「命令退出码」决定。参数全可选时（见 4.4 矩阵）首轮必然 `accepted`。

**影响**：工具描述「自动验收（文件完整性检查、验证命令测试、**准则核对**）」、README 流程图「是否满足验收准则？」都是**未实现的功能**；主模型会把「accepted」当成「准则已满足」。

### 6.11 R11（P1）等待子代理的两处软肋

```js
try { await ctx.subagents.waitForChildren(parentAgent); }
catch (error) { logger.warn?.('等待子Agent完成时出错: ' + ...); }   // 吞掉，继续验收
```

- 失败被降级为 warn，随后立刻做文件/命令检查——若子代理其实还没写完，会把「未完成」判成「不合格」触发无意义重试，或反之误判通过；
- 等待对象是 `parentAgent`，语义上应是「该父代理的全部 children」（未核宿主实现），若主会话同时还有别的子代理在跑，本次 dispatch 会被无关子代理拖住、等待时长不可控。

### 6.12 R12（P1）回执不含子代理真实产出

**证据**：`summary` 固定模板字符串；`deliverables` = 期望文件 join；`verificationResult` 只有 childId + 轮次 + 文件明细 + 命令 message。全文没有任何读取子代理报告/transcript/结果的调用（`activation` 只取 `childId`）。

**影响**：主模型花了一次工具调用，换回的是「子代理跑了 N 轮、你期望的文件在/不在」，看不到「它到底改了什么、为什么这么改、有哪些取舍」。README 示例里那句「已在 tests/auth.test.js 中实现完整用例并通过自动化验证」在代码里**不存在**。这直接削弱了「浓缩回执」的价值：省 token 的前提是回执**有信息**，而不是把信息全丢掉。

### 6.13 R13（P2）输入校验与错误处理

- `expected_files`：无绝对路径/.. 限制（路径逃逸 + 存在性探测）；
- `verification_command`：无长度/危险模式检查；
- `model` / `reasoning_effort`：无枚举/白名单校验，直接下发宿主；
- `max_retries`：非整数（1.5）被 `Number.isSafeInteger` 静默忽略并回落默认，调用方不会知道；
- `statSync`：TOCTOU + 未捕获异常，权限错误会以原始异常冒泡成工具失败；
- `startActivation` 抛错（模型不存在、provider 不支持）无诊断包装，直接冒泡；
- `providerCaps === undefined` 时按「支持 agentOptions」处理，与注释「避免静默失败」矛盾。

### 6.14 R14（P2）无并发与幂等设计

插件自述「轻量子 Agent」但没有并行编排：`isConcurrencySafe: () => false` 反而禁止同批并发；同一时刻多次 `dispatch_task`（不同父代理）会共享工作区，验收互相踩；无幂等键，重复调用重复跑命令。对比本机 peer 插件（派发前评分、并发确认、叫停、台账），这块是明显空白。

### 6.15 R15（P2）测试与工程卫生

- 复刻宿主校验器：`assertHarnessCompatibleSchema` / `assertValueMatchesSchema` 是**手写副本**，宿主的 `assertSupportedJsonSchema` 变一次，测试仍绿；
- **无效断言**：`assert.strictEqual(calls.args.request.parent, mockCtx.__agent ?? calls.args.request.parent)` —— `mockCtx` 从未设置 `__agent`，两边恒等，永远通过；
- 覆盖缺口：没有 `verification_command` 路径（`exec` 未被 mock）、没有 `autoVerifyFiles:false`、没有「全部失败返回 rejected」、没有路径逃逸/0 字节等边界；
- 测试在仓库 cwd 写临时文件并 finally 删除，失败中断会留脏文件；
- 无 CI、无 lint、无 typecheck、无 coverage；★0 + 2 天仓龄，无 release 流程。

### 6.16 R16（P3）死配置与显示口径

`maxResultChars: 16384` 出现在 `DEFAULT_CONFIG`、`cordis.patch.yml`、`types.ts`，但 `lib/index.js` 全文再无引用；实际截断是命令输出硬编码 2048，报告正文不截断。用户改这个配置**没有任何效果**，属于文档/配置失信。

### 6.17 「自动验收」承诺 vs 代码（推演判定）

| README 承诺 | 代码实际 | 结论 |
|---|---|---|
| 自动验收文件完整性 | 存在性 + 大小告警 | 不成立（R2） |
| 自动跑验证命令 | 会跑，但绕过审批、可失败误判、不可中止 | 成立但有 P0 风险（R1） |
| 核对验收准则 | 仅回显 | 不成立（R10） |
| 缺漏自动纠错 | 新建子会话重跑，带缺失/失败信息 | 部分成立（R4 污染） |
| 只回传浓缩报告 | 回传模板化 8 字段 | 形式成立、内容不成立（R12） |
| 省 70~90% token | 无度量 | 不可证（R6） |

---

## 7. 「思路好的地方」清单（供 lead 合并）

| # | 可借鉴点 | 来源证据 | 合并建议 | 注意事项 |
|---|---|---|---|---|
| I1 | **结构化验收三件套**：文件清单 / 验证命令 / 验收准则作为工具入参 | `toolParametersSchema` 的三个字段 | 吸收为「交付合同」字段；我们的版本应把三者串成可执行的验收计划（脚本化断言），而不是只回显 | 准则必须真判，否则不要暴露该参数 |
| I2 | **失败回灌**：把 `missing` + 命令退出码/输出摘要拼进下一轮提示词 | `extraFeedback` | 吸收；可扩展为「结构化 diff + 上轮产物路径 + 未满足的准则项」 | 必须配合快照/回滚，否则污染叠加（R4） |
| I3 | **先等后验**：`waitForChildren` 再验收 | execute 内顺序 | 必须吸收，且升级为「显式等待 + 超时 + 等待失败即报错」 | 不要吞异常（R11） |
| I4 | **systemPrompt 教路由**：写清「何时必须用/何时不用」并占用 `TOOL_SUBAGENT` 槽位 | `ctx.systemPrompt.section`，order 2800 | 吸收写法：正面清单 + 负面清单 + 可关闭开关 + 与其它工具的去重 | 别写「必须优先」这种硬指令，也别夸隔离能力（R9） |
| I5 | **浓缩回执单一结构 + render 卡片** | 8 字段返回 + `formatDeliveryReport` | 吸收形状；字段改成语义真实的数据：`changedFiles`/`diffsSummary`/`commandsRun`/`verdict`/`evidence` | 拒绝装饰性字段（`tokenSavings`/`criteriaCheck`） |
| I6 | **provider 能力探测后再下发 agentOptions** | `getProvider()?.capabilities` | 吸收；改成白名单「未知即不下发」而不是「未知即下发」 | 与宿主能力协商应可观测（日志一条） |
| I7 | **缺依赖显式报错，不假装成功** | `throw '缺少 subagents 服务'` | 吸收；同理「无验收手段时应拒绝派发」而不是 accepted | 与 `inject` 声明保持一致性 |
| I8 | **schema 双向契约 + 契约测试** | 参数/返回 schema + 两个复刻校验器 | 吸收思路：参数 schema 走宿主白名单子集，返回 schema 与返回值同源生成；测试直接 import 宿主校验器 | 复刻校验器会漂移（R15） |
| I9 | **`autoVerifyFiles` 开关 + `roundsUsed` 诚实计数** | 配置与返回 | 吸收：「哪几步验收被跳过」要在回执里显式标注 | 跳过文件检查时应输出「未验收」而不是「通过」 |
| I10 | **零依赖单文件 + 单入口 apply** | 18KB / node 内建 | 吸收供应链最小化；但验收引擎应与工具层分文件（我们已有分层） | 单文件不是目标，可审计才是 |
| I11 | **`isConcurrencySafe:false` 的克制** | toolDefinition | 可借鉴：做危险副作用工具时显式声明串行 | 但别把它当成并发安全的证明 |
| I12 | **对「自动验收」的产品化包装**（工具名、卡片、报告、示例） | README/测试/卡片 | 可借鉴叙事方式：让模型一看就懂「什么时候用」 | 包装不能超过能力（R6/R10/R12） |

---

## 8. 给 lead 的合并判断（短）

**可直接借的「点子」**：I1 结构化验收参数、I2 失败回灌、I3 先等后验、I4 systemPrompt 路由文案、I5 单结构回执、I6 能力探测、I7 缺依赖显式失败、I8 契约测试。

**必须重做的「实现」**：验收命令执行通道（走宿主 bash/审批/沙箱，禁裸 `exec`）、文件验收（基线快照 + 内容断言 + 真实 diff）、子代理结果回执（读 child 产出而非模板）、重试隔离（worktree/临时目录 + 回滚）、可控性（叫停/超时/轮次上限/台账）、单一实现源（删 TS 影子或让它成为唯一源）。

**禁止照搬的「口径」**：任何 70%~90%/95%/80% 的节省数字；「完全独立沙箱」「准则核对」「自动纠错」这类与实现不符的措辞。

**与本地 v1.1.1 的定位差**：本地做的是「派发控制平面」（评分、并发确认、叫停、台账、徽标/面板），远程做的是「委派 + 事后验收」薄封装；两者互补而非替代。若合并，建议把远程的「交付合同 + 失败回灌」作为本地派发流程的**验收子模块**接入，而不是把它的执行路径照搬进来。

---

## 附录 A：证据 URL 清单

- 仓库：https://github.com/Ayowait/dsh-subagent-dispatcher
- 源码（contents API，base64）：
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/lib/index.js
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/src/verifier.ts
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/src/types.ts
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/src/index.ts
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/cordis.patch.yml
  - https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/contents/package.json
- 文档（本机 raw.githubusercontent 被拦截，实际经 contents API 取得同内容）：
  - README.zh.md / README.md / CHANGELOG.md / install.ps1 / test/dispatcher.test.js
- 仓库树：https://api.github.com/repos/Ayowait/dsh-subagent-dispatcher/git/trees/main?recursive=1
- 详情页：https://awesome-dsh-plugin.com/zh/p/Ayowait/dsh-subagent-dispatcher/

## 附录 B：复现步骤（只读）

1. 取 manifest 与树：`GET /repos/Ayowait/dsh-subagent-dispatcher`、`GET /repos/.../git/trees/main?recursive=1`。
2. 对每个文件：`GET /repos/.../contents/<path>` → `Buffer.from(json.content, 'base64').toString('utf8')`。
3. 核对关键点：`runVerificationCommand` 的 `exec` 参数；`verifyExpectedFiles` 的 `verified` 判据；`execute` 的 `maxAttempts`、`extraFeedback`、返回对象；`install.ps1` 的 patch 片段与 `ConvertTo-Json`。
4. 宿主侧对照：本机 profile 的 `cordis.patch.yml` 注释与条目形状、peer 插件 `package.json` 的 `dsh` 段。

> 本报告仅写此一文件；除读取外未改动仓库内外任何文件，未安装、未执行对方代码。


