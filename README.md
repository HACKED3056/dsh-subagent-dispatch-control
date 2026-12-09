# dsh-subagent-dispatch-control


<p align="center">
  <img alt="npm" src="https://img.shields.io/npm/v/dsh-subagent-dispatch-control?style=flat-square">
  <img alt="version" src="https://img.shields.io/badge/version-1.1.1-6c5ce7?style=flat-square">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-3da639?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--0_~_0.3.0-4b6fff?style=flat-square">
  <img alt="platform" src="https://img.shields.io/badge/platform-web-0b7285?style=flat-square">
</p>

<p align="center">
  <img src="docs/images/header.png" alt="dsh-subagent-dispatch-control：会话头部徽标与进度面板" width="900">
</p>

dsh-subagent-dispatch-control 是 DSH 子代理派发的决策与控制平面，单个插件包交付，低改动面、低侵入性，不替换官方任何能力。决策层回答「派不派、派几路、用谁、怎么拆」，控制层保证「不越界、可观测、可终止、可追溯」。它不新增子代理运行时，也不改写官方数据，只把官方预留的会话头部槽位与宿主投影接到一层可配置、可审计的控制面上。

## 1.2.0 更新内容

上次更新以来 · 2026-12-02 → 2026-12-09

### 新功能 6 条

- 新增计划批准卡上的阶段-工位-依赖树：批准前就能看到每个阶段下有哪些工位、彼此怎么依赖，每个工位带一句话职责。
- 新增子代理无响应自动提醒：子代理超过 10 分钟没有回应时，会自动提醒主模型去查看；提醒前先确认它是不是还在干活，避免把正常运行的长任务误判成卡死。
- 新增进度胶囊旁的红色「N 报错」角标：子代理报错后收起态也能一眼看到，报错不计入完成数。
- 调整面板展开位置为以进度按钮为基准居中：内容少时贴近按钮居中，内容多时向两侧均衡伸展，不再单边出屏。
- 在深度思考档新增「推理等级」下钻：选完模型还能指定推理强度，不再默默按模型默认强度运行。
- 长时间任务中途暂停或重启后，能从断点继续，不用从头再来。
### 改进 3 条

- 叫停后的任务状态分两种：暂停时任务保持「进行中」方便之后继续，只有彻底终止才算完成。
- 计划书先讲清「为什么这样拆」：判断理由写在正文，派发数据压进附录或紧凑表格，读起来先看到依据。
- 每个任务有唯一负责人，拆分出去的并行部分由负责人统一验收，主任务完成前不交出去。
### 错误修复 12 条

- 修复了面板被长文本撑到近全屏、并出现横向滚动条的问题：收紧尺寸上限、长文本改为换行，面板不再被内容撑开。
- 修复了子代理名称被模型档小字挤没的问题：恢复两行结构，名称回到主行常显。
- 修复了子代理报错后收起态没有任何提示的问题：新增红色「N 报错」角标，报错不计入完成数。
- 修复了插件卸载后仍可能残留后台通知、没有完全清理干净的问题：卸载时一并释放。
- 修复了会话记忆变多后可能把刚更新过的会话淘汰掉的问题：更新过的会话会被优先保留。
- 修复了写入档位绑定时不校验档位值的问题：非法档位直接拒绝，不落坏数据。
- 修复了读到损坏的档位绑定记录时仍按有效数据处理的问题：异常记录一律判为读不到。
- 修复了暂停后过早宣布「已停止」的问题：必须凭完成通知或运行状态确认真的停下再宣布。
- 修复了并发确认卡三次误判后未经同意把并发降级成串行的问题：已授权后遇到错误必须如实上报并给处置选项，不得自行降级。
- 修复了计划书用单行写法时工位节点被漏读的问题：补上单行切分，工位与依赖照常解析。
- 修复了子代理长时间没有回应时主模型收不到任何提醒的问题：现在超过 10 分钟没有回应就会主动提醒，不必再靠人工发现。
- 修复了插件提示与协作纪律互相矛盾的地方：中断处置、模型档写法、检查报告口径统一成一套说法。## 能力

