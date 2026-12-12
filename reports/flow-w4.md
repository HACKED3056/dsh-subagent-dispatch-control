# W4 工位报告：并发判断开关（子代理模型菜单开关行 + writeFlowToggle + i18n）

> 工位：w4-flow-ui（task-94，revision 2 → complete）
> 仓库：D:/桌面/github上传/dsh-subagent-dispatch-control
> 批次：v1.1.2「并发判断干预层」会话级开关（默认关），本工位为徽标菜单 UI 入口与写入通道
> 日期：2026-12-11

## 一、结论

三个验收块全部落地，两个目标套件全绿、断言只增不减：

1. **菜单开关行（client.js）**：`buildMainRows` 追加 `MenuGroup(key 'grp-flow', label t('menu.group.flow'))`，
   内含 `OptionRow(key 'flow-toggle')`——label / 当前值 / 提示全走 i18n；显示值只认
   `readHostSession(sessionId)?.dispatchFlow === 'on'`（'on' → 开启，'off' / 缺失 / 脏值 → 关闭）；
   `onActivate` 切换后不关菜单、不换视图；写入 `writeFlowToggle(sessionId, enabled)` 逐字照
   `writeDeepBinding` 结构（buildOps 读-改-写 + 先删后插移到表尾 + trimSessions +
   writeSessionsTable await 真实 mutate + 失败 warn 一次），只改 `dispatchFlow` 一个字段，
   显式写 'on' / 'off'（本开关无「删除恢复默认」分支）。
2. **读数与刷新**：`useHostBridgeSync` 的既有 useState 由「deepBinding」升级为复合快照
   `{ deepBinding, flowEnabled }`（**不新增 hook、不新增订阅**，复用既有 `form.subscribe(rebind)`）：
   每次桥接快照变化都产生新对象让外壳重渲染，因此开关行在快照回显后自然刷新；
   `onActivate` 不 await 写入，不阻塞 UI。
3. **i18n**：zh / en 各新增 5 键（分组名 / 行标签 / 开启 / 关闭 / 提示行），两侧键集合一致
   （43 = 43，静态自检见 2.2）。
4. **测试**：test-badge-client 新增 §[20]（47 条断言：渲染三态 / 点击切换 ops 形状与字段保留 /
   菜单不关 / 回显刷新 / 双向切换 / 外壳直调 / 快照不可读 / 既有分组回归 / i18n）；
   test-client 新增 §[36]（17 条断言：字典捕获键集合 + 源码护栏）。两套件从 520/0、1554/0 →
   **567/0、1571/0**，既有断言零删除零改写。

## 二、证据

### 2.1 复跑测试数字（运行期断言计数；每套件独立进程）

| 套件 | 基线（改动前实测） | 改动后 | 增量 |
| --- | --- | --- | --- |
| node test/test-client.mjs | 1554 通过 / 0 失败 | **1571 通过 / 0 失败** | +17 |
| node test/test-badge-client.mjs | 520 通过 / 0 失败 | **567 通过 / 0 失败** | +47 |

### 2.2 静态计数与 grep 自检（与 2.1 分别给出，不相加）

| 项 | 结果 |
| --- | --- |
| grep -c 'assert\.' test/test-client.mjs | 1 |
| grep -c 'assert\.' test/test-badge-client.mjs | 1 |
| DICTIONARIES zh 键数 / en 键数（node 提取） | 43 / 43 |
| zh 独有键 / en 独有键 | [] / [] |
| 五个新键两侧同在 | true |
| node --check client.js / 两个目标测试文件 | 通过 |
| 新增文案 emoji / 中文感叹号（新增行扫描） | 0 / 0 |

（两套件用自定义 check()/ok() 断言器，静态 assert. 行数天然低；两套数字用途不同，
报告不混用、不相加。）

### 2.3 关键落点行号（client.js，当前工作树）

- DICTIONARIES：zh 新键 L517-L522；en 新键 L565-L570。
- createHostProbes 写入通道：`writeFlowToggle` L1623（buildOps 单条 set sessions；先删后插
  L1644-L1647；统一链路 await L1651-L1658；失败 warn L1659-L1668）；探针导出 L1706。
- useHostBridgeSync：复合快照 useState L2686；rebind 读 deepBinding + flowEnabled L2703-L2714；
  返回 hostBridgeState L2728。
- 外壳：复合读数 L2782-L2787；传参 `flowEnabled` / `onToggleFlow` L2823-L2824。
- buildMainRows：参数 L3174-L3175；grp-flow 分组 L3281-L3315（key 'grp-flow' L3299、
  key 'flow-toggle' L3301、role menuitemcheckbox L3302、切换方向 L3311）；调用点 L3550-L3556。
- RouteBadge 解构：L3401。

### 2.4 相邻套件抽跑（只改 client.js，抽跑确认无外溢）

