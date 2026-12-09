# W8 面板修复二：横条消除 + 名称显示（含删模型档小字 / 恢复 1.1.1 两行 / 高度收紧）

工位：w8-panel2（B 类批次 W8，task-80）。写域：client.js、test/test-client.mjs、test/test-badge-client.mjs、reports/fix-b8-panel2.md。
状态：**已续接完成（2026-12-08 22:3x 暂停 → 2026-12-09 00:2x 用户回「继续」，续接落地剩余「滚动条配色统一」）。**
client.js 为完整可运行态：node --check 通过，三套件全绿（1536/513/181）；本轮交付六项全部落地（见结论）。

## 一、结论

1. **横向滚动条消除 + 子代理名称恢复（同源单因，已交付并验证）**。
   根因：`.tp-agent-metrics` / `.tp-agent-note`（以及本轮被删的 `.tp-agent-route`）都是
   `flex:none + white-space:nowrap`，而名称列 `.tp-agent-content` 是 `flex:1`（basis 0%）+
   `min-width:0`。四行同款数据下按钮固定宽 402px，固定项合计（含 margin-left 6/6/2px 与 gap）
   394-411px，名称列被压到 0-11px 宽（名字不可见），末项 note 再越出菜单内容右边界 1.4px
   → `.tp-menu` 的 `overflow:auto` 放大成底部横向滚动条。
   修法（纯 CSS、元素级）：`.tp-agent-button{flex-wrap:wrap}` +
   `.tp-agent-content{flex:1 1 auto;min-width:96px}`，external 静态行同款
   （`.tp-agent-row-static` + `.tp-agent-row-static .tp-text`）。不加容器级 `overflow-x:hidden`
   （lead 同意：保留纵向滚动、避免裁切）。隔离复测页实测：menu scrollW=clientW（无横条）、
   名称列 ≥96px（名字完整）、metrics/note 不被截断。
2. **面板行「模型档」小字整个删除（用户最终裁决，已交付）**。删除 `.tp-agent-route` 元素与
   CSS 规则、li 的 `data-agent-route` 钩子、渲染分支的 `spawnRoutes` 参数与 `model.spawnRoutes`。
   lib 侧契约（lib/notice.mjs 的 `teamPreflightSpawnRoutes`、check 报告 / 派发回执的档位行）不动。
   为守住既有跨套件断言（test-gap-client 的 I6-02：`__test` 面板键 173 + `__badge` = 174），
   `TEAM_PREFLIGHT_SPAWN_ROUTES_KEY`、`spawnRoutesFactsOf`、`formatSpawnRouteFact` 三个
   facts 层符号保留在 `__test` 导出面（面板渲染不再调用，仅作契约对齐/诊断），源码注释写明该裁决。
3. **恢复 1.1.1 两行结构（已交付）**。与 `git show 80c27b3:client.js` 的 `renderAgentsSection`
   逐字对照：主行 = 主标签（label/title/name）+ 右侧 metrics（token·时长·状态后缀）；
   副行 = 工位名 · 模式角标（如 `b1-agents · 可继续`，10px 次要色，既有 nowrap+ellipsis）。
   除被删的模型档分支外，行结构、属性、样式与 1.1.1 同构；字体未缩小。
4. **面板高度上限收紧（已交付）**。`.tp-menu` 与 `#tp-menu-body` 的 max-height
   由 `min(420px, calc(100vh - 96px))` 收紧为 **`min(320px, calc(50vh))`**；宽度仍 420 封顶，
   `overflow-y:auto` 与 `overscroll-behavior:contain` 保留，长文本换行（A 批 `.tp-text`）保留。
   隔离复测页（1280x609 视口）实测：computed max-height=304.5px、菜单 clientH=303 < scrollH=362
   → 默认不铺满、内容多时纵向滚动。选值依据见第四节。
5. **滚动条配色与深色面板统一（续接落地）**。宿主默认滚动条（亮色上下箭头按钮 + 宿主 token 色
   thumb）与面板违和；伪元素规则并入 `#tp-menu-body`（id 特异性 1,0,0，A 批同款手法）：
   `::-webkit-scrollbar-button{display:none}` 去掉上下箭头按钮；thumb 固定中性灰
   `rgba(128,128,128,.35)`（不依赖 `--dsw-alias-scrollbar-*` token），2px 透明边框内缩、hover 稍亮；
   track/corner 透明；`.tp-menu` 旧伪元素规则全部并入 ID（不留 `.tp-menu::-webkit-scrollbar`）；
   Firefox 用 `scrollbar-width:thin` + `scrollbar-color:rgba(128,128,128,.35) transparent` 兜底。
   隔离复测页 computed：button `display:none`、thumb 背景 `rgba(128,128,128,0.35)`、track/corner
   `rgba(0,0,0,0)`、scrollbar 宽 8px；像素采样 thumb=rgb(69,69,71)（= .35x128 + .65x37，与面板
   深色底按透明度混合一致），轨道处即面板底色；截图无上下箭头按钮。
