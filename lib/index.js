/**
 * dsh-team-preflight — 子代理 / Team 开工前的模型自检
 *
 * 目的：在委派发生前，把「本次将使用哪个 provider / model / reasoning effort」
 * 明确告诉用户，并提供一个只读自检工具 `check_subagent_selection`。
 *
 * 设计约束：
 *  1. 不改变 DSH 既有校验。allowedModels 白名单校验仍在
 *     `@deepseek-ai/dsh-tool-subagent` 内部执行；本插件只做「读 + 告知」。
 *  2. 不因自检失败而阻断委派。任何服务缺失都降级为提示文字。
 *  3. 模型解析严格复刻 `dsh-subagent/src/child-agent.ts:100-121` 的
 *     resolveChildAgentOptions，保证「提示说的」==「实际用的」。
 *  4. 零运行时依赖。插件目录经 link: 符号链接解析，看不到 profile 的
 *     node_modules，因此不 import 任何包，手写 ToolDefinition 与消息对象。
 */

// Issue#2：Config 需要以 badge 的 schema 为基底派生（新增 unclaimedWarnSeconds），
// 因此静态 import vendor schemastery（与 badge-policy.mjs 同一份 3.19.0 副本）。
import z from '../vendor/node_modules/@deepseek-ai/schemastery/lib/index.mjs'
import { Config as BadgeConfig } from './badge-policy.mjs'
import { installPolicyProjection, installProgressProjections } from './projection.mjs'
import { installAutoRouteInjection } from './inject.mjs'
import {
  installPostExecuteNotice, installResultDiagnostics,
  DEFAULT_UNCLAIMED_WARN_SECONDS, DEFAULT_RE_REMIND_SECONDS, DEFAULT_RE_REMIND_MAX,
} from './notice.mjs'
import { registerTools } from './tools.mjs'
import { installConcurrencyPrompt } from './services.mjs'
import { installConcurrencyGate, installLifecycleSweep } from './gate.mjs'
import { installTodoGate } from './todo-gate.mjs'
import { installDispatchGate } from './dispatch-gate.mjs'
// 【变更 2026-11-27 plan-first】官方 plan mode 的批准监听（exit_plan_mode → 计划批准）
import { installPlanGate } from './plan-gate.mjs'
import { installCompletionReminder } from './completion.mjs'
import { installStuckWatcher } from './stuck.mjs'
import { installTierCommand } from './command.mjs'
// 【变更 2026-11-30 v1.0.0】/dispatch 会话命令（显式启动 plan-first 并发流程）
import { installDispatchCommand } from './dispatch-command.mjs'
// 【63-合并 M1】01-route-badge 的 Host 半边（settings Config + 会话授权投影）
// 整体迁入 lib/badge-policy.mjs，单包内部使用。
import { installBadgePolicy } from './badge-policy.mjs'
// 【1.3.0-dev 并发判断会话级开关】Config 的 dispatchFlowDefault 在 apply 时接线到
// flow-state 的模块级默认（唯一接线点；关态判定读取走 flow-state，单一事实源）。
import { setFlowDefault } from './flow-state.mjs'

export { resolveEffectiveRoute } from './route.mjs'

/**
 * Cordis 插件名。
 *
 * 【变更 2026-11-29 63-合并 M3】'team-preflight' → 'subagent-route-badge'：
 * 与 cordis.patch.yml 的条目 id 对齐（M1 约束：dsh-settings namespace = 条目 id，
 * 改了就与 01 既有 settings 数据不兼容）。合并包只保留一个 loader 条目，
 * 条目 id 取历史上被 01 数据引用的 `subagent-route-badge`。
 */
export const name = 'subagent-route-badge'

/**
 * 【63-合并 M1】01-route-badge 的 settings Config schema（provider/model/effort/
 * sessions 四个 volatile 字段）+【Issue#2】unclaimedWarnSeconds。
 *
 * dsh-settings 用 loader 条目 id 作为 namespace（见 dsh-settings 源码
 * describe(): ns = entry.options.id），因此部署 profile 必须保持条目 id 为
 * `subagent-route-badge` 才能与 01 既有数据兼容（02 的 UI_SELECTION_NS 与 01
 * 徽标 client 都按该字符串读写）。
 *
 * ── 为什么在 index.js 里重建而不是改 badge-policy.mjs ──
 * 本工位（Issue#2 U1）的改动面只有 lib/index.js 与 lib/notice.mjs。
 * 这里以 `BadgeConfig.dict` 为基底重建一个 object schema：
 *   · 键集合 = 既有 4 键 + unclaimedWarnSeconds，**不丢键**；既有默认值逐项不变
 *     （provider/model/effort = ''、sessions = ''）；
 *   · 不修改 badge-policy 导出的对象（无跨模块副作用，01 既有 settings 数据兼容）；
 *   · volatile 元数据挂在各字段 schema 自身，随 dict 原样带过来（settings 界面不受影响）。
 * unclaimedWarnSeconds：秒；默认 180；0 = 关闭「未认领老化升级提醒」（仍维护 since 供面板显示）。
 */
