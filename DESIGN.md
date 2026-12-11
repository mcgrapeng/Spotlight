---
name: Culprit
description: 一个会替你想事情的 Kubernetes 驾驶舱
colors:
  # —— 中性层：墨底 / 板面（216 色相，比中性灰多一层冷蓝）——
  # 这里的 HEX 是 main.css 渲染出的值（整数 HSL 无法精确命中任意 HEX，取最
  # 接近解，色差 ≤2/255，而对墨底的对比度与原目标完全一致）。
  #
  # 20 个值里 19 个与实现逐字相符；`cockpit-lamp` 曾是第 20 个例外（写的
  # #FFD9A8，实现是 33 100% 83% = #FFD8A8），已改成实现值。
  cockpit-dark: "#0B0E13"
  cockpit-card: "#151A23"
  cockpit-muted: "#222830"
  cockpit-ink: "#EEF1F6"
  cockpit-ink-dim: "#A6ADB9"
  cockpit-line: "#2B323B"
  cockpit-rail: "#10151E"
  cockpit-lamp: "#FFD8A8"
  # —— 信号层：状态色只在表达状态时出现 ——
  signal-ok: "#4ACF7B"
  signal-watch: "#F5B13D"
  signal-fault: "#EF6161"
  signal-info: "#5996F7"
  # —— 亮色主题下的同一套语义 ——
  daylight-ground: "#FAFAFA"
  daylight-panel: "#FFFFFF"
  daylight-ink: "#18181B"
  daylight-ink-dim: "#4E4E56"
  daylight-line: "#E4E4E7"
  daylight-ok: "#157E3C"
  daylight-watch: "#986206"
  daylight-fault: "#D32222"
  daylight-lamp: "#FFE7C2"
  # —— ANSI 前景色：pod 日志里自带的颜色（见 The Pod Color Rule）——
  # 亮 / 暗两套各自对 background / card / muted 三个表面过 4.5:1。
  # black / white 跟着主题翻转（终端默认前景的两端），所以它们不是固定 HEX。
  ansi-black: "{colors.cockpit-ink-dim}"
  ansi-red: "#E66565"
  ansi-green: "#2CA558"
  ansi-yellow: "#C7820A"
  ansi-blue: "#4B8DF7"
  ansi-magenta: "#D265D2"
  ansi-cyan: "#209DB6"
  ansi-white: "{colors.cockpit-ink}"
  daylight-ansi-black: "{colors.daylight-ink-dim}"
  daylight-ansi-red: "#D72323"
  daylight-ansi-green: "#217D43"
  daylight-ansi-yellow: "#966208"
  daylight-ansi-blue: "#0B64F4"
  daylight-ansi-magenta: "#B635B6"
  daylight-ansi-cyan: "#18788B"
  daylight-ansi-white: "{colors.daylight-ink}"
typography:
  display:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', sans-serif"
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0em"
  body:
    fontFamily: "Geist, -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.333
    letterSpacing: "0em"
rounded:
  sm: "6px"
  md: "8px"
  card: "12px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
  "16": "64px"
components:
  button-primary:
    backgroundColor: "{colors.cockpit-ink}"
    textColor: "{colors.cockpit-dark}"
    rounded: "{rounded.md}"
    padding: "10px 16px"
  button-primary-hover:
    backgroundColor: "{colors.cockpit-ink-dim}"
  button-outline:
    backgroundColor: "{colors.cockpit-dark}"
    textColor: "{colors.cockpit-ink}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  chip-ok:
    backgroundColor: "{colors.cockpit-muted}"
    textColor: "{colors.signal-ok}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  chip-watch:
    backgroundColor: "{colors.cockpit-muted}"
    textColor: "{colors.signal-watch}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  chip-fault:
    backgroundColor: "{colors.cockpit-muted}"
    textColor: "{colors.signal-fault}"
    rounded: "{rounded.sm}"
    padding: "2px 8px"
  card:
    backgroundColor: "{colors.cockpit-card}"
    textColor: "{colors.cockpit-ink}"
    rounded: "{rounded.card}"
    padding: "20px"
  input:
    backgroundColor: "{colors.cockpit-dark}"
    textColor: "{colors.cockpit-ink}"
    rounded: "{rounded.md}"
    height: "40px"
---

# Design System: Culprit

## Overview

**Creative North Star: "机舱夜航" (The Night Cockpit)**

这个产品的主要场景是凌晨三点：一个人，一块屏，一堆正在出问题的 Pod。所以视觉系统是按「驾驶舱」而不是「控制台」建的——仪表盘不发��，但该亮的就亮；信息密度高，但每一处密度都换来了一个可扫读的判断。

机舱隐喻决定了三件事。其一，底色是石墨而非纯黑：纯黑在 OLED 上边缘发硬，216 色相的墨色（`#0B0E13`）给了眼睛一个可以停下来的面。其二，前景不是纯白：纯白在暗底上会发光，`#F5F5F5` 是灯照在仪表上的亮度，不是探照灯。其三，**颜色是信号，不是装饰**——石墨层只带一个极淡的冷色相（暗色 212–217°、亮色中性 zinc），没有任何一个表面携带「语义色相」；只有当某个东西需要被看见时，它才从石墨里亮起来：绿是就绪，琥珀是"需要人看一眼"，红是坏了。琥珀与红的分工尤其克制：琥珀表示"注意但没坏"，红表示"坏了"，两者不共用色相区间，所以扫一眼就分得清。

整个系统因此只有一种"响亮"的声音，而且它被留给了一件事：**屏幕上最该被看见的那一个**。分诊板把灯光色给第一行（现在该处理的那件事）并在它左缘贴一道光标；日志舞台把光标停在第一个 ERROR 上。其余全部让位——这不是失衡，这是刻意的：机舱里仪表和标签的亮度比是固定的，标签从来不跟仪表抢注意力。

**Key Characteristics:**
- **石墨底 + 极少量信号色**：99% 的像素不带语义色相，状态色只在表达状态时出现
- **密度优先**：表格、标签页、工具栏都按"每天用八小时"的疲劳度调校，而不是按"截图好看"
- **双语术语**：K8s 专有名词（Pod / Node / CrashLoopBackOff）保留原文，因为那是读者要拿去敲 kubectl 的词汇
- **克制的动效**：动效只在状态变化时发生（值变了、日志到了、面板开了），不做入场编排
- **明暗双主题是等价的**：暗色不是"降级模式"，on-call 才是首要场景

## Colors

整个调色板只有两个家族：石墨中性层和状态信号层。

### Primary

- **夜航墨** (`#F5F5F5` 暗色 / `#18181B` 亮色)：主色不是"品牌色"，是反色填充。亮色主题里它是近黑的按钮底，暗色主题里它反过来是亮的主按钮。同一份 `--primary` token 在两个主题里互换明暗，因为"主操作"在任何主题下都该是画面上最确定的东西。

### Neutral

