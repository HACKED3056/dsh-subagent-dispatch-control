# W10 面板以触发器为锚点居中、内容超宽时向两侧均衡伸展（含视口夹取）

工位：w10-anchor（面板定位第三版 W10，task-86）。写域：client.js、test/test-client.mjs、
test/test-badge-client.mjs、reports/fix-w10-anchor-center.md。
计划档：deepseek-flash · effort=max（任务书口径；实际路由以 lead 派发回执对账）。
开工 2026-12-09 14:46，按三维度验收（实现 / 隔离复测 / 测试同步）交付。

## 一、结论

1. **水平定位改为「以触发器（进度胶囊）中心为锚点 + 两侧均衡伸展」（已交付）**。
   用户最终裁决（2026-12-09，覆盖 W9 视口居中）原话：「我说的居中是按照进度作为锚点的，
   如果超越字数的话就可以向两边拉伸，不需要单单的一边」。落地写法：
   - `justify-self:anchor-center`：菜单水平中心对齐 anchor 中心（不管触发器在视口哪一侧）；
   - `width:max-content` 保持 + `max-width:min(420px, calc(100vw - 24px))` 封顶不变，
     内容窄时菜单窄、内容宽时向左右两侧同时变宽（实测 `mid-wide` 左半 210px / 右半 210px）；
   - 垂直保持 `top:calc(anchor(bottom) + 8px)`；
   - 视口夹取用 **`left:12px;right:12px` 安全带**：这两个 inset 构成 inset-modified
     containing block，Chrome 实测 anchor-center 在居中会越出安全带时**自动平移回安全带内**，
     触发器被宿主皮肤顶出视口 57px 的现场下菜单完整落在视口内（右缘 = 视口右缘 − 12px）；
   - 主规则**不再保留** `transform:translateX(-50%)`（锚点居中已由对齐属性完成，
     再叠 translate 会双重偏移，偏差正好半个菜单宽）。
2. **三处规则落点**：`.tp-menu` 主规则（client.js:3991）为唯一水平/垂直定位来源；
   `#tp-menu-body` 规则（client.js:4005）**未并入定位属性**（该 id 与 `.tp-menu` 是同一个
   元素，定位留在 0,1,0 的 `.tp-menu` 上，回退规则才能以同特异性+后序覆盖）；
   `@supports` 老宿主回退两条（client.js:4006-4019）：不支持 position-anchor 的宿主退回
   `top:56px + 视口水平居中`（W9 行为），支持 anchor() 但不支持 anchor-center 的中间世代
   Chromium 退回视口水平居中（垂直仍走 anchor(bottom)+8px）。
3. **隔离复测页三项实测全部成立（32/32 项检查为 true）**。做法与 W9 一致：从 client.js 的
   `const CSS = \`...\`` 模板字面量**原样抽取全部 CSS**（无插值，16,063 字符）生成隔离页，
   模拟宿主皮肤「页头宽 = 视口 + 57px」现场，用 chrome-devtools MCP 读 rect/computed/CSSOM。
   实测：窄内容菜单中心与触发器中心偏差 **0px**；宽内容 420px 封顶且左右各伸展 **210px**；
   触发器右缘超出视口 **57.0px** 时菜单右缘 = 视口右缘 − 12px（完整在视口内）；
   三种内容宽度（313.6 / 240 / 420）菜单中心全部精确等于触发器中心。
4. **两套件断言同步、零回归、断言净增 3 条**：test-client **1538 → 1540 通过 / 0 失败**；
   test-badge-client **514 → 515 通过 / 0 失败**；`node test/test.mjs` **1752 / 0** 不变；
   `node test/test-mutation.mjs --check-anchors` **137/137** 仍全绿（本轮未改锚表）。
   W9 的两条「视口居中」断言按任务书改为锚点居中语义（不是删除），另加安全带/中间世代
   回退断言；防假绿手法沿用 W9 教训：只取**第一条** `.tp-menu` 规则体（`menuRule` /
   `w10MenuRule` 模式）。
