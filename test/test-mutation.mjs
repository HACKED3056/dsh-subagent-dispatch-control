#!/usr/bin/env node
/**
 * test-mutation.mjs —— 变异测试：证明阶段 2/3 的测试网**真的能抓 bug**。
 *
 * 为什么需要它：本项目历史上 7 次「测试全绿但运行崩溃」，根因是测试测了副本
 * 而不是真实实现。测试全绿本身不构成证据 —— 必须证明测试**会红**。
 *
 * 工作方式（零依赖）：
 *   1. 把下面 `COPY_FILES` / `COPY_DIRS` 列出的全部测试资产（test/ 下全部 test*.mjs、test-harness.mjs、
 *      lib/、docs/、client.js、package.json、README.md、cordis.patch.yml）复制到系统临时目录；
 *      清单由常量生成，不在这里手写（旧注释手写「两个套件」且漏列复制项 → W7-013）；
 *   2. 对临时副本施加**一个**变异（纯字符串替换）；
 *   3. 在临时目录跑 `SUITES` 里的**全部 21 个常规套件**，任一出现失败行 / 非零退出 / 崩溃 = 抓到；
 *      每个「变异初跑 / 还原复跑」子进程都创建**独立 mkdtemp HOME**（W7-003 隔离，见 runSuite）；
 *   4. 用原始内容写回还原，再跑一次确认重新全绿；
 *   5. 循环下一个变异，最后输出抓取率表格与隔离/还原证据。
 *
 * 三条硬纪律：
 *   - **绝不写插件目录**：所有变异只发生在临时副本上；脚本开头/结尾各取一次
 *     插件目录源码指纹，不一致直接报污染并以退出码 2 结束。
 *   - **区分「变异未生效」与「未抓到」**：替换串必须在原文里恰好出现 1 次，
 *     且替换后文件内容必须真的不同；否则记 not-applied（未生效），
 *     它和「测试没抓到」是两件完全不同的事，不能混为一谈。
 *   - **基线必须先全绿**：变异前先跑一遍未变异副本，基线不绿说明环境坏了
 *     （比如找不到 route-badge 插件），此时任何「红」都不能算抓到，直接中止。
 *
 * 运行：node test/test-mutation.mjs [--keep]
 *   --keep  保留临时目录（排查用）；默认跑完即删。
 * 退出码：全部抓到 → 0；有漏网或未生效 → 1；环境/还原/污染问题 → 2。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** 插件根目录：本脚本所在 test/ 的上一级（任意 cwd 下都可运行）。 */
// 【变更 2026-11-30 仓库整理】测试脚本集中到 test/，插件根 = 上一级。
const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 需要复制到临时目录的顶层条目（只读，不修改原文件）。 */
// README.md 与 docs/ 也必须复制：集成测试 §14.11 会读 README 的输出示例并与真实
// 输出逐字比对，缺了它基线会假红（看起来像「实现坏了」，实际只是副本不全）。
//
// test-functional.mjs 同理：集成测试 §15.10/§15.11 要求它存在并 spawn 跑通（0 失败）。
// 不复制 → 临时副本里 §15.10 直接报「不存在」、§15.11 无从运行 → 基线假红。
// client.js + test-client.mjs 也必须复制：ARB-P2-01/W-3 为 X15 轮起点（roundStartByEpoch）
// 补了变异锚，它只在 test-client.mjs 里被断言——不复制则该变异永远抓不到（假漏洞）。
// W7-003：复制清单从「手写 8 项」改为「递归枚举 + 常量生成」——新增 test-plan-gate /
// test-resume / 6 个 tier-* / test-contract / test-harness 等自动纳入，不会再漏。
// 排除 test-mutation 自身（避免副本里递归复制；变异脚本不需要出现在临时目录）。
// 【变更 2026-11-30 仓库整理】测试脚本全部在 test/ 下，复制清单以 test/ 为枚举根（相对插件根加 'test/' 前缀）。
const TEST_FILES = fs.readdirSync(path.join(PLUGIN_DIR, 'test'))
  .filter((name) => /^test.*\.mjs$/.test(name) && name !== 'test-mutation.mjs')
  .sort()
  .map((name) => 'test/' + name)
// 【变更 2026-11-29 63-合并 M3】新增 icon.svg / LICENSE：迁入的 test-badge-integration.mjs
// 会核对 package.json 的 exports 目标与 files 条目（icon.svg、LICENSE、locale/*.json）是否都存在；
// 临时副本缺它们会让基线假红（看起来像实现坏了，实际只是副本不全）。
// 【变更 2026-11-29 63-合并 M3】再补 test-mutation.mjs 本体：TEST_FILES 刻意排除它（避免副本里
// 递归复制），但迁入的 test-badge-integration.mjs 会核对「package.json 每个 script 的 node 命令」
// 与「docs 里出现的 node test*.mjs 命令」指向的文件是否存在 —— docs/ 与 test:mutation 都提到
// test-mutation.mjs，副本缺它会让基线假红。只复制文件、不在副本里运行变异。
const COPY_FILES = [...TEST_FILES, 'test/test-mutation.mjs', 'package.json', 'README.md', 'client.js', 'cordis.patch.yml', 'icon.svg', 'LICENSE']
// test/ 是 W7-006 拆出来的分片目录（test/support.mjs + test/test-main-*.mjs）；
// 不复制 → 临时副本里 test.mjs 一 import 就崩，基线假红。
// 【变更 2026-11-29 63-合并 M1】新增 vendor：lib/badge-policy.mjs 静态 import
// ../vendor/node_modules/@deepseek-ai/schemastery（01 Host 半边并入）；不复制
// → 临时副本模块加载失败、基线假红。
// 【变更 2026-11-29 63-合并 M3】新增 locale 与 scripts：
//   locale/  —— test-badge-integration 核对 exports 的 ./locale/*.json 存在；
//   scripts/ —— 同一条测试会扫 package.json 全部 script 里的 node 命令是否有对应文件
//              （scripts/effect-probe.mjs、scripts/test-counts.mjs）。
const COPY_DIRS = ['lib', 'docs', 'test', 'vendor', 'locale', 'scripts']

/** 参与变异的套件（21 个常规套件；test-mutation 自身除外）。顺序即报告顺序。
 * 【变更 2026-11-29 63-合并 M3】加入徽标两套件（原 01 迁移）：test-badge-client / test-badge-integration。
 */
const SUITES = [
  'test/test.mjs',
  'test/test-client.mjs',
  'test/test-badge-client.mjs',
  'test/test-badge-integration.mjs',
  'test/test-integration.mjs',
  'test/test-functional.mjs',
  'test/test-contract.mjs',
  'test/test-late-service.mjs',
  'test/test-notice-cap.mjs',
  'test/test-agent-error.mjs',
  'test/test-badge-sync.mjs',
  'test/test-concurrency-count.mjs',
  'test/test-plan-gate.mjs',
  'test/test-resume.mjs',
  'test/test-tier-card.mjs',
  'test/test-tier-command.mjs',
  'test/test-tier-config.mjs',
  'test/test-tier-inject.mjs',
  'test/test-tier-ledger.mjs',
  'test/test-tier-policy.mjs',
  'test/test-command-dispatch.mjs',
]

/** 单个套件的超时（实测 test.mjs ≈9s、其余 ≤2s；120s 给足余量防卡死）。 */
const SUITE_TIMEOUT_MS = 120000

/** 递归列出目录下全部 .js/.mjs 源文件（相对插件目录，正斜杠）。 */
function listSourceFiles(dir, prefix = '') {
  const files = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const relativePath = prefix === '' ? entry.name : prefix + '/' + entry.name
    if (entry.isDirectory()) {
      files.push(...listSourceFiles(path.join(dir, entry.name), relativePath))
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      files.push(relativePath)
    }
  }
  return files
}