- **墨底** (`#0B0E13` 暗色 / `#FAFAFA` 亮色)：页面背景。近黑但不纯黑，比原来的中性灰多一层冷蓝 —— 底与板的层级差因此读得出来。
- **板面** (`#151A23` 暗色 / `#FFFFFF` 亮色)：卡片、弹层、日志舞台。
- **石墨次级** (`#222830` 暗色 / `#F4F4F5` 亮色)：表格斑马纹、内嵌区域、芯片底。
- **石墨字** (`#EEF1F6` 暗色 / `#18181B` 亮色)：正文与标题。
- **石墨次字** (`#A6ADB9` 暗色 / `#4E4E56` 亮色)：次要文字。两边都在自己的表面上过 4.5:1。
- **石墨线** (`#2B323B` 暗色 / `#E4E4E7` 亮色)：所有边框。
- **悬停灰** (`#29313D` 暗色 / `#F4F4F5` 亮色)：`--accent`，outline 按钮 / 芯片 / 导航项的 hover 底（12 处 `hover:bg-accent`）。
- **次级灰** (`#252C37` 暗色 / `#F4F4F5` 亮色)：`--secondary`，Dialog / Sheet 关闭按钮的 hover 底。**`variant="secondary"` 零调用** —— Button 组件有这个变体，全项目没有一处用它。
- **承诺色轨** (`#10151E` 暗色 / `#FFFFFF` 亮色)：侧边栏。**外壳必须有颜色，不能又一块灰** —— 导航在这里，产品的工作面在墨底上，两者一眼分得开。

**一个主题一套灰。** 暗色下 `--accent` / `--secondary` 曾经还是中性 zinc（`240 4%`），而同一屏的 `--muted` / `--card` / `--border` / `--sidebar-*` 已经是 216 冷色家族 —— 悬停时能看出那一块偏紫灰而不是偏蓝。收口后暗色的中性表面全部落在 212–217°，亮色全部是中性 zinc：两个主题各自一致，不互相混。

### 状态信号

- **就绪绿** (`#4ACF7B` 暗色 / `#157E3C` 亮色)：Ready / Running / 成功。
- **警示琥珀** (`#F5B13D` 暗色 / `#986206` 亮色)：需要人看一眼。**注意**：它不表示"坏了"。琥珀与红的色相被刻意拉开（38° vs 0°），不撞色。
- **故障红** (`#EF6161` 暗色 / `#D32222` 亮色)：失败、被拒绝、需要行动。
- **信息蓝** (`#5996F7` 暗色 / `#0B60EA` 亮色)：中性信息，不带情绪。
- **灯光** (`#FFD8A8` 暗色 / `#FFE7C2` 亮色)：**只给「现在该处理的那一个」** —— 分诊板的第一行、日志里光标所在的那一行、以及光标本身。它不是第五个状态色：它标记的是「注意力该落在这里」，与红/琥珀/绿回答的是不同的问题。亮色下 `--lamp` 是 88% 亮度的淡桃色，而灯条本身用 `--lamp-ink`（亮色下是 warning 的深琥珀）—— 淡桃色叠在近白上只有 1.15:1，3px 的灯条同样看不见。

### Named Rules

**The Signal Rule.** 状态色只用于表达状态。一个装饰性的琥珀色边框、一块为了"有点颜色"而刷上去的底色，都会稀释信号的稀缺性——当琥珀色出现在不该出现的地方，真正的告警就不再刺眼。

**The Row Speaks First.** 列表行的底色跟着**判定**走，不跟 phase 走：坏了的行染红、起来但没就绪的行染琥珀、健康的行是平的。phase 会撒谎（CrashLoopBackOff 的 Pod phase 还是 Running），按 phase 染色的结果是真正坏掉的行没有任何标记。健康行悬停用中性色——绿色是就绪信号，拿去当悬停装饰等于把信号稀释掉。

**The One Bright Thing Rule.** 一屏里只有一个元素可以是最亮的：**「下一个」光标与它照亮的那一行**。分诊板把第一行（现在该处理的那一件事）用灯光色照亮并贴一道光标；日志舞台把光标停在当前视图第一个 ERROR 上。跳到错误（`g` / 点分布条）时其余行短暂压暗 2.6s —— 跳过去的那一下，读者要的是「这里」，不是整屏。

**The Acuity Cell Rule.** 严重度是**实心格子**，不是胶囊。一列格子扫视时读成一条色带；一列胶囊的圆角会把它打散成一颗颗糖豆。四个颜色只说四件事：立即处理（红）/ 需要看一眼（琥珀）/ 稳定（绿）/ 没有级别（灰）。格子旁边保留那个词，给需要确认的人。

**The Verdict Cell Rule.** 同一个对象的严重度格子在全局只有一种颜色：Pod 列表的行、总览的板、病历条、日志行 —— 都走 `lib/container.ts` 的判定与同一套四色。不允许某处用胶囊、另一处用圆点。

**The Phase Is Not The Verdict Rule.** 颜色跟着"这个对象现在怎么样"走，不跟着 Kubernetes 的字段值走。一个 phase 是 Running 但容器在 CrashLoopBackOff 的 Pod，必须显示成红色——phase 会撒谎，判定不会。

这条规则有更硬的一层：**判定本身也不能让位给一个快照**。`containerTone` 曾经第一行就 `if (c.ready) return 'success'`，于是 `ready` 这个 kubelet 异步上报的布尔值压过了 `reason` 这个状态机给出的结论。现在 reason 优先：state 是 `waiting` 就说明容器没在运行，`ready` 不可能比 reason 更权威。同一组事实（状态点、n/n、错误芯片、Pod 列表的判定）必须由同一个函数说出来，否则同一行里会出现两个答案。

**The Pod Color Rule.** pod 日志里自带的 ANSI 颜色是**信号，不是装饰**，而它必须跟着主题走。`utils/ansiToHtml.ts` 把 SGR 映射成八个语义类名 `text-ansi-*`，值在 `--ansi-*`，两个主题各一套。

这条规则是实测出来的：那张表以前写死成按**亮色卡片背景**标定的 Tailwind 色阶，而暗色主题是后来加的 —— 暗色日志舞台上 8 个颜色里 7 个不过 AA，默认白（码 37）只有 1.02:1，等于隐形。真实集群里 `fab-agent-openmes` 的 composer 进度点用了 621 次码 90（2.56:1）。后端**故意**保留 ANSI（`log_parser.py:27`），所以这不是理论风险。

标定方式：色相 / 饱和度固定，亮度取**能过 4.5:1 的最靠近阈值那一端**（暗色取最深、亮色取最浅），三个表面（background / card / muted）都要过 —— 实测最差的是 muted。写成变量而不是两套色阶：写死色阶意味着每加一个主题就要回来重标一次，而这次漂移正是因为没人回来。

两个推论：**black / white 不是色相**，是终端默认前景的两端，所以映射到 `--muted-foreground` / `--foreground` 跟着主题翻转（亮色下 white 比 black 暗，那是终端在浅色主题下的正常翻转）。**ANSI 背景色整体不渲染** —— 同一个 run 同时设 fg 和 bg 时（真实数据里有 `\x1b[37;44m`），任何 alpha 下 fg 落在自己的 bg 上都过不了 4.5:1（实测上限 3.98:1），而行级严重度已经有左缘那 3px 的轨在说，ANSI 的背景色块在日志面板里没有信息价值。