5. **两个锚候选均定向复验「修坏必红」，client.js 已还原且 sha256 一致**
   （a12e8b1a02a1743ab7a326760533e3e175405e1de0f72d951f708d8be2221143）：
   - W10-A（主规则退回 W9 视口居中）→ test-client **2 红** + test-badge-client **1 红**；
   - W10-B（中间世代回退删 translateX）→ test-client **1 红** + test-badge-client **1 红**。

## 二、证据

### 2.1 隔离复测页（真实 Chromium computed，非臆造语法）

- 浏览器：chrome-devtools MCP 的 Chrome **158.0.0.0**（`navigator.userAgent`），
  dpr=1.25；`CSS.supports('justify-self: anchor-center')` = true、
  `CSS.supports('position-anchor: --tp')` = true。
- 页面：从 client.js 原样抽取 CSS（模板 16,063 字符、无 `${}` 插值），加页面装置样式
  （皮肤页头宽 `calc(100vw + 57px)`、三个触发器：中间/右溢 57px/左缘）与 6 个 `.tp-menu`
  实例（窄 300px 内容、180px 内容走 min-width 240、宽 600px 内容）。视口 innerWidth 1028 /
  innerHeight 570（resize_page 请求 1026x570，回报 1028x570）。
- 触发器 rect：t1（中间）cx=514、bottom=32；t2（右溢）right=1085，**right − vw = 57.0px**、
  bottom=88；t3（左缘）left=4、bottom=144。
- 菜单 rect / computed（关键值）：

| case | width | left | right | center | 与触发器中心偏差 | top | 与触发器 bottom 差 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| mid-nar（300px 内容） | 313.6 | 357.2 | 670.8 | 514 | 0 | 40 | 8 |
| mid-tiny-minsize（180px 内容） | 240（min-width） | 394 | 634 | 514 | 0 | 40 | 8 |
| mid-wide（600px 内容） | 420（封顶） | 304 | 724 | 514 | 0（左 210/右 210） | 40 | 8 |
| right-overflow-nar | 313.6 | 702.4 | 1016 | 859.2 | 夹取，右缘=vw−12 | 96 | 8 |
| right-overflow-wide | 420 | 596 | 1016 | 806 | 夹取，右缘=vw−12 | 96 | 8 |
| left-edge-wide | 420 | 12 | 432 | 222 | 左夹取到 12px | 152 | 8 |

- computed：`justify-self:anchor-center`、`transform:none`、`left:12px`、`right:12px`、
  `max-width:420px`、`position:fixed`；现代宿主下回退未生效（computed top=40px，不是 56px）。
- CSSOM：两条 `CSSSupportsRule` 条件文本与内部规则均正确解析：
  - `not (position-anchor: --tp)` → `.tp-menu { top: 56px; left: 50%; right: auto; transform: translateX(-50%); }`
  - `not (justify-self: anchor-center)` → `.tp-menu { left: 50%; right: auto; transform: translateX(-50%); }`
- 老宿主回退的可视效果单独模拟（把回退声明直接应用到普通 fixed 元素，不含 anchor 机制）：
  宽 240 菜单 center=514，视口中心=514，**偏差 0px**。
- 32 项检查全 true，覆盖：三场景垂直 8px、窄/最小/宽三种内容居中、两侧均衡（左 210/右 210）、
  封顶 420 不缩宽、右溢 57px 夹取到 12px 安全带内、左缘夹取、computed 无 transform 无双偏移、
  CSSOM 两条回退。原始 JSON 由 evaluate_script 返回，节选数值已入上表。

### 2.2 候选写法对比（同一隔离页实测，选型依据）

- **候选 a（静态偏移 `left:calc(anchor(center) - 210px)`）**：宽 420 时中心准（偏差 0），
  窄内容必然偏（实测 313.6 宽菜单中心 197.6 vs 触发器 250.8，**偏 53.2px**；240 宽菜单
  **偏 90px**，正好 `(420 − 实际宽)/2`）。用户要「内容窄也以进度为锚点」，此偏差不可接受，
  弃用。