/** 递归列出目录下全部文件（任意扩展名；docs/ 的 .md 也要纳入污染指纹）。 */
function listFilesDeep(dir, prefix = '') {
  const files = []
  const entries = fs.readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const relativePath = prefix === '' ? entry.name : prefix + '/' + entry.name
    if (entry.isDirectory()) files.push(...listFilesDeep(path.join(dir, entry.name), relativePath))
    else files.push(relativePath)
  }
  return files
}

/**
 * 参与污染检查的条目（相对插件目录）。
 *
 * lib/ 改为递归枚举：阶段 4 拆成 10 个模块后，写死列表会漏掉新模块，
 * 于是「脚本污染了 route.mjs」这类问题会被静默放过。递归 + 排序保证
 * 目录里加/删任何源文件都会自动纳入指纹。
 *
 * W7-021：旧清单只列 lib + 5 个测试文件/源码，新增 test-plan-gate / test-resume /
 * test-tier-* / test-contract 等不在指纹里 —— 这些测试文件被脚本误写也发现不了。
 * 现在覆盖：lib/ 递归 + 顶层全部 test*.mjs（含 test-harness）+ client.js +
 * package.json + README.md + cordis.patch.yml + docs/ 递归（测试会读 README/docs）。
 */
const WATCHED = [
  ...listSourceFiles(path.join(PLUGIN_DIR, 'lib'), 'lib'),
  // W7-006：test/ 分片也是被测源码（test.mjs 的聚合体），必须纳入污染指纹。
  // 【变更 2026-11-30 仓库整理】测试脚本全部在 test/：上一行递归枚举已覆盖全部 test*.mjs（含 test-harness），
  // 原先「插件根顶层 test*.mjs」的枚举已无对象，删除以免留下空集死代码。
  ...listSourceFiles(path.join(PLUGIN_DIR, 'test'), 'test'),
  'client.js',
  'package.json',
  'README.md',
  'cordis.patch.yml',
  ...listFilesDeep(path.join(PLUGIN_DIR, 'docs'), 'docs'),
]

