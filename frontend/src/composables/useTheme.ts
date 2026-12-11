import { computed, ref, watch } from 'vue'
import { STORAGE_KEYS } from '@/storage-keys'
import { readItem, writeItem } from '@/lib/safeStorage'

export type ThemeMode = 'light' | 'dark' | 'system'

const STORAGE_KEY = STORAGE_KEYS.appThemeMode

/**
 * 在**模块作用域**里跑（`const mode = ref(readStored())`），也就是
 * `main.ts` 的 `app.mount()` 之前。存储被禁用时 `localStorage.getItem`
 * 本身会抛 —— 那一抛就没有界面了，连「出错了」都画不出来。所以走
 * `safeStorage`：读不到就按**暗色**处理。
 *
 * 缺省是 dark 不是 system。PRODUCT.md：「为凌晨三点设计。暗色是主场景
 * 不是可选项」——而 `system` 对大多数首次运行就是浅色。跟随系统仍然是
 * 一个显式可选档，只是不再是那个不选就落进去的档。
 */
function readStored(): ThemeMode {
  const v = readItem('local', STORAGE_KEY)
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'dark'
}

function systemPrefersDark(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
}

const mode = ref<ThemeMode>(readStored())
const systemDark = ref(systemPrefersDark())

function resolve(m: ThemeMode): 'light' | 'dark' {
  if (m === 'system') return systemDark.value ? 'dark' : 'light'
  return m
}

function apply() {
  const resolved = resolve(mode.value)
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dark', resolved === 'dark')
  document.documentElement.style.colorScheme = resolved
}

// Module-level wiring: one media-query listener and one persistence watcher
// for the whole app, not one per component that happens to call useTheme().
if (typeof matchMedia !== 'undefined') {
  const mq = matchMedia('(prefers-color-scheme: dark)')
  const onChange = (e: MediaQueryListEvent) => { systemDark.value = e.matches }
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
}

watch(mode, (m) => {
  writeItem('local', STORAGE_KEY, m)
  apply()
})

watch(systemDark, () => {
  if (mode.value === 'system') apply()
})

/**
 * Theme mode with a persisted choice.
 *
 * The choice is a tri-state (light / dark / system) rather than a boolean:
 * someone who never touches the switch should follow the OS, and someone who
 * does should not be overridden by it.
 */
export function useTheme() {
  const resolved = computed(() => resolve(mode.value))

  function setMode(m: ThemeMode) {
    mode.value = m
  }

  function toggle() {
    setMode(resolved.value === 'dark' ? 'light' : 'dark')
  }

  return { mode, resolved, setMode, toggle, apply }
}

/** Apply the stored theme before the first paint — a flash of the wrong theme is worse than no theme. */
export function initTheme() {
  apply()
}