## Typography

**Display Font:** Geist（自托管可变字重 woff2，回退 PingFang SC / Microsoft YaHei）
**Body Font:** Geist（同上）
**Label/Mono Font:** Geist Mono（自托管可变字重）

**Character:** 单一无衬线家族承担全部文本角色——这是产品界面，不是品牌页，不需要 display/body 的字体配对。中文回落 PingFang SC，而 PingFang 没有真正的 600 字重，所以 `font-synthesis: none` 关掉了合成粗体，否则中文标题会比同级的英文标题看着更重。等宽字体只给"是字面量"的场合：Pod 名、节点名、IP、容器名、重启次数——这些值在表格里要能上下对齐，而那是按 Geist Mono 的度量设计的。

**为什么是 Geist 而不是 Inter：** Inter 是"每个 AI 生成的界面都用它"的那张脸；一个凌晨三点要被人记住的值班工具需要一点性格。Geist 是一副有棱角的新无衬线，Geist Mono 与它同源，等宽列的度量仍然对得上。

**用可变字重而不是四个静态档：** 字重是连续的（100–900），层级差可以细到 450 / 510 / 590 这种非整数档 —— 「只有 400 和 700」的界面读起来只有两级。

### Hierarchy

- **Display** (700, 3rem/48px)：**当前没有使用者**。分诊板把「最该管的一件事」的数字放在第一行，用 30px（`text-2xl md:text-3xl`）+ `tabular-nums` —— 那一行还要放判定、原因和「去看看」，48px 会把行撑成一张卡。
- **Headline** (700, 1.625rem/26px, 1.15)：页面标题（PageHeader 的 h1）与卡片主标题。
- **Title** (600, 0.875rem/14px, 1.5)：小节标题、表格列组标题。
- **Body** (400, 0.875rem/14px, 1.5)：正文、表格内容、事件消息。事件消息用 16px——它是事件页真正要读的内容。
- **Label** (500, 0.75rem/12px, mono)：元数据、时间戳、字面量标识。中文不使用 12px 以下的字号（11px 在中文上笔画粘连）。

### Named Rules

**The Tabular Rule.** 所有会变的数字（重启次数、Pod 数、耗时）用 `tabular-nums`。等宽数字让"21,320 → 3,200"的变化不引起整行的重排。

**The Raw Term Rule.** K8s 专有名词按 kubectl 的拼写原样显示：`CrashLoopBackOff`、`ImagePullBackOff`、`OOMKilled`、`Running` / `Pending` / `Failed`。读者要能复制这些串去搜、去敲 kubectl，翻译会毁掉这个用途。但描述性文字（"失败"、"就绪"、"需要人看一眼"）用中文——`phase` 是 API 字段值，"就绪"是产品自己的判断。

## Layout

**容器：** `max-width: 1400px`，居中，水平 padding 1rem（`2xl` 断点起 1.5rem）。页面纵向 padding 是 1.5rem（移动）/ 2rem（`md` 起）。**Pod 详情页不套容器**（全出血）：日志要的是宽度和高度，不要上限也不要留白。

**外壳模型：** 顶栏固定高（`h-12` 桌面端，48px），内容区吃掉剩余高度。

**导航是一条 52px 的轨，默认如此。** 侧栏是「去哪里」，而值班时你几乎不换页 —— 184px 的常驻标签栏是在跟日志抢屏幕。轨态：40px 命中区、18px 图标、无文字（每个入口有 `aria-label`）；**hover 时浮出一块 184px 的面板**（`absolute`，盖在内容之上，不推挤布局），标签、徽标数字、⌘J 提示都在面板里。**没有「钉住」**：hover 已经给了标签，第二种机制做同一件事只是在轨里多一个没人点的按钮（`249fdadf` 删掉了它）；触屏走抽屉，渲染同一个带文字的侧栏。当前项 = 一枚填充药丸 + 左缘一道灯（`.lamp-edge`，与日志的「下一个」光标同一道光）。偏好（主题 / 语言）不在轨里 —— 它们在设置页。

**顶栏只放「范围」：** 字标 + 集群/命名空间并成一枚两段控件（共享中缝）。偏好不在顶栏，导航不在顶栏。

**Pod 详情是 log-first 的舞台：** 页面只有两行 chrome —— **病历条**（返回 / Pod 名 h1 / 一枚严重度格子 / 判定 / 页签 / 收藏·刷新·AI）与**事实条**（重启 / 存在时间 / IP / 属主 / 容器 / Pod 级 reason）。其余全部给日志：1440×900 下日志舞台 **1372×694px（视口的 77%）**。日志舞台右缘有一条严重度分布条（点击/拖拽/方向键跳转，与滚动位置同一套像素坐标）。**AI 分析停靠在右侧**（无遮罩、非模态），打开时日志让出 360px 但仍可滚动 —— 「看着日志问问题」不是弹层。

**总览是分诊板：** 一块板回答「先看谁」。第一个动作在最上面（光标 + 灯光行 + 它的数字 + 去看看），其余动作按严重度排在下面，阶段分布收成板底一条。

**断点：** `sm: 640px` · `md: 768px` · `lg: 1024px` · `xl: 1280px`。`2xl`（1400px）**不是响应式变体** —— 源码里零处 `2xl:`，它只作为 `container` 的 `screens` 生效，即容器在 1400px 封顶。窄屏（<640px）病历条折成两行：名字那行保住身份串，页签那行保住导航。

**密度：** 表格有三档行密度（紧凑 / 标准 / 宽松），读者可以按当天的工作时长切换，而不是由产品替他决定。

## Responsive

**移动优先的降级，不是另一套设计。** 390px 的手机是明确要支持的场景（值班路上不在工位前），而密度优先是写死的取舍 —— 所以窄屏降级的是**排列**，不是信息。

### 断点行为

| 断点 | 发生什么 |
|---|---|
| `< 768px`（`isMobile`，`useMediaQuery('(max-width: 767px)')`） | 侧栏收进左侧抽屉（顶栏汉堡按钮打开，抽屉里带文字与偏好，第一个元素是「问 AI」）；Pod 表格从表格变成卡片列表；顶栏是 grid 两行（第 1 行菜单 + logo，第 2 行集群 + 命名空间）；第二个 skip link 不渲染（`#sidebar-nav` 在窄屏不存在，不留死锚点） |
| `< 640px`（`max-sm:`） | 病历条折成两行：名字那行保住身份串，页签那行保住导航。分诊板首行拆成两行：判定句独占一行（**不截断**，宁可换行也不少字），数字 + 单位 + 动作在第二行 —— 390 上那一行原来被挤成三行、支撑句截成「Sorted b…」，而截掉的恰恰是数字的含义 |
| `≥ 768px` | 侧栏是一条 52px 的轨（hover 浮出 184px 面板）；Pod 表格是表格；顶栏一行 |

### Named Rules

