/**
 * test-tier-policy.mjs —— 档位策略核心模块（lib/tier-policy.mjs）的单元测试。
 *
 * 纪律：
 *  - 零依赖：只用 node:assert/strict，不启动 DSH、不读盘、不写盘；
 *  - 覆盖全部分支：TIER_IDS / TIER_LABELS / TIER_DESCRIPTIONS / normalizeTier /
 *    tierLabelOf / defaultTierPolicy / resolveTierRoute（显式命中 / 不在白名单 /
 *    关键词启发式 / 取第一条 / 单条兜底 / 无匹配 / bad-tier / no-whitelist）。
 *
 * 运行：cd 02-team-preflight && node test/test-tier-policy.mjs
 */

import assert from 'node:assert/strict'
import {
  TIER_IDS,
  TIER_LABELS,
  TIER_DESCRIPTIONS,
  normalizeTier,
  tierLabelOf,
  defaultTierPolicy,
  resolveTierRoute,
} from '../lib/tier-policy.mjs'
import { tierLabel } from '../lib/messages.mjs'

let passed = 0
const failures = []

/** 执行一条断言；失败记录下来继续跑（跑完再汇总，一次看全貌）。 */
function check(label, fn) {
  try {
    fn()
    passed += 1
  } catch (error) {
    failures.push({ label, error })
  }
}

/* ─────────────────────────── 常量表 ─────────────────────────── */

check('TIER_IDS 冻结', () => assert.equal(Object.isFrozen(TIER_IDS), true))
check('TIER_IDS 三档且顺序为 deep/standard/cheap', () => assert.deepEqual([...TIER_IDS], ['deep', 'standard', 'cheap']))
check('TIER_LABELS 冻结', () => assert.equal(Object.isFrozen(TIER_LABELS), true))
check('TIER_LABELS 逐字正确', () => assert.deepEqual(
  { ...TIER_LABELS },
  { deep: '深度档', standard: '标准档', cheap: '便宜快速档' },
))
check('TIER_DESCRIPTIONS 冻结', () => assert.equal(Object.isFrozen(TIER_DESCRIPTIONS), true))
check('TIER_DESCRIPTIONS 逐字正确', () => assert.deepEqual(
  { ...TIER_DESCRIPTIONS },
  { deep: '更仔细、更慢、更贵', standard: '均衡，够用就好', cheap: '便宜快，适合机械操作型' },
))

/* ─────────────────────────── normalizeTier ─────────────────────────── */

check("normalizeTier('deep') → 'deep'", () => assert.equal(normalizeTier('deep'), 'deep'))
check("normalizeTier('standard') → 'standard'", () => assert.equal(normalizeTier('standard'), 'standard'))
check("normalizeTier('cheap') → 'cheap'", () => assert.equal(normalizeTier('cheap'), 'cheap'))
check("normalizeTier('  Deep  ') → 'deep'（trim + 小写）", () => assert.equal(normalizeTier('  Deep  '), 'deep'))
check("normalizeTier('STANDARD') → 'standard'", () => assert.equal(normalizeTier('STANDARD'), 'standard'))
check("normalizeTier('CHEAP') → 'cheap'", () => assert.equal(normalizeTier('CHEAP'), 'cheap'))
check("normalizeTier('unknown') → undefined", () => assert.equal(normalizeTier('unknown'), undefined))
check("normalizeTier('') → undefined", () => assert.equal(normalizeTier(''), undefined))
check('normalizeTier(null) → undefined', () => assert.equal(normalizeTier(null), undefined))
check('normalizeTier(undefined) → undefined', () => assert.equal(normalizeTier(undefined), undefined))
check('normalizeTier(123) → undefined', () => assert.equal(normalizeTier(123), undefined))
check('normalizeTier({}) → undefined', () => assert.equal(normalizeTier({}), undefined))

/* ─────────────────────────── tierLabelOf ─────────────────────────── */

check("tierLabelOf('deep') → '深度档'", () => assert.equal(tierLabelOf('deep'), '深度档'))
check("tierLabelOf('standard') → '标准档'", () => assert.equal(tierLabelOf('standard'), '标准档'))
check("tierLabelOf('cheap') → '便宜快速档'", () => assert.equal(tierLabelOf('cheap'), '便宜快速档'))
check("tierLabelOf('CHEAP') → '便宜快速档'（归一化后取标签）", () => assert.equal(tierLabelOf('CHEAP'), '便宜快速档'))
check("tierLabelOf('nope') → ''（未知诚实降级）", () => assert.equal(tierLabelOf('nope'), ''))
check("tierLabelOf(undefined) → 空串", () => assert.equal(tierLabelOf(undefined), ''))

/* ─────────────────────────── defaultTierPolicy ─────────────────────────── */

