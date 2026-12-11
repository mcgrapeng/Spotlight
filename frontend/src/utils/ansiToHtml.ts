/**
 * ANSI SGR → HTML span converter. Preserves pod-supplied colors in display.
 *
 * Output:
 *   html  — escape-safe HTML, wraps runs of colored text in <span class="...">
 *   plain — same text with all escapes stripped, for export/copy/search
 *
 * Safety: v-html only ever sees `<span class="STATIC_NAME">…</span>` — class
 * names come from a fixed map, never from the input. User text goes through
 * escapeHtml. Non-SGR escapes (cursor moves, screen clears, etc.) are dropped
 * because they have no HTML equivalent and would just be noise in copy.
 */

// ANSI 前景色 → 语义类名（值在 main.css 的 --ansi-* 里，两个主题各一套）。
//
// **这张表以前写死的是 Tailwind 色阶，而那是按亮色卡片背景标定的。** 暗色主题
// 是后来加的（main.css 的 .dark 注释记着这件事），表没跟着重标 —— 于是暗色日志
// 舞台上 8 个颜色里 7 个不过 AA：
//
//   30/90 text-gray-600    #4B5563  1.96:1
//   37/97 text-gray-900    #111827  1.02:1   ← 默认白，暗色下等于隐形
//   34/94 text-blue-800    #1E40AF  1.70:1
//   35/95 text-fuchsia-700 #A21CAF  2.35:1
//   36/96 text-cyan-700    #0E7490  2.77:1
//   32/92 text-green-700   #15803D  2.96:1
//   33/93 text-yellow-700  #A16207  3.02:1
//   31/91 text-red-600     #DC2626  3.07:1
//
// 这不是理论风险：真实集群里 `fab-agent-openmes` 的 composer 进度点用了 621 次
// 码 90（2.56:1），另有一行用码 37（1.02:1）。后端**故意**保留 ANSI
// （log_parser.py:27），所以这些类名真的会落到 bg-background 上。
//
// **为什么是 CSS 变量而不是两套色阶。** 写死色阶意味着每加一个主题就要回来
// 重标一次，而这次漂移正是因为没人回来。变量让颜色跟着主题走，两个主题各
// 标一次，值都在 main.css 里对着各自的三个表面（background / card / muted）
// 过 4.5:1 —— 实测最差的那个是 muted。
//
// **black / white 不是色相，是终端的默认前景两端。** 所以它们映射到
// `--foreground` / `--muted-foreground`，跟着主题翻转：暗色下 white 是亮的，
// 亮色下 white 是近黑的（终端在浅色主题下就是这样）。字面保持「白是白」会
// 让暗色下 1.02:1、亮色下 white 比 black 还暗。
//
// **ANSI 背景色整体不渲染。** 终端的背景色块在日志面板里没有信息价值 ——
// 行级严重度已经有左缘那 3px 的轨在说（它编码的是每一行的严重度，不是 ANSI
// 的装饰）。而且同一个 run 同时设 fg 和 bg 时（真实数据里就有 `\x1b[37;44m`），
// 任何 alpha 下 fg 落在自己的 bg 上都过不了 4.5：实测上限是 3.98:1（alpha
// 0.10），再往上只会更差，而 alpha 低于 0.10 时色带本身就看不出来。所以
// bg 全部丢弃，只保留 fg。
const FG: Record<number, string> = {
  30: 'text-ansi-black', 31: 'text-ansi-red', 32: 'text-ansi-green', 33: 'text-ansi-yellow',
  34: 'text-ansi-blue', 35: 'text-ansi-magenta', 36: 'text-ansi-cyan', 37: 'text-ansi-white',
  90: 'text-ansi-black', 91: 'text-ansi-red', 92: 'text-ansi-green', 93: 'text-ansi-yellow',
  94: 'text-ansi-blue', 95: 'text-ansi-magenta', 96: 'text-ansi-cyan', 97: 'text-ansi-white',
};

// ponytail: ESC + [ + params + final byte. Matched with `m`/anything-else branch
// downstream — non-SGR escapes are dropped (they're terminal control, not
// visual formatting, and HTML has no equivalent).
const ANSI_RE = /\x1b\[([0-9;]*)([a-zA-Z])/g

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export interface AnsiParts {
  html: string
  plain: string
}

// ponytail: module-level WeakMap cache keyed by LogLineOut. A batch of 500
// lines used to pay 500 parse passes; now the second render of the same line
// is a single WeakMap lookup. Entries auto-GC when the line drops out of the
// ring buffer — no manual eviction needed. Module-level so the cache survives
// LogViewer unmount/remount (component-instance scope would lose every entry
// on tab switch).
type LineWithContent = { content: string }
const ansiCache = new WeakMap<LineWithContent, AnsiParts>()

/**
 * Cached ANSI→HTML lookup. Use this in the render hot path instead of calling
 * `ansiToHtml(line.content)` — the WeakMap eliminates re-parsing the same line on
 * subsequent renders. Returns `{ html, plain }`.
 */
export function getAnsiFor(line: LineWithContent): AnsiParts {
  const hit = ansiCache.get(line)
  if (hit !== undefined) return hit
  const fresh = ansiToHtml(line.content)
  ansiCache.set(line, fresh)
  return fresh
}

export function ansiToHtml(input: string): AnsiParts {
  if (!input) return { html: '', plain: '' }

  let html = ''
  let plain = ''
  let bold = false
  let fg: string | null = null
  let openCls: string | null = null

  const stateCls = (): string | null => {
    const parts: string[] = []
    if (bold) parts.push('font-bold')
    if (fg) parts.push(fg)
    return parts.length ? parts.join(' ') : null
  }

  const setSpan = (cls: string | null) => {
    if (openCls === cls) return
    if (openCls !== null) html += '</span>'
    if (cls !== null) html += `<span class="${cls}">`
    openCls = cls
  }

  const emit = (text: string) => {
    if (!text) return
    // A lone ESC with no `[` never matches ANSI_RE; strip the control char so
    // copy/search never sees it — "all escapes stripped" is this module's contract.
    text = text.replace(/\x1b/g, '')
    if (!text) return
    setSpan(stateCls())
    html += escapeHtml(text)
    plain += text
  }

  let last = 0
  ANSI_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ANSI_RE.exec(input)) !== null) {
    emit(input.slice(last, m.index))
    if (m[2] === 'm') {
      // ponytail: empty param (`\x1b[m`) is the same as `\x1b[0m` per ECMA-48
      const params = m[1] === '' ? '0' : m[1]
      for (const raw of params.split(';')) {
        const code = Number(raw)
        if (code === 0) { bold = false; fg = null }
        else if (code === 1) bold = true
        else if (code === 22) bold = false
        else if (code === 39) fg = null
        else if (FG[code]) fg = FG[code]
        // 背景色（40-47 / 100-107）与 49（默认背景）故意不处理：见上面 FG 表
        // 上方那段「ANSI 背景色整体不渲染」。unknown codes（blink、underline、
        // 256-color、truecolor…）同样忽略。
      }
    }
    // non-SGR (e.g. \x1b[2J, \x1b[H) — drop; no HTML equivalent
    last = m.index + m[0].length
  }
  emit(input.slice(last))
  setSpan(null) // close any open span

  return { html, plain }
}