6. **测试与验证**：`test/test-client.mjs` **1536 通过 / 0 失败**（基线 1528，+5 行修复 +3 滚动条）；
   `test/test-badge-client.mjs` **513 通过 / 0 失败**（基线 507，+4 合并包 +2 滚动条）；
   `test/test-gap-client.mjs` **181 通过 / 0 失败**（零回归，I6-02 键计数仍 174）；
   `node --check client.js` 通过。五个变异锚候选实测「修坏必红」（见证据 6）。
7. **活体 GUI 诊断受阻，诊断基于隔离复测页**（方法、局限、鉴权步骤见证据 1/2）；
   活体复验（两症状是否消失、滚动条观感）留待部署 + 宿主重启后由用户确认，属 lead 收尾。

## 二、证据

### 1. 活体鉴权尝试与阻塞（如实披露，未落凭据值）

- chrome-devtools MCP 直开运行上下文给出的 `http://127.0.0.1:61253` 返回 401：
  `dsh web authentication required; reopen the URL printed by dsh web.`
- 宿主的浏览器鉴权 cookie 是 **authority-bound 签名 cookie**（DSH connection 插件：GET /connect?token=…
  换取 Set-Cookie，HMAC 签名绑定 authority + 本次 activation 的 secret）。MCP 浏览器 profile 里残留的
  是 A 批 W4 当时签给旧端口（59949）的 cookie：authority 不匹配当前端口，且宿主重启后
  activation secret 已轮换 → 401，不可复用。
- 当前 activation 的 launch token 只存在宿主连接插件进程内存（源码里 `this.launchToken` /
  `this.secret` 无持久化文件）；desktop Electron 未开远程调试端口；未从宿主进程内存读取、
  未落任何凭据值。检查方式为只读列进程命令行与 profile 文件，未改宿主、未改宿主文件。
- 结论：活体只读诊断在本工位权限与工具面内被鉴权阻塞；没有绕过，也没有把旧 cookie 写进页面。

### 2. 隔离复测页（取证替代方案 + 局限）

- 临时页（不入库）：`C:/Users/HACKED/AppData/Local/Temp/w8-panel-harness.html`，由
  `w8-harness-final.mjs` 从仓库 client.js 的 CSS 常量**逐字抽取**（14172 字符）+ 按
  `renderAgentsSection` / `renderProgressMenu` 代码复刻的 DOM（本工位最终态：两行结构、
  无 route 元素、真实 class 名与属性）+ 截图同款数据（label/name/mode/metrics/note，
  含 external 静态行、共享任务行、计划行），用 chrome-devtools MCP 的真实 Chromium 布局引擎测量。
- 局限（如实）：不是宿主活体——不覆盖宿主皮肤 dsh-claude-style 的规则与真实投影数据。
  但 A 批 W4 已实测皮肤规则只作用于 `[role="dialog"]` 的 max-width/max-height，且这两项已由
  `#tp-menu-body`（1,0,0）压过；本轮改动只涉及行内 flex 布局与滚动条伪元素，不受该规则影响。
  视口 1280x609（表现为 2x DPR，CSS 尺寸同）；菜单封顶 420 与 W4 活体 1026x602 下同值。

### 3. 修复前实测（隔离复测页，A 批部署态 CSS + 旧行 DOM）

- `.tp-menu`：rect 宽 420、clientW 418、**scrollW 419**（溢出 1px，`overflow:auto` 下即出横向滚动条）。
  逐元素扫描菜单内容右边界：唯一越界元素是 `.tp-agent-note`，**越界 1.4px**；横向修正项 = 越界元素本身。
- 四行（名称/路由/指标/状态）：按钮 402；route 217；metrics 83/90/83/70；note 50/60/60/60；
  icon 10；gap 20；margin-left 合计 14。固定项合计 394/403/404/391 → `.tp-agent-content` 实测
  **contentW = 8/0/0/11**，primarySW = 54/71/57/56 → 四行 nameFits 全 false（名字全被 ellipsis 吞掉）。
  算术对账：b2 行 10+217+90+60+20+14 = 411 > 402 → content 压到 0、按钮 scrollW 411，与实测一致。