check('defaultTierPolicy 结构与空值逐字正确', () => assert.deepEqual(defaultTierPolicy(), {
  deep: { provider: '', model: '', effort: '' },
  standard: { provider: '', model: '', effort: '' },
  cheap: { provider: '', model: '', effort: '' },
}))
check('defaultTierPolicy 每次返回全新对象（不共享引用）', () => {
  const a = defaultTierPolicy()
  const b = defaultTierPolicy()
  assert.notEqual(a, b)
  assert.notEqual(a.deep, b.deep)
  a.deep.provider = 'mutated'
  assert.equal(defaultTierPolicy().deep.provider, '')
})

/* ─────────────────────────── resolveTierRoute ─────────────────────────── */

// 覆盖 deep（glm）/ cheap（flash）/ standard（平衡项）三类的典型白名单
const ROUTES = [
  { provider: 'magpie', model: 'zhipu/glm-5.3' },
  { provider: 'magpie', model: 'auto/deepseek-v4-flash' },
  { provider: 'magpie', model: 'auto/balanced-x' },
]
const AVAILABLE = ['magpie/zhipu/glm-5.3', 'magpie/auto/deepseek-v4-flash', 'magpie/auto/balanced-x']

// ① 显式配置精确命中
check("显式配置精确命中 → ok，route 正确", () => assert.deepEqual(
  resolveTierRoute('deep', ROUTES, { deep: { provider: 'magpie', model: 'zhipu/glm-5.3', effort: '' } }),
  { ok: true, route: { provider: 'magpie', model: 'zhipu/glm-5.3' } },
))
check('显式配置带 effort → route 带 effort', () => assert.deepEqual(
  resolveTierRoute('deep', ROUTES, { deep: { provider: 'magpie', model: 'zhipu/glm-5.3', effort: 'high' } }),
  { ok: true, route: { provider: 'magpie', model: 'zhipu/glm-5.3', effort: 'high' } },
))
check('显式配置（cheap）精确命中', () => assert.deepEqual(
  resolveTierRoute('cheap', ROUTES, { cheap: { provider: 'magpie', model: 'auto/deepseek-v4-flash', effort: '' } }),
  { ok: true, route: { provider: 'magpie', model: 'auto/deepseek-v4-flash' } },
))

// ② 显式配置不在白名单 → not-in-whitelist（不退回启发式）
check('显式配置不在白名单 → not-in-whitelist + available', () => assert.deepEqual(
  resolveTierRoute('deep', ROUTES, { deep: { provider: 'other', model: 'nope', effort: '' } }),
  { ok: false, reason: 'not-in-whitelist', available: AVAILABLE },
))

// ③ 显式配置不完整（只有 provider，无 model）→ 退回启发式
check('显式配置只有 provider（model 空）→ 退回启发式 deep', () => assert.deepEqual(
  resolveTierRoute('deep', ROUTES, { deep: { provider: 'magpie', model: '', effort: '' } }),
  { ok: true, route: { provider: 'magpie', model: 'zhipu/glm-5.3' } },
))

// ④ 关键词启发式（默认空策略）
check('启发式 deep 命中 glm', () => assert.deepEqual(
  resolveTierRoute('deep', ROUTES, defaultTierPolicy()),
  { ok: true, route: { provider: 'magpie', model: 'zhipu/glm-5.3' } },
))
check('启发式 cheap 命中 flash', () => assert.deepEqual(
  resolveTierRoute('cheap', ROUTES, defaultTierPolicy()),
  { ok: true, route: { provider: 'magpie', model: 'auto/deepseek-v4-flash' } },
))
check('启发式 standard 命中「非 deep 非 cheap」的平衡项', () => assert.deepEqual(
  resolveTierRoute('standard', ROUTES, defaultTierPolicy()),
  { ok: true, route: { provider: 'magpie', model: 'auto/balanced-x' } },
))
check('policy 缺省（undefined）时照样走启发式', () => assert.deepEqual(
  resolveTierRoute('cheap', ROUTES, undefined),
  { ok: true, route: { provider: 'magpie', model: 'auto/deepseek-v4-flash' } },
))
check('档位大小写不敏感（DEEP 也按 deep 解析）', () => assert.deepEqual(
  resolveTierRoute('DEEP', ROUTES, defaultTierPolicy()),
  { ok: true, route: { provider: 'magpie', model: 'zhipu/glm-5.3' } },
))

// 多条匹配取第一条
check('多条 deep 匹配 → 取第一条', () => assert.deepEqual(
  resolveTierRoute('deep', [
    { provider: 'magpie', model: 'pro-alpha' },
    { provider: 'magpie', model: 'glm-beta' },
  ], defaultTierPolicy()),
  { ok: true, route: { provider: 'magpie', model: 'pro-alpha' } },
))