// ═══════════════════════════════════════════════════════════════
// 变异目录：阶段 2 的三条不变式 + 决策层不变量 + P1-2/P1-6 等历史守护
//          + ARB-P2-01 修好的 M6/M8/M17 陈旧锚 + 新增 M24(X15)/M25(决策纪元)/M26(notify 恒定外层 store)
// ═══════════════════════════════════════════════════════════════
//
// find / replace 都是**逐字**字符串（含缩进），在原文里必须恰好出现 1 次。
// 一旦上游改了这几行，脚本会报「变异未生效」而不是假装抓到 —— 这是刻意的：
// 变异脚本最危险的失败模式是「替换没命中 → 测试自然全绿 → 误判为测试有洞」。
const MUTATIONS = [
  {
    id: 'M1',
    title: '删除 single 降级（决策层）',
    invariant: '决策 2：subtasks === 1 → mode = single',
    // 实测：删掉降级后 mode 仍是 parallel（concurrency=1），但效率评估 gain=1 判 low，
    // 于是又被效率降级拉回 serial —— 最终不是「并发」而是「串行」，
    // 所以真正红的是 P1-5「不派发」（断言的是 single 语义）与证据 1 等 6 条。
    expect: '「并发检查这 1 个文件」不再是不派发（被效率降级拉成 serial），P1-5 应红',
    file: 'lib/concurrency.mjs',
    find: [
      '      // 只有 1 个子任务：并发无意义（审计 P1-5）',
      "      mode = 'single'",
      '      concurrency = 1',
    ].join('\n'),
    replace: '      // [M1 变异] 删掉 single 降级：不再改 mode（concurrency 仍是 1）',
  },
  {
    id: 'M2',
    title: '效率 low 只改文案不改 mode（决策层）',
    invariant: '决策 4：efficiency === low 必须真正降级为 serial',
    expect: '报告会同时出现「建议：并发 N 路」与「效率：低」，unit [20] 应红',
    file: 'lib/concurrency.mjs',
    find: [
      "      facts.push({ code: 'efficiency.downgradeWarning' })",
      "      mode = 'serial'",
      '      concurrency = 1',
      '      concurrencyRange = { min: 1, max: 1 }',
      '      batches = 1',
    ].join('\n'),
    replace: [
      "      facts.push({ code: 'efficiency.downgradeWarning' })",
      '      // [M2 变异] 只保留 facts，不再改 mode / concurrency / concurrencyRange / batches',
    ].join('\n'),
  },
  {
    id: 'M3',
    title: '渲染层忽略 onlyFor（渲染层）',
    invariant: '契约 §5 visible()：按**最终** mode 过滤 —— 根因 A 的解法本体',
    expect: 'serial/single 报告出现并行话术（如「可同时开工」），INV-2 应红',
    file: 'lib/messages.mjs',
    find: '  (mode === undefined || rule.onlyFor === undefined || rule.onlyFor.includes(mode))',
    replace: '  true // [M3 变异] onlyFor 判断恒真：永远渲染',
  },
  {
    id: 'M4',
    title: 'range.max 与 concurrency 解耦（决策层）',
    invariant: '决策 5：结论必须落在自己的可接受区间内（P2-7）',
    // 实测勘误：max = concurrency + 2 只会让上限**变大**，结论永远仍在区间内，
    // 所以 [21] 的「结论在区间内」不会红（任务书的预测不成立）。
    // 真正红的是区间**语义**断言（上限受难度约束：中任务 6 / 深任务 4）
    // 与 README 逐字示例 —— 说明测试网抓的是「上限语义」而不是「包含关系」。
    expect: '区间上限不再受难度约束（中 6 / 深 4 失效），unit [21] 上限断言与 README 示例应红',
    file: 'lib/concurrency.mjs',
    find: '    const max = concurrency',
    replace: '    const max = Math.min(MAX_CONCURRENCY, concurrency + 2) // [M4 变异]',
  },
  {
    id: 'M5',
    title: '读路径懒注册复活（P1-2）',
    invariant: 'P1-2：readAllowedModels 纯读 —— 唯一注册点是 apply()',
    // 实测：把历史懒注册块塞回 readAllowedModels 后，「投影服务晚到」场景第一次
    // 工具调用就会 register 1 次 → [27] 的关键路径断言变红；源码计数 §15.1
    // （registerPolicyProjection 从 2 处变 3 处）同时变红。
    expect: '[27] 服务晚到：registerCount 仍 === 0（P1-2 关键路径）应红；§15.1 源码计数应红',
    file: 'lib/projection.mjs',
    find: '      if (handle === undefined) return undefined',
    replace: [
      '      if (handle === undefined) {',
      '        // [M5 变异] 把懒注册塞回读路径：工具执行期新建投影单元（P1-2 复现）',
      '        const created = await registerPolicyProjection(ctx)',
      '        if (created === undefined) return undefined',
      '        policyHandles.set(ctx, created)',
      '        handle = created',
      '      }',
    ].join('\n'),
  },
  {
    id: 'M6',
    title: 'deepCap 的 high 分支漂移为 5（P1-6，锚已随 P1-2 单点化）',
    invariant: 'P1-6：gap 块与区间块共用同一个 deepCap（high → 4）',
    // 勘误（ARB-P2-01）：原锚 deepPenalty*2 已随 P1-2/F12 单点重构删除，
    // 公式迁到 deepCapFor() 唯一实现点（lib/concurrency.mjs:43-46）。
    // 把 high 分支改成 5 后，deep=high 的 8 路任务在 gap 块与区间块均收敛到 5；
    // [28] 钉死 high → concurrency === 4 / range.max === 4，必然变红。
    expect: '[28] deep=high → concurrency === 4 与 concurrencyRange.max === 4 应红',
    file: 'lib/concurrency.mjs',
    find: '  return Math.max(2, MAX_CONCURRENCY - penalty * 2)',
    replace: "  return deepLevel === 'high' ? 5 : Math.max(2, MAX_CONCURRENCY - penalty * 2) // [M6 变异]",
  },
  {
    id: 'M7',
    title: '并发确认闸失效：把「在途≥1 就拦」改成永不拦（round-7）',
    invariant: 'round-7：未确认并发方案时，第 2 路并发派发必须被拦下',
    // 实测：把闸的判定短路后，[36] 的 4 条断言立刻红
    // （拦截、文案含 suggest_concurrency、文案说明单路不受影响、多 session 隔离）。
    expect: '[36] 并发第 2 路（未确认）→ 被拦截 等 4 条应红',
    file: 'lib/gate.mjs',
    find: '        verdict = running >= 1',
    replace: '        verdict = false && running >= 1 // [M7 变异]',
  },
  {
    id: 'M8',
    title: '并发确认闸过度拦截：已确认单路也被拦（round-7，锚随 v8 按 N 改写）',
    invariant: 'round-7：单路派发**永不**被闸拦下（否则会打断本来能成功的委派）',
    // 勘误（ARB-P2-01）：被 M2r 按 N 改写后，已确认分支不再是裸 verdict={block:false}，
    // 而是 v8 三元式 running < limit ? 放行 : 拦，其中 limit = confirmedConcurrencyLimit(agent)。
    // 把放行判据改成恒不成立（running < 0）→ 已确认会话连第 1 路（单路）也被拦。
    // 这是闸最危险的失败模式——把插件自己变成故障源；[36] 单路/已确认放行断言必红。
    expect: '[36] 已确认 → 第 1 路放行 / 本轮确认 → 第 1/2 路都放行 应红',
    file: 'lib/gate.mjs',
    find: '          verdict = running < limit ? { block: false } : { block: true, running, limit }',
    replace: '          verdict = running < 0 ? { block: false } : { block: true, running, limit } // [M8 变异] 单路也拦',
  },
  {
    id: 'M9',
    title: '进度硬闸失效：真并发 + 无 todo 也不再拦（round-8）',
    invariant: 'round-8：真并发且本轮无 todo 时必须拦下',
    expect: '[37] 第 2 路（真并发 + 无 todo）→ 被拦截 等 4 条应红',
    file: 'lib/todo-gate.mjs',
    find: '      } else if (runningCount(key) >= 1) {',
    replace: '      } else if (false) { // [M9 变异]',
  },
  {
    id: 'M10',
    title: '进度硬闸过度拦截：单路派发也拦（round-8）',
    invariant: 'round-8：单路派发**永不**被进度闸拦（否则误伤"先派一个探索再规划"）',
    expect: '[37] 单路派发（无 todo）→ 放行 应红',
    file: 'lib/todo-gate.mjs',
    find: '        // 单路派发：不拦（允许"先派一个探索、再规划"）\n        verdict = { block: false }',
    replace: '        // [M10 变异]\n        verdict = { block: true, running: 0 }',
  },
  {
    id: 'M11',
    title: 'turn/start 不再清理上一轮在跑记录（A-01 回归，round-9）',
    invariant: 'round-9：turn/start 必须出清上一代 run，否则新一轮单路被误拦（A-01）',
    expect: '[37] A-01 回归：turn/start 后上一轮的在跑记录已清空 应红',
    file: 'lib/todo-gate.mjs',
    find: "      if (event?.type === 'turn/start') beginNewTurn(key, event)",
    replace: "      if (event?.type === 'turn/start') { /* [M11 变异] 不进入新轮 */ }",
  },
  {
    id: 'M12',
    title: '占位 todo 绕过回归：isValidTodoPanel 只看条数不看 in_progress（E-02 回归）',
    invariant: 'round-9：有效面板必须「≥2 条且 ≥1 条 in_progress」，否则 E-02 占位绕过复活',
    expect: '[37] E-02 回归：2 条全 pending 不算有效面板 → 仍被拦 应红',
    file: 'lib/todo-gate.mjs',
    find: '  return inProgress >= 1',
    replace: '  return true // [M12 变异]',
  },
  {
    id: 'M13',
    title: '占位 todo 绕过回归：MIN_TODO_ITEMS 降为 1（E-02 回归）',
    invariant: 'round-9：单条 todo 不得算有效面板',
    expect: '[37] E-02 回归：单条 pending 不算有效面板 → 仍被拦 应红',
    file: 'lib/todo-gate.mjs',
    find: 'const MIN_TODO_ITEMS = 2',
    replace: 'const MIN_TODO_ITEMS = 1 // [M13 变异]',
  },
  // ── round-9：为第八轮审计的三条 P1 修复加守护 ──
  //
  // 为什么需要：F1 lane 用变异验证发现，把下面三条修复**逐个撤销**后，
  // 旧的 test.mjs 仍然全绿 —— 修复没有测试保护。§38 补上了断言，这里补变异。
  {
    id: 'M14',
    title: '撤销 A-01 修复：turn/start 不再出清上一轮 run',
    invariant: 'A-01：新一轮只统计本轮 run，上一轮遗留不计入',
    expect: '[38] A-01：turn/start 后上一轮 run 已出清 应红',
    file: 'lib/gate.mjs',
    find: '      const discarded = recordTurnStart(key)',
    replace: '      const discarded = 0 // [M14 变异]',
  },
  {
    id: 'M15',
    title: '撤销 C3-02 修复：end 不按 runId 精确删除（退化为整表清空）',
    invariant: 'C3-02：重复 end 必须幂等，不得下溢抵消其他 run',
    expect: '[38] C3-02：重复 end 幂等，rB 仍在跑 应红',
    file: 'lib/gate.mjs',
    find: "    runs.delete('r:' + runId)",
    replace: '    runs.clear() // [M15 变异]',
  },
  {
    id: 'M16',
    title: '撤销 A-02 兜底：关掉 TTL 孤儿回收',
    invariant: 'A-02：宿主不发 turn/start 时，孤儿 run 也必须被 TTL 回收',
    expect: '[38] TTL：超时后被回收 应红',
    file: 'lib/gate.mjs',
    find: 'function sweepExpired(key) {',
    replace: 'function sweepExpired(key) {\n  if (true) return 0 // [M16 变异]',
  },
  {
    id: 'M17',
    title: '撤销 sanityCap 逃生阀：end 大面积丢失时永久锁死',
    invariant: 'A-02：计数异常超过 sanityCap 时必须降级放行，不能永久锁死',
    // 勘误（ARB-P2-01）：'if (running > sanityCap) {' 在 gate.mjs 出现 2 次
    // （已确认分支 :1070 与未确认分支 :1113），applyMutation 要求恰 1 次。
    // [38] sanityCap 用例走的是**未确认分支**，用其下一行独有注释做限定词唯一定位。
    expect: '[38] sanityCap：超过上限时降级放行 应红',
    file: 'lib/gate.mjs',
    find: '        if (running > sanityCap) {\n          // 逃生阀：一轮内不可能真有这么多并发，判为 end 大面积丢失的残留。',
    replace: '        if (false) { // [M17 变异]\n          // 逃生阀：一轮内不可能真有这么多并发，判为 end 大面积丢失的残留。',
  },
  {
    id: 'M18',
    title: '完成提醒失效：subagent/end 不再记账（round-10）',
    invariant: 'round-10：子代理结束后必须提醒主 agent 更新 todo',
    expect: '[39] 39.6 注入了一条提醒 应红',
    file: 'lib/completion.mjs',
    find: '      pending.set(key, list)',
    replace: '      void list // [M18 变异]',
  },
  {
    id: 'M19',
    title: '完成提醒诱导谎报：失败也提示改成 completed（round-10）',
    invariant: 'round-10：非正常结束不得诱导主 agent 谎报 completed',
    expect: '[39] 39.2 明确说明没有正常完成 应红',
    file: 'lib/completion.mjs',
    find: "  } else if (stopReason !== '') {",
    replace: "  } else if (false) { // [M19 变异]",
  },
  // ── round-11：D-02/D-03 恒真断言补上变异守护 ──
  //
  // D lane 实测：删掉这两处实现，旧 test.mjs 仍全绿（恒真断言）。
  // g3 lane 改写了断言（用 warn spy + getter 计数区分路径），这里补变异锁死。
  {
    id: 'M20',
    title: 'D-02 恒真断言：删掉 gate.mjs 的 key===undefined 降级分支',
    invariant: 'D-02：拿不到 session 标识时必须走降级分支（留 warn、不进确认判定）',
    expect: '[36] 走的是降级分支（留下 no-session warn） 应红',
    file: 'lib/gate.mjs',
    find: "      if (key === undefined) {\n        // C3-04：拿不到 session 标识时一律放行，但必须留下痕迹（原先静默）。",
    replace: "      if (false) {\n        // [M20 变异] 去掉降级分支",
  },
  {
    id: 'M21',
    title: 'D-03 恒真断言：删掉 todo-gate.mjs 的 enabled 守卫',
    invariant: 'D-03：enabled:false 时不得跟踪 todo 状态与在跑数',
    expect: '[37] enabled:false → 不跟踪 todo 状态 应红',
    file: 'lib/todo-gate.mjs',
    find: "    if (!enabled) return\n    try {\n      const key = sessionKeyOf(session)",
    replace: "    // [M21 变异] 去掉 enabled 守卫\n    try {\n      const key = sessionKeyOf(session)",
  },
  // ── round-12：FIX6-MSGID 守护（真实事故：整份会话历史加载失败）──
  {
    id: 'M22',
    title: '信封缺 role：注入的 user/message 会被官方校验拒绝（FIX6-MSGID）',
    invariant: 'FIX6-MSGID：注入上下文必须是完整 user 消息（id + role + source.kind）',
    expect: '[41] 有 role / role 是 user 等 9 条应红',
    file: 'lib/notice.mjs',
    find: "    role: 'user',",
    replace: '    // role 缺失 [M22 变异]',
  },
  {
    id: 'M23',
    title: '信封缺 id：导致 stored session lacks an identified message（FIX6-MSGID）',
    invariant: 'FIX6-MSGID：id 必须存在且每次不同（复用会被 pending 去重判重）',
    expect: '[41] 有 id / 两次调用 id 不同 等 15 条应红',
    file: 'lib/notice.mjs',
    find: '    id: randomUUID(),',
    replace: '    // id 缺失 [M23 变异]',
  },
  // ── ARB-P2-01 / W-3：补本轮新行为的变异守护 ──
  // 结构B W-3 指出：X15 轮起点 / 决策纪元 / notify 恒定外层 store 等新行为
  // 长期只有手写断言守护、无 mutant。这里各补一条，锁死回归。
  {
    id: 'M24',
    title: 'X15 轮起点：roundStartByEpoch 边界比较 >= 漂移为 >',
    invariant: 'X15：轮起点取「第一个 createdAt >= epochTime」的条目（恰等纪元须含入新轮）',
    // roundStartByEpoch(client.js) 是 displayBatchesOf 的轮起点判据。把 >= 改成 > 后，
    // createdAt 恰等 epochTime 的条目被排除 → test-client [23-23]「恰等纪元 → 0」
    // 与 [23-3]/[24] 边界「纳入新轮」应红（返回 entries.length 而非 0）。
    // 注：用块注释 /* */ 而非行尾 //，避免吞掉同一行后续的 ') return index'。
    expect: 'test-client [23] 恰等纪元 → 0（及 [23-3]/[24] 边界含入新轮）应红',
    file: 'client.js',
    find: 'entry.createdAt >= epochTime',
    replace: 'entry.createdAt > epochTime /* [M24 变异] */',
  },
  {
    id: 'M25',
    title: '决策纪元：answered===true 不再写轮纪元（M13 拆分回归）',
    invariant: 'M13：任何 answered === true 的真实决策都写轮纪元（串行/不派发也要清空旧轮）',
    // tools.mjs 的 recordDecisionEpoch 是「决策纪元」独立写入点（与闸解锁解耦，见 M13 职责分离；
    // W7-012：注释只引用符号名，旧行号 320 已漂移）。
    // 改成 if (false) 后，串行/不派发/single 推荐项都不写纪元 → [56] 应红；
    // 而 markConcurrencyConfirmed（并发点亮）仍写纪元，故只有 answered-only 分支红。
    expect: '[56] 串行点选 → 写了轮纪元 / 不派发 → 写了轮纪元 / single 推荐项 → 写了轮纪元 应红',
    file: 'lib/tools.mjs',
    find: 'if (confirmation.answered === true) recordDecisionEpoch(agent)',
    replace: 'if (false) recordDecisionEpoch(agent) // [M25 变异]',
  },
  {
    id: 'M26',
    title: 'notify 恒定外层 store：去重 WeakMap 挪进 handler（每次新建→去重失效）',
    invariant: 'notify 去重：同一会话同一文案只发一次 snapshot 提示（store 必须是模块级恒定外层）',
    // notice.mjs 的 lastSnapshotBySession 是模块级 WeakMap（会话对象键）。
    // 把它挪进 handler（每次调用新建）→ previous 恒为 undefined → 第 2 次也发提示
    // → test.mjs [17]「第 2 次不发重复提示」应红（这是 notify 恒定外层 store 的语义）。
    // 【变更 2026-11-29 62-结构重构 P2：W4-24 拆分】该去重块从 post-execute 监听器闭包
    //   搬到 routeNoticeDecisionOf（仍在 notice.mjs 内、仍读模块级 WeakMap）；变异锚随
    //   代码缩进/变量同源改写，**语义与判别力不变**：把 store 换成函数内新建的 WeakMap，
    //   test.mjs [17] 仍必红。
    expect: 'test.mjs [17] 第 2 次不发重复提示（去重只作用于提示）应红',
    file: 'lib/notice.mjs',
    find: [
      '    let shouldNotice = true',
      '    if (key !== undefined) {',
      '      const previous = lastSnapshotBySession.get(key)',
      '      shouldNotice = previous !== notice.text',
      '      if (shouldNotice) lastSnapshotBySession.set(key, notice.text)',
      '    }',
    ].join('\n'),
    replace: [
      '    let shouldNotice = true',
      '    if (key !== undefined) {',
      '      // [M26 变异] 把去重 store 挪进 handler：每次调用新建 WeakMap → 去重失效',
      '      const localSnapshotStore = new WeakMap()',
      '      const previous = localSnapshotStore.get(key)',
      '      shouldNotice = previous !== notice.text',
      '      if (shouldNotice) localSnapshotStore.set(key, notice.text)',
      '    }',
    ].join('\n'),
  },
  // ── W7-003：变异锚扩展到 plan-gate / tier-* / command / badge-sync / resume ──
  // 审计指出：26 个变异只覆盖 8 个 lib 模块 + client.js，新增的 plan-first、档位、
  // 恢复死亡语义没有任何「修坏必红」证据。每条锚都必须先在原文里**恰好出现 1 次**
  // （applyMutation 会校验），否则报「变异未生效」而不假装抓到。
  {
    id: 'M27',
    title: 'NEW-1 回归：计划解析不到路数时回退推荐值 8（而非保守 1）',
    invariant: 'NEW-1：授权路数只来自计划正文；解析不到一律 1，推荐值绝不进入授权',
    expect: 'test-plan-gate §6d/§6e（推荐 8 + 空计划/解析不到 → lanes=1、闸未解锁）应红',
    file: 'lib/plan-gate.mjs',
    find: 'const lanes = laneIntent.lanes === undefined ? 1 : laneIntent.lanes',
    replace: 'const lanes = laneIntent.lanes === undefined ? 8 : laneIntent.lanes // [M27 变异]',
  },
  {
    id: 'M28',
    title: 'W2-F-01 回归：不校验 approved === true（用户取消也写批准）',
    invariant: 'W2-F-01：批准只认 result.approved === true 且无 isError',
    expect: 'test-plan-gate §6a/§6b/§6h（approved:false / isError / 取消作废旧批准）应红',
    file: 'lib/plan-gate.mjs',
    find: '        if (!isApprovedPlanResult(result)) {',
    replace: '        if (false) { // [M28 变异] 不校验批准结果',
  },
  {
    id: 'M29',
    title: 'NEW-1 残留回归：串行计划不再收紧既有并发确认',
    invariant: 'NEW-1：先确认 8 路、计划「改为串行执行」→ 本轮授权必须收紧到 1 路（只降不升）',
    expect: 'test-tier-ledger / test-plan-gate 的「串行计划下调并发确认」端到端用例应红',
    file: 'lib/plan-gate.mjs',
    find: [
      "        if (laneIntent.source === 'serial') {",
      '          downscaleConcurrencyConfirmation(exec.agent, 1)',
    ].join('\n'),
    replace: [
      '        if (false) { // [M29 变异] 串行计划不再收紧既有并发确认',
      '          downscaleConcurrencyConfirmation(exec.agent, 1)',
    ].join('\n'),
  },
  {
    id: 'M30',
    title: 'tier-policy 单条白名单兜底失效（无匹配时不再用唯一路由）',
    invariant: 'resolveTierRoute ③：启发式无匹配但白名单恰好 1 条 → 用该条（诚实兜底）',
    expect: 'test-tier-policy 单条白名单兜底用例应红',
    file: 'lib/tier-policy.mjs',
    find: [
      '  // ③ 无匹配但白名单只有 1 条 → 用该条',
      '  if (routes.length === 1) {',
      '    return { ok: true, route: routeOf(routes[0], routes[0].effort) }',
    ].join('\n'),
    replace: [
      '  // ③ 无匹配但白名单只有 1 条 → 用该条',
      '  if (false) { // [M30 变异]',
      '    return { ok: true, route: routeOf(routes[0], routes[0].effort) }',
    ].join('\n'),
  },
  {
    id: 'M31',
    title: 'tier-config TTL 失效：过期绑定仍被读回',
    invariant: 'tier-config：读路径按 TTL 回收过期绑定（2 小时）',
    expect: 'test-tier-config §3 TTL 过期后读不到绑定 应红',
    file: 'lib/tier-config.mjs',
    find: [
      '  const entry = config[tier]',
      '  if (entry === undefined) return undefined',
      '  if (now - entry.at > DEFAULT_TIER_CONFIG_TTL_MS) {',
    ].join('\n'),
    replace: [
      '  const entry = config[tier]',
      '  if (entry === undefined) return undefined',
      '  if (false) { // [M31 变异] TTL 失效',
    ].join('\n'),
  },
  {
    id: 'M32',
    title: 'W4-04 回归：/tier 忽略官方 enabled:false（把禁用白名单当可绑定清单）',
    invariant: 'W4-04：01 侧 enabled:false ⇒ 白名单整体无效，/tier 不得列出禁用路由',
    expect: 'test-tier-command enabled:false 用例应红',
    file: 'lib/command.mjs',
    find: '        if (found?.value?.enabled === false) return []',
    replace: '        if (false) return [] // [M32 变异]',
  },
  {
    id: 'M33',
    title: 'badge-sync 字段级 null 不再删除（「继承/清除」删不掉绑定）',
    invariant: 'patchBadgeEntry：patch 值 null = 删除该字段（其余字段与他会话原样保留）',
    expect: 'test-badge-sync §7 字段四件套（null 删除 / 三档清除）应红',
    file: 'lib/badge-sync.mjs',
    find: '      if (value === null) delete entry[key]',
    replace: '      if (value === null) entry[key] = value // [M33 变异]',
  },
  {
    id: 'M34',
    title: 'NEW-3 回归：只读单元识别失效（审计只读被误判为写冲突）',
    invariant: 'NEW-3：isReadOnlyUnitOf 识别只读/审计单元，只读单元不计写冲突',
    expect: 'test-concurrency-count J6d（只读审计单元不算写冲突）应红',
    file: 'lib/concurrency.mjs',
    find: "function isReadOnlyUnitOf(text) {\n  const value = String(text ?? '')",
    replace: "function isReadOnlyUnitOf(text) {\n  return false // [M34 变异] 只读识别失效\n  const value = String(text ?? '')",
  },
  {
    id: 'M35',
    title: '恢复死亡语义回归：max-tokens / refusal 不再算「未完成」',
    invariant: '启动恢复：ended + stopReason ∈ {aborted,error,max-tokens,refusal} 必须报为未完成',
    expect: 'test-resume 死亡语义用例（max-tokens / refusal 未完成行）应红',
    file: 'lib/gate.mjs',
    find: "          || stopReason === 'max-tokens' || stopReason === 'refusal'))",
    replace: '          || false)) // [M35 变异] max-tokens/refusal 不再算未完成',
  },
  {
    id: 'M36',
    title: 'tier-state TTL 清扫失效：过期确认档位永不过期',
    invariant: 'tier-state：确认档位按 TTL 过期回收，过期后不得再影响注入',
    expect: 'test-tier-inject / test-tier-ledger 的确认档位 TTL 过期用例应红',
    file: 'lib/tier-state.mjs',
    find: '    if (now - record.at > DEFAULT_TIER_TTL_MS) confirmedTiers.delete(sessionKey)',
    replace: '    if (false) confirmedTiers.delete(sessionKey) // [M36 变异] TTL 清扫失效',
  },

]