- 与用户截图逐项吻合：只见「模型档 … · effort=max」+「tokens · 时长」，名称不可见，面板底部横条。

### 4. 最终态实测（隔离复测页，仓库 client.js 现 CSS，无任何临时注入）

- `.tp-menu`：宽 420、clientW 408、**scrollW 408（无横向溢出）**、overflowEls=[]（无任何越界元素）；
  computed `max-height=304.5px`（min(320px, 50vh=304.5)）；clientH 303 < scrollH 362 → **纵向滚动生效**。
- 行：高 32px（两行），contentW 209-229，主标签 `primarySW == primaryW`（完整显示，nameFits=true）；
  副标签文本实测 `b1-agents · 可继续` / `b2-watchdog · 可继续` 等；全行 `textHasModelTier=false`、
  `hasRouteEl=0`（模型档小字确已不存在）；external 静态行单行 16px、名称 233px 完整。
- 视觉核对截图（临时文件，不入库）：`C:/Users/HACKED/AppData/Local/Temp/w8-final.png` —— 四行两行式
  名称齐全、右侧 metrics、无横条、右侧出现纵向细滚动条、面板约占半屏。

### 5. 测试与断言（只增不减）

- `test/test-client.mjs`：1528 → **1536**。新增 [5b] 8 条（W8：`.tp-agent-button` flex-wrap、
  `.tp-agent-content` flex:1 1 auto+min-width:96px、`.tp-agent-row-static` 换行、
  `.tp-agent-row-static .tp-text` 保底、metrics/note 仍 flex:none+nowrap 不被改成截断；
  滚动条 3 条：去箭头按钮 display:none、thumb 固定中性灰、轨道/角落透明+旧类规则已并入 ID）；
  [7p] 整节重写为「模型档小字已删除」回归守卫，**断言数不变**（1 ok + 8 check = 9 条）：
  7p-0 源码无 `tp-agent-route`/`data-agent-route`；7p-1 有 facts 也不渲染档位元素/文本；
  7p-2 无 `data-agent-route`；7p-3 effort:null 不渲染；7p-4 有无 facts 文本逐字相同；
  7p-5 两行都不出现；7p-6 脏值不崩不伪造；7p-7 名称/任务行保留；7p-8 面板渲染不再消费
  `teamPreflightSpawnRoutes`（无新投影）。同时 [5b] 封顶高度期望同步为
  `min(320px,calc(50vh))`（改期望属同步，断言数不变）。
- `test/test-badge-client.mjs`：507 → **513**。新增 [9] 6 条：W8 合并包 flex-wrap、名称列保底、
  external 行保底、面板行模型档小字已删除（无 `tp-agent-route`/`data-agent-route`）；
  滚动条 2 条：去箭头按钮+thumb 中性灰、轨道/角落透明+旧类规则已并入 ID；合并包封顶高度期望同步。
- `test/test-gap-client.mjs`：**181/0**（I6-02 `__test` 键计数 174 未变；因保留 facts 层三符号）。

### 6. 变异锚候选（find 均命中代码行、各实测 1 次；已验「修坏必红」）

- **锚候选 1（W8 名称列保底 / 横条守卫）**
  find：`.tp-agent-content{flex:1 1 auto;min-width:96px}`
  replace：`.tp-agent-content{flex:1 1 auto;min-width:0}`
  实测红点：test-client [5b]「W8：名称列保底宽度…」（1532/1）、
  test-badge-client [9]「合并包：名称列保底 min-width:96px 且 basis auto」（510/1）。
- **锚候选 2（删模型档渲染守卫：恢复渲染应红）**
  find：
  `              children.push(h('div', { className: 'tp-agent-content', key: 'content' }, contentChildren))`
  replace：在上述行前插入
  `              children.push(h('span', { className: 'tp-agent-route', key: 'route' }, '模型档 x'))`
  实测红点：test-client 7p-0/7p-1/7p-3/7p-4/7p-5/7p-6（1527/6）、
  test-badge-client [9]「合并包：面板行模型档小字已删除」（510/1）。
- **锚候选 3（可选，高度收紧守卫）**
  find：`#tp-menu-body{max-width:min(420px,calc(100vw - 24px));max-height:min(320px,calc(50vh))}`
  replace：同串但 `max-height:min(420px,calc(100vh - 96px))`
  实测红点：test-client [5b]「菜单封顶高度…W8 收紧为 min(320px, calc(50vh))」（1532/1）、
  test-badge-client [9] 合并包封顶断言（510/1）。