// ⚠️ schemastery 的 Schema 是**函数对象**（typeof === 'function'），不是 plain object；
// 这里只判 dict 是否存在，别用 typeof === 'object'（会让基底恒为空、悄悄丢掉既有 4 键）。
const badgeConfigDict = BadgeConfig !== null && BadgeConfig !== undefined
  && BadgeConfig.dict !== null && typeof BadgeConfig.dict === 'object'
  ? BadgeConfig.dict
  : {}
export const Config = z.object({
  ...badgeConfigDict,
  // 默认值取 notice.mjs 的同一常量（单一来源，避免两处 180 漂移）。
  unclaimedWarnSeconds: z.number().default(DEFAULT_UNCLAIMED_WARN_SECONDS).min(0)
    .description('未认领共享任务老化提醒阈值（秒）；0 = 关闭升级提醒'),
  // 【Issue#4 提醒收件箱】重投间隔与上限：提醒未确认（任务仍未领）时按间隔合并重投；
  // reRemindSeconds=0 → 保持 1.1.0 单次行为（兼容开关）。
  reRemindSeconds: z.number().default(DEFAULT_RE_REMIND_SECONDS).min(0)
    .description('提醒未确认时的重投间隔（秒）；0 = 只提醒一次'),
  reRemindMax: z.number().default(DEFAULT_RE_REMIND_MAX).min(1).max(10)
    .description('单任务最大提醒次数（首投 + 重投上限）'),
  // 【1.3.0-dev 并发判断会话级开关】默认关：字段缺失 / 脏值 / settings 不可读 → 关
  // （判断层读不准时不制造拦截，与全模块 fail-open 方向一致）。本键只是**全局默认**；
  // 会话级开关由 /dispatch off|on 或子代理模型菜单写 settings 会话表 dispatchFlow 字段。
  dispatchFlowDefault: z.boolean().default(false)
    .description('会话并发判断的默认开关（/dispatch on|off 或子代理模型菜单随时切换）'),
})

/**
 * 必需服务。声明 `tools` 后，Cordis 会在工具注册表就绪后才执行 apply；
 * 缺少声明时 apply 可能早于服务挂载，导致注册被静默跳过。
 * 其余服务（sessionProjections / agentTeams / llm）都是可选的：
 *   - sessionProjections 走 lib/projection.mjs 的「同步 ctx.get 兜底 +
 *     ctx.inject 晚到回调」双路径 —— 它晚于本插件挂载也能正常注册；
 *   - agentTeams / llm 在运行时用 ctx.get 可选读取。
 */
export const inject = ['tools']

