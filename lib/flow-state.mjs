/**
 * 会话级「并发判断干预层」开关状态层（1.3.0-dev 批次 W1）。
 *
 * 语义：一个会话（sessionKey）是否启用「并发判断」相关干预——任务评分、并发确认卡、
 * 计划闸解锁、/dispatch 的计划模式入口。默认**关闭**：插件只保留只读能力（进度面板、
 * 看门狗、完成提醒、报告），不再因判断层介入并发派发。
 *
 * 数据来源（与 01 徽标 / 02 readUiSelection / badge-sync 同一张 settings 表）：

 *   settings namespace `subagent-route-badge` 的 `sessions` JSON 会话表，
 *   本模块只读每个会话条目上的 `dispatchFlow` 字段（字符串 'on' | 'off'）。
 *   命名空间常量引用 services.mjs 的 UI_SELECTION_NS（单一事实源，不复制第二份字符串）。
 *
 * 为什么读 settings 而不是在本模块内存 Map 里另存一份：
 *   ① 写入入口有两个——会话命令 `/dispatch off|on`（lib/dispatch-command.mjs）与
 *      子代理模型菜单（01 徽标的 UI 写同一张会话表）——两入口写的是**同一个字段**，
 *      只有一处事实源才能保证「菜单里切了、命令回执立刻如实」；
 *   ② settings 落盘、跨宿主重启保留：开关是用户偏好，不是一次进程内的临时状态；
 *      内存 Map 重启即丢，用户会以为开关没生效。
 *
 * 为什么脏值一律按**全局默认**（默认关）处理：
 *   本模块服务的判断层是「干预」层——评分、弹卡、拦截、解锁授权。干预层读不准时，
 *   安全方向是**不干预**：不制造拦截、不放行额外授权。这与全模块 fail-open 方向一致
 *   （读不到就回到默认值，而不是替用户猜测一个更严格或更宽松的别值）。同理，
 *   settings 服务缺失、descriptor 不存在、sessions 非法 JSON、会话条目非对象、
 *   dispatchFlow 非 'on'/'off'（缺失 / 脏值）→ 返回模块级默认（由 apply 从
 *   config.dispatchFlowDefault 注入，默认 false=关），绝不让读取异常冒泡。
 *
 * 纪律（与 lib/services.mjs 同为 ctx 服务读取层，供全部宿主消费点复用）：
 *   · 零依赖叶子模块：只 import services.mjs 的 UI_SELECTION_NS；
 *   · 零 ctx.on / 零 ctx.effect：本模块不注册监听器、不登记卸载回调；
 *   · 读取链逐字模仿 services.mjs 的 readUiSelection（ctx.get?.('settings') →
 *     settings.describe() **同步**取值 → Array.isArray 校验 → descriptors.find(ns) →
 *     found.value.sessions 字符串 JSON.parse → 表对象 → 会话条目），保持两条读取
 *     通道对同一份宿主数据的解释一致；
 *   · settings getter 抛错必须 try/catch（W4-21 硬约束：hostile getter 不得让读取层崩）。
 */

import { UI_SELECTION_NS } from './services.mjs'

/**
 * 模块级全局默认（由 lib/index.js 的 apply 从 Config 的 dispatchFlowDefault 接线一次）。
 * 未接线 / 接线前 / 读取一切失败 → 本值。默认 false = 关。
 */
let globalFlowDefault = false

/** 会话条目上的开关字段名（与 01 徽标 / UI 写入方约定的同一字段）。 */
const DISPATCH_FLOW_FIELD = 'dispatchFlow'

/**
 * 写入全局默认开关（仅 lib/index.js 的 apply 在装配时调用一次；测试可直接调用）。
 * 只接受严格布尔：true → 开；其它（含 undefined / 非布尔）→ 关（fail-safe 到默认关）。
 * @param {unknown} enabled
 */
export function setFlowDefault(enabled) {
  globalFlowDefault = enabled === true
}

/**
 * 读当前模块级全局默认（测试 / 诊断用；生产读取走 flowEnabledOf）。
 * @returns {boolean}
 */
export function readFlowDefault() {
  return globalFlowDefault
}

/**
 * 判定某个会话是否启用「并发判断」干预层（**纯同步**读，任何异常都折成全局默认）。
 *
 * 判定顺序（与 readUiSelection 的会话表读取段逐字同构）：
 *   1. ctx.get('settings')（可选服务；getter 抛错 → 默认）/ settings.describe() 同步取，
 *      非数组 → 默认；descriptor.ns === UI_SELECTION_NS 找不到 → 默认；
 *   2. descriptor.value.sessions 必须是**非空字符串**才尝试 JSON.parse（空串 / 非字符串
 *      → 表不可读 → 默认）；非法 JSON / 解析结果非对象 / 数组 → 默认；
 *   3. entry = table[sessionKey]（sessionKey 缺失 → 无条目 → 默认）；entry 必须是对象；
 *   4. entry.dispatchFlow === 'on' → true；=== 'off' → false；
 *      缺失 / 其它脏值（数字、布尔、'ON' 等非逐字小写）→ 默认。
 *
 * 注意：'ON' / 'On' 等大小写变体按脏值处理（settings 里只有写入方按同一规范写的小写
 * 'on'/'off'；宽容解析会让「读到别的东西」冒充成确定的开关状态，与诚实原则相悖）。
 *
 * @param {object} ctx cordis context（只做可选读取）
 * @param {string|undefined} sessionKey 会话标识（services.sessionKeyOf 取得）
 * @returns {boolean} true = 该会话启用并发判断；false = 关闭（含一切读取失败）
 */
export function flowEnabledOf(ctx, sessionKey) {
  try {
    const settings = ctx?.get?.('settings')
    if (settings === undefined || settings === null || typeof settings.describe !== 'function') {
      return globalFlowDefault
    }
    const descriptors = settings.describe()
    if (!Array.isArray(descriptors)) return globalFlowDefault
    const found = descriptors.find((descriptor) => descriptor?.ns === UI_SELECTION_NS)
    if (found === undefined) return globalFlowDefault

    const sessionsRaw = found.value?.sessions
    if (typeof sessionsRaw !== 'string' || sessionsRaw === '') return globalFlowDefault
    let table
    try {
      table = JSON.parse(sessionsRaw)
    } catch {
      return globalFlowDefault
    }
    if (table === null || typeof table !== 'object' || Array.isArray(table)) return globalFlowDefault
    // 会话键非法（undefined / 非字符串）时没有条目可读：保留默认。
    if (typeof sessionKey !== 'string' || sessionKey === '') return globalFlowDefault
    const entry = table[sessionKey]
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return globalFlowDefault

    const flow = entry[DISPATCH_FLOW_FIELD]
    if (flow === 'on') return true
    if (flow === 'off') return false
    return globalFlowDefault
  } catch {
    // settings getter / describe / JSON / 任何宿主异常（W4-21）：不制造拦截，回到默认。
    return globalFlowDefault
  }
}