- **锚候选 4（滚动条去上下箭头按钮守卫，本次续接新增）**
  find：`#tp-menu-body::-webkit-scrollbar-button{display:none;width:0;height:0}`
  replace：`#tp-menu-body::-webkit-scrollbar-button{display:block;width:16px;height:16px}`
  实测红点：test-client [5b]「W8：滚动条去上下箭头按钮…」（1535/1）、
  test-badge-client [9]「合并包：滚动条去箭头按钮 + thumb 中性灰」（512/1）。
- **锚候选 5（滚动条 thumb 中性灰守卫，本次续接新增）**
  find：`#tp-menu-body::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);border-radius:4px;border:2px solid transparent;background-clip:padding-box}`
  replace：同串但 `background` 回退为 `var(--dsw-alias-scrollbar-bg-l2,rgba(128,128,128,.35))`
  实测红点：test-client [5b]「W8：滚动条 thumb 固定中性灰…」（1535/1）、
  test-badge-client [9] 合并包滚动条断言（512/1）。

### 7. 滚动条配色统一（续接追加）

- 改前：滚动条伪元素规则是 `.tp-menu::-webkit-scrollbar*`（类选择器 0,1,0，且 thumb 用宿主 token
  `--dsw-alias-scrollbar-bg-l2`）——宿主皮肤若有更高特异性/更亮 token 就会盖掉，用户截图即为
  宿主默认亮色样式（含上下箭头按钮）。
- 改后：全部并入 `#tp-menu-body`（1,0,0）。隔离复测页 computed 实测：
  `::-webkit-scrollbar` 宽 8px；`::-webkit-scrollbar-button` `display:none`、宽高 0px；
  `::-webkit-scrollbar-thumb` 背景 `rgba(128,128,128,0.35)`、边框 2px 透明、圆角 4px；
  `::-webkit-scrollbar-track` / `::-webkit-scrollbar-corner` 背景 `rgba(0,0,0,0)`（透明）；
  `#tp-menu-body` computed `scrollbar-width:thin`、
  `scrollbar-color:rgba(128,128,128,0.35) rgba(0,0,0,0)`；CSSOM 中不再存在 `.tp-menu::-webkit-scrollbar*`。
- 视觉/像素核对（截图临时文件 `C:/Users/HACKED/AppData/Local/Temp/w8-scrollbar.png`，不入库）：
  滚动条区域采样 thumb = rgb(69,69,71)，面板底 = rgb(37,37,40)；0.35x128 + 0.65x37 = 68.9 ≈ 69，
  即 thumb 为中性灰按 35% 透明度叠在面板底色上，与深色面板统一；滚动条上下无箭头按钮色块。
- 功能未变：menu clientH 287 < scrollH 362（纵向滚动生效）；scrollW 408 = clientW 408（无横条）。

## 三、文件

写入清单（仅本工位写域）：

- `client.js`（净变化 50 insertions / 47 deletions）：
  - 删 `.tp-agent-route` 规则与渲染（含 external 行）、删 `data-agent-route` 属性、
    `renderAgentsSection` 去掉 `spawnRoutes` 参数、调用点与 view model 去掉 `model.spawnRoutes`；
  - 恢复 1.1.1 两行结构（副标签 = 工位名 · 模式角标）；
  - 新增 W8 行内换行 + 名称列保底 4 条 CSS 规则（`.tp-agent-button` / `.tp-agent-content` /
    `.tp-agent-row-static` / `.tp-agent-row-static .tp-text`）；
  - 高度上限 `.tp-menu` 与 `#tp-menu-body` 两处收紧为 `min(320px, calc(50vh))` + 注释依据；
  - 滚动条配色统一（续接）：`#tp-menu-body` 规则加 `scrollbar-width:thin` +
    `scrollbar-color:rgba(128,128,128,.35) transparent`；新增 6 条
    `#tp-menu-body::-webkit-scrollbar*` 规则（去箭头按钮 / 中性灰 thumb / 透明轨道 / 透明角落），
    删除旧 `.tp-menu::-webkit-scrollbar*` 类级规则；
  - 保留（不渲染）`TEAM_PREFLIGHT_SPAWN_ROUTES_KEY` / `spawnRoutesFactsOf` /
    `formatSpawnRouteFact` 及 `__test` 导出（见结论 2 的取舍说明）。
  - 当前 sha256：`46750995a0ba15f36682a83265fe107bf3df90ce99b7f30881abdc33c7d0993c`
- `test/test-client.mjs`：[5b] 追加 8 条（W8 行修复 5 条 + 滚动条 3 条）+ 封顶高度期望同步；
  [7p] 整节重写为删档回归守卫。