**The dvh Rule.** 高度用 `100dvh`，不用 `100vh`。`100vh` 在 iOS Safari 上是「地址栏收起时」的高度，于是页面比可视区域高出一截，底部状态栏（实时 / 自动跟随 / 本地时间）被推出屏幕外。`body`、Pod 列表、Pod 详情、AI 面板、外壳、登录页都走 dvh（`min-h-dvh` 由 `tailwind.config.js` 的 `minHeight` 扩展提供 —— Tailwind 3.4 的 `minHeight` 里**没有** dvh，它只在 `height` / `maxHeight` / `inset` 里）。

**The Touch-Target Rule.** 触屏（`pointer: coarse`，**不是**宽度 —— iPad ≥768px 也是触屏，而 `isMobile` 只看宽度）上，密集控件的命中区靠 `::after` 伪元素向外扩到 44×44，**视觉一个像素不动**。直接抬 `min-height` 会让日志工具栏在 390px 上从 3 行变 4 行，日志舞台少掉 ~28px。三个变体：`.touch-target`（四边）/ `.touch-target-y`（只上下，给左右紧挨着别的控件、间距为 0 的场合）/ `.touch-target-x`（上下 + 左右各 8px，给宽度只有 26–31px 的控件 —— WCAG 2.5.8 和 Apple HIG 的 44 都是**双向**的）。

伪元素**不**用在行内：外扩的盒子会计入滚动容器的溢出区域，`.log-scroll` 是 nowrap 的横向滚动区，行内每行左右各外扩 10px 会凭空多出滚动条。行内密集控件（trace 竖条、JSON 展开、截断展开、表格里的 ReasonChip）维持 24px —— 那是 WCAG 2.5.8 的下限，也是这个密度下能达到的上限。

**The No-Horizontal-Overflow Rule.** 页面本身永远不横向滚。溢出的只有明确可滚的容器：日志区（`log-scroll`，nowrap 模式下长行靠它）、Pod 表格（自己的容器里滚）、日志工具栏的容器芯片行。macOS 的 overlay 滚动条默认隐藏，所以 `scrollbar-width: thin` 之外，Pod 列表页还有一条按需出现的右侧渐变提示溢出。

**The Rail-Is-Not-Hover-Only Rule.** 轨的 hover 展开被门禁在 `(hover: hover) and (pointer: fine)` 里 —— `hover:` 在触屏上语义是错的（iOS 把点一下当成 sticky hover，点完侧栏收不回去；Android 上完全不触发）。触屏上的轨就是一条只有图标的轨：每个图标都有 `aria-label`，可点可读，只是不浮出文字。

## Elevation & Depth

**色调分层，阴影仅作响应。** 表面在静止时靠底色深浅差分层：页面底（`#0B0E13`）→ 板面（`#151A23`）→ 内嵌区（`#222830`）。阴影只在两种时刻出现：浮层离开页面平面时（弹窗、下拉、AI 侧滑面板、移动抽屉），以及元素响应交互时（悬停）。静止的卡片没有阴影——一张永远浮着的卡片会让整个界面看起来像贴纸。

### Shadow Vocabulary

- **xs** (`0 1px 2px 0 rgba(0,0,0,0.04)`)：几乎不可见，用于表头、输入框。
- **sm** (`0 2px 6px -1px rgba(0,0,0,0.05), 0 1px 3px rgba(0,0,0,0.04)`)：常规浮层（Popover、Dropdown）。
- **md** (`0 6px 16px -2px rgba(0,0,0,0.06), 0 2px 6px -2px rgba(0,0,0,0.04)`)：对话框与侧滑面板。
- **lg** (`0 12px 24px -4px rgba(0,0,0,0.08)`)：Toast。

### Named Rules

**The Flat-By-Default Rule.** 表面在静止时是平的。阴影是状态，不是装饰——它回答"这个东西离开了页面平面吗"。

## Motion & Interaction

**一句话：动效只在状态变化时发生。** 这个产品是每天用八小时的工具，不是落地页 —— 入场编排、瀑布错峰、常驻循环都是噪音。全站只有一条曲线和三个时长。

### Tokens

- **`--ease`** = `cubic-bezier(0.16, 1, 0.3, 1)`（expo-out）：**全站唯一的进场曲线**。悬停、按下、浮层入场都走它。
- **`--ease-exit`** = `cubic-bezier(0.4, 0, 1, 1)`：退场专用。进场是「到位」，退场是「撤掉」，同一条曲线会让关闭显得拖。
- **`--dur-fast`** 120ms：颜色 / 背景 / 边框。
- **`--dur-base`** 200ms：浮层、面板、值变化。
- **`--dur-press`** 60ms：按下反馈（`active:scale-[0.98]`）专用。触屏上 `active` 只在手指按着的期间成立，一次点击只有 60–100ms —— 走 120ms 的话收缩常常在手指已抬起时才跑完一半。

浮层的入场 / 退场由 `tailwindcss-animate` 的 `animate-in` / `animate-out` 提供时长，而曲线被 `main.css` 的 `[class*="animate-in"]` / `[class*="animate-out"]` 接到上面两个 token 上（用属性包含匹配，因为 DOM 上的类名其实是 `data-[state=open]:animate-in` 这样的变体形式）。

### 允许的动效（实现里真的存在）

| 动效 | 用在哪 | 为什么它有信息量 |
|---|---|---|
| `animate-value-in`（200ms 淡入 + 2px 上移） | 仪表盘主位数字、Pod 详情的重启次数 | 数字从 21,320 变成 3,200 时，48px 的主位直接换掉，凌晨三点盯着屏的人很可能没注意到 |
| `animate-log-flash`（400ms） | 新到达的 ERROR 行 | SSE 推来的新错误和历史行长得一模一样，读者不知道自己错过了什么 |
| `animate-pulse` | 日志「实时」圆点、行首「最新一行」的点、AI 流式光标 | **只有三处**，全部是「此刻有数据在流动」 |
| `animate-spin` | 刷新按钮、按钮 loading 态、LoadingState | 「正在等」 |
| 浮层 enter/exit | Dialog / Popover / Sheet 四个基座 | 面板出现与消失。命令面板、AI 侧滑、移动抽屉自己**没有**动画类，它们分别走 `CommandDialog` / `Sheet` / `Sheet`，动画来自基座 |

### Named Rules

**The Transform-Only Rule.** 动效只走 `transform` 与 `opacity`。日志行里的 trace 竖条在一屏 500 行里最多有 500 个实例，所以它每帧的代价不是一次而是五百次 —— 那根竖条的 hover 加宽走 `scale-x-150`（`transform-origin: left`，左缘钉住不动），不走 `width`。

**允许的例外（布局属性过渡）** —— 这三处过渡的是真实尺寸，而它们的语义就是尺寸变化，不是装饰：

- 侧边栏轨的展开（`w-[52px]` → 184px，`AppLayout.vue`）—— 它是一个浮出面板，宽度就是它的状态。
- 总览的阶段分布条与节点容量条（`PhaseBar.vue`、`NodesView.vue`）—— 宽度就是数据。