/**
 * 安装监听器并注册自检工具。
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx, config = {}) {
  // 【1.3.0-dev 并发判断会话级开关】模块级全局默认的**唯一接线点**（apply 装配一次）：
  // Config 的 dispatchFlowDefault（z.boolean().default(false)）→ flow-state.setFlowDefault。
  // 不新增 ctx.effect / ctx.on：本行只写模块变量，effect 计数契约 6 / 10 / 5 不变。
  setFlowDefault(config?.dispatchFlowDefault === true)

  // ── W4-24：185 行 → 两段装配（纯搬移，执行顺序与 effect 计数一律不变）──
  // ① installReadSurfaces：投影注册 / 委派注入 / 委派后提示 / 结果诊断 / 工具注册 /
  //    系统提示 / /tier 命令（全部只读或注册面）。
  // ② installGates：并发闸 / 计划闸 / 进度闸 / 派发闸 / 完成提醒 / 生命周期 / 卡死看门狗
  //    （全部拦截面与卸载接线）。
  // 两段的先后顺序是既有契约（测试对 effect 计数、监听器注册顺序与注册次数都有断言），
  // 拆分只换容器、不换顺序。
  installReadSurfaces(ctx, config)
  installGates(ctx, config)

  // ── 4c. 【63-合并 M1】01-route-badge 的 Host 半边 ──
  // settings namespace（Config）+ 会话授权投影（subagentRouteBadgePolicy）。
  // 原 01 的 apply 整体迁入 lib/badge-policy.mjs 并导出 installBadgePolicy；
  // 这里只做最小装配接入：
  //   · 不登记 ctx.effect（01 原实现也不登记；test.mjs [44] / effect-probe 的
  //     6 / 5 / 10 三个 effect 计数契约因此零变化）；
  //   · 投影仍走 ctx.inject(['sessionProjections'], ...) 可选注入（服务缺失静默降级）；
  //   · vendor 版本自检 / 日志文案逐字保留；异步失败只 warn，不阻断 02 装配。
  // 把 Promise 返回给 Cordis：真实宿主会等待 badge 半边装配完成（与 01 的 async
  // apply 语义一致）；测试替身直接调用 apply() 时同步部分照旧，不影响既有断言。
  const badgeInstall = installBadgePolicy(ctx)
  if (badgeInstall !== null && typeof badgeInstall?.catch === 'function') {
    return badgeInstall.catch((error) => {
      try { ctx.logger?.warn?.('[team-preflight] badge policy install failed:', error?.message ?? error) } catch { /* ctx 已销毁 */ }
    })
  }
}

/**
 * 只读面装配（W4-24）：投影 / 注入 / 委派后提示 / 结果诊断 / 工具注册 / 系统提示 / /tier。
 * 由 apply 调用；函数体逐字取自原 apply 的第 0–4b 步（注释一并保留）。
 * @param {object} ctx cordis context
 * @param {object} config 插件配置（tierPolicy 等）
 */
