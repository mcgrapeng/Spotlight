/**
 * 日志流的状态：判别联合，不是一组布尔。
 *
 * DESIGN.md 的硬规则是「同一块面板不能同时说两种状态」，而实现里这句话
 * 靠模板的 `v-if` / `v-else-if` / `v-else` 顺序保证：
 *
 *   - 状态栏：`error` ? 断开 : `streaming` ? 实时 : 已暂停
 *   - 工具栏：暂停按钮看 `streaming`，跟随按钮看 `autoFollow`
 *   - 空态：`error` → 失败 / `lines.length === 0` → 等待或已暂停 / 否则无匹配
 *
 * 三处各写一遍顺序，三个地方就可能说出不同的话 —— 而这正是 DESIGN.md 说
 * 「事故时读者正是靠这行字判断『是我暂停的』还是『工具断了』」的那件事。
 * 把顺序收进这里之后，三处都从同一个值派生，说错就是类型错误。
 *
 * 四种状态，对应四种读者该做的事：
 *
 *   live           流在跑，读者按了暂停才会离开这个状态
 *   paused         读者自己按了暂停（`streaming === false` 且没有失败）
 *   disconnected   流断了 —— 读者没按，是工具断了。重试能恢复
 *   denied         没权限读。重试不会授予权限，所以没有「重试」按钮
 *
 * `denied` 排在 `disconnected` 前面：403 时后端给的是权限原因，而「连接已
 * 断开」会把读者引去查网络 —— 方向是错的（usePodLogs 的 end/error 分支里
 * 已经有这条判断，这里只是把它收进同一个地方）。
 */

export type LogStreamState =
  | 'live'
  | 'paused'
  | 'disconnected'
  | 'denied'

export interface LogStreamInputs {
  /** 父组件持有的流开关（与 usePodLogs 共享）。 */
  streaming: boolean
  /** 后端说的失败原因；null = 没有失败。 */
  error: string | null
  /** 403 时缺哪个权限；null = 不是权限问题。 */
  errorPermission: string | null
}

/**
 * 状态栏、工具栏、空态都读这一个值。
 *
 * 顺序即优先级，每一条都对应 DESIGN.md 的一条规则：
 *   1. 有 `errorPermission` → `denied`（重试不会授予权限，不能说成「断开」）
 *   2. 有 `error`           → `disconnected`（读者没按暂停，是流断了）
 *   3. `streaming`          → `live`
 *   4. 否则                 → `paused`（读者自己按的）
 */
export function logStreamState(input: LogStreamInputs): LogStreamState {
  if (input.errorPermission) return 'denied'
  if (input.error) return 'disconnected'
  return input.streaming ? 'live' : 'paused'
}

/**
 * 这个状态下「重试」有没有意义。
 *
 * 权限拒绝没有：重试不会授予权限。DESIGN.md 的原话是「Don't 给权限类错误配
 * 『重试』按钮」—— 而这条规则在模板里散成三处 `v-if="!errorPermission"`
 * （错误条、失败空态、…）。收成一个函数之后，漏掉一处的代价是一次类型检查
 * 而不是一次线上事故。
 */
export function canRetry(state: LogStreamState): boolean {
  return state === 'disconnected'
}

/**
 * 这个状态是不是「读者自己按了暂停」。
 *
 * 只有它配得上「已暂停」这三个字：读者没按而流断了的时候写「已暂停」是在
 * 撒谎，而读者靠这一行判断该去查网络还是该去按播放。
 */
export function isReaderPaused(state: LogStreamState): boolean {
  return state === 'paused'
}