- **决策层**
  - `/dispatch <任务描述>` 先用四维评分（可并行性、依赖关系、思考难度、规模）给出建议路数，再进入计划模式，批准后才派发；别名 `/parallel`、`/team`、`/cc`。
  - 计划正文写清目标、拆分、每路执行者、每路模型档（provider/model/effort）、每路写入范围与验收标准（lead 亲做限审批/仲裁/合并/单行修复四类；未写明模型档的路按 tier 绑定档执行）；显式路数优先，无显式路数时按计划结构中标注并发的阶段的 DAG 源节点数推断（多阶段取最大、不累加；来源如实标注为结构推断而非用户明示），推断不出或推断为 1 时按 1 路保守执行、不授权，推荐值只作提示。
  - `/tier` 维护深度思考、标准、快速三档各自绑定的模型，只改档位配置，不切换当前会话模型。
  - 三道硬闸：计划闸按计划路数放行（显式路数优先；无显式路数时按计划结构推断，推断不出按 1 路且不授权），进度闸要求 todo 就绪，派发闸要求多路任务建立共享任务。
  - 模型与思考强度按白名单校验，选择结果按会话保存。
- **控制层**
  - **手动叫停（核心差异）**：官方原生派发之后无法叫停，只能等子代理把结果跑完；本项目用 `send_interrupt` 手动叫停，按子代理名或 id 指定目标。硬停仅在宿主提供 `subagents.interrupt` 且能解析目标会话时发生，否则降级为软叫停并逐通道如实回报（宿主中断 / 中断标志 / 消息，未生效的通道写明原因）；子代理在下一次工具分派前看到停止请求并收尾，长工具调用进行中时提示可能延迟 1-2 分钟；已完成部分写入报告。叫停事实写进 `ledger.jsonl`，面板同步显示「已暂停 · 用户叫停」。用法见下文「手动叫停」。
  - 参数注入：按会话把选定路由注入子代理调用，不必每次在调用参数里手写 provider/model。
  - 并发限流：同时运行的子代理数受计划路数约束，超出的派发不进入运行。
  - 台账：`ledger.jsonl` 记录派发事实，`epochs.jsonl` 记录确认纪元，宿主重启后可重建进度、可复盘。
- **界面**
  - 徽标注册在 `conversation.session.header.actions` 槽位，order 11：显示当前子代理路由，点开即可按会话选择模型与思考强度。
  - 面板同槽位 order 12：头部进度条与逐行状态，加上最近派遣、共享任务、本轮计划三段常驻视图，只读消费宿主投影。
- **兼容性**
  - 只注册官方预留槽位的 list 条目，与官方子代理按钮并排，不占用单一槽位。
  - 可选服务一律 `ctx.get?.()` 加 try/catch 静默降级，宿主缺少投影通道或命令服务时插件照常加载。
  - 单包交付，无外部运行时依赖，可与其它遵循官方槽位的插件共存。

## 与官方原生对比

DSH 官方提供了 `subagent` 与 Team 能力：主代理可以把任务派给子代理，子代理在独立上下文里跑，跑完把结果回传。官方解决的是「怎么把任务派出去」，但没有提供派出去之后的管理手段，于是留下两个缺口：

1. **决策缺口**：派发决策完全由模型临场判断，没有评分、没有计划、没有审批。
2. **控制缺口**：派出去之后没有限流、没有进度、没有刹车、没有台账。

| 维度 | 官方原生 | 本项目 |
|---|---|---|
| 子代理模型 | 继承主代理路由，或调用时手写 provider/model | 会话头部徽标，按会话选择模型与思考强度，白名单校验 |
| 并发发起 | 无计划入口，由模型自行判断 | `/dispatch` 评分、计划模式、批准后按路数派发 |
| 并发边界 | 无 | 计划闸、进度闸、派发闸三道硬闸 |
| 运行观测 | 仅主代理 todo | 子代理真实完成度、共享任务、本轮计划 |
| 终止 | 无 | `send_interrupt` 手动叫停（按名字/id 指定目标；宿主支持硬停时硬停，否则软叫停并逐通道如实回报） |
| 可追溯 | 无持久记录 | 磁盘台账，重启后可重建、可复盘 |

<p align="center">
  <img src="docs/images/pair-header.png" width="820" alt="头部进度条：1 个运行中、1 个已暂停">
</p>

<p align="center">
  <img src="docs/images/pair-panel.png" width="650" alt="进度面板：运行中与已暂停两个子代理">
</p>

<p align="center"><em>同一次派发中的两个子代理：一个正在运行，一个已被用户叫停（已暂停）。<br>头部进度条按「已完成/总数」计算，运行中为蓝色，全部完成为绿色，出现暂停时为橙色角标。<br>面板逐行标注「已完成」「正在进行」「已暂停 · 用户叫停」「已停止 · 任务未收工」。</em></p>

