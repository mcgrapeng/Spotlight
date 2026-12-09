import { onBeforeUnmount, onMounted, ref } from 'vue'

export type ShortcutHandler = (e: KeyboardEvent) => void

export interface Shortcut {
  /** Sequence like "g p" or single key "?" — case-insensitive */
  combo: string
  /** Human-readable label */
  label?: string
  handler: ShortcutHandler
  /** When true, prevents the default browser action */
  preventDefault?: boolean
  /** Disable when an input/textarea/contenteditable is focused */
  ignoreInInputs?: boolean
}

/**
 * True while a dense keyboard region owns the keyboard.
 *
 * The log viewer is such a region: it binds `g` to "jump to the next
 * error", `p` to "pause the stream", `j`/`k` to line jumps. The global
 * registry binds `g` as a PREFIX for `g d` / `g p` / `g n` / `g e` /
 * `g f` (quick navigation).
 *
 * Both registries listen on the document, so before this flag existed a
 * reader who pressed `g` (jump to next error) and then `p` (pause) was
 * navigated to the Pods list — `g p` is a registered combo, and it fired.
 *
 * The region claims the keyboard, so the global registry stops arming
 * its prefixes while it holds it. Single-key globals (⌘J) keep working.
 */
export const keyboardRegionClaimed = ref(false)

export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  const tag = el.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (el.isContentEditable) return true
  return false
}

/**
 * 这个 keydown 是不是输入法组合中的一次。
 *
 * 中文/日文/韩文用户用拼音或五笔输入时，**每一次按键都是一次组合的中间
 * 状态**，而不是一个字母：
 *
 *   - 敲 `w` `e` `b` 选「web」，期间 `e.key` 是 `Process`（Chromium）而不是
 *     `'e'`；
 *   - 确认候选词时按的 `Enter` / 空格，`e.key` 仍然是 `Process` 或原字符，
 *     但 `e.isComposing` 为 true —— 它是「上屏」，不是「提交」。
 *
 * 不拦住这一类的话：日志面板的 `e`（只看待处理）/ `p`（暂停流）/ `c`（清屏）
 * 会在用户打「web」的时候直接触发；命令面板的 Enter 会在选词时直接跳走。
 * 而这个产品的搜索框、命令面板、AI 提问框全是中文用户的主路径。
 *
 * `keyCode === 229` 是老式但仍然必要的后备：部分输入法（尤其 Windows 上的
 * 第三方 IME）在组合期间 `isComposing` 是 false 而 keyCode 恒为 229。W3C
 * 把它标为 deprecated，但 MDN 明确说「有些 IME 仍然只报这个」。
 */
export function isComposingEvent(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229
}

/**
 * Global keyboard shortcut registry.
 *
 * Two-key sequences (e.g. "g d") use a 1.5s timeout between presses.
 * Single-key shortcuts (e.g. "/", "?") fire immediately.
 */
export function useKeyboardShortcuts(shortcuts: () => Shortcut[]) {
  let prefix: string | null = null
  let prefixTimer: ReturnType<typeof setTimeout> | null = null
  const PREFIX_TIMEOUT_MS = 1500

  function normalize(e: KeyboardEvent): string {
    const parts: string[] = []
    if (e.ctrlKey || e.metaKey) parts.push('mod')
    if (e.shiftKey) parts.push('shift')
    if (e.altKey) parts.push('alt')
    const k = e.key === ' ' ? 'space' : e.key.toLowerCase()
    parts.push(k)
    return parts.join('+')
  }

  /** 这个按键是不是某个两键序列的首键（重复它只是重新武装，无害）。 */
  function twoKeyPrefixArmed(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false
    return shortcuts().some(
      (s) => s.combo.includes(' ') && s.combo.split(' ')[0]!.toLowerCase() === e.key.toLowerCase(),
    )
  }

  function handleKeydown(e: KeyboardEvent) {
    // 输入法组合中的按键不是快捷键（见 isComposingEvent）。放最前面：组合期间
    // 的 Enter 是「上屏」，不是任何东西的确认键。
    if (isComposingEvent(e)) return
    // 长按会连发。⌘J / g d / ⌘K 都是「按一次做一件事」：按住不放会连发
    // （⌘K 反复开关面板、⌘J 反复重置 AI 面板）。前缀键（g）不拦 —— 它只是
    // 武装一个待定的序列，重复无害。
    if (e.repeat && !twoKeyPrefixArmed(e)) return
    const list = shortcuts()
    const k = normalize(e)
    const keyOnly = e.key.toLowerCase()

    // Two-key mode: if we have a pending prefix, try to match "prefix key"
    if (prefix) {
      // A modifier chord is not a prefix continuation. `g` then ⌘J must
      // still reach the ⌘J binding, so drop the prefix and fall through to
      // the single-key match instead of returning.
      if (e.ctrlKey || e.metaKey || e.altKey) {
        prefix = null
        if (prefixTimer) clearTimeout(prefixTimer)
      } else {
        const combined = `${prefix} ${keyOnly}`
        const match = list.find((s) => s.combo.toLowerCase() === combined)
        prefix = null
        if (prefixTimer) clearTimeout(prefixTimer)
        if (match) {
          if (isTypingTarget(e.target)) return
          // The region claimed the keyboard after the prefix was armed
          // (the pointer moved into the log viewer). The sequence still
          // belongs to the global registry, but the reader is now typing
          // into a dense surface — do not navigate them out of it.
          if (keyboardRegionClaimed.value) return
          if (match.preventDefault ?? true) e.preventDefault()
          match.handler(e)
          return
        }
        // The second key matched no sequence. It must not be swallowed:
        // a single-key shortcut (or another region) may still want it.
        // Fall through to the single-key match below.
      }
    }

    // First char of a possible two-key sequence
    const twoKeyMatch = list.find((s) => s.combo.includes(' '))
    if (twoKeyMatch && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const first = twoKeyMatch.combo.split(' ')[0].toLowerCase()
      if (first === keyOnly) {
        if (isTypingTarget(e.target)) return
        // A dense region (the log viewer) owns the keyboard while it is
        // active: `g` is "jump to next error" there, and arming the global
        // prefix would turn the next letter into a navigation.
        if (keyboardRegionClaimed.value) return
        if (twoKeyMatch.preventDefault ?? true) e.preventDefault()
        prefix = first
        prefixTimer = setTimeout(() => { prefix = null }, PREFIX_TIMEOUT_MS)
        return
      }
    }

    // Single-key match
    const match = list.find((s) => s.combo.toLowerCase() === k)
    if (!match) return
    if (match.ignoreInInputs !== false && isTypingTarget(e.target)) return
    if (match.preventDefault ?? true) e.preventDefault()
    match.handler(e)
  }

  onMounted(() => window.addEventListener('keydown', handleKeydown))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleKeydown)
    if (prefixTimer) clearTimeout(prefixTimer)
  })
}
