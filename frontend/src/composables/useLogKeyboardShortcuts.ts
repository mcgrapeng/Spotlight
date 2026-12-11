import { onBeforeUnmount, onMounted } from 'vue'
import { isComposingEvent, keyboardRegionClaimed } from './useKeyboardShortcuts'

export interface LogShortcutHandlers {
  /** 'f' or '/' — focus the search input. */
  focusSearch?: () => void
  /** Escape in the search box — blur it so keyboard shortcuts work again. */
  blurSearch?: () => void
  /** 'e' — toggle "Errors only" (minSeverity 3 ↔ 0). */
  toggleErrorsOnly?: () => void
  /** 'p' — toggle stream pause/resume. */
  togglePause?: () => void
  /** 'c' — emit clear. */
  clear?: () => void
  /** 'g' / 'G' — jump to next / prev error-or-warn line. */
  jumpError?: (dir: 1 | -1) => void
  /** 'n' / 'N' — jump to next / prev search hit. */
  jumpHit?: (dir: 1 | -1) => void
  /** 'j' / 'k' — vim-style next/prev line in displayedLines. */
  jumpLine?: (dir: 1 | -1) => void
  /** '?' — toggle shortcut help popover. */
  toggleHelp?: () => void
}

/**
 * LogViewer-scoped keyboard shortcuts.
 *
 * The shortcuts belong to the panel while the panel is on screen — not while
 * the mouse happens to be over it. The panel's own placeholder advertises `/`
 * ("聚焦搜索"), and with a hover gate that key did nothing until the reader
 * happened to move the pointer onto the log. A keyboard-only reader could
 * never reach any of them at all.
 *
 * The region claims the keyboard while it lives (see `keyboardRegionClaimed`),
 * so the global `g <letter>` navigation does not fire underneath it.
 */