// ═══════════════════════════════════════════════════════════════
// 工具函数
// ═══════════════════════════════════════════════════════════════

const sha256 = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex')

/** 显示宽度：CJK / 全角按 2 列算，用于对齐表格。 */
function displayWidth(text) {
  let width = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)
    const wide = code >= 0x1100 && (
      code <= 0x115f
      || (code >= 0x2e80 && code <= 0xa4cf)
      || (code >= 0xac00 && code <= 0xd7a3)
      || (code >= 0xf900 && code <= 0xfaff)
      || (code >= 0xfe30 && code <= 0xfe6f)
      || (code >= 0xff00 && code <= 0xff60)
      || (code >= 0xffe0 && code <= 0xffe6)
    )
    width += wide ? 2 : 1
  }
  return width
}

function padEnd(text, width) {
  const padding = width - displayWidth(text)
  return padding > 0 ? text + ' '.repeat(padding) : text
}

/** 递归复制文件/目录（只读源，不碰源）。 */
function copyEntry(source, target) {
  const stat = fs.statSync(source)
  if (stat.isDirectory()) {
    fs.mkdirSync(target, { recursive: true })
    for (const entry of fs.readdirSync(source)) {
      copyEntry(path.join(source, entry), path.join(target, entry))
    }
    return
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.copyFileSync(source, target)
}

/** 插件目录源码指纹：证明脚本没有污染原目录。 */
function fingerprintPluginDir() {
  const map = new Map()
  for (const relativePath of WATCHED) {
    const absolutePath = path.join(PLUGIN_DIR, relativePath)
    if (!fs.existsSync(absolutePath)) {
      map.set(relativePath, 'MISSING')
      continue
    }
    map.set(relativePath, sha256(fs.readFileSync(absolutePath, 'utf8')))
  }
  return map
}

/** 临时目录里 lib/ 的源码指纹（用于「还原是否真的还原」）。 */
function fingerprintLib(dir) {
  const map = new Map()
  const libDir = path.join(dir, 'lib')
  for (const entry of fs.readdirSync(libDir).sort()) {
    map.set(entry, sha256(fs.readFileSync(path.join(libDir, entry), 'utf8')))
  }
  return map
}

/**
 * route-badge 插件目录：集成测试会读它的 index.js / client.js。
 *
 * 这里主动解析并作为 BADGE_DIR 传给子进程：解析不到时基线会直接失败，
 * 我们必须把「环境坏了」和「变异被抓到」区分开。
 */
function resolveBadgeDir() {
  const candidates = [
    process.env.BADGE_DIR,
    path.resolve(PLUGIN_DIR, '..', '01-route-badge'),
    'D:/software/dsh/bundles/dsh-subagent-route-badge',
  ]
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  return undefined
}

/**
 * 跑一个测试套件，返回结构化结果。
 *
 * 「抓到」的判定（三者任一）：
 *   - 退出码非 0
 *   - 解析到 ✗ 失败行
 *   - 结果行「失败」计数 > 0
 * 若退出码非 0 但一条 ✗ 都没有，视为崩溃（也算抓到，但单独标注）。
 */
function runSuite(dir, suite, badgeDir) {
  // ── W7-003 变异隔离（本脚本的核心修复）──
  // 审计实测：旧实现把外部 DSH_TP_HOME 原样传给 156 次子进程，固定会话键 + gate 磁盘纪元
  // 让「还原复跑」永远红（26/26 抓取率是假阳性，退出码 2）。现在每个子进程：
  //   · 创建**自己的** mkdtemp HOME，跑完立即删除；
  //   · 不继承调用者的 DSH_TP_HOME（显式覆盖）；
  //   · 也不继承 DSH_SUBROUTE_HOME / DSH_PROJCACHE_DIR（避免读到真实 ~/.dsh 或他人 fixture）。
  // 这样「变异初跑」与「还原复跑」互不污染，还原复跑才可能真的全绿。
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tp-mutation-home-'))
  const env = { ...process.env, DSH_TP_HOME: home }
  if (badgeDir !== undefined) env.BADGE_DIR = badgeDir
  delete env.NODE_OPTIONS
  delete env.DSH_SUBROUTE_HOME
  delete env.DSH_PROJCACHE_DIR

  const started = Date.now()
  let result
  try {
    result = spawnSync(process.execPath, [suite], {
      cwd: dir,
      encoding: 'utf8',
      timeout: SUITE_TIMEOUT_MS,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } finally {
    try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* 清理失败不影响结论 */ }
  }
  const durationMs = Date.now() - started

  const stdout = typeof result.stdout === 'string' ? result.stdout : ''
  const stderr = typeof result.stderr === 'string' ? result.stderr : ''
  // spawnSync 无法启动子进程时（EPERM/ENOENT/EACCES…），result.status=null 且 result.error
  // 携带真实原因。这属于**环境故障**，绝不是「测试抓到了变异」——必须单独归类，
  // 否则 spawn 一失败 exitCode 就记成 1 → caught=true → 抓取率被虚高（t6 P2-2 / B#7）。
  const spawnErrorCode = (result.error !== undefined && result.error !== null)
    ? String(result.error.code ?? result.error.message ?? 'SPAWN_ERROR')
    : null
  const exitCode = typeof result.status === 'number' ? result.status : 1
  const timedOut = spawnErrorCode === 'ETIMEDOUT'
  // 环境性失败：spawn 本身无法启动（非超时）。此时该套件结果不可信，不计 caught。
  const environmental = spawnErrorCode !== null && !timedOut

  // 失败断言名：两个套件的 check() 都用「  ✗ <名字>」这一行。
  const failedNames = []
  const lines = (stdout + '\n' + stderr).split(/\r?\n/)
  for (const line of lines) {
    const match = line.match(/^\s*✗\s+(.+?)\s*$/)
    if (match) failedNames.push(match[1])
  }

  const summary = (stdout + '\n' + stderr).match(/===\s*结果:\s*(\d+)\s*通过,\s*(\d+)\s*失败\s*===/)
  const passed = summary ? Number.parseInt(summary[1], 10) : null
  const failed = summary ? Number.parseInt(summary[2], 10) : null

  // caught/crashed 只在「套件真的跑起来了」时才有意义：环境性失败一律不算抓到。
  const crashed = !environmental && exitCode !== 0 && failedNames.length === 0
  const caught = !environmental && (exitCode !== 0 || failedNames.length > 0 || (failed !== null && failed > 0))

  const nonEmpty = lines.filter((line) => line.trim() !== '')
  // crashReason 优先读 result.error?.code（t6 P2-2：EPERM 明明可读，别再报「未知原因」）。
  const crashReason = environmental
    ? ('环境拒绝启动子进程：' + spawnErrorCode)
    : crashed
      ? (timedOut
        ? '超时未结束'
        : (stderr.split(/\r?\n/).filter((line) => line.trim() !== '').slice(-1)[0]
          || stdout.split(/\r?\n/).filter((line) => line.trim() !== '').slice(-1)[0]
          || (nonEmpty.length > 0 ? nonEmpty[nonEmpty.length - 1] : '未知原因')))
      : ''

  return {
    suite, ok: !caught && !environmental, caught, crashed, environmental,
    spawnErrorCode, crashReason,
    exitCode, passed, failed, failedNames, durationMs,
  }
}

/** 把套件结果压成一行可读摘要。 */
function summarizeSuite(result) {
  if (result.environmental) {
    return '环境性失败（' + result.spawnErrorCode + '）：spawn 被拒，不计抓到（须换允许子进程的环境）'
  }
  if (!result.caught) {
    return '通过（' + (result.passed === null ? '?' : result.passed) + ' 通过 / '
      + (result.failed === null ? 0 : result.failed) + ' 失败）'
  }
  if (result.crashed) return '崩溃（退出码 ' + result.exitCode + '）：' + result.crashReason
  const failedCount = result.failed === null ? result.failedNames.length : result.failed
  return '失败（' + failedCount + ' 失败）'
}

/** 去重后最多展示 N 条断言名。 */
function failedNameList(result, limit) {
  const max = typeof limit === 'number' ? limit : 4
  const names = [...new Set(result.failedNames)]
  if (names.length === 0) return ''
  const shown = names.slice(0, max)
  const suffix = names.length > max ? ' …等 ' + names.length + ' 条' : ''
  return shown.join('；') + suffix
}

/** 施加变异；返回 { applied, reason, original }。 */
function applyMutation(dir, mutation) {
  const absolutePath = path.join(dir, mutation.file)
  const original = fs.readFileSync(absolutePath, 'utf8')
  const occurrences = original.split(mutation.find).length - 1
  if (occurrences !== 1) {
    return {
      applied: false,
      reason: '锚点未命中：find 串在 ' + mutation.file + ' 中出现 ' + occurrences + ' 次（要求恰好 1 次）',
      original,
    }
  }
  const mutated = original.replace(mutation.find, mutation.replace)
  if (mutated === original) {
    return { applied: false, reason: '替换前后内容相同（变异未生效）', original }
  }
  fs.writeFileSync(absolutePath, mutated, 'utf8')
  const written = fs.readFileSync(absolutePath, 'utf8')
  if (written !== mutated) {
    return { applied: false, reason: '写入后回读内容不一致（文件系统异常）', original }
  }
  return { applied: true, reason: '', original }
}

/** 用原始内容写回，并校验回读。 */
function restoreMutation(dir, mutation, original) {
  const absolutePath = path.join(dir, mutation.file)
  fs.writeFileSync(absolutePath, original, 'utf8')
  return fs.readFileSync(absolutePath, 'utf8') === original
}

// ═══════════════════════════════════════════════════════════════
// 主流程
// ═══════════════════════════════════════════════════════════════

function main() {
  const keepTemp = process.argv.includes('--keep')
  // ── 辅助模式（W7-003 调试/定点复验；不影响默认全量行为）──
  //   --check-anchors   只校验每个变异的 find 串是否恰好命中 1 次（秒级，不跑套件）
  //   --only=M27,M28    只跑指定 id 的变异（定点确认「修坏必红」用）
  const checkAnchorsOnly = process.argv.includes('--check-anchors')
  const onlyArg = process.argv.find((arg) => arg.startsWith('--only='))
  const ONLY = onlyArg === undefined
    ? undefined
    : new Set(onlyArg.slice('--only='.length).split(',').map((id) => id.trim()).filter((id) => id !== ''))
  const SELECTED_MUTATIONS = ONLY === undefined ? MUTATIONS : MUTATIONS.filter((mutation) => ONLY.has(mutation.id))

  console.log('变异测试：证明阶段 2/3 的测试网能抓 bug')
  console.log('插件目录：' + PLUGIN_DIR)
  console.log('本次变异数：' + SELECTED_MUTATIONS.length + ' / 全量 ' + MUTATIONS.length + (ONLY === undefined ? '' : '（--only 过滤）'))
  console.log('')

  // ── 0. 前置检查 + 插件目录基线指纹 ──
  for (const relativePath of [...COPY_FILES, ...COPY_DIRS]) {
    const absolutePath = path.join(PLUGIN_DIR, relativePath)
    if (!fs.existsSync(absolutePath)) {
      console.error('✗ 缺少必要条目：' + absolutePath)
      return 2
    }
  }
  const beforeFingerprint = fingerprintPluginDir()

  const badgeDir = resolveBadgeDir()
  if (badgeDir === undefined) {
    console.error('✗ 找不到 route-badge 插件目录（test-integration.mjs 需要它）。')
    console.error('  请设置 BADGE_DIR 环境变量后重试。')
    return 2
  }
  console.log('route-badge 目录：' + badgeDir)

  // ── 0b. 隔离自检（W7-003 证据）：子进程必须看到自己的临时 HOME，不是调用者的 ──
  {
    const parentHome = process.env.DSH_TP_HOME
    const probeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tp-mutation-probe-'))
    const probeEnv = { ...process.env, DSH_TP_HOME: probeHome }
    delete probeEnv.DSH_SUBROUTE_HOME
    delete probeEnv.DSH_PROJCACHE_DIR
    const probe = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.env.DSH_TP_HOME))'], {
      encoding: 'utf8', env: probeEnv, timeout: 30000,
    })
    try { fs.rmSync(probeHome, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
    const isolated = probe.status === 0 && probe.stdout === probeHome && probeHome !== parentHome
    console.log('隔离自检：每子进程独立 DSH_TP_HOME = ' + (isolated ? '✓' : '✗')
      + '（parent=' + (parentHome ?? '(未设置)') + '，child=' + (probe.stdout ?? '(空)') + '）')
    if (isolated !== true) {
      console.error('✗ 隔离自检失败：子进程没有拿到独立临时 HOME —— 变异证据不可信，中止。')
      return 2
    }
  }

  // ── 1. 复制到系统临时目录 ──
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-team-preflight-mutation-'))
  for (const file of COPY_FILES) copyEntry(path.join(PLUGIN_DIR, file), path.join(tempDir, file))
  for (const dir of COPY_DIRS) copyEntry(path.join(PLUGIN_DIR, dir), path.join(tempDir, dir))
  console.log('临时工作目录：' + tempDir)
  console.log('')

  const cleanup = () => {
    if (keepTemp) {
      console.log('（--keep：保留临时目录 ' + tempDir + '）')
      return
    }
    try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* 清理失败不影响结论 */ }
  }

  const pristineLib = fingerprintLib(tempDir)

  // ── 锚点校验模式（--check-anchors）：不跑任何套件，秒级验证所有 find 串 ──
  // 变异脚本最危险的失败模式是「替换没命中 → 测试自然全绿 → 误判为测试有洞」；
  // 这里把「锚点恰好 1 次 + 替换后内容确实变化」做成可复跑的快速检查。
  if (checkAnchorsOnly) {
    console.log('── 锚点校验模式（--check-anchors）：只校验 find 串是否恰好命中 1 次 ──')
    let bad = 0
    for (const mutation of SELECTED_MUTATIONS) {
      const absolutePath = path.join(tempDir, mutation.file)
      const original = fs.readFileSync(absolutePath, 'utf8')
      const occurrences = original.split(mutation.find).length - 1
      const applied = occurrences === 1 && original.replace(mutation.find, mutation.replace) !== original
      if (!applied) bad += 1
      console.log((applied ? '✓' : '✗') + ' ' + mutation.id + ' ' + mutation.file
        + ' 命中 ' + occurrences + ' 次' + (applied ? '' : ' → 必须恰好 1 次且替换后内容变化'))
    }
    cleanup()
    console.log('锚点校验：' + (SELECTED_MUTATIONS.length - bad) + '/' + SELECTED_MUTATIONS.length + ' 通过')
    return bad === 0 ? 0 : 1
  }

  // ── 2. 基线：未变异副本必须全绿，否则一切「红」都不可信 ──
  //
  // 基线允许**重试一次**：本插件目录经常有多个执行者并行改测试，脚本启动的
  // 那一瞬间可能正好读到别人写了一半的文件（典型：README 断言读到旧 README）。
  // 那种瞬时红不该被误判成「实现坏了」。两次都红才中止。
  console.log('基线（未变异副本）：')
  const baseline = new Map()
  const BASELINE_ATTEMPTS = 2
  for (let attempt = 1; attempt <= BASELINE_ATTEMPTS; attempt += 1) {
    if (attempt > 1) {
      console.log('  （基线不绿，可能有人在并行改测试 —— 2 秒后重试一次）')
      // 同步等待：脚本本身是同步流程，用 Atomics.wait 比自旋省 CPU。
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000)
    }
    baseline.clear()
    for (const suite of SUITES) {
      const result = runSuite(tempDir, suite, badgeDir)
      baseline.set(suite, result)
      console.log('  ' + (result.ok ? '✓' : '✗') + ' ' + padEnd(suite, 22) + summarizeSuite(result))
      const names = failedNameList(result, 3)
      if (names !== '') console.log('      断言：' + names)
    }
    if ([...baseline.values()].every((result) => result.ok)) break
  }
  const baselineBroken = [...baseline.values()].filter((result) => !result.ok)
  if (baselineBroken.length > 0) {
    console.error('')
    console.error('✗ 基线不绿 —— 本次任何「抓到」都不可信，中止。')
    for (const result of baselineBroken) {
      if (result.environmental) console.error('  ' + result.suite + '：' + result.crashReason + '（环境性，非实现崩溃）')
      else if (result.crashed) console.error('  ' + result.suite + '：' + result.crashReason)
      else console.error('  ' + result.suite + '：' + failedNameList(result, 8))
    }

    // 区分「有人在并行改测试」与「实现被改坏」——两者处置完全不同。
    // 判据：集成测试（测实现契约）是否也红。
    //   - 只有 test.mjs 红、集成绿 → 大概率是有人在并行加/改单元断言（中间状态），
    //     此时单元断言本身可能就是错的，等对方收尾后重跑。
    //   - 集成也红 → lib/ 实现可能被改坏，或插件目录正被写入，先查实现。
    const unit = baseline.get('test/test.mjs')
    const integration = baseline.get('test/test-integration.mjs')
    console.error('')
    if (unit !== undefined && integration !== undefined) {
      if (!unit.ok && integration.ok) {
        console.error('诊断：只有 test.mjs 红、test-integration.mjs 绿。')
        console.error('  → 最可能是**有人在并行修改单元测试**（中间状态），不是实现坏了。')
        console.error('  → 不要为了跑绿去改断言或实现；等对方报告 0 失败后重跑本脚本。')
        if (unit.passed !== null) {
          console.error('  → 当前 test.mjs 通过数 ' + unit.passed
            + '（相对上次基线有波动 = 正在增删断言的典型信号；具体数字随版本演进，勿以旧区间为准）。')
        }
      } else if (!integration.ok) {
        console.error('诊断：test-integration.mjs 也红。')
        console.error('  → lib/ 实现可能被改坏（或插件目录正被写入），先查实现再谈变异。')
        console.error('  → 集成测试断言的是实现契约，它红时单元红没有诊断价值。')
      }
    }
    console.error('')
    console.error('本脚本不修改任何断言或实现 —— 基线不绿时它只报告、不「修」。')
    cleanup()
    return 2
  }
  console.log('  → 基线全绿，可以开始变异。')
  console.log('')

  // ── 3. 逐个变异 ──
  const rows = []
  let restoredBroken = false
  let environmentalBroken = false

  for (const mutation of SELECTED_MUTATIONS) {
    const applied = applyMutation(tempDir, mutation)

    if (!applied.applied) {
      // 变异未生效 ≠ 未抓到。绝不把这种情况算进抓取率。
      console.log(mutation.id + ' ' + mutation.title)
      console.log('   ⚠ 变异未生效：' + applied.reason)
      console.log('')
      rows.push({
        mutation, applied: false, caught: false, suites: [], names: '', reason: applied.reason,
      })
      continue
    }

    const results = SUITES.map((suite) => runSuite(tempDir, suite, badgeDir))
    const caughtResults = results.filter((result) => result.caught)
    const environmentalResults = results.filter((result) => result.environmental)

    // 还原 + 校验
    const restored = restoreMutation(tempDir, mutation, applied.original)
    const libNow = fingerprintLib(tempDir)
    const libIntact = libNow.size === pristineLib.size
      && [...pristineLib.entries()].every(([file, hash]) => libNow.get(file) === hash)
    const recheck = SUITES.map((suite) => runSuite(tempDir, suite, badgeDir))
    const recheckGreen = recheck.every((result) => result.ok)
    if (!restored || !libIntact || !recheckGreen) restoredBroken = true

    console.log(mutation.id + ' ' + mutation.title)
    console.log('   变异文件：' + mutation.file + '  → 替换已生效（内容已改变）')
    for (const result of results) {
      console.log('   ' + padEnd(result.suite, 22) + (result.caught ? '✗ 被抓' : (result.environmental ? '⚠ 环境失败' : '✓ 仍绿'))
        + '  ' + summarizeSuite(result))
      const names = failedNameList(result)
      if (names !== '') console.log('      断言：' + names)
    }
    console.log('   还原：' + (restored && libIntact ? '已写回原始内容，lib/ 指纹与初始一致' : '✗ 还原失败')
      + '；还原后复跑：' + (recheckGreen ? '全绿' : '✗ 未全绿'))
    const environmentFailed = caughtResults.length === 0 && environmentalResults.length > 0
    if (environmentFailed) {
      console.log('   ⚠ 环境性失败（' + [...new Set(environmentalResults.map((r) => r.spawnErrorCode))].join('/')
        + '）—— 本次变异结果不可信，不计抓到也不计漏抓，须换允许子进程的环境重跑。')
      environmentalBroken = true
    } else if (caughtResults.length === 0) {
      console.log('   ⚠ 未被任何套件抓到 —— 测试网在此处有洞。预期：' + mutation.expect)
    }
    console.log('')

    rows.push({
      mutation,
      applied: true,
      caught: caughtResults.length > 0,
      environmental: environmentFailed,
      suites: caughtResults.map((result) => result.suite),
      names: caughtResults.map((result) => failedNameList(result)).filter((text) => text !== '').join(' / '),
      reason: '',
    })
  }

  // ── 4. 结果表格 ──
  const total = SELECTED_MUTATIONS.length
  const caughtCount = rows.filter((row) => row.applied && row.caught).length
  const notApplied = rows.filter((row) => !row.applied).length
  const environmentalCount = rows.filter((row) => row.applied && row.environmental).length
  const missed = rows.filter((row) => row.applied && !row.caught && !row.environmental).length

  console.log('抓取率明细')
  console.log('─'.repeat(100))
  console.log(
    padEnd('变异', 6) + padEnd('名称', 30) + padEnd('是否生效', 10)
    + padEnd('抓到的套件', 34) + '抓到的断言',
  )
  console.log('─'.repeat(100))
  for (const row of rows) {
    const appliedText = row.applied ? '生效' : '未生效'
    const suitesText = row.caught ? row.suites.join(', ') : (row.environmental ? '（环境失败）' : (row.applied ? '（未抓到）' : '—'))
    const namesText = row.applied
      ? (row.caught ? row.names : (row.environmental ? '（环境失败，不计）' : '（未抓到）'))
      : row.reason
    console.log(
      padEnd(row.mutation.id, 6) + padEnd(row.mutation.title, 30) + padEnd(appliedText, 10)
      + padEnd(suitesText, 34) + namesText,
    )
  }
  console.log('─'.repeat(100))
  console.log('')

  // ── 5. 插件目录未被污染 ──
  const afterFingerprint = fingerprintPluginDir()
  const polluted = WATCHED.filter((file) => beforeFingerprint.get(file) !== afterFingerprint.get(file))
  console.log('插件目录污染检查（运行前后 sha256 比对）：')
  for (const file of WATCHED) {
    const same = beforeFingerprint.get(file) === afterFingerprint.get(file)
    console.log('  ' + (same ? '✓' : '✗') + ' ' + padEnd(file, 24) + ' '
      + String(afterFingerprint.get(file)).slice(0, 16) + '…')
  }
  if (polluted.length > 0) {
    console.error('')
    console.error('✗ 插件目录被污染（以下文件在运行中变化）：' + polluted.join(', '))
  }
  console.log('')

  // ── 6. 结论 ──
  console.log('抓取率：' + caughtCount + '/' + total)
  if (notApplied > 0) console.log('  其中 ' + notApplied + ' 个变异**未生效**（锚点没命中，不算抓到）')
  if (environmentalCount > 0) console.log('  其中 ' + environmentalCount + ' 个变异**环境性失败**（spawn 被拒，结果不可信，换环境重跑）')
  if (missed > 0) console.log('  其中 ' + missed + ' 个变异**未抓到**（测试网有洞）')

  cleanup()

  if (polluted.length > 0) {
    console.log('退出码 2：插件目录被污染')
    return 2
  }
  if (restoredBroken) {
    console.log('退出码 2：还原后测试未恢复全绿（或 lib/ 指纹未复原）')
    return 2
  }
  if (environmentalBroken) {
    console.log('退出码 2：存在环境性失败（spawn 被拒），本次变异结果不可信，换允许子进程的环境重跑')
    return 2
  }
  if (caughtCount !== total) {
    console.log('退出码 1：未达 ' + total + '/' + total)
    return 1
  }
  console.log('退出码 0：全部变异被抓，测试网有效。')
  return 0
}

process.exitCode = main()
