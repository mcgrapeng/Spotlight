---
version: 1
slug: "frontend-src"
primary_target: "frontend/src"
related_targets: ["frontend/src/views/DashboardView.vue"]
---

## Direction contract

THESIS: 一块只回答「先看谁」的板。严重度是格子，不是胶囊；全界面只有一个发光光标，停在现在该处理的那一行。它拒绝这个品类的默认排布：侧边栏 + 卡片画廊 + 空卡片里一个大数字。

OWN-WORLD: 墨底（#0B0E13）+ 板面（#151A22）+ 一条承担外壳的承诺色轨；严重度四色（红 #E5484D / 琥珀 #F5A524 / 绿 #3CCB7F / 灰）是一个**系统**而不是点缀；被灯照亮的那一行用暖色 #FFD9A8；板面密度（行高 22px，不浪费卡片内边距）；Geist 承担名字与标签，Geist Mono 承担一切字面量与数字（tabular-nums）。

STORY: 读者先看见光标停在哪一行（该处理什么），再读到判定与原因（为什么），然后在占满视口的日志舞台里看证据，最后向右侧停靠的会诊意见（AI）提问——四步在同一个视口里完成，不切页签。

FIRST VIEWPORT: 顶栏 44px（logo、集群、命名空间、⌘K）；一条极窄的病历条（Pod 名、判定、一枚严重度格子、重启 / 存在时间 / Pod IP / 容器）；**日志舞台占满剩余视口**——左列时间戳、第二列严重度实心格子、第三列容器名、第四列等宽正文，右缘一条 10px 严重度分布条；右侧停靠「会诊意见」面板约 320px（上下文摘要 + 分析正文 + 提问框），可折叠；状态栏贴底。

FORM: 急诊分诊板（我的候选列表第 5 位，摇号指派）。seed: 58cc6f71fd869574

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
