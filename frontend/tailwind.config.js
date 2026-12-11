/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  // hover 变体只在真的能悬停的设备上生效。
  //
  // 之前全站 116 处 `hover:` 生成的规则里，只有侧栏轨那一族（main.css 手写的）
  // 包在 `(hover: hover) and (pointer: fine)` 里 —— 其余 36 条 `:hover` 是裸的。
  // iOS 把「点一下」当成一次 sticky hover（点完按钮底色留在那儿），Android 上
  // 则完全不触发。这个开关让 Tailwind 自己给**每一条** `hover:` 套上门禁，
  // 不用逐处改写类名。
  //
  // `group-hover:` 不受影响（它是 `.group:hover &`，由 group 变体生成，不走
  // pseudoVariants 那张表）—— 全站只有 5 处，且都是无害的。需要门禁的 hover
  // 家族仍写在 main.css。
  future: {
    hoverOnlyWhenSupported: true,
  },
  content: [
    './index.html',
    './src/**/*.{vue,js,ts,jsx,tsx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '1rem',
      screens: { '2xl': '1400px' },
    },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
          bg: 'hsl(var(--success-bg))',
          border: 'hsl(var(--success-border))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          foreground: 'hsl(var(--warning-foreground))',
          bg: 'hsl(var(--warning-bg))',
          border: 'hsl(var(--warning-border))',
        },
        error: {
          DEFAULT: 'hsl(var(--error))',
          foreground: 'hsl(var(--error-foreground))',
          bg: 'hsl(var(--error-bg))',
          border: 'hsl(var(--error-border))',
        },
        info: {
          DEFAULT: 'hsl(var(--info))',
          foreground: 'hsl(var(--info-foreground))',
          bg: 'hsl(var(--info-bg))',
          border: 'hsl(var(--info-border))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar-background))',
          foreground: 'hsl(var(--sidebar-foreground))',
          border: 'hsl(var(--sidebar-border))',
          accent: 'hsl(var(--sidebar-accent))',
          ring: 'hsl(var(--sidebar-ring))',
        },
        // ANSI 前景色 —— pod 日志里自带的颜色，值在 main.css 的 --ansi-*。
        // utils/ansiToHtml.ts 只产出 `text-ansi-*` 这八个类名。
        //
        // 全部包在 hsl() 里：`--ansi-black` / `--ansi-white` 存的是
        // `var(--muted-foreground)` / `var(--foreground)`，而那两个是**裸三元组**
        // （`240 5% 32%`），所以 `hsl(var(--ansi-black))` 展开成
        // `hsl(240 5% 32%)` —— 合法。反过来，如果哪天有人把某个 --ansi-*
        // 写成 `hsl(var(--warning))`（完整颜色值，像 --lamp-ink 那样），
        // 这里的 hsl() 就会变成 `hsl(hsl(...))` 而失效。改值时保持裸三元组。
        ansi: {
          black: 'hsl(var(--ansi-black))',
          red: 'hsl(var(--ansi-red))',
          green: 'hsl(var(--ansi-green))',
          yellow: 'hsl(var(--ansi-yellow))',
          blue: 'hsl(var(--ansi-blue))',
          magenta: 'hsl(var(--ansi-magenta))',
          cyan: 'hsl(var(--ansi-cyan))',
          white: 'hsl(var(--ansi-white))',
        },
      },
      borderRadius: {
        // ponytail: 圆角收成三档，一个尺寸一个名字。
        //   sm   6px  微元素（徽章 / kbd / chip）
        //   md   8px  控件（按钮 / 输入 / 下拉 / tab）
        //   card 12px 承载面（卡片 / 面板 / 浮层）
        //
        // 之前 `rounded` / `md` 同为 8px、`lg` / `xl` / `2xl` / `card` 同为
        // 12px —— 六个名字、三个值。实测源码里 57 处 rounded-md、37 处
        // rounded-sm、17 处裸 rounded、8 处 rounded-card、5 处 rounded-lg：
        // 写的人以为每个名字不一样，而每个读到它的人都要查一次配置才知道
        // 多大。fontSize 那段已经为 `2xs` 写过同一件事（「一个尺寸两个名字，
        // 代价是每个读到 text-2xs 的人都要查一次配置」）—— borderRadius 当时
        // 只描述了历史，没收口。
        //
        // 删掉三个 12px 别名和 DEFAULT 这个 8px 别名。`rounded-full`（药丸 /
        // 圆点）不在这个体系里，它是 Tailwind 自带的。
        sm: 'calc(var(--radius) - 2px)',
        md: 'var(--radius)',
        card: 'var(--radius-card)',
      },
      minHeight: {
        // ponytail: Tailwind 3.4 的 minHeight 里**没有** dvh（它只在 height /
        // maxHeight / inset 里），而 `min-h-screen` 是 100vh —— iOS Safari 上
        // 那是「地址栏收起时」的高度，页面会比可视区域高出一截。
        //
        // main.css 早就把 body 换成了 `min-height: 100dvh`（注释写明了理由），
        // Pod 列表 / Pod 详情 / AI 面板算高度时也都在用 dvh，但外壳、登录页
        // 和 App.vue 的 fatal 屏这三处漏了，还是 min-h-screen。
        //
        // 所以这里把 dvh 补进 minHeight，让 `min-h-dvh` 存在；`min-h-screen`
        // 不动（Tailwind 自带的，全项目零引用后自然消失）。
        dvh: '100dvh',
      },
      fontFamily: {
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        // ponytail: 2xs 这个档位没了。
        //
        // 它原来是 11px，全项目 76 处用到，其中大量是中文（「Running
        // 258」「1 未就绪」「最近 1h」）—— 11px 中文字笔画粘连，抬到了
        // 12px。抬完之后它和 xs 一模一样：两个名字，一个尺寸。
        //
        // 一个尺寸两个名字，代价是每个读到 `text-2xs` 的人都要查一次
        // tailwind.config.js 才知道它多大 —— 而答案总是「跟 xs 一样」。
        // 于是全项目 70 处改成 text-xs，配置里删掉这一档。改的是名字，
        // 不是像素：两档都是 12px/16px，渲染结果一个像素都不动。
        //
        // rem 而非 px：用户在浏览器里把默认字号调大（「大」= 20px）时，
        // 这里的字必须跟着大。实测之前全是 px 硬值，root 从 16px 改到 32px
        // 时 12/13/14px 一个像素都不动 —— 用户的字号偏好对整个应用零效果
        // （WCAG 1.4.4）。rem 在 root=16px 时渲染出完全相同的像素值，
        // 默认观感不变。
        //
        // line-height 用 rem 而不是倍数：倍数会跟着 font-size 等比放大，
        // 而固定行高能让大字号下表格仍然扫得动。
        xs: ['0.75rem', '1rem'],            // 12px / 16px @ root 16
        sm: ['0.8125rem', '1.125rem'],      // 13px / 18px
        base: ['0.875rem', '1.25rem'],      // 14px / 20px
        lg: ['1rem', '1.5rem'],             // 16px / 24px
        xl: ['1.25rem', '1.75rem'],         // 20px / 28px
        '2xl': ['1.625rem', '2rem'],        // 26px / 32px
        '3xl': ['2.125rem', '2.5rem'],      // 34px / 40px
        '4xl': ['2.75rem', '3rem'],         // 44px / 48px
      },
      boxShadow: {
        xs: '0 1px 2px 0 rgba(0, 0, 0, 0.04)',
        sm: '0 1px 3px 0 rgba(0, 0, 0, 0.04), 0 1px 2px -1px rgba(0, 0, 0, 0.03)',
        DEFAULT: '0 2px 6px -1px rgba(0, 0, 0, 0.05), 0 1px 3px -1px rgba(0, 0, 0, 0.04)',
        md: '0 6px 16px -2px rgba(0, 0, 0, 0.06), 0 2px 6px -2px rgba(0, 0, 0, 0.04)',
        lg: '0 12px 24px -4px rgba(0, 0, 0, 0.08)',
      },
      keyframes: {
        // ponytail: 新到的 ERROR 行闪一次。这条方向文档承诺过
        // （「动效只在数据到达时发生」），但一直没实现 —— SSE 推来一条新
        // 错误，它和历史行长得一模一样，读者不知道自己错过了什么。
        // 用 error 的背景色闪一下，400ms 后回到透明。
        'log-flash': {
          from: { backgroundColor: 'hsl(var(--error) / 0.25)' },
          to: { backgroundColor: 'transparent' },
        },
        // ponytail: 数字变了的时候，它自己动一下。
        //
        // 仪表盘每分钟刷新一次，刷新完 21,320 变成 3,200 —— 48px 的主位
        // 数字直接换掉，没有任何动静。凌晨三点盯着这块屏的人很可能根本
        // 没注意到数字变了，于是以为「还是 21,320」。
        //
        // 200ms 的淡入 + 2px 上移，不做滚动计数（夜里看数字滚很吵）。
        'value-in': {
          from: { opacity: '0', transform: 'translateY(2px)' },
          to: { opacity: '1', transform: 'none' },
        },
        // ponytail: 删掉了 `gradient-rotate` 和 `accordion-down` / `accordion-up`。
        //
        // 三个都是死的：`gradient-rotate` 全项目零引用；accordion 那两个引用
        // `--radix-accordion-content-height`，而这个项目用的是 reka-ui（变量名
        // 是 `--reka-*`），就算有人用 `animate-accordion-down` 也拿不到高度。
        //
        // 死 keyframes 的代价不是体积，是误导：下一个人看到 `gradient-rotate`
        // 会以为界面里有东西在转，看到 accordion 会以为手风琴是动画的 —— 而
        // `log-flash` 恰恰就是「定义了却没人用」了三轮才接上的（见上面）。
      },
      animation: {
        'log-flash': 'log-flash 400ms var(--ease)',
        'value-in': 'value-in 200ms var(--ease)',
      },
    },
  },
  // ponytail: tailwindcss-animate 之前没装，但 DialogContent / PopoverContent /
  // SheetContent 全在用 `animate-in` / `fade-in-0` / `zoom-in-95` —— 那些类
  // 在构建产物里命中数为 0，所有浮层都是硬切。插件装上后这些类才真正存在。
  // 注意：自定义变体不能和 `group-hover` 链式组合 —— `can-hover:group-hover:`
  // 会被 Tailwind 当成裸的 `group-hover`，门禁整条丢失（实测产物验证）。
  // 所以需要门禁的 hover 家族（侧边栏轨的展开）直接写在 `styles/main.css`
  // 里，包在同一个 `(hover: hover) and (pointer: fine)` 媒体查询中 —— 那里
  // 有完整的理由和逐条规则。
  plugins: [require('tailwindcss-animate')],
}