function installReadSurfaces(ctx, config) {
  // ── 0. 注册共享投影单元（一次），随插件生命周期 dispose ──
  // 同步可用时立即注册；晚到则由 ctx.inject 回调补注册（见 lib/projection.mjs）。
  installPolicyProjection(ctx)

  // ── 0b. M11 + P2 + BIP3：注册四个只读进度投影（轮次重建事实源）──
  //   roundEpoch / lastEvent（M11）+ ledgerSnapshot（磁盘台账快照）+ settleFacts（批空闲摘要）。
  // 双路径：ctx.get 同步兜底（服务已就绪时）+ ctx.inject 晚绑定（晚到 / 服务替换）；
  // 同步路径命中时登记 **1 个** 插件级 ctx.effect（卸载纪律）——所以：
  //   · test.mjs [44] 的 effect=6 只是 **fakeCtx 基线**（无 inject / systemPrompt，
  //     同步路径不命中、systemPrompt 提示不登记；6 = 4 闸/看门狗 + 策略投影 + 委派后提示）；
  //   · 全服务宿主实测 effect=10（含 services.mjs 的 3 个 systemPrompt effect + 本投影 1 个
  //     + 委派后提示 disposer 1 个）。
  // 缺服务时诚实降级（debug），面板退回磁盘事实 / localStorage。
  installProgressProjections(ctx)

  // ── 1. 委派前：把界面上选中的路由自动注入到委派参数 ──
  // 这一步让「菜单里选了什么」真正生效，而不只是显示。
  installAutoRouteInjection(ctx)

  // ── 1. 委派后：用 snapshot 形式更新「当前子代理路由」状态 ──
  //
  // W4-26：installPostExecuteNotice 返回「摘监听器 + clear 孤儿去重状态」的 disposer，
  // 现在**显式接到 ctx.effect**（旧实现直接丢弃 → 注释宣称的清理从未执行）。
  // 真实宿主即使依赖 Cordis fiber 自动回收，显式 cleanup 也能覆盖「主动 dispose」
  // 路径（测试 / 热重载 / 禁用再启用）下的监听器与去重状态泄漏。
  //
  // ⚠️ effect 计数契约（由 L6 的 test.mjs [44] 维护，本工位不改测试）：
  //   · fakeCtx 基线（无 inject / systemPrompt）：5 → **6**（+1 即本 effect）；
  //   · 全服务基线（systemPrompt + inject + sessionProjections）：8 → 9 → **10**（1.3.1 加第三段提示 effect）；
  //   · enabled:false 场景（无看门狗）同款各 -1：4 → **5**。
  // 若 effect 登记失败（INACTIVE_EFFECT 等）→ 立刻调用 disposer 回收，绝不让监听器泄漏。
  // 【Issue#2】第二个参数：未认领老化阈值（秒，来自 Config 的 unclaimedWarnSeconds；
  // 缺省 / 非法值由 notice 内部按 180 / 0 兜底）。Config 校验过的值在 apply 时已就绪。
  const postExecuteNoticeDisposer = installPostExecuteNotice(ctx, {
    unclaimedWarnSeconds: config?.unclaimedWarnSeconds,
    reRemindSeconds: config?.reRemindSeconds,
    reRemindMax: config?.reRemindMax,
  })

  // ── 2. 观察最终结果：识别「注入导致工具拒收」并给出归因 ──
  //
  // 【A 类修复批次 W7 · B1 闭环】W3 已让 installResultDiagnostics 保存 ctx.on 的
  // 返回值并**返回 disposer**（摘 tools/result 监听、幂等、ctx.on 未返回 off 时安全
  // no-op），但旧生产接线丢弃返回值 → 主动卸载路径上监听器摘不掉。此处接住 disposer，
  // 交给下方「卸载接线」块并入既有 ctx.effect 清理闭包。
  const resultDiagnosticsDisposer = installResultDiagnostics(ctx)

  // ── 卸载接线（W4-26 + W7 B1）：委派后提示 + 结果诊断两个 disposer 合并为同一个
  //    ctx.effect 清理闭包 —— 不新增 ctx.effect 调用，test.mjs [44] 的 effect 计数
  //    契约 6 / 10 / 5 保持不变。──
  if (typeof postExecuteNoticeDisposer === 'function' && typeof ctx.effect === 'function') {
    try {
      ctx.effect(() => () => {
        postExecuteNoticeDisposer()
        resultDiagnosticsDisposer()
      }, 'team-preflight: post-execute notice')
    } catch {
      // effect 登记失败（INACTIVE_EFFECT 等）：立刻回收两个监听器，绝不泄漏。
      try { postExecuteNoticeDisposer() } catch { /* ctx 已销毁：监听器本就不在 */ }
      try { resultDiagnosticsDisposer() } catch { /* 同上 */ }
    }
  }

  // ── 3. 注册只读自检工具 ──
  // inject: ['tools'] 保证执行到这里时工具服务已就绪，因此失败不再静默：
  // 注册异常会让插件加载报错，便于在启动日志里看到，而不是悄悄消失。
  // 【档位路由显式化 2026-11-27】透传插件配置（config.tierPolicy：具名档位的策略表，
  // 缺省 {} → registerTools 内部回退 defaultTierPolicy()，行为与旧单参调用逐字兼容）。
  registerTools(ctx, config)

  // ── 4. 系统提示：引导模型在并发派发前先问用户 ──
  installConcurrencyPrompt(ctx)

  // ── 4b. /tier 会话级命令（【变更 2026-11-27 档位命令】）──
  // 官方 commands 服务注册 /tier：会话内随时切换 / 查看 / 撤销子代理档位。
  // commands 缺失或注册抛错 → 静默降级（注册抛错 warn 一次），绝不影响插件加载；
  // 不登记 ctx.effect / 不新增 ctx.on（test.mjs [44] 的 fakeCtx 基线 = 6 不变）。
  installTierCommand(ctx, config)

  // ── 4c. /dispatch 会话命令（【变更 2026-11-30 v1.0.0】）──
  // 用户主动敲 /dispatch <任务描述>（别名 /parallel、/team、/cc）即启动 plan-first
  // 并发流程：评分后经 commands.execute('/plan …') 进入计划模式，计划批准即授权。
  // 最小装配：只注册命令，不写并发确认、不切模型、不登记 ctx.effect / ctx.on
  // （effect 计数契约与 [44] 6/5 不变）；commands 缺失 / 注册抛错都静默降级。
  installDispatchCommand(ctx)

}

/**
 * 拦截面装配（W4-24）：并发闸 / 计划闸 / 进度闸 / 派发闸 / 完成提醒 / 生命周期 / 卡死看门狗。
 * 由 apply 调用；函数体逐字取自原 apply 的第 5–8 步（注释一并保留）。
 * ⚠️ 卸载接线（ctx.effect）与 effect 计数契约在本段内，不得拆散到别处。
 * @param {object} ctx cordis context
 * @param {object} config 插件配置（dispatchGate / lifecycle / stuckWatcher 等）
 */
