# 路由偏离审计报告 — M1 三工位派发用了 glm 而非计划档 deepseek-flash

审计人：lead（本会话）　时间：2026-12-06 00:30　触发：用户面板截图发现「计划 deepseek-flash / 实际 glm」

## 一、事实链（全部取自原始记录，非推测）

1. **计划档位**：M1 计划书三路写 deepseek-flash（用户批准的表格）。
2. **实际派发调用**（session-3cc415d8 turn2 step6，call_eb929709…）：
   - 工具名 = `subagent_glm`（非标准 `subagent`）
   - 参数 keys = `description,name,prompt` —— **provider/model/effort 全部未传**
3. **工具 schema 对比**（request/header 原始记录）：
   - `subagent`：parameters 含 `cwd,description,name,prompt,provider,model,reasoning_effort`
   - `subagent_glm`：parameters 只有 `cwd,description,name,prompt` —— **schema 层面就没有模型选择参数**
4. **实例声明**（~/.dsh/profiles/desktop/cordis.patch.yml:497-505）：
   ```yaml
   - id: tool-subagent-glm
     name: "@deepseek-ai/dsh-tool-subagent"
     config:
       provider: spawn
       toolName: subagent_glm
       agentOptions:
         provider: magpie
         model: auto/glm-5.3-flash   # ← 实例固化路由，调用方无法覆盖
   ```
5. **三个子代理实际 request/header**：全部 `magpie/auto/glm-5.3-flash`（实例 agentOptions 决定）。
6. **面板显示** `glm-5.3 · effort=max（继承主代理）`：插件 resolveChildRoute 只解析「父路由 + 工具参数」，实例 agentOptions 读不到（结构审计 P1-3 已知局限）——面板把父路由当「继承」显示，与实例实际（glm-5.3-flash、effort 模型默认）都不符。

## 二、根因分层

| 层 | 责任 | 说明 |
|---|---|---|
| **主因：模型（我）工具选错** | 100% 可避免 | 计划写 deepseek-flash，我却调了 `subagent_glm` 实例且没意识到它路由固化。**工具选错的瞬间，档位偏离就已注定**——schema 里根本没有 provider/model 字段，传了也没用 |
| 次因：插件自检有预警但未拦 | 插件改进点 | check_subagent_selection 有一行小字「若实例配置 agentOptions，实际路由以实例配置为准，本插件读不到」——**预警埋在正文的次要位置**，且没有针对「实例名 ≠ 标准工具」给出任何显眼信号。报告主行仍写「本次将使用： deepseek-flash（按界面选择自动应用）」，先给结论再给脚注，模型扫一眼就误判 |
| 环境因素：两工具并存且名字相近 | 宿主配置 | `subagent` 与 `subagent_glm` 同时挂载，后者是本机 profile 自加的固化路由实例，描述文本与前者几乎相同（"Delegate a self-contained task..."），模型很难从描述分辨 |

## 三、为什么「计划审批 + 派发」两道关都没拦住

- **计划审批**只审文本（目标/拆分/写域/验收），模型档是计划书里的一列字——审批通过 ≠ 派发时会机械执行那一列
- **派发闸**（dispatch-gate）只管：并发数、共享任务占用、白名单校验——**不管「实际派发路由是否与计划声明一致」**。白名单校验只对「显式传参」生效；没传参数的调用直接绕过
- **派发回执**如实写了「继承主代理」，但我当时在三个 subagent_glm 调用同 step 并发，只扫了「占用 task-1/2/3 成功」，没逐路核对模型档行

## 四、修复方案（防再发）

### 修 1（立即·行为规则）：AGENTS.md 增补「派发工具选择纪律」

- 派发任何工位：**必须用标准 `subagent` 工具**并显式传 `provider/model/reasoning_effort`（与计划书声明一致）
- **禁用 `subagent_glm` 派发实现工位**（该实例路由固化 glm-5.3-flash 且参数不可覆盖；它只适合「确实想要 glm-5.3-flash」的场景，且此时计划书必须如实写 glm-5.3-flash）
- 派发后第一动作：核对回执「本次派发模型档」行与计划书逐字一致，不一致立即 send_interrupt 叫停重派

### 修 2（插件层·本批实现）：check 报告「实例路由不可知」升级为显式警示

- check_subagent_selection 输出重组：当会话挂载了带 agentOptions 的 `- insert:` 实例（探测：tools.definitions() 里有 subagent_* 前缀但无 provider 参数的工具）时，把那行小注**升格为 ⚠ 警告段**并列入「problems」数组：
  ```
  ⚠ 本会话存在路由固化的派发实例：subagent_glm（glm-5.3-flash，参数不可覆盖）
    派发实现工位请用标准 subagent 工具并显式传 provider/model
  ```
- 变异锚：删该警示段 → check 断言红

### 修 3（插件层·候选）：派发回执「计划档 vs 实际档」对账

- dispatch-gate 放行回执追加一行：若 planApprovals 里有计划声明的模型档（M1-W2 的 spawnRoutes 数据链已具备），与本次解析路由不符时回执标 ⚠
- 依赖 Issue#1 M1 的 workflow nodes modelTier 字段（本批已交付）——天然衔接，**建议作为 M1 增量批或 Issue#7 R2 的扩展项**

### 修 4（流程）：终审工位验收清单加一条

- 终审必须核对「计划书声明的每路模型档 == 台账/面板记录的实际路由」，偏离项写进终审报告（本批 M1 已发生偏离，终审会如实记录）

## 五、本批 M1 的处置建议

W1/W2/W3 产出已全部测试验证（182/0、52/0、429/0、1752/0、锚 44/44 均为 lead 独立复跑），**产出本身合格**；偏离的是成本与流程（glm-5.3-flash 而非 deepseek-flash，费用更高但质量未受损）。建议：保留成果，提交信息如实注明路由偏离及本审计的修 2 落地情况，修 1/4 立即生效，修 3 进 Issue#7。