| 套件 | 结果 | 说明 |
| --- | --- | --- |
| test-badge-integration.mjs | 86 通过 / 0 失败 | 徽标集成 |
| test-contract.mjs | 34 通过 / 0 失败 | 跨插件契约 |
| test-gap-client.mjs | 181 通过 / 0 失败 | 客户端契约 |
| test-resume.mjs | 60 通过 / 0 失败 | 恢复检查（并行工位写域，本次为绿） |
| test-main-4.mjs | 退出码 0（分片模块，无汇总行） | 服务端分片 |
| test-integration.mjs | 471 通过 / 6 失败 | 6 红全部为 suggest_concurrency 输出 / README / functional 用例，属并行 W3 在途 lib/tools.mjs；test-integration 对 client.js 的源码检查段全过 |
| test-mutation --check-anchors | 141/142 | 唯一失配 M20（lib/gate.mjs 命中 0 次，并行 W2 写域）；client.js 侧 18 个锚（M24/M44/M73-M78/M125/M126/M135-M142）全部命中 1 次 |

## 三、文件

### 3.1 只读（先读后改的参考文件）

- client.js 既有区段：DICTIONARIES / createHostProbes（readHostSession、writeDeepBinding、
  writeDeepEffort、writeSessionsTable）/ useHostBridgeSync / makeSlotComponent / OptionRow /
  MenuGroup / buildMainRows / RouteBadge
- lib/flow-state.mjs（W1 契约：settings 命名空间 subagent-route-badge 的
  sessions[sessionId].dispatchFlow，'on' | 'off'，缺失 / 脏值默认关）
- reports/flow-w1.md（字段契约与批次口径）
- test/test-badge-client.mjs、test/test-client.mjs 既有 harness（React 替身 / configForms 替身 /
  mount/openMenu/rerender 辅助）
- test/test-mutation.mjs（锚表只读核对）

### 3.2 写入清单

- client.js（+165 / -12 行）
- test/test-badge-client.mjs（尾部追加 §[20]，L3582-L3808，运行期断言 +47）
- test/test-client.mjs（尾部追加 §[36]，L10076-L10154，运行期断言 +17）
- reports/flow-w4.md（本报告）

未改：lib/ 任何文件、package.json、test-mutation.mjs、文档；未 git 提交、未部署。

## 四、决策

1. **复合快照而非新增 hook**：验收块要求「不新增 hook」且「行值下次桥接快照更新自然刷新」。
   在不新增 useState / 订阅的前提下，把 useHostBridgeSync 既有 useState 的载荷从
   `deepBinding` 改为 `{ deepBinding, flowEnabled }`——hook 数量与顺序不变、订阅仍是既有
   `form.subscribe(rebind)`；新对象身份保证快照变化必触发外壳重渲染（原实现无 deep 绑定时
   `undefined → undefined` 会被 React bail，开关行会停在旧值）。
2. **显示值只认字面量 'on'**：与 W1 flow-state 读取层对同一份会话表的解释一致；
   'off' / 'ON' / 'On' / 数字 / 缺失一律按默认关显示。测试钉住 'ON' 变体也显示关闭。
3. **写入显式 'on' / 'off'，不做删除分支**：本开关是用户表态，delete 字段会被读取层当成
   「缺失 → 默认关」，回执与排障无法区分「用户选的关」与「没设置过」；严格
   `enabled === true` 才写 'on'，其余写 'off'（fail-safe 方向与读取层一致）。
4. **读-改-写逐字照 writeDeepBinding**：同一 readTable / buildOps / 先删后插 / trimSessions /
   writeSessionsTable / 失败 warn 结构，单条 `set sessions`；快照不可读 → buildOps 返回
   undefined → 放弃写入（不按空表覆盖别人的条目）。
5. **单行布局与 deep 行同款**：OptionRow 用 value 模式（label 左、当前值右），无 chevron
   （不是下钻入口）；title / hint 都传 `t('menu.flow.hint')`；`role: 'menuitemcheckbox'` +
   `aria-checked` 表达开关语义。
6. **测试分工**：行为与 ops 形状放 test-badge-client（有真实 React / configForms 替身）；
   test-client 用一次最小 apply 捕获 `locale.register` 的 DICTIONARIES 做 zh/en 键集合断言
   （不依赖源码文本提取），另加结构正则护栏（grp-flow / flow-toggle / writeFlowToggle /
   只认 'on' / 先删后插 / 统一链路）。

## 五、未解决问题

1. **并行工位在途状态**（非本工位写域，如实记录）：抽跑时 `test-mutation --check-anchors` 为
   141/142（M20 在 lib/gate.mjs 命中 0 次）、`test/test-concurrency-count.mjs` 在 :252 崩溃
   （`askedMax[0].questions` 不存在，该套件不 import client.js）、`test/test-integration.mjs`
   6 红（suggest_concurrency 输出 / README / functional）——均指向 W2（lib/gate.mjs 等）与
   W3（lib/tools.mjs suggest_concurrency）在途改动，待两工位落地后由 lead 合并态复跑确认；
   本工位产物（client.js 与两个目标套件）不受影响。
2. **首帧读数**：开关值经 effect 后的 setState 回读；真实 React 中首帧（effect 前）可能显示
   默认关，但用户打开菜单前 effect 已执行，无可感知影响。若要求绝对首帧准确，可把该 useState
   改为 lazy initializer 在初始渲染读一次探针——本次未做（会顺带改变 deep 绑定首帧显示行为，
   需独立评估）。
3. **未做 GUI 真机验收**：本工位无浏览器，点击 / 渲染行为由 567/0 逻辑测试覆盖；真实外观
   （分组间隙、行高）建议在有 GUI 的工位点验一次。
4. 未 git 提交、未部署（按任务纪律）。