/**
 * lib/tier-config.mjs 自测（【变更 2026-11-27 档位配置】新增套件）。
 *
 * 覆盖（纯内存模块，零依赖、零 I/O、不启动 DSH、不写真实 ~/.dsh）：
 *   §1 常量与形状：DEFAULT_TIER_CONFIG_TTL_MS = 2 小时、零依赖（无 import）；
 *   §2 setTierBinding：写入 / 读取回、覆盖（后写赢）、route 冻结（防御性拷贝——
 *      调用方后续改手里的对象不改写已确认的绑定）、非法输入全路拒绝
 *      （sessionKey 非空串 / 档位名 / route 形状 / effort 空串丢弃）、固定时钟；
 *   §3 readTierBinding：存在 / 不存在 / 档位非法 / 键非法；TTL 过期（> 边界）
 *      → undefined 且条目被回收；过期不误删其它档位；
 *   §4 readTierConfig：全量读取（只含未过期项）、无绑定 / 全过期 / 非法键 → undefined、
 *      返回新对象（删改不影响模块状态）、部分过期的混合场景；
 *   §5 clearTierBinding：单档清除、省略 = 清全部、安全空操作（不存在的键 / 非法档位）、
 *      清空后会话键回收；
 *   §6 __resetTierConfig：清场（测试专用）；
 *   §7 会话隔离：多会话互不可见；模块级 Map 的读路径回收（过期读触发）。
 *   §8 W4-23 三份 TIER 列表一致 / W4-22 Map 容量上限与周期清扫（跨文件断言）。
 *
 * 运行：node test/test-tier-config.mjs
 * 输出：=== 结果: N 通过, M 失败 ===；失败时退出码 1。
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const {
  DEFAULT_TIER_CONFIG_TTL_MS,
  setTierBinding, readTierBinding, readTierConfig, clearTierBinding, __resetTierConfig,
  TIER_NAMES, __tierConfigSessionCount,
} = await import('../lib/tier-config.mjs')

let pass = 0
let fail = 0
// W7-004：断言从 JSON.stringify 比较改为 assert.deepEqual（strict）。
// 旧写法把数组里的 undefined 变 null、丢弃对象里值为 undefined 的键、受键顺序影响 ——
// 「未写入 / 继承 / 不适用」的关键语义会被假绿。
function check(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected)
    pass++
    console.log('  ✓ ' + label)
  } catch {
    fail++
    console.log('  ✗ ' + label + '\n      期望: ' + JSON.stringify(expected) + '\n      实际: ' + JSON.stringify(actual))
  }
}

const ROUTE = { provider: 'magpie', model: 'zhipu/glm-5.3' }
const ROUTE_FLASH = { provider: 'magpie', model: 'deepseek-v4-flash' }

console.log('§1 常量与模块形状')
{
  check('§1.1 DEFAULT_TIER_CONFIG_TTL_MS = 2 小时', DEFAULT_TIER_CONFIG_TTL_MS, 2 * 60 * 60 * 1000)
  const src = readFileSync(new URL('../lib/tier-config.mjs', import.meta.url), 'utf8')
  check('§1.2 零依赖：源码无任何 import 语句', /\bimport\b[\s\S]*from/.test(src), false)
  check('§1.3 零 I/O：源码无 fs / settings / ctx 触碰', [/readFileSync/, /writeFileSync/, /ctx\./].map((pattern) => pattern.test(src)), [false, false, false])
}

console.log('§2 setTierBinding（写入 / 覆盖 / 冻结 / 非法输入拒绝）')
{
  __resetTierConfig()
  const stored = setTierBinding('s2-a', 'deep', ROUTE, 1000)
  check('§2.1 写入返回实际记录（route + at）', stored, { route: { provider: 'magpie', model: 'zhipu/glm-5.3' }, at: 1000 })
  check('§2.2 readTierBinding 读回同一路由', readTierBinding('s2-a', 'deep', 1001), ROUTE)
  const updated = setTierBinding('s2-a', 'deep', ROUTE_FLASH, 2000)
  check('§2.3 重复记录覆盖（后写赢）', [updated.route, readTierBinding('s2-a', 'deep', 2001)], [ROUTE_FLASH, ROUTE_FLASH])
  const handler = { set: (target, key, value) => { target[key] = value; return true } }
  const mutable = new Proxy({ provider: 'x', model: 'y' }, handler)
  setTierBinding('s2-b', 'standard', mutable, 100)
  mutable.provider = 'hacked'
  mutable.effort = 'Injected'
  check('§2.4 route 防御性拷贝：记录后改手里的对象不改写绑定', readTierBinding('s2-b', 'standard', 101), { provider: 'x', model: 'y' })
  check('§2.5 route 已冻结', Object.isFrozen(readTierBinding('s2-b', 'standard', 102)), true)
  check('§2.6 effort 非空字符串原样保留', setTierBinding('s2-c', 'cheap', { provider: 'p', model: 'm', effort: 'high' }, 1)?.route,
    { provider: 'p', model: 'm', effort: 'high' })
  check('§2.7 effort 空串丢弃（= 模型默认哨兵）', setTierBinding('s2-d', 'cheap', { provider: 'p', model: 'm', effort: '' }, 1)?.route,
    { provider: 'p', model: 'm' })
  check('§2.8 非法 sessionKey（空串 / 非字符串）→ undefined 不记录',
    [setTierBinding('', 'deep', ROUTE, 1), setTierBinding(undefined, 'deep', ROUTE, 1), setTierBinding(42, 'deep', ROUTE, 1)],
    [undefined, undefined, undefined])
  check('§2.9 非法档位名 → undefined 不记录',
    [setTierBinding('s2-e', 'custom', ROUTE, 1), setTierBinding('s2-e', 'DEEP', ROUTE, 1), setTierBinding('s2-e', undefined, ROUTE, 1)],
    [undefined, undefined, undefined])
  check('§2.10 route 形状非法 → undefined 不记录',
    [setTierBinding('s2-f', 'deep', undefined, 1), setTierBinding('s2-f', 'deep', { provider: 'p' }, 1),
      setTierBinding('s2-f', 'deep', { model: 'm' }, 1), setTierBinding('s2-f', 'deep', { provider: '', model: 'm' }, 1),
      setTierBinding('s2-f', 'deep', 'provider/model', 1), setTierBinding('s2-f', 'deep', null, 1)],
    [undefined, undefined, undefined, undefined, undefined, undefined])
  check('§2.11 非法输入后读取仍为空（失败不记录）', readTierConfig('s2-f', 2), undefined)
}

console.log('§3 readTierBinding（TTL / 过期回收 / 边界）')
{
  __resetTierConfig()
  setTierBinding('s3-a', 'deep', ROUTE, 1000)
  check('§3.1 TTL 内可读', readTierBinding('s3-a', 'deep', 1000 + DEFAULT_TIER_CONFIG_TTL_MS), ROUTE)
  check('§3.2 恰好超 TTL（> 严格大于）→ undefined', readTierBinding('s3-a', 'deep', 1000 + DEFAULT_TIER_CONFIG_TTL_MS + 1), undefined)
  check('§3.3 过期条目被回收（再读仍 undefined，读两次不炸）', readTierBinding('s3-a', 'deep', 1000 + DEFAULT_TIER_CONFIG_TTL_MS + 2), undefined)
  setTierBinding('s3-b', 'deep', ROUTE, 0)
  setTierBinding('s3-b', 'cheap', ROUTE_FLASH, DEFAULT_TIER_CONFIG_TTL_MS + 10)
  check('§3.4 部分过期：过期档 undefined、未过期档原样',
    [readTierBinding('s3-b', 'deep', DEFAULT_TIER_CONFIG_TTL_MS + 11), readTierBinding('s3-b', 'cheap', DEFAULT_TIER_CONFIG_TTL_MS + 11)],
    [undefined, ROUTE_FLASH])
  check('§3.5 会话隔离：另一会话读不到', readTierBinding('s3-other', 'deep', 1), undefined)
  check('§3.6 非法档位 / 键 → undefined',
    [readTierBinding('s3-b', 'custom', 1), readTierBinding('', 'deep', 1), readTierBinding(undefined, 'deep', 1)],
    [undefined, undefined, undefined])
  check('§3.7 从未写入的档位 → undefined（未绑定 = 继承，不编造缺省路由）', readTierBinding('s3-b', 'standard', 1), undefined)
}

console.log('§4 readTierConfig（全量读取 / 只含未过期项 / 新对象）')
{
  __resetTierConfig()
  check('§4.1 无绑定 → undefined', readTierConfig('s4-a', 1), undefined)
  setTierBinding('s4-b', 'deep', ROUTE, 100)
  setTierBinding('s4-b', 'standard', { provider: 'sp', model: 'sm', effort: 'mid' }, 200)
  setTierBinding('s4-b', 'cheap', ROUTE_FLASH, 300)
  check('§4.2 三档全读（deep/standard/cheap 形状）', readTierConfig('s4-b', 400),
    { deep: ROUTE, standard: { provider: 'sp', model: 'sm', effort: 'mid' }, cheap: ROUTE_FLASH })
  const snapshot = readTierConfig('s4-b', 401)
  delete snapshot.deep
  snapshot.extra = 'added'
  check('§4.3 返回新对象：删改返回值不影响模块状态（route 冻结，外层对象可改）',
    [readTierBinding('s4-b', 'deep', 402), readTierBinding('s4-b', 'cheap', 402), readTierConfig('s4-b', 402)?.extra],
    [ROUTE, ROUTE_FLASH, undefined])
  setTierBinding('s4-c', 'deep', ROUTE, 0)
  setTierBinding('s4-c', 'cheap', ROUTE_FLASH, 51)
  const mixed = readTierConfig('s4-c', DEFAULT_TIER_CONFIG_TTL_MS + 51)
  check('§4.4 只含未过期项（过期 deep 被剔除且已回收）', mixed, { cheap: ROUTE_FLASH })
  check('§4.5 过期项已从存储回收（倒回更早时刻也读不到）', readTierBinding('s4-c', 'deep', 1), undefined)
  check('§4.6 非法 sessionKey → undefined', [readTierConfig('', 1), readTierConfig(undefined, 1), readTierConfig(7, 1)],
    [undefined, undefined, undefined])
  setTierBinding('s4-d', 'deep', ROUTE, 10)
  clearTierBinding('s4-d', 'deep')
  check('§4.7 清空后 readTierConfig → undefined（不是空对象）', readTierConfig('s4-d', 20), undefined)
}

console.log('§5 clearTierBinding（单档 / 全部 / 安全空操作）')
{
  __resetTierConfig()
  setTierBinding('s5-a', 'deep', ROUTE, 1)
  setTierBinding('s5-a', 'cheap', ROUTE_FLASH, 2)
  clearTierBinding('s5-a', 'deep', 3)
  check('§5.1 单档清除：目标档消失、其它档原样',
    [readTierBinding('s5-a', 'deep', 4), readTierBinding('s5-a', 'cheap', 4)], [undefined, ROUTE_FLASH])
  clearTierBinding('s5-a', undefined, 5)
  check('§5.2 tier=undefined = 清全部', readTierConfig('s5-a', 6), undefined)
  setTierBinding('s5-a2', 'deep', ROUTE, 1)
  clearTierBinding('s5-a2')
  check('§5.2b 省略 tier 形参 = 清全部', readTierConfig('s5-a2', 3), undefined)
  let threw = false
  try { clearTierBinding('s5-ghost', 'deep', 1); clearTierBinding('s5-ghost', undefined, 1) } catch { threw = true }
  check('§5.3 对不存在的键是安全空操作（不抛）', threw, false)
  setTierBinding('s5-b', 'deep', ROUTE, 1)
  clearTierBinding('s5-b', 'custom', 2)
  check('§5.4 非法档位名清除 = 空操作（绑定保留）', readTierBinding('s5-b', 'deep', 3), ROUTE)
  check('§5.5 非法 sessionKey 清除 = 空操作（不抛）', (() => { clearTierBinding('', 'deep'); clearTierBinding(undefined); return 'no-throw' })(), 'no-throw')
  setTierBinding('s5-c', 'standard', ROUTE, 1)
  clearTierBinding('s5-c', 'standard', 2)
  check('§5.6 清空最后一档后会话键被回收（readTierConfig → undefined）', readTierConfig('s5-c', 3), undefined)
}

console.log('§6 __resetTierConfig 清场 + §7 会话隔离与跨动作一致性')
{
  __resetTierConfig()
  setTierBinding('s7-a', 'deep', ROUTE, 1)
  setTierBinding('s7-b', 'cheap', ROUTE_FLASH, 2)
  check('§7.1 会话隔离：A 的深度档不影响 B',
    [readTierBinding('s7-a', 'deep', 3), readTierBinding('s7-b', 'deep', 3)], [ROUTE, undefined])
  check('§7.2 readTierConfig 按会话各自返回', readTierConfig('s7-a', 4), { deep: ROUTE })
  __resetTierConfig()
  check('§7.3 __resetTierConfig 清空全部（含其它会话）',
    [readTierConfig('s7-a', 5), readTierConfig('s7-b', 5)], [undefined, undefined])
  // 端到端小闭环：绑定 → 覆盖 → 单清 → 全清（模块内自洽，不依赖任何消费者）。
  setTierBinding('s7-c', 'deep', ROUTE, 10)
  setTierBinding('s7-c', 'deep', ROUTE_FLASH, 20)
  clearTierBinding('s7-c', 'deep', 30)
  check('§7.4 端到端闭环：写 → 覆盖 → 清 → 读空',
    [readTierBinding('s7-c', 'deep', 35), readTierConfig('s7-c', 35)], [undefined, undefined])
}

console.log('§8 W4-23 三份 TIER 列表一致性 + W4-22 Map 边界')
{
  const { TIER_IDS } = await import('../lib/tier-policy.mjs')
  const { TIER_LABELS } = await import('../lib/tier-policy.mjs')
  check('§8.1 tier-config.TIER_NAMES 与 tier-policy.TIER_IDS 逐字一致（W4-23 跨文件断言）',
    [...TIER_NAMES], [...TIER_IDS])
  check('§8.2 TIER_IDS 与 TIER_LABELS 键集一致（三份列表同源）',
    [...TIER_IDS].sort(), Object.keys(TIER_LABELS).sort())

  // W4-22：容量 FIFO 上限 512（600 个不同会话键不得让模块级 Map 无界增长）
  __resetTierConfig()
  for (let index = 0; index < 600; index += 1) setTierBinding('s8-cap-' + index, 'deep', ROUTE, 1000)
  check('§8.3 容量上限 512：会话键数被限界（旧实现 600）', __tierConfigSessionCount(), 512)
  check('§8.4 容量上限 FIFO：最旧会话被淘汰、最新保留',
    [readTierConfig('s8-cap-0', 1001), readTierConfig('s8-cap-599', 1001) !== undefined], [undefined, true])

  // W4-22：周期性全量过期清扫（旧实现只在「读同一个 key」时删，永不主动清）
  __resetTierConfig()
  setTierBinding('s8-stale', 'deep', ROUTE, 0)
  const TEN_HOURS = 10 * 60 * 60 * 1000
  for (let index = 0; index < 127; index += 1) setTierBinding('s8-fresh-' + index, 'cheap', ROUTE, TEN_HOURS)
  check('§8.5 第 128 次写触发全量清扫：过期会话键被真正删除（计数 127 而非 128）',
    __tierConfigSessionCount(), 127)
  check('§8.6 清扫不影响未过期项', readTierConfig('s8-fresh-0', TEN_HOURS + 1) !== undefined, true)
  __resetTierConfig()
}

console.log('\n=== 结果: ' + pass + ' 通过, ' + fail + ' 失败 ===\n')
if (fail > 0) process.exitCode = 1