export function useLogKeyboardShortcuts(
  handlers: LogShortcutHandlers,
  /** 面板根元素：焦点在它里面才算「读者在面板里」。 */
  panelEl?: () => HTMLElement | null,
) {
  const isTyping = (e: KeyboardEvent): boolean => {
    const t = e.target as HTMLElement | null
    if (!t) return false
    const tag = t.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
    if (t.isContentEditable) return true
    return false
  }

  /**
   * 焦点是不是在面板里。
   *
   * 实测：LogViewer 一挂载就 claim，而 claim 是全局布尔 —— 于是 Pod 详情页
   * 上焦点在「返回 Pod 列表」（日志面板**外**）时按 `g p` 也没反应，而同一
   * 个组合在 /nodes 上生效。读者被留在原地，且界面没说为什么。
   *
   * 改成按焦点判定后：
   *   - 焦点在面板内（搜索框、日志行、折叠行、分布条）→ claim，`g` 是
   *     「跳下一个错误」；
   *   - 焦点在面板外（返回按钮、页签、页面顶栏）→ 不 claim，`g p` 照旧导航；
   *   - 焦点在 body（什么都没聚焦，读者刚点完日志行）→ 算面板内。面板的
   *     快捷键就是为「看着日志」设计的，点完日志行就该能用。
   */
  function focusIsInsidePanel(): boolean {
    const el = panelEl?.()
    if (!el) return true // 没有传根元素：退回旧行为（挂载即 claim）
    const active = document.activeElement
    if (!active || active === document.body || active === document.documentElement) return true
    if (el.contains(active)) return true
    // 焦点在**包含本面板的那个 tabpanel** 上 → 算面板内。
    //
    // 实测：点日志区（`[role="log"]`）后 activeElement 是 reka-ui 的
    // TabsContent 包装层（`role="tabpanel" tabindex="0"`），而 LogViewer 是它的
    // **子元素** —— 严格 contains() 判成「面板外」，于是读者明明点进了日志区，
    // `e` / `f` / `g` 却全部失效（两个 e2e 因此挂）。
    //
    // 只认 role="tabpanel" 这一个条件，不能放宽成「tabindex < 0」：换页后
    // AppLayout 会把焦点放在 `main#main-content`（tabindex="-1"）上，那正是
    // 「读者还没碰面板」的时刻，放宽了 `g p` 又会死。
    const panel = active.closest?.('[role="tabpanel"]')
    return !!panel && panel.contains(el)
  }

  function onKey(e: KeyboardEvent) {
    // 先同步 claim：全局 registry 在它自己的 keydown 里读这个值，而这个
    // capture 监听器先于它跑。放在最前面 —— isTyping 会提前 return，而那时
    // 也必须先更新（焦点在搜索框里就是「在面板内」）。
    syncClaim()
    // 输入法组合中的按键不是快捷键：搜「web」时那个 `e` 是拼音，不是
    // 「只看待处理」；选词时那个 Enter 是上屏，不是任何确认。
    //
    // 放在 isTyping **之前**而不是之后：isTyping 只看焦点在不在输入框，
    // 而组合期间焦点可能在任何地方（自定义编辑器、contenteditable）。先
    // 拦住才是对的 —— 而且它不依赖焦点，所以不会误伤。
    if (isComposingEvent(e)) return
    if (isTyping(e)) {
      // Escape inside the search box: blur so keyboard shortcuts work again.
      // 修前调的是 `focusSearch`（重新聚焦）—— 注释写「clear and blur」而实现
      // 是反的，读者永远逃不出搜索框（实测：按 Esc 焦点仍锁在输入框）。
      if (e.key === 'Escape') handlers.blurSearch?.()
      return
    }
    // Mod-key combos are reserved (Cmd+F / Cmd+C copy etc. — let browser handle).
    if (e.metaKey || e.ctrlKey || e.altKey) return

    const inside = focusIsInsidePanel()

    // 焦点在面板外时，面板自己的单字母键也不该生效。面板的键没有修饰符，
    // 而读者在页头按 `p` 想的是别的事 —— 不拦的话会在他不知道的情况下
    // 暂停日志流。
    //
    // **例外：j / k。** 它们是「滚动」，不是状态切换 —— 按错了不会改变任何
    // 东西，按对了就是读者想要的那件事。实测：焦点在 `main`（刚打开页面、
    // 换页后 AppLayout 放的）时按 j / k / ArrowDown，日志 `scrollTop` 纹丝
    // 不动（10377 → 10377）。一个能滚 11000px 的面板，键盘用户要先按 22 次
    // Tab 才滚得动它。
    //
    // 其余的键（p / e / c / g / ?）会改状态或打开面板，仍然只在面板内生效。
    if (!inside && e.key !== 'j' && e.key !== 'k') return

    // 长按会重复触发。p/e/c/?/g/G 是「按一次做一件事」：按住不放会连发
    // （清空日志连发两次、帮助面板闪一下）。j/k 是 vim 式的逐行移动，
    // 重复正是想要的。
    if (e.repeat && e.key !== 'j' && e.key !== 'k' && e.key !== 'n' && e.key !== 'N') return

    switch (e.key) {
      case 'f':
      case '/':
        e.preventDefault()
        handlers.focusSearch?.()
        return
      case 'e':
        e.preventDefault()
        handlers.toggleErrorsOnly?.()
        return
      case 'p':
        e.preventDefault()
        handlers.togglePause?.()
        return
      case 'c':
        e.preventDefault()
        handlers.clear?.()
        return
      case 'g':
        e.preventDefault()
        handlers.jumpError?.(1)
        return
      case 'G':
        e.preventDefault()
        handlers.jumpError?.(-1)
        return
      case 'n':
        e.preventDefault()
        handlers.jumpHit?.(1)
        return
      case 'N':
        e.preventDefault()
        handlers.jumpHit?.(-1)
        return
      case 'j':
        e.preventDefault()
        handlers.jumpLine?.(1)
        return
      case 'k':
        e.preventDefault()
        handlers.jumpLine?.(-1)
        return
      case '?':
        e.preventDefault()
        handlers.toggleHelp?.()
        return
    }
  }

  /**
   * Claim 跟着焦点走，而不是跟着挂载走。
   *
   * 全局 registry 是在它自己的 keydown 里读 `keyboardRegionClaimed` 的，所以
   * 在这里、每一个 keydown 里现场算一次最准 —— 不用 focusin/focusout 去维护
   * 一个可能过期的镜像。
   *
   * 两个 registry 都监听 document：全局那个先注册（AppLayout 早于 LogViewer
   * 挂载），所以它先跑。顺序反了的话这里会写成同步写入——那反而会在焦点
   * 已离开面板时把 claim 留给上一次。保持「全局先跑 + 现场算」这个形状。
   */
  function syncClaim(): void {
    keyboardRegionClaimed.value = focusIsInsidePanel()
  }

  // Claim the keyboard for the region. The global registry binds `g` as
  // a navigation prefix; inside the log viewer `g` means "jump to the
  // next error", and `g p` ("go to pods") would yank the reader off the
  // pod they are debugging.
  onMounted(() => {
    document.addEventListener('keydown', onKey, true) // capture：先于全局 registry
    keyboardRegionClaimed.value = true
  })

  onBeforeUnmount(() => {
    document.removeEventListener('keydown', onKey, true)
    keyboardRegionClaimed.value = false
  })
}