**The No-Entrance-Choreography Rule.** 列表、卡片、页面都不做入场动画。日志面板的折叠行展开**没有动画**，而这是实测的结果：那里原来有一套 `.fade-fast-*`（opacity + max-height + transform），而它包的那个元素是 `class="contents"`，而 `display: contents` 不生成盒子 —— 三个声明全部无效（`max-height: 0` 下包装器高度不变、`transform` 解析成 `none`、`opacity: 0` 下子行照旧画出）。它从来没生效过，所以连同 `<Transition>` 一起删了，而不是留一套不生效的声明。

**The Reduced-Motion Rule.** `prefers-reduced-motion: reduce` 下全局压 `animation-duration` / `transition-duration` 到 0.01ms **并把 `animation-iteration-count` 压到 1** —— 只压时长不压迭代次数的话，无限动画会变成 0.01ms 一圈的空转：画面不动，CPU 照转。JS 侧也有对应判断：日志滚动与 ERROR 行闪烁在 reduced motion 下改走瞬时 / 静态底色。

## Shapes

**圆角三档，组件按体量选档，不按装饰选档：** `rounded-sm` 6px（徽章、kbd、芯片的 xs 档）、`rounded-md` 8px（按钮、输入框、下拉、标签页、侧边栏导航项、芯片的 sm 档）、`rounded-card` 12px（卡片、面板、浮层）。

**一个尺寸一个名字。** `tailwind.config.js` 的 `borderRadius` 以前有六个名字、三个值（`rounded`/`md` 同为 8px，`lg`/`xl`/`2xl`/`card` 同为 12px），而源码里 57 处 `rounded-md`、37 处 `rounded-sm`、17 处裸 `rounded`、8 处 `rounded-card`、5 处 `rounded-lg` —— 写的人以为每个名字不一样，读的人要查配置才知道多大。现在只留 `sm` / `md` / `card` 三个名字（`rounded-full` 是 Tailwind 自带的药丸/圆点，不在这个体系里）。导航项属于控件，所以是 `rounded-md`（8px），不是 `rounded-card`。

**边框 1px。分隔线取 `--border`，控件边界取 `--input`。** 两者是不同性质的边界：

- **`--border`**（亮色 `#E4E4E7` / 暗色 `#2B323B`）是**分隔线**：表格行、卡片边、页头下的线。它只把内容分开，不是「这是一个可以点的东西」的唯一线索，所以 WCAG 1.4.11 的 3:1 不适用于它 —— 抬到 3:1 会让 60 处 `border-border` 把整个界面变成一张网格。
- **`--input`**（亮色 `#8A8A93` / 暗色 `#657286`）是**控件的边界**：输入框、outline 按钮、下拉、日志工具栏的分段控件。实测它们的**填充色与底色完全相同**（`bg-background` 落在 `background` 上是 1.00:1），所以这条 1px 边框是识别「这是一个控件」的唯一视觉线索 —— 1.4.11 适用于它，而它以前只有 1.15–1.49:1（等于没有边框）。现在亮色 3.11:1 / 暗色 3.04:1，刚好过线而不过头。

卡片和列表项上不使用 >1px 的彩色左边框——3px 的彩色边撞上 12px 圆角会读成"贴了根胶条"，而且它和圆角在几何上互相别扭。告警的身份由**严重度格子 + 词 + 一层极淡的暖底**承担（一个对象只说一次）。日志行的 severity 轨是例外：那一列编码的是每一行的严重度，不是一个可点的卡片。

**圆形指示点按角色选尺寸，不是都一个尺寸。** 实测有四种，各自对应一种角色：

| 尺寸 | 用在哪 | 为什么 |
|---|---|---|
| **4px** | 状态芯片**内部**的点（`StatusChip` 的 `dot`，配 12px 文字） | 芯片自己已经有底色和描边，点只是里面的一个成分；6px 放在 20px 高的芯片里会把字挤开 |
| **6px** | **状态点**：容器圆点、流状态圆点、导航轨上的告警灯点 | 默认档。在表格、事实条、状态栏里独立出现，要自己看得见 |
| **8px** | 日志「最新一行」的呼吸点 | 它是**动**的（`animate-pulse`）且叠在行左缘上，6px 在一屏 500 行里会被当成噪声 |
| **10px** | trace 列表里的 trace 色块 | 一列色块要在扫视时读成色带（和严重度格子同一个理由），4/6px 读不成带 |

**为什么不是「所有圆形指示点用同一个尺寸」。** 这句原来写的是「同一个尺寸（状态点 6px、图标 12/14/16/20px）」，而实现里一直是四种 —— 文档说「统一」而实现分档，两边互相指控。`src/__tests__/strokeWidth.spec.ts` 守描边宽度时已经点过同一个坑（「文档不能再说一句实现没有做到的话」）；这句也一样。真正的规则是**按角色**：和描边宽度那条同一个形状 —— 同一个 14px 既是 1.75 也是 2，区别在它是不是「方向/动作指示」。

**描边宽度三个值，按图标承担的角色选，不按尺寸机械分档：**

| 值 | 用在哪 | 为什么 |
|---|---|---|
| **1.75** | 常规图标（16–20px），以及**内容图标**（14px 的搜索、刷新、复制、下载…） | 默认档。14px 上它读得清 |
| **2** | **方向 / 动作指示**（12–14px 的 chevron、关闭 X、勾选、排序箭头） | 这些图标的线条就是它全部的意义，1.75 在 12px 上会读成一道痕 |
| **1.5** | **≥32px 的空态 / 错误态大图标** | 大尺寸下 1.75 显得笨重 |

实测分布（源码里 120 处）：32px 全部是 1.5（10 处）；16–20px 全部是 1.75（18 处）；14px 是 1.75 占 52、2 占 5；12px 是 2 占 20、1.75 占 12。

**所以不是按尺寸分档**：同一个 14px 既是 1.75 也是 2，区别在它是不是“方向/动作指示”。这句以前写的是「描边宽度统一 1.75」——那句话与实现不符（1.5 和 2 一直存在），而我一度把它改写成「按尺寸分三档」，**那也是错的**：实测 14px 上 1.75 是 2 的十倍。

`src/__tests__/strokeWidth.spec.ts` 守的是这两件事：不出现 1.5 / 1.75 / 2 之外的孤值（上一轮有 7 处 2.5），以及文档不再声称「统一 1.75」。

（`LogoMark` 是手绘 SVG 标志，不走 Lucide 的描边体系——纯色块加 `0.8` 发丝边框是美术资源。）

## Components

### Buttons

- **Shape:** 圆角 `md`（8px）。高度三档：`xs` 28px / `sm` 36px / `default` 40px / `icon` 40×40 / `icon-sm` 36×36 / `icon-xs` 28×28。
- **Primary:** 反色填充（暗色下 `bg-primary` = 浅色文字底）。用于每屏至多一个主操作。
- **Hover / Focus:** 悬停变主色 90% 透明度；焦点是 2px `--ring` 环 + 2px 偏移。过渡只走颜色、背景、边框、transform 四项（`transition-[color,background-color,border-color,transform]`），120ms。
- **按下:** `active:scale-[0.98)`——触觉反馈，但不位移。
- **Secondary / Ghost / Outline:** outline 是描边按钮（工具栏、卡片里），ghost 无描边（图标按钮），secondary 是次级填充。

### Chips