// 各关键词单点验证
check("deep 关键词 opus 命中", () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'x', model: 'opus-4' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'opus-4' } },
))
check('deep 关键词 sonnet 命中', () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'x', model: 'sonnet-3.5' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'sonnet-3.5' } },
))
check('deep 关键词 thinking 命中', () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'x', model: 'thinking-1' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'thinking-1' } },
))
check('deep 关键词 reason 命中', () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'x', model: 'reasoner-1' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'reasoner-1' } },
))
check('cheap 关键词 haiku 命中', () => assert.deepEqual(
  resolveTierRoute('cheap', [{ provider: 'x', model: 'haiku-3' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'haiku-3' } },
))
check('cheap 关键词 mini 命中', () => assert.deepEqual(
  resolveTierRoute('cheap', [{ provider: 'x', model: 'mini-1' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'mini-1' } },
))
check('cheap 关键词 lite 命中', () => assert.deepEqual(
  resolveTierRoute('cheap', [{ provider: 'x', model: 'lite-1' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'x', model: 'lite-1' } },
))

// ⑤ 启发式无匹配但白名单只有 1 条 → 用该条
check('启发式无匹配 + 只有 1 条 → 用该条', () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'only', model: 'm1' }], defaultTierPolicy()),
  { ok: true, route: { provider: 'only', model: 'm1' } },
))

// ⑥ 启发式无匹配 + 多条 → no-match
check('启发式无匹配 + 多条 → no-match + available', () => assert.deepEqual(
  resolveTierRoute('deep', [
    { provider: 'p1', model: 'alpha' },
    { provider: 'p2', model: 'beta' },
  ], defaultTierPolicy()),
  { ok: false, reason: 'no-match', available: ['p1/alpha', 'p2/beta'] },
))
check('standard 无平衡项 + 多条 → no-match', () => assert.deepEqual(
  resolveTierRoute('standard', [
    { provider: 'magpie', model: 'glm-x' },
    { provider: 'magpie', model: 'flash-y' },
  ], defaultTierPolicy()),
  { ok: false, reason: 'no-match', available: ['magpie/glm-x', 'magpie/flash-y'] },
))

// ⑦ bad-tier
check("非法档位 → bad-tier（带 available）", () => assert.deepEqual(
  resolveTierRoute('ultra', ROUTES, defaultTierPolicy()),
  { ok: false, reason: 'bad-tier', available: AVAILABLE },
))
check('undefined 档位 → bad-tier', () => assert.deepEqual(
  resolveTierRoute(undefined, ROUTES, defaultTierPolicy()),
  { ok: false, reason: 'bad-tier', available: AVAILABLE },
))

// ⑧ no-whitelist
check('空白名单 → no-whitelist', () => assert.deepEqual(
  resolveTierRoute('deep', [], defaultTierPolicy()),
  { ok: false, reason: 'no-whitelist', available: [] },
))
check('白名单 undefined → no-whitelist', () => assert.deepEqual(
  resolveTierRoute('deep', undefined, defaultTierPolicy()),
  { ok: false, reason: 'no-whitelist', available: [] },
))
check('白名单全是非法条目 → no-whitelist', () => assert.deepEqual(
  resolveTierRoute('deep', [{ provider: 'x' }, null, { model: 'y' }], defaultTierPolicy()),
  { ok: false, reason: 'no-whitelist', available: [] },
))

/* ─────────── 跨文件一致性：messages.tierLabel ↔ tier-policy.TIER_LABELS ─────────── */

check("messages.tierLabel('deep') === TIER_LABELS.deep === '深度档'", () => {
  assert.equal(tierLabel('deep'), TIER_LABELS.deep)
  assert.equal(tierLabel('deep'), '深度档')
})
check("messages.tierLabel('standard') === TIER_LABELS.standard === '标准档'", () => {
  assert.equal(tierLabel('standard'), TIER_LABELS.standard)
  assert.equal(tierLabel('standard'), '标准档')
})
check("messages.tierLabel('cheap') === TIER_LABELS.cheap === '便宜快速档'", () => {
  assert.equal(tierLabel('cheap'), TIER_LABELS.cheap)
  assert.equal(tierLabel('cheap'), '便宜快速档')
})
check("TIER_LABELS.cheap 明确为 '便宜快速档'（与既有报告断言对齐）", () => assert.equal(TIER_LABELS.cheap, '便宜快速档'))
check('messages.tierLabel 对三个 id 与 tier-policy 三值逐字全等', () => {
  for (const id of TIER_IDS) assert.equal(tierLabel(id), TIER_LABELS[id])
})

/* ─────────────────────────── 汇总 ─────────────────────────── */

const total = passed + failures.length
if (failures.length > 0) {
  console.error(`❌ tier-policy 测试失败：${passed}/${total} 通过，${failures.length} 条失败\n`)
  for (const { label, error } of failures) {
    console.error(' - ' + label)
    console.error('   ' + String(error && error.message ? error.message : error).split('\n').join('\n   '))
  }
  process.exitCode = 1
} else {
  console.log(`✅ tier-policy 测试通过：${passed} 条断言，0 失败`)
}