- `test/test-badge-client.mjs`：[9] 追加 6 条（W8 行修复 4 条 + 滚动条 2 条）+ 封顶高度期望同步。
- `reports/fix-b8-panel2.md`：本报告。

只读清单（未改）：

- `~/.dsh/plugins/dsh-subagent-dispatch-control/client.js`（部署副本，仍为 A 批态；本批未部署）。
- 活体 GUI（401 未进入）、MCP 浏览器页（只做隔离页测量/截图，未改宿主）。
- `git show 80c27b3:client.js`（1.1.1 结构对照，只读）。
- lib/、其它 test/、docs/、update.md、TODO.md（只读；本轮对 lib/notice.mjs 的 facts 契约零改动）。

## 四、决策

1. **同源单因、一处修**：横条与名称消失同因（flex 固定项挤压 + 1.4px 越界），不按两个 bug 分修；
   排除了「主标签空数据」（`currentAgentsOf` 的 name 恒有值：`entry.name || label || id`）。
2. **换行而不是截断**（用户原话「字数过多换行即可」）：metrics/note 保持 nowrap 完整显示，
   名称列保底 96px；不用 ellipsis 掩盖。
3. **元素级而非容器级**：未加 `.tp-menu{overflow-x:hidden}`；4 条元素级规则消除溢出，
   纵向滚动与 overscroll 行为原样保留（lead 已确认该取舍）。
4. **模型档删除范围**：可见元素 + CSS + 渲染装配 + 数据钩子全删；facts 层三个符号保留在
   `__test` 面（不参与渲染）——理由是 I6-02 已登记 `__test` 键计数（174），且 lib 侧契约键仍在
   产出，保留容错读取器作为契约对齐点，避免跨套件回归与 out-of-scope 测试改动。
5. **高度选值 `min(320px, calc(50vh))`**：320px ≈ 7 行两行式子代理行（32px/行 + 头部），
   50vh 在小视口自动退让半屏（1026x602 下 301px）；兼顾「默认不铺满」与「滚动仍可用」。
   对比 1.1.1 的 420px：旧值在 602 高视口占 70%，用户明确要「不需要一次性展示那么多」，
   故收紧到半屏上限。宽度 420 封顶不变。
6. **暂停/续接记录**：2026-12-08 22:3x 按 AGENTS §四「暂停 = 保持 in_progress 便于续接」未结任务；
   2026-12-09 00:2x 用户回「继续」后续接完成滚动条项并 complete（插件 send_interrupt 文案与 AGENTS
   两态的已知不一致仍待上批 TODO 处置）。
7. **滚动条样式取舍**：不用宿主 `--dsw-alias-scrollbar-*` token（深/浅主题下颜色不可控，且可能被
   皮肤覆盖），改用固定中性灰半透明（thumb 35% / hover 55%）；规则上移到 id 选择器；
   隐藏箭头按钮而非只改颜色（用户明确「亮色上下箭头按钮」违和）；轨道透明让面板底色透出。

## 五、未解决问题

1. **变异锚表需终审处置（本工位写域外：test/test-mutation.mjs）**：
   `node test/test-mutation.mjs --check-anchors` 现 **125/127**，两条因本轮改动失效：
   - M44（面板档位显示分支）find 串 `const spawnRouteText = formatSpawnRouteFact(` 已随删除消失；
     建议用「锚候选 2」改为「恢复渲染应红」守卫锚，expect 指向 7p-0/7p-1 等；
   - M125（W4 封顶规则）find 串含旧 `max-height:min(420px,calc(100vh - 96px))`，已随高度收紧失效；
     建议 find 改为新串 `#tp-menu-body{...max-height:min(320px,calc(50vh))}`，replace 仍降为 `.tp-menu`。
   两条均未擅自改（写域外、且防假锚须终审走入组流程）。
2. **活体复验未做**：需 lead 部署（同步 `~/.dsh/plugins/dsh-subagent-dispatch-control`）+ 用户重启
   宿主后，确认：无横向滚动条、四行名称齐全、无模型档小字、两行结构、面板高度约半屏且纵向滚动、
   滚动条为深色面板配套样式（无亮色箭头按钮）。隔离复测页不覆盖宿主皮肤与真实数据。
3. **隔离复测页为临时文件**（不入库）；如需复核可重跑生成器，或按本报告证据复现。
4. **面板行不再显示模型档**为用户明确裁决；若后续想恢复档位可见性，需避免再次用独立
   flex:none 行内元素（否则会重演本轮挤压），建议并入副标签或 title 悬停，由新任务裁决。