- **候选 b（`left:anchor(center)` + `translate:-50% 0` + `position-try-fallbacks`）**：
  不夹取时中心准（实测偏差 0），但两个问题：1) 不夹取时右溢场景菜单右缘 655.4 > 视口 502
  （**溢出 153.4px**）；2) 用 `@position-try` 夹取时实测 **try 规则不能覆盖 translate**
  （computed translate 仍 -50%），回退只把 left 改成 12px，视觉左缘 = 12 − 156.8 = **-144.8px**
  反而出屏。弃用。
- **候选 c（`position-area:center` + `justify-self:center`）**：水平中心准且两侧对称（实测
  宽 420 居中），但 `position-area` 同时接管 block 轴，computed top=0，**垂直
  anchor(bottom)+8px 丢失**。弃用。
- **候选 d（采用）：`justify-self:anchor-center` + `left:12px;right:12px`**：
  三种内容宽度中心偏差全 0；右溢场景自动夹到 12px 安全带内；垂直保持 anchor(bottom)+8px；
  无 transform 无双偏移。此为 Chrome 实测行为，Z 轴（块轴）不受影响。
- 夹取带宽的选择：`left/right:12px`（inset 带）与 `margin-inline:12px` 实测等价（都得到
  右缘 = vw−12.4），选 inset 写法：安全带直接写在定位属性上、与 `right:auto` 的过约束
  语义可解释，且不依赖 margin 与 anchor 对齐的交互细节。

### 2.3 测试与锚校验

- 改前基线（本工位实测）：test-client **1538 通过 / 0 失败**；test-badge-client
  **514 通过 / 0 失败**；test.mjs **1752 通过 / 0 失败**。
- 改后：test-client **1540 通过 / 0 失败**（净 +2）；test-badge-client
  **515 通过 / 0 失败**（净 +1）；test.mjs **1752 通过 / 0 失败**（不变）；
  `--check-anchors` **137/137 通过**（锚表未动，既有 find 串不冲突）。
- test-client [5b]（test/test-client.mjs:778-822）：
  - 保留反漂移断言（原 W9 文本改为「W9/W10：菜单规则不再用 anchor(right) 右缘对齐」）；
  - 删除 2 条 W9 视口居中断言、替换为 4 条 W10 断言：锚点居中（`justify-self:anchor-center`
    且第一条规则体内无 `left:50%` / `translateX(-50%)`）、安全带（`left:12px + right:12px`）、
    老宿主回退（`top:56px + left:50% + right:auto + translateX`，且无 `right:16px`）、
    中间世代回退（`@supports not (justify-self: anchor-center)` 块）；
  - 全部只取**第一条** `.tp-menu` 规则体（`menuRule`），避免被回退规则里的
    `left:50% + translateX` 假绿（W9 定向复验教训）。
- test-badge-client [9]（test/test-badge-client.mjs:1806-1819）：合并包护栏改为 W10 语义
  （`w10MenuRule` 第一条规则体含 `justify-self:anchor-center` + `left/right:12px`、无
  `anchor(right)`、无 `translateX(-50%)`），新增 1 条中间世代回退存在断言。
- 断言只增不减口径：两条 W9 断言是按任务书「改为锚点居中语义」的期望替换（不是删除，
  覆盖行为仍被守护），另有 4 条新增；两套件合计净增 3 条。

### 2.4 锚候选定向复验（client.js 每次还原并核对 sha256）

- 候选 **W10-A**（把主规则打回 W9 视口居中；find 精确命中 1 次）：
  - find：`left:12px;right:12px;justify-self:anchor-center;bottom:auto;`
  - replace：`left:50%;transform:translateX(-50%);right:auto;bottom:auto;`
  - 实测红：test-client 1538 通过 / **2 失败**
    （`✗ W10：菜单以触发器中心为锚点居中（…justify-self:anchor-center…）`、
    `✗ W10：视口夹取安全带（主规则 .tp-menu 含 left:12px + right:12px）`）；
    test-badge-client 514 通过 / **1 失败**
    （`FAIL 合并包：进度面板以触发器中心为锚点居中（…）`）。
