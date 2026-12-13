#!/usr/bin/env node
/**
 * test-counts.mjs —— 包内 33 套件（02 的 19 + 徽标 2 + 共享断言器 1 + gap 6 + 并发判断开关 3 + 纪律注入 1 + 闸降级 1）实跑计数生成器（W7-007 文档口径唯一来源）。
 *
 * 【变更 2026-11-29 63-合并 M3】徽标两套件（test-badge-client.mjs / test-badge-integration.mjs）
 * 从 01-route-badge 迁入包内并入矩阵（18 → 20）；01 源目录两套件仍在「可用则跑」的
 * 参照行里（兄弟目录存在时才跑，发布单包后自动跳过）→ 本树输出 23 行。
 *
 * 【变更 2026-12-08 A 类 W5 D7/D8】登记共享断言器 test-harness 与 6 个 gap 套件：
 * SUITES 21 → 28，与 package.json test:all 集合一致（20 → 28）；01 兄弟目录存在时
 * 本树输出 23 → 30 行。test-harness 无汇总行（0 断言，rc0 即通过），按零断言套件
 * 特判记 0/0/0，不判异常（否则 pass=null 会被自身判成失败）。
 *
 * 【变更 2026-12-11 W5 并发判断开关批次】登记 3 个并发判断开关套件（test-flow-command /
 * test-flow-gates / test-flow-tool）：SUITES 28 → 31，与 package.json test:all 集合同步
 * （28 → 31）；01 兄弟目录存在时本树输出 30 → 33 行。
 *
 * 【变更 2026-12-13 W3 1.3.1 收尾】登记 1.3.1 两套件（test-conduct-prompt 纪律全局注入 /
 * test-gate-notice 闸降级可见化与串行检测）：SUITES 31 → 33，与 package.json test:all
 * 集合同步（31 → 33）；01 兄弟目录存在时本树输出 33 → 35 行。
 *
 * 为什么需要：README / README-GITHUB / docs 里的测试数字长期手写，导致 1650/1240/44/66
 * 等旧值与实际输出系统性脱节（W7-007）。本脚本对每个套件单独 spawn：
 *   · 每个套件一个独立 mktemp 目录作为 DSH_TP_HOME（不写真实 ~/.dsh、套件间互不污染）；
 *   · 解析各套件自己的结果行（三种格式），输出 markdown 表：
 *       | 套件 | 通过 | 失败 | 退出码 |
 *   · 文档表格应直接粘贴本脚本输出，不再手写数字。
 *
 * 用法：
 *   node scripts/test-counts.mjs            # markdown 表（stdout）
 *   node scripts/test-counts.mjs --json     # 机器可读 JSON（CI/对账用）
 * 退出码：0 = 全部套件退出码 0 且 0 失败；1 = 有失败/非零退出码。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PLUGIN_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const BADGE_DIR = path.resolve(PLUGIN_DIR, '..', '01-route-badge')

/** 套件清单（与 package.json test:* 一致；顺序即表格顺序）。 */
const SUITES = [
  'test/test.mjs', 'test/test-client.mjs', 'test/test-badge-client.mjs', 'test/test-badge-integration.mjs',
  'test/test-integration.mjs', 'test/test-functional.mjs',
  'test/test-contract.mjs', 'test/test-late-service.mjs', 'test/test-notice-cap.mjs', 'test/test-agent-error.mjs', 'test/test-badge-sync.mjs',
  'test/test-concurrency-count.mjs', 'test/test-plan-gate.mjs', 'test/test-resume.mjs',
  'test/test-tier-card.mjs', 'test/test-tier-command.mjs', 'test/test-tier-config.mjs',
  'test/test-tier-inject.mjs', 'test/test-tier-ledger.mjs', 'test/test-tier-policy.mjs', 'test/test-command-dispatch.mjs',
  'test/test-flow-command.mjs', 'test/test-flow-gates.mjs', 'test/test-flow-tool.mjs',
  'test/test-harness.mjs',
  'test/test-gap-gates.mjs', 'test/test-gap-tier.mjs', 'test/test-gap-workflow.mjs',
  'test/test-gap-runtime.mjs', 'test/test-gap-notice.mjs', 'test/test-gap-client.mjs',
  'test/test-conduct-prompt.mjs', 'test/test-gate-notice.mjs',
]