## 安装、更新、卸载

前提：DSH `>=0.2.2-0 <0.3.0`，Node.js `>=24.9.0`。插件已发布到 npm，推荐用 DSH CLI 一键安装；也可以手动以本地目录形式链接进 profile。

### npm 安装（推荐）

```console
dsh plugin --profile desktop add dsh-subagent-dispatch-control
```

需要可用的 DSH CLI。桌面端用宿主自带的 CLI：`<安装目录>\resources\runtime\cli\bin\dsh.cmd`。装完后从系统托盘退出 DSH 再启动，新插件才会加载。

### 手动安装（备选）

1. 把解压后的 `dsh-subagent-dispatch-control/` 放到 `~/.dsh/plugins/dsh-subagent-dispatch-control/`。
2. 在 `~/.dsh/profiles/desktop/package.json` 的 `dependencies` 中加入链接依赖：

```json
"dsh-subagent-dispatch-control": "link:C:\\Users\\<用户名>\\.dsh\\plugins\\dsh-subagent-dispatch-control"
```

3. 在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中加入 loader 条目：

```yaml
- insert:
    - id: subagent-route-badge
      name: 'dsh-subagent-dispatch-control'
      config: {}
```

从系统托盘退出 DSH 再启动（F5 不会加载新插件）。

### 验证

DevTools Console 执行：

```js
JSON.parse(localStorage.getItem('tp-batch-idle-diag:last') || '{}').rev
```

返回 `v1.1.1` 说明新包已加载。徽标应在会话头部 order 11 位置出现，面板在 order 12 位置、徽标右侧。

### 更新

npm 安装的用 CLI 拉最新版：

```console
dsh plugin --profile desktop add dsh-subagent-dispatch-control@latest
```

也可以重跑上面的 `add` 命令；随后从系统托盘退出 DSH 再启动。

手动安装的用新版本整体替换 `~/.dsh/plugins/dsh-subagent-dispatch-control/` 目录内容，profile 的 `dependencies` 与 `cordis.patch.yml` 不需要改动，然后托盘重启。建议先备份旧目录，替换后按上面的方式确认 rev。

### 卸载

1. 删除 `~/.dsh/profiles/desktop/package.json` 中 `dsh-subagent-dispatch-control` 的依赖行。
2. 删除 `~/.dsh/profiles/desktop/cordis.patch.yml` 中 `id: subagent-route-badge` 的 insert 条目。
3. 删除 `~/.dsh/plugins/dsh-subagent-dispatch-control/` 目录，托盘重启。

### 升级注意

`id` 必须保留 `subagent-route-badge`：DSH 以 loader 条目 id 作为 settings 命名空间，改掉 id 后既有会话的模型与档位绑定会读不到。只需要换目录内容，不要改条目 id 与包名。

## 使用

```text
/dispatch 把 docs 拆成 3 路并行审查
/parallel 重构登录模块并补测试
/tier
```

`/dispatch`（别名 `/parallel`、`/team`、`/cc`）按任务的可并行性、依赖、难度、规模给出建议路数并写入计划；`exit_plan_mode` 批准后才开始派发，未批准不执行，空输入显示用法。`/tier` 查看或编辑三档各自绑定的模型，只改档位配置，不切换当前模型。

<p align="center">
  <img src="docs/images/dispatch.png" width="760" alt="dispatch 命令：评分建议路数并进入计划模式">
</p>

<p align="center">
  <img src="docs/images/badge-menu.png" width="520" alt="徽标菜单：继承主代理路由，或指定模型与思考强度">
</p>

<p align="center"><em>上：/dispatch 评分后进入计划模式，批准前不派发。下：徽标菜单按会话选择路由，可继承主代理，也可指定模型与推理等级。</em></p>

面板三段常驻：最近派遣、共享任务、本轮计划。

<p align="center">
  <img src="docs/images/panel.png" width="650" alt="进度面板：最近派遣、共享任务、本轮计划">
</p>

### 手动叫停

官方原生派发之后没有叫停手段：派出去的子代理只能等它自己跑完，跑偏了也得等结果回来再收拾。本插件补上这一环——用 `send_interrupt` 手动叫停，按子代理名或 id 指定目标；能否立即停下取决于宿主是否提供硬停与子代理当前是否正在执行长工具调用。