- 候选 **W10-B**（删除中间世代回退里的 translateX；find 精确命中 1 次，位于代码行）：
  - find：`  .tp-menu{left:50%;right:auto;transform:translateX(-50%)}`
  - replace：`  .tp-menu{left:50%;right:auto}`
  - 实测红：test-client 1539 通过 / **1 失败**
    （`✗ W10：中间世代 @supports 回退（不支持 anchor-center 时退视口居中）`）；
    test-badge-client 514 通过 / **1 失败**
    （`FAIL 合并包：anchor-center 不可用时的 @supports 回退存在（…）`）。
- 两次复验后均从备份还原，`sha256sum client.js` = 改后原值
  `a12e8b1a02a1743ab7a326760533e3e175405e1de0f72d951f708d8be2221143`，无遗留改动。

## 三、文件

写入清单（仅本工位写域，共 4 个）：

- `client.js`（+27 / −10 行）：
  - `:3976-3990` 主规则注释：W10 用户裁决原文、锚点居中语义、12px 安全带夹取原理、
    「不得再叠 transform」的原因；
  - `:3991` `.tp-menu` 主规则：`left:50%;transform:translateX(-50%);right:auto` →
    `left:12px;right:12px;justify-self:anchor-center`（封顶/滚动/阴影等其余属性不变）；
  - `:4003-4004` `#tp-menu-body` 注释补 W10 说明：定位不并入 id 规则的原因（回退特异性）；
    `:4005` id 规则本体未改（封顶/滚动条沿用 W8）；
  - `:4006-4013` `@supports not (position-anchor: --tp)` 回退：补 `right:auto`，其余与 W9 等价；
  - `:4014-4019` 新增 `@supports not (justify-self: anchor-center)` 回退：中间世代 Chromium
    退视口水平居中（垂直保持锚定）。
- `test/test-client.mjs`：`[5b]` 浮层定位断言同步（:778-822，见 2.3）。
- `test/test-badge-client.mjs`：`[9]` 合并包 W10 护栏（:1806-1819，见 2.3）。
- `reports/fix-w10-anchor-center.md`：本报告。

只读清单（未改）：

- `test/test-mutation.mjs`：只跑 `--check-anchors` 137/137；锚候选见 2.4，入组归 lead。
- `update.md` / `TODO.md`：公共写点归 lead；W9 口径（「菜单右溢出约 57px 已消除」）需按
  W10 更新为锚点居中语义。
- `~/.dsh/plugins/dsh-subagent-dispatch-control/client.js`（部署副本）：WIP 不部署，未同步。
- 隔离复测页 / 生成脚本 / 复验脚本（临时目录 `%TEMP%/w10-verify/`，非仓库产物）。
- `reports/fix-w9-center.md`、`reports/fix-a-panel.md`：只读引用其右溢出 57px 现场与 W9 结论。
- 活体 DSH GUI：未改宿主、未注入活体页面（chrome-devtools MCP 只打开隔离页测量）。

## 四、决策

1. **选 `justify-self:anchor-center` 而不是静态半封顶偏移**：CSS 的 `left` 百分比以包含块
   （视口）为基准，拿不到「菜单自身实际宽度的一半」；静态 210px 偏移在窄内容时偏差
   `(420 − 实际宽)/2`（实测 53.2px / 90px），直接违背用户「以进度为锚点」的诉求。
   anchor-center 是唯一能同时满足「窄内容精确居中 + 宽内容两侧伸展」的 CSS 原生写法。
2. **夹取用 inset 安全带（left/right:12px），不用 `max()/min()` 双重 calc**：任务书建议的
   `max(min(...), 12px)` 只能约束坐标、约束不了「菜单具体宽度」；而 12px inset 定义的是
   anchor-center 对齐可用的 inset-modified containing block，Chrome 实测会把居中后越界的
   菜单平移到带内，恰好得到 12px 视口留白（右缘 = vw − 12px），且不改变宽度（420 封顶不缩窄）。
   同时保留 `bottom:auto` 与既有 `top:calc(anchor(bottom)+8px)`，垂直轴完全未动。
3. **主规则删除 transform**：`justify-self:anchor-center` 已负责水平居中，再留
   `translateX(-50%)` 会再左移半个菜单宽（313.6 宽时偏 156.8px）。测试里加了反漂移断言
   （主规则体内不得出现 `left:50%` 与 `translateX(-50%)`），防止将来回退写法混入。