/**
 * 零断言套件白名单（当前仅共享断言器 test-harness）：
 *   仅当「rc0 且输出无汇总行痕迹」时记 0/0/0，不判异常；
 *   rc≠0，或出现汇总行痕迹却解析失败（pass=null），仍按异常判定——不得掩盖真失败。
 */
const ZERO_ASSERT_SUITES = new Set(['test/test-harness.mjs'])

/** 汇总行痕迹：出现「通过/失败/=== 结果」即说明该套件应当有可解析的汇总行。 */
function hasSummaryHint(output) {
  return /通过|失败|===\s*结果/.test(output)
}

/** 解析套件结果行（兼容项目里的三种汇总格式）。 */
function parseCounts(output) {
  const patterns = [
    /===\s*[^=]*?(\d+)\s*通过,\s*(\d+)\s*失败\s*===/,   // === 结果 / 跨插件契约 / 并发计数回归: N 通过, M 失败 ===
    /通过：\s*(\d+)\s*条断言，\s*(\d+)\s*失败/,          // ✅ xxx 测试通过：N 条断言，M 失败
    /通过\s*(\d+)\s*项，失败\s*(\d+)\s*项/,               // 01-route-badge 的「通过 N 项，失败 0 项」
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(output)
    if (match !== null) return { pass: Number(match[1]), fail: Number(match[2]) }
  }
  return { pass: null, fail: null }
}

function runSuite(dir, suite) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-tp-counts-home-'))
  const env = { ...process.env, DSH_TP_HOME: home }
  if (fs.existsSync(BADGE_DIR)) env.BADGE_DIR = BADGE_DIR
  delete env.NODE_OPTIONS
  delete env.DSH_SUBROUTE_HOME
  delete env.DSH_PROJCACHE_DIR
  const started = Date.now()
  let result
  try {
    result = spawnSync(process.execPath, [suite], {
      cwd: dir, encoding: 'utf8', timeout: 300000, env, stdio: ['ignore', 'pipe', 'pipe'],
    })
  } finally {
    try { fs.rmSync(home, { recursive: true, force: true }) } catch { /* 清理失败无害 */ }
  }
  const output = String(result.stdout ?? '') + '\n' + String(result.stderr ?? '')
  const counts = parseCounts(output)
  const exitCode = typeof result.status === 'number' ? result.status : 1
  const zeroAssert = ZERO_ASSERT_SUITES.has(suite) && exitCode === 0 && counts.pass === null && !hasSummaryHint(output)
  return {
    suite,
    exitCode,
    pass: zeroAssert ? 0 : counts.pass,
    fail: zeroAssert ? 0 : counts.fail,
    durationMs: Date.now() - started,
  }
}

const rows = []
for (const suite of SUITES) rows.push(runSuite(PLUGIN_DIR, suite))
// 01 两套件（W7-007 的 01 侧数字；L4 已补 01 的 npm scripts）
for (const suite of ['test-client.mjs', 'test-integration.mjs']) {
  if (fs.existsSync(path.join(BADGE_DIR, suite))) rows.push({ dir: '01', ...runSuite(BADGE_DIR, suite) })
}

const bad = rows.filter((row) => row.exitCode !== 0 || (row.fail !== null && row.fail !== 0) || row.pass === null)
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, rows }, null, 2))
} else {
  console.log('| 套件 | 通过 | 失败 | 退出码 |')
  console.log('|---|---:|---:|---:|')
  for (const row of rows) {
    const name = row.dir === '01' ? '01/' + row.suite : row.suite
    console.log('| `' + name + '` | ' + (row.pass ?? '?') + ' | ' + (row.fail ?? '?') + ' | ' + row.exitCode + ' |')
  }
  console.log('')
  console.log('汇总：' + rows.length + ' 套件，' + (rows.length - bad.length) + ' 全绿；' + (bad.length === 0 ? '全部退出码 0' : bad.length + ' 个异常'))
}
process.exitCode = bad.length === 0 ? 0 : 1