function installGates(ctx, config) {
  // ── 5. 并发确认闸：把上面那句软提示变成硬闸 ──
  //
  // 第 4 步的 systemPrompt 只是"建议"，实测拦不住——模型完全可以直接并发派发。
  // 本闸订阅 subagent/start 与 subagent/end 维护「当前在跑的子代理数」，
  // 在 tools/execute 里：已有子代理在跑 + 本会话未确认 → 拒绝。
  // 串行派发（等前一个结束再派下一个）不受影响。
  //
  // ⚠️ R2-04：必须**接线**清理函数。早先直接 `installConcurrencyGate(ctx)` 丢弃返回值，
  // 导致 gate.mjs 的 confirmedSessions.clear() 永不执行，
  // 确认状态跨插件重载泄漏（重载后未确认会话的第 2 路被残留确认放行）。
  const disposeConcurrencyGate = installConcurrencyGate(ctx)

  // ── 5b. plan-first 并发闸（【变更 2026-11-27 plan-first】）──
  //
  // 宿主装了官方 plan mode（ctx.get('planMode')）时，并发确认卡会先引导模型
  // /plan → exit_plan_mode 提交；本监听器在提交成功后把「计划批准（含解析出的
  // 并发路数）」写进 plan-gate.mjs 的内存表，suggest_concurrency 下次调用即按
  // 批准放行（不再弹旧卡）。计划路数 ≥ 2 时顺带 markConcurrencyConfirmed，
  // 与上面第 5 步的并发闸共用同一条授权通道。旧宿主无 planMode → 本监听器
  // 对非 exit_plan_mode 的执行直通 next()，行为不变。
  // 卸载接线：disposer 并入下方既有 ctx.effect（fakeCtx 基线 = 6 不变）。
  const disposePlanGate = installPlanGate(ctx)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => disposeConcurrencyGate)
  } else {
    // 环境无 effect 服务（老宿主/测试替身）：至少不留未捕获的清理函数，
    // 并如实告警——静默丢弃正是 R2-04 的成因。
    ctx.logger?.warn?.('[team-preflight] ctx.effect unavailable; concurrency gate cleanup not registered')
  }

  // ── 6. 进度面板硬闸：真并发但本轮没建 todo → 拦 ──
  //
  // 第 5 步的并发闸管「有没有确认并发数」，本闸管「有没有让用户看到进度」。
  // 两者并列、互相独立。注册顺序上并发闸在前：先让用户确认更根本的并发数，
  // 再要求建进度面板。
  //
  // 判据（先取证再定，见 lib/todo-gate.mjs 头注释）：
  //   todo_write 会同步 append 'todo/write' 会话事件，todos 投影在 turn/start 重置，
  //   因此「本轮是否写过 todo」是精确可观测的硬信号，不需要时序猜测。
  //
  // 只拦真并发（已有子代理在跑）：单路派发不需要进度面板，且允许"先派一个探索、再规划"。
  const disposeTodoGate = installTodoGate(ctx)
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => disposeTodoGate)
  } else {
    ctx.logger?.warn?.('[team-preflight] ctx.effect unavailable; todo gate cleanup not registered')
  }

  // ── 6b. 派发硬闸：没建共享任务 + 没让子代理领取 = 不许派发（X4）──
  //
  // 第 5 步管「并发数是否已确认」、第 6 步管「有没有给用户看进度」，
  // 本闸管「有没有先建共享任务，并让子代理去 claim」。订阅 session/event 的
  // team/mode、team/task 与 turn/start 维护 unclaimed / reserved 状态，
  // 在 tools/execute 里拦截 subagent / subagent_* / spawn_teammate。
  //
  // ⚠️ 清理接线：本闸的 disposer **与完成提醒的 disposer 合并到同一个 ctx.effect**
  // 登记（见第 7 步）。原因：test.mjs [44] 与 test-functional F14 把 apply 登记的
  // effect 数钉死为 6（投影 + 并发闸 + 进度闸 + 完成提醒 + 卡死看门狗 + 委派后提示 disposer）。
  // 若为派发闸再单独登记一个 effect 会把基线从 6 变成 7 而变红；合并后清理照常执行，
  // effect 计数契约不变（两条用例仍全绿）。
  const disposeDispatchGate = installDispatchGate(ctx, config?.dispatchGate ?? {})

  // ── 7. 完成即记录：子代理结束后提醒主 agent 更新 todo ──
  //
  // 前面两步都是"要求"：第 4 步写进 systemPrompt，第 6 步在派发时拦。
  // 但它们都只管"派发前有没有建面板"，管不到"子代理完成后有没有更新"。
  //
  // 官方层面**没有**任何自动回写机制（已从 app.asar 全文确认：
  // todo 投影只认 todo/write 与 turn/start，整个插件里 subagent 出现 0 次），
  // 所以只能由主 agent 主动调 todo_write。
  //
  // 本模块订阅 subagent/end，把「谁结束了 / 结束原因 / 最后一条回复摘要」
  // 这些**可验证的事实**在下次 post-execute 时注入给主 agent，
  // 由主 agent 自己决定怎么写。插件不替它猜，避免制造幻觉。
  const disposeCompletionReminder = installCompletionReminder(ctx)

  // ── 7b. 数据生命周期：启动扫一遍 + 每 24h 一次（D4，任务-97）──
  // 只登记 unref 的 setTimeout/setInterval（后台执行、不阻塞加载，也不阻塞进程退出）；
  // 无落盘根（测试 argv / 未重定向 DSH_TP_HOME / 空白或相对根）时返回 no-op、不建定时器。
  // ⚠️ effect 计数契约：cleanup 并入下面同一个 ctx.effect（不单独登记）——test.mjs [44]
  // 把 apply 级 effect 数钉死为 6（fakeCtx 口径），再单独登记会把基线变 7 而变红。
  const disposeLifecycleSweep = installLifecycleSweep(ctx, config?.lifecycle ?? {})

  if (typeof ctx.effect === 'function') {
    // 完成提醒 + 派发闸 + 生命周期清理 + plan-first 闸四个 disposer 合并为一个 effect（保 effect 计数契约；【变更 2026-11-27 plan-first】）。
    ctx.effect(() => () => {
      disposeCompletionReminder()
      disposeDispatchGate()
      disposeLifecycleSweep()
      disposePlanGate()
    })
  } else {
    ctx.logger?.warn?.('[team-preflight] ctx.effect unavailable; completion/dispatch/lifecycle cleanup not registered')
  }

  // ── 8. 子代理卡死只读提示（FIX16；FIX18 无进展判定）──
  //
  // 订阅 subagent/start、subagent/end 与子代理 session 的 session/event，
  // 周期检查「连续无进展时长」；超过阈值（默认 10 分钟）只 warnOnce 一次。
  // **不拦截、不改变前面任何闸的行为**。
  //
  // 提示通道说明：项目里唯一能把提醒送进 parent 上下文的既有通道是
  // tools/post-execute 返回 additionalContexts，但该钩子只在某个 agent
  // 执行工具时触发、注入对象是当前 agent，无法在定时器触发时定向注入指定
  // parent；官方 agent.inject() 属 live-agent 运行时内部能力（公开 Agent
  // 接口只声明 id），本插件不依赖。因此按 FIX16 约定退化为 warnOnce 日志
  // （详见 lib/stuck.mjs 头注释与验证报告）。
  //
  // 配置来自 apply 的第二个参数：支持 `{ stuckWatcher: {...} }`、`{ stuck: {...} }`
  // 或直接平铺 `{ stuckIdleMs, stuckRunMs, stuckCheckMs, orphanRunMs, enabled }`
  // （stuckRunMs 仅为向后兼容别名，两者都配时以 stuckIdleMs 为准）；缺省全部用保守默认值。
  const stuckConfig = config?.stuckWatcher ?? config?.stuck ?? config ?? {}
  const stuckWatcherDisabled = stuckConfig?.enabled === false
  const disposeStuckWatcher = installStuckWatcher(ctx, stuckConfig)
  // FIX17 §6.7：disabled 时 installStuckWatcher 返回 no-op，若仍登记 ctx.effect
  // 会让插件看起来多装了一个「什么都不做」的清理函数（apply 的 effect 数 +1）。
  // 因此 disabled 时完全跳过 effect 登记，与「未安装看门狗」的 effect 数一致。
  if (!stuckWatcherDisabled) {
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => disposeStuckWatcher)
    } else {
      ctx.logger?.warn?.('[team-preflight] ctx.effect unavailable; stuck watcher cleanup not registered')
    }
  }
}