```text
停掉 demo-run2
或由模型调用 send_interrupt({ name: "demo-run2", reason: "方向不对" })
```

叫停不是「断开连接」，而是三个通道尽力送达：宿主中断、中断标志、消息。宿主提供 `subagents.interrupt` 且能解析目标会话时硬停生效；否则降级为软叫停，回执按「硬中断 / 标志 / 消息」逐通道如实报告，未调用硬停时写明原因，不谎报已硬停。子代理在下一次工具分派前看到停止请求，先收尾、把已完成部分写入报告；正在执行长工具调用时提示可能延迟 1-2 分钟，软通道无法中断该次调用。

叫停之后三处同步可见：

- 头部进度条出现橙色角标，计数旁显示「N 已暂停」；
- 面板该行变为「已暂停 · 用户叫停」，进度条上同样带橙色角标；
- `ledger.jsonl` 留下一条 interrupt 记录，谁、何时、为什么叫停都可事后复盘。

<p align="center">
  <img src="docs/images/pair-panel.png" width="650" alt="进度面板：运行中与已暂停（用户叫停）两个子代理">
</p>

<p align="center"><em>同一次派发：一个子代理正在运行，另一个已被用户叫停，面板标注「已暂停 · 用户叫停」。</em></p>

## 文档

- [安装与升级](docs/wiki/安装与升级.md)：安装三步、验证、升级与回滚
- [使用指南](docs/wiki/使用指南.md)：徽标、进度面板、/dispatch 与 /tier 的操作说明
- [故障排查](docs/wiki/故障排查.md)：徽标或面板不显示、命令不出现、数据不兼容
- [Home](docs/wiki/Home.md)：Wiki 导航与一句话说明

## 设计与边界

- 不替换官方。徽标与面板注册在官方预留的 `conversation.session.header.actions` 槽位（order 11 / 12），与官方子代理按钮并排；派发命令走官方命令服务，不接管官方入口。
- 不接管数据。共享任务板只读展示，不修改任务状态；台账只追加自己的记录，不改官方会话数据。
- 可降级。宿主缺少投影通道、命令服务或并发服务时，对应功能静默降级，插件其余部分照常工作。
- 单包交付。徽标、面板、派发控制合并为一个包，避免多包安装与版本错配。

## 兼容性

| 项目 | 支持范围 | 说明 |
|---|---|---|
| DSH 宿主 | `>=0.2.2-0 <0.3.0` | 依赖会话头部槽位、投影与命令服务 |
| Node.js | `>=24.9.0` | 与宿主同版本运行时，无额外原生依赖 |
| 平台 | Windows、macOS、Linux（跟随宿主） | 不含平台特定二进制，界面由宿主前端渲染；日常验证在 Windows 桌面版完成 |
| 其它插件 | 遵循官方槽位即可共存 | 只注册 list 条目，不占单一槽位 |

## 许可证

本项目以 **MIT** 许可分发，见 [LICENSE](LICENSE)。

## 生态与联动

本项目与官方 Team / 子代理能力并排工作，而不是替代它们：

| 位置 | 官方能力 | 本项目 | 关系 |
|---|---|---|---|
| 会话头部 actions | 子代理相关按钮 | 徽标 order 11、面板 order 12 | 并排注册，不替换 |
| 子代理派发 | `subagent` 与 Team | 在派发前后加评分、审批、限流与台账 | 包裹调用路径，不接管执行 |
| 共享任务板 | 官方任务数据 | 只读展示 | 不改状态 |

两者的衔接只通过宿主公开服务与投影完成，没有对官方内部模块的代码耦合，也不锁定官方实现版本。因此它可以同其它遵循官方槽位的插件共存；同时安装后是否出现额外的联动界面，取决于各插件自身注册的槽位与 order，本项目不做假设。

## 维护与反馈

欢迎通过 issue 反馈问题、通过 PR 提交改进。提交问题时建议附上：

- DSH 与 Node.js 版本，以及操作系统；
- 会话头部徽标是否出现、面板是否出现；
- `JSON.parse(localStorage.getItem('tp-batch-idle-diag:last') || '{}').rev` 的返回值；
- 复现步骤：用了哪条命令、派了几路、期望与实际的行为。

涉及派发决策的改动，请在 PR 里说明对四维评分、计划闸与台账格式的影响；涉及界面的改动请附截图。