- **Style:** 芯片是一个组件系统（`lib/chip.ts`），不是各处手写的样式。四种语气（success / warning / error / neutral）× 三种变体（soft 淡底 / solid 实底 / bare 纯文字）× 两种尺寸。圆角跟着尺寸走：sm 档 8px（`rounded-md`），xs 档 6px（`rounded-sm`）——更小的芯片配更紧的圆角，否则它读成一颗糖豆而不是徽章。
- **状态:** soft 是默认；bare 保留语气色但去掉底色（用于表格里的密集行）；solid 用于需要强分隔的地方。
- **永不折行**（`whitespace-nowrap`）：状态列被挤窄时，徽章折行会读成两个标签。

### Cards / Containers

- **Corner Style:** 12px（`rounded-card`）。
- **Background:** 暗色下 `#151A23`，亮色下 `#FFFFFF`。
- **Shadow Strategy:** 无阴影（见 Elevation）。深度来自与页面底的色差。
- **Border:** 1px `--border`。
- **Internal Padding:** 表格类卡片是 `p-0`（内容自己排版，16 处）；内容型卡片 16px（`p-4`）到 20px（`p-5`）。

### Inputs / Fields

- **Style:** 1px `--input` 描边 + `--background` 底 + 8px 圆角。高度 40px（`h-10`）。
- **Focus:** 2px `--ring` 环 + 2px 偏移。
- **Error / Disabled:** 禁用态改成中性表面色（`bg-muted`），不靠降透明度——"按不了"这件事用形状说。

### Navigation

- **Style:** 一条 52px 的轨，hover 浮出 184px 面板（不推挤布局）。图标 18px，文字 13px。轨态没有文字，靠 `aria-label` 保留名字。
- **Default / Hover / Active:** 默认次字色，悬停是极淡的 `--sidebar-accent` 底，激活是一枚填充药丸（不反色 —— 夜里 3 点，一块纯黑药丸比一段文字重得多）+ 左缘一道 `.lamp-edge`。
- **Badge:** 轨态放不下数字，改成图标角上一颗 6px 琥珀点（hover 浮出时变回计数）。
- **Mobile:** 侧栏收进左侧抽屉（展开态，带文字与偏好）。抽屉里第一个元素是"问 AI"按钮——它是产品最重要的能力，不该藏在两个和弦键后面。

### Status Dot

- **Shape:** 6px 圆点，无边框。
- **语义:** 绿 = 容器就绪；琥珀 = **起来了但不提供服务**（就绪探针没过）；红 = 容器坏了（CrashLoopBackOff / ImagePullBackOff / OOMKilled 等）；灰 = 还在调度或拉镜像（正常，不是信号）。
- **琥珀不是「还在起步」:** 早期版本把每个 waiting 的容器都染成琥珀，于是琥珀同时意味着「正常，还在启动」和「需要注意」——和旁边的琥珀色行动卡撞了意思。现在琥珀专供「在跑但没就绪」：真实集群里有一个 Pod 的就绪探针挂了 62 天，phase 还是 Running，它以前是灰的，而灰在这套颜色里意味着「正常，不是信号」——一个假阴性。
- **判定优先于 phase:** 状态胶囊（`PodStatusPill`）的**色调**跟着容器的判定走，标签仍然是 phase。phase=Running 的 Pod 可能一塌糊涂——phase 只说「至少一个容器在跑」。凌晨三点扫这一列是最高频的动作，它必须承载判定。
- **健康的不出声（列表）:** Pod 列表里，**健康且在跑**的 Pod 不显示状态胶囊——290 行里 273 行都是它，每行一枚描边绿胶囊就是一面绿墙，把真正坏掉的那几个埋在几页之外。胶囊只在有话可说时出现：判定偏离健康（坏了/要人看一眼），或 phase 不是 Running（等待中、已成功同样是读者要读的事实）。判定从不下场：读不到容器状态时显示胶囊，不装作一切正常。Pod 详情页相反——那里只有一个对象，胶囊就是标题区唯一的状态元素。
- **可访问性:** 一组状态点必须带一个能说清状态的名字（`role="img"` + `aria-label`，例如 `redis: waiting (ImagePullBackOff)`）。纯靠颜色传达的状态对读屏用户等于没有。

### Acuity Cell

- **Shape:** 8×8px 实心方块，`border-radius: 2px`，无边框。旁边的词保留（`ERROR` / `WARN` / `INFO` / `[D]`）。
- **语义（只有四件事）:** 红 = 立即处理；琥珀 = 需要看一眼；绿 = 稳定；灰 = 没有级别可看（未识别 / debug / trace）。
- **为什么不是胶囊:** 一列格子扫视时读成一条色带；一列胶囊的圆角把它打散成一颗颗糖豆。未识别的行以前印一个 `?`，316 行的 `?` 列比 17 个 ERROR 还抢眼，而它说的恰恰是「这行没有级别」——现在它只是一颗暗灰格。
- **一致性:** 同一个对象在全局只有一种颜色：Pod 列表的行、总览的板、病历条、日志行，都走同一套四色与同一份判定。

### The Next Cursor

- **Shape:** 贴在行左缘的 3px 暖光（`--lamp`）+ 该行 7% 的灯光底。分布条上有同一个光标的刻度。
- **语义:** 全界面**只有一个**。它标记「现在该处理的那一个」：分诊板的第一行；日志舞台里当前视图的第一个 ERROR。
- **聚焦压暗:** 跳到错误（`g` / 点分布条）时，其余行压到 50% 持续 2.6s，然后恢复 —— 跳过去的那一下，读者要的是「这里」，不是整屏。
- **不在屏幕里也要看得见:** 光标指向的行可能在屏幕外（跟随尾部时第一个 ERROR 在很上面），所以分布条上永远有它的刻度。

### Term Explanation Chip