4. **两条 @supports 回退分层，而不是让老宿主落到「贴左 12px」或静态位置**：
   - 无 Anchor Positioning：主规则的 anchor() 声明在解析期失效，回退补 `top:56px` 与
     `left:50%`；必须显式写 `right:auto`（主规则现在写了 `right:12px`，两者同存会按 CSS 2.1
     过约束规则丢右值，语义漂移）；
   - 有 Anchor Positioning、无 anchor-center（中间世代 Chromium）：水平退视口居中，
     垂直仍锚在触发器下方，功能可用、只是失去锚点语义，取舍如实记录。
5. **`#tp-menu-body` 不并入定位**：该 id 与 `.tp-menu` 是同一个 DOM 元素（client.js:10215-10218
   菜单根节点同时挂 className `.tp-menu` 与 id `tp-menu-body`，style 只有 `--tp-anchor` 变量）。
   定位若写进 1,0,0 的 id 规则，0,1,0 的 @supports 回退就压不过，老宿主回退会全部失效；
   故只让 id 规则继续承担「压过宿主皮肤 dialog 规则的封顶/滚动条」职责。
6. **风险与边界如实记录**：anchor-center 的「越界自动平移进 inset 带」行为是在 Chrome 158
   实测确认的；本机宿主运行时为 WebView2/Chromium 158 世代（桌面 DSH 44.7.0，
   系统进程含 msedgewebview2.exe，本机安装 Edge 158.0.4370.45/61、Chrome 158.0.8127.88），
   与测试浏览器同代。其他引擎若实现 anchor-center 但不做该平移，夹取会退化为「越界」；
   DSH 目标宿主是 Chromium 系，可接受，作为残余风险登记。
7. **不改封顶公式**：`max-width:min(420px,calc(100vw - 24px))`、`min-width:240px`、
   `max-height:min(320px,calc(50vh))` 与 W8/W9 逐字一致；本轮只改水平定位与回退。因此
   W4/W8 的封顶/滚动断言与 137 个既有锚全部不受影响。

## 五、未解决问题

1. **部署与活体验证未完成**：按 AGENTS 第九节 WIP 不部署，`~/.dsh/plugins/...` 仍是旧版；
   需 lead 合并提交后同步部署、用户重启宿主，在活体 GUI 上确认「以进度胶囊为中心、向两侧
   伸展」的观感。本工位只有隔离页 computed 数据。
2. **锚候选未入组**：W10-A / W10-B 已完成定向复验（2.4），但 `test/test-mutation.mjs` 不在
   本工位写域，未入表；当前锚 137，入组后需按既有机检/定点闸流程处理。
3. **公共写点口径待更新**：`update.md` / `TODO.md` 里 W9 的「菜单右溢出约 57px 已消除」
   表述需改为 W10 口径（锚点居中 + 安全带夹取），归 lead 统一改。
4. **中间世代回退只有 CSSOM 与「回退声明等效模拟」证据**：Chrome 158 无法关闭
   anchor-center，不能在该浏览器上真跑「无 anchor-center」分支；回退规则解析文本已由 CSSOM
   证伪式核对，回退声明（left:50% + translateX）单独模拟偏差 0，但未在旧版 Chromium 二进制上
   实测。
5. **极窄视口边界（预存在，本轮未改）**：视口宽 < 264px 时 `min-width:240px` 会大于
   `100vw − 24px` 的可用安全带，菜单无法完全落在带内；该 min-width/封顶公式是 W8/W9 遗留，
   本轮未改动，仅记录。
6. **未知新 bug 未发现**；记录两点残余风险：a) 若宿主皮肤未来给 html/body 加
   transform/filter，fixed 定位包含块变化，anchor 居中基准可能偏移（W9 报告已登记的低概率
   风险，本轮不变）；b) 菜单垂直方向仍只向下展开，视口很矮且触发器靠下时底部可能溢出
   （W8 以来的既有边界，本轮不改）。
7. **自证循环教训复用**：本轮断言全部只取第一条 `.tp-menu` 规则体，锚候选 W10-A/B 均实测
   真红；若后续工位再改这条定位链，建议沿用同一复验流程（先打红再交付）。