- **Style:** K8s 的 `reason` 芯片**本身可点**（`ReasonChip.vue`）。收录了的词点开是一张弹层：是什么 + 怎么办。没收录的词照常显示，不假装解释得了。
- **为什么不另加一个 ⓘ:** Pod 详情页的标题区只剩 111px 宽（判定芯片本身 127px），再放一个图标就没地方放标题了——而标题是读者正在读的那个标识符。让芯片自己可点，不占额外宽度。
- **解释挂在芯片上，不挂在芯片旁边:** 同一个词出现在几个地方，解释入口必须在同一个相对位置（WCAG 2.2 A 对重复出现的帮助机制的要求）。统一是「这个词的芯片」，不是「芯片旁边的图标」。
- **按钮就是芯片:** `ReasonChip` 直接用 `chipClasses` 渲染那枚按钮，不套一层 `StatusChip`。套一层的话 `class` 只能落在其中一层（落在芯片上时颜色不生效于 trigger，落在 trigger 上时又不生效于芯片），而且按钮的行盒会把芯片自己的外边距算进去，无声地多出一截宽度。
- **可访问性:** 触发器是 `<button>`，`aria-label` 带三段：这个词属于谁 · 这个词是什么 · 「点击看这个术语的含义」。**前两段不能省**——列表里几十行都可能是 `OOMKilled`，按钮名全一样的话读屏用户没法分辨是哪一条。
- **弹层里不放可点的链接:** 放进去的话弹层一打开焦点就落在那个链接上，读者按 Enter（习惯性的确认键）会直接跳走——他点芯片是为了读解释，结果解释没读到就被丢到另一个页面去了。弹层只放解释文字。
- **清单在代码里，文案在 i18n 里:** `lib/k8sTerms.ts` 只列收录了哪些词（41 个），解释的文案在 `i18n/locales/{zh-CN,en}.ts` 的 `term.explain.<Term>`。**界面语言跟着浏览器走，英文界面下弹出来的解释也必须是英文**——否则这个解释对一半的用户等于没有。有一个测试守着这个：每个词在两种语言下都必须有解释，英文文案里不许混进中文。
- **K8s 自己的大小写不统一**（`OOMKilled` / `CrashLoopBackOff`），按原样匹配、不归一化。
- **收录标准是「这个集群真的会出现什么」，不是「K8s 发了什么」。** 清单原本只有 K8s 核心 reason，于是 `FindingPod`（CloudNativePG 的 Backup 对象发的，**本集群 500 条事件里 10 条、仪表盘「最近活动」8 行里 7 行**）点不开 —— 仪表盘上最显眼的那个词恰恰是没解释的那一个。现在它收录了，而解释写的是**核对过真实事件之后**的语义（正文是「Couldn't find target pod pg-main-2」，对象是 `Backup/pg-main-daily-*`），不是猜一个听起来合理的意思。没核对过的词仍然不收 —— 猜一个解释比不解释更糟。
- **词典里只有 reason，没有 phase**——phase 由 `PodStatusPill` 显示成「运行中 Running」，本来就双语；而且 `Failed` 一词两义，作为 phase 和作为事件 reason 是两句完全不同的话，混在一起会给读者一个错的解释，而错的解释比没有解释更糟。

### Data Flow Disclosure

- **位置:** AI 面板的标题正下方、输入框之上。读者点「提问」之前就该看到内容要去哪，而不是答完才知道。
- **按配置说话:** 模型部署位置没有硬约束（内网自托管或外部 SaaS 都可能），所以这句话分三种：本机 / 内网、外部地址（**要带上地址本身**）、LiteLLM 默认路由。写死「第三方」在自托管场景下是假的，写死「都在内网」在 SaaS 场景下是危险的。
- **判定的是地址的形状，不是事实:** split-horizon DNS、跨网段的私网 IP 都是反例。所以措辞是「看起来在……」，不是断言。
- **按 provider 的类型判定，不按使用者给它起的名字:** 名字是随便写的——一个叫「本地模型」的 openai provider 照样连的是厂商 API。
- **两种模式说不同的话:** 日志分析模式发的是日志原文（敏感的那一半），提问模式发的是你的问题和集群概况。文案要区分。
- **语气:** 告知，不是警告。产品承诺是「你的集群、你的数据、你的模型」——模型是使用者自己配的，界面要告诉他它在哪，而不是替他做安全判断。
- **后端也要拦:** `extra` 是透传项，它在调用参数里最后合并，所以一个 `extra={"model": "openai/gpt-4o"}` 就能改掉目的地，让内容发到厂商那边而界面还显示着内网地址。`model` 和 `api_base` 一样是保留键。

### Log Stream Status

- **三态，不是两态:** 绿色圆点 + 「实时」= 流开着；琥珀色「已暂停」= 读者自己按了暂停；红色圆点 + 「连接已断开」= 流断了。
- **为什么是三态:** 「已暂停」暗示读者按了暂停，而流断的时候他没按。事故时读者正是靠这行字判断「是我暂停的」还是「工具断了」——把两者混为一谈，等于让读者在错误的分支上继续排查。
- **同一块面板不能同时说两种状态:** 底部状态、正文消息、工具栏的播放/暂停图标三者必须说同一件事。

### Phase Bar
- **Style:** 总览页的 Pod 阶段分布条。分段的填充色是状态色，轨道是 `--muted`。
- **可访问性:** 每个分段的颜色必须有非颜色的区分（数字标签），不能只靠色块。

## Do's and Don'ts

### Do:

- **Do** 用语义 token（`--error`、`--warning`、`--muted-foreground`），不要写死颜色值。
- **Do** 让状态色出现在"这个对象怎么样"的场合，且**只**出现在那里。
- **Do** 用 `tabular-nums` 渲染会变的数字。
- **Do** 用 `lib/chip.ts` 的芯片，不要手写状态徽章——五个调用点各写一遍时，radius、padding、描边和边框色都漂过。
- **Do** 用 `lib/container.ts` 判定容器状态，不要在组件里另写一套 `reason` 判断。
- **Do** 让显示 phase 的地方，**色调**跟着判定走（`PodStatusPill` 的 `toneOverride`）。phase 只当标签。
- **Do** 让列表里的健康项保持沉默：状态胶囊只在有话可说时出现（`podNeedsStatusChip`），别让常态把自己的信号稀释掉。
- **Do** 让每个交互元素都有 hover / focus-visible / active / disabled 四态，键盘焦点必须可见（2px `--ring` 环）。
- **Do** 在中文界面里把 K8s 字段值（`CrashLoopBackOff`、`Running`）按原文显示，把自己的判断（"失败"、"就绪"）用中文。
- **Do** 让可访问性状态和视觉状态一致：颜色变了，读屏读到的事实也得变。
- **Do** 用 `text-wrap: balance` 处理标题，用 `tabular-nums` 处理数字。
- **Do** 让 K8s 术语在出现的地方可点开看解释（`ReasonChip`），解释给两句话：是什么、怎么办。
- **Do** 给同一页里同词的多个入口不同的无障碍名称——带上那个词属于谁（容器名、Pod 名、事件的对象）。
- **Do** 在把内容发给模型之前说清发去了哪里，并按当前配置动态说（`modelEndpoint`）。

### Don't:

- **Don't** 让点不动的控件占位。计数为 0 的筛选项（"ERROR+ 0"）不渲染：它没有行可筛，摆在那里只会让人以为"可筛但没筛"。**没有错误行这件事，日志正文里本来就看得见。**
- **Don't** 在卡片、列表项上用 >1px 的彩色左边框（`border-l-[3px]`）。它撞圆角、读成胶条，并且稀释真正的告警信号。告警身份交给严重度格子 + 词 + 背景色。（日志行的 severity 轨是另一回事：它编码的是每一行的严重度，靠 3px 的粗细和颜色一起说，且行不是圆角卡片。）
- **Don't** 给同一件事两个严重度指示器（图标 + 胶囊、圆点 + 胶囊）。一个对象一枚格子 + 一个词。
- **Don't** 用 `opacity` 做文字层级。透明度会把对比度一起拉下去——曾经 `opacity-60` 的"×4 次"在暗色下只有 3.2:1，低于 AA 的 4.5:1。层级用颜色深浅表达。（整块容器在刷新时降透明度是另一回事：那是"这份数据是旧的"的提示，不是文字层级。）
- **Don't** 用状态色做装饰。琥珀色出现在不该出现的地方，真正的告警就不刺眼了。
- **Don't** 把"读不到"渲染成"没有"。节点列表被访问控制裁掉时，界面必须说"没有权限"，不能说"这个集群尚未注册任何 Node"——后者是关于集群的假事实。同一条规则适用于 Pod 列表、事件页、日志面板和 AI 面板：403 有它自己的样子（`PermissionDenied`），副标题不说「0 个」，也不给「重试」按钮——重试不会授予权限。
- **Don't** 给权限类错误配"重试"按钮。重试不会授予权限。
- **Don't** 让同一块面板同时说两种状态。日志流断了的时候，底部不能还写着"实时"；也不能写"已暂停"——"暂停"是读者自己按的，而这里是他没按但流断了。三种状态（实时 / 已暂停 / 连接已断开）要分得清。
- **Don't** 让标题层级跳级（h1 直接到 h3）。页面标题是 h1，下一级内容是 h2，列表项的名字不是标题。
- **Don't** 给纯黑（`#000`）或纯白（`#fff`）做表面与前景：纯黑在 OLED 上边缘发硬，纯白在暗底上会发光。
- **Don't** 做入场编排动画。产品是每天用八小时的工具，动效只该在状态变化时发生。
- **Don't** 把一个 `reason` 塞进灰色正文里。故障原因要成为一枚芯片。
- **Don't** 用 `role="tab"` 描述一个不是标签页的控件。三个过滤按钮挂着 `role="tab"` 而页面里没有 `role="tabpanel"`，读屏于是承诺了不存在的方向键导航。过滤按钮用 `aria-pressed`。
- **Don't** 让一排链接念起来一模一样。列表里三个"查看详情"，读屏用户不知道各自指向谁——每个链接要带上目标的名字。
- **Don't** 让帮助面板教不存在的操作。快捷键面板是这个产品唯一的帮助界面，它列的键必须真的能按：只在日志面板内生效的键要分组标注。
- **Don't** 界面上只留一个英文术语串就完事。主要用户是 SRE，但只读账号会分发给不熟 K8s 的同事——他们看到的 `CrashLoopBackOff` 需要一句解释。
- **Don't** 把数据流向写死成「第三方」或「都在内网」。模型是使用者自己配的，界面按当前配置说他自己的话。
- **Don't** 在解释弹层里放可点的链接。弹层一打开焦点就落在那个链接上，读者按 Enter（习惯性的确认键）就被弹到别的页面去了——他点芯片是为了读解释。
- **Don't** 按使用者给 provider 起的名字判断模型在哪儿。名字是随便写的：一个叫「本地模型」的 openai provider 照样连的是厂商 API。

## Anti-Patterns (Banned)

**这一节是禁令清单，不是审美偏好。** 每一条都对应一个具体的失败方式，而下面标「实测零命中」的都是在 `frontend/src` 里扫过一遍确认不存在的。

### 视觉

- **不要 emoji。** 实测零命中。唯一的例外是日志内容里 pod 自己吐出来的（`ansiToHtml` 只处理 SGR，emoji 属于原文字符）。
- **不要 Inter。** 实测零命中。Geist + Geist Mono 自托管（`main.css` 的 `@font-face`）。
- **不要通用衬线体**（Times New Roman / Georgia / Garamond / Palatino）。实测零命中 —— 产品界面里衬线体一律不要。
- **不要纯黑（`#000`）或纯白（`#fff`）做表面与前景。** 实测零命中。纯黑在 OLED 上边缘发硬，纯白在暗底上会发光。
- **不要霓虹 / 外发光阴影。** 实测零命中。唯一的发光是 `--lamp-glow`（暗色下 `0 0 10px hsl(var(--lamp) / 0.55)`），而它是「下一个」光标的一部分 —— 它不是装饰，它**就是**那个光标。
- **不要渐变文字。** 实测零命中。`PodListView.vue` 里那一条 `bg-gradient-to-l` 是表格横向溢出的渐隐提示，不是文字。
- **不要自定义鼠标光标。** 实测零命中。
- **不要 >1px 的彩色左边框做卡片装饰**（`border-l-[3px]`）。它撞圆角、读成胶条，并稀释真正的告警信号。日志行的 severity 轨是例外：它编码每一行的严重度，行不是圆角卡片。
- **不要用 `opacity` 做文字层级。** 透明度会把对比度一起拉下去。层级用颜色深浅。

### 布局

- **不要三列等宽卡片做卖点展示。** 收藏夹的 `lg:grid-cols-3` 是**数据列表的响应式网格**（卡片数量由收藏数决定，1–2 个时是一列 / 两列），不是「三个特性」那种套路 —— 这是有意识的例外。
- **不要重叠元素。** 每个元素占自己的空间；没有绝对定位堆叠。
- **不要居中 hero。** 这个产品没有 hero —— 首屏是分诊板，一块回答「先看谁」的板。
- **不要 flexbox 百分比计算。** `calc()` 全项目 5 处，**没有一处是百分比口算布局**：一个 token 定义（`--app-chrome-h`）、三处 `100dvh` 减外壳高度（AI 面板、Pod 详情、Pod 列表 —— 那是 dvh Rule 的实现）、一个日志行缩进参考线的 `background-image`（`1.2em`，用 em 所以跟字号缩放）。
- **不要 `h-screen` / `100vh`。** 用 `100dvh`（见 Responsive 的 dvh Rule）。
- **不要在移动端横向溢出。** 见 Responsive 的 No-Horizontal-Overflow Rule。

### 文案

- **不要 AI 套话**（Elevate / Seamless / Unleash / Next-Gen / 无缝 / 赋能 / 下一代）。实测零命中。
- **不要通用占位名**（John Doe / Acme / Nexus）。实测零命中。表单里的 `gpt-4o-mini` / `sk-...` / `https://api.openai.com/v1` 是**真实格式示例**，不是占位名。
- **不要假圆整数字**（99.99% / 50%）。实测零命中。界面上的数字全部来自真实集群。
- **不要填充 UI 文案**（Scroll to explore / Swipe down / 向下滚动 / 滚动箭头）。实测零命中。
- **不要坏图链接。** 实测零命中 —— 界面里没有 `<img>`，唯一的图形是手绘 SVG 的 `LogoMark` 与 Lucide 图标。

### 行为

- **不要入场编排动画**（见 Motion 的 No-Entrance-Choreography Rule）。
- **不要常驻循环动效**，除了三处真正表示「此刻有数据在流动」的 `animate-pulse`（见 Motion 的允许动效表）。
- **不要给权限类错误配「重试」。** 重试不会授予权限。
- **不要把「读不到」渲染成「没有」。**
- **不要让点不动的控件占位。** 计数为 0 的筛选项不渲染。
- **不要让同一块面板同时说两种状态。**

---

`docs/design/2026-10-20-ui-direction.md` 和 `docs/design/2026-10-21-ui-round-2.md` 记的是**方向决策**（这个界面要往哪走）；本文件记的是**当前实现**（它现在长什么样）。两者不冲突：前者是为什么，后者是怎么。当实现漂移时，先改实现，再回来更新这份文件——不要反过来用文档去覆盖已经验证过的实现。
