export default {
  login: {
    username: '用户名',
    usernamePlaceholder: '用户名',
    bearerOnly: '此部署仅接受 API 令牌，请通过脚本或 CLI 以 Authorization 请求头发送，此处无需输入。',
    openHint: '此部署未启用登录，无需凭据即可进入。',
    openEnter: '直接进入',
    clustersUnavailable: '无法列出你可访问的集群。',
    clustersUnavailableHint: '此时继续会看到服务端自己的集群，而不是你的，所以 Culprit 停在了这一步。这通常是临时故障 —— 可以重试，或退出后重新登录。',
    retryClusters: '重试',
    optional: '(可选)',
    otpPlaceholder: '例如 123456',
    submitting: '登录中…',
    submit: '登录',
    verifiedAs: '已通过 {user} 验证身份',
    clusterLabel: 'K8s 集群',
    clusterCount: '(共 {count} 个)',
    clusterPlaceholder: '选择要管理的集群',
    connecting: '连接中…',
    connect: '连接',
    relogin: '重新登录',
    failed: '登录失败',
    clusterFailed: '选择集群失败',
    // ponytail: 动态字段的标签归前端管。
    //
    // 这些标签以前是后端 auth plugin 写死的中文（「访问令牌」「密码」
    // 「MFA 一次性码」），英文界面里也显示中文 —— 一个英文界面上写着
    // 「MFA 一次性码（6 位 TOTP）」的登录框，看起来像没做完。
    //
    // 后端仍然发 label（那是它对字段的理解，第三方 plugin 也可能用），
    // 但前端有同名字段的翻译时用自己的，没有才退回后端那个。key 用的是
    // 字段的 name（token / password / otp），那是稳定的机器名。
    field: {
      token: '访问令牌',
      password: '密码',
      otp: 'MFA 一次性码（6 位 TOTP）',
      kubeconfig: 'kubeconfig',
      server: 'API Server 地址',
      bearer_token: 'Bearer Token',
      cluster_user: '集群账号',
      cluster_password: '集群密码',
      insecure: '跳过 TLS 证书校验',
    },
    fieldHint: {
      kubeconfig: '三选一：粘贴完整 kubeconfig；或填 API Server + Token；或 API Server + 账号密码',
      insecure: '自签证书的集群才需要勾选',
    },
  },
  dashboard: {
    // ponytail: 可见的是绝对时刻，相对时间做 title。
    // 相对时间是一句关于「现在」的话，读者要信浏览器的时钟；绝对时刻是
    // 一个能复述的事实 —— 凌晨三点跟人确认「你看到的是哪一版」的时候，
    // 要的是后者。
    updatedAt: '更新于 {time}',
    updatedTitle: '{stamp} · {rel}',
    // ponytail: 只留规模，不留结论。
    // 原来这一行是「287 个 Pod · 258 运行中 · 0 失败 · 3/3 节点 · 25 警告」，
    // 而这五个数字在下面各出现一次（阶段图例、行动卡）。首屏 22 个数字里
    // 有 8 个是重复的，重复的那部分全在这一行。
    compactStats: '{total} 个 Pod · {nodes}',
    nodesReadyCount: '{ready}/{total} 节点就绪',
    nodesUnreadable: '节点信息不可读',
    refresh: '刷新',
    refreshFailed: '刷新失败，仍是上一次的数据',
    // ponytail: 换命名空间时旧快照留在屏幕上（见 staleScope），而它不属于
    // 当前范围 —— 不说出来的话，读者会把上一个 namespace 的数字当成这个的。
    switchingScope: '正在切换范围，下面仍是 {scope} 的数据',
    actionRequired: '其他待处理',
    actionHint: '点链接去查',
    // 判定桶的名字，不是 phase 的名字。`pods.filterBroken` / `pods.filterWatch`
    // 用的就是这两个词，一个事实一个说法。
    actionBrokenPods: '{count} 个 Pod 坏了',
    actionBrokenPodsDetail: 'Pods 页已自动过滤「坏了」',
    actionWarningEvents: '{count} 个 Warning 事件',
    actionWarningEventsDetail: 'Events 页已自动过滤 Warning',
    actionWarningEventsRepeated: '同一告警已重复 {count} 次',
    actionNodesNotReady: '{count} 个 Node 未就绪',
    actionNodesNotReadyDetail: '节点就绪 {ready}/{total}',
    actionNeedsAttention: '{count} 个 Pod 需要人看一眼',
    statHealth: '健康',
    statPods: 'Pod 总数',
    statPodsRunning: '运行中 {count}',
    statAlerts: '告警',
    statAlertsHint: '5min 内最近',
    statNodes: '节点',
    nodesReady: '就绪',
    heroEyebrow: '最该管的一件事',
    heroAllClear: '一切正常',
    heroAllClearHint: '没有需要你处理的事',
    heroRunningFact: '{running} / {total} 个 Pod 处于 Running',
    heroOpen: '去看看',
    // 分诊板上的「问 AI」入口。预填的问题必须是这一条行动项自己的话 ——
    // 「发生了什么」这种空话等于把工作推回给读者。
    askAi: '问 AI',
    askAiAbout: '问 AI：{topic}',
    askAiQuestionWhy: '{topic}，为什么？',
    askAiQuestionWhat: '{topic}，这是什么意思？',
    phaseDistribution: 'Pod 阶段分布',
    actionNeedsAttentionDetail: '按重启次数倒序，罪魁在前',
    // ponytail: 那张表原来是一张条形图，每根条的长度是 restarts/max ——
    // 真实集群上的前三名是 21,302 / 21,320 / 21,320，画出来是三条一样长
    // 的满格线。条形图的全部意义是相对大小，相对大小恒等于 1 的时候它
    // 什么也没说。现在它是一份名次表，比较的那句话写在这里。
    restartLeadGap: '比第 2 名多 {count} 次',
    restartLeadTie: '与第 2 名持平',
    // ponytail: 主位（`text-2xl md:text-3xl` = 24/30px）放的是数字，后面跟一个单位。
    unitBrokenPods: '个坏掉的 Pod',
    unitNotReadyNodes: '个节点未就绪',
    // 「最高」不是装饰：这一行说的是「N 个 Pod 需要人看一眼」（条目计数），
    // 而主位上那个数字是**单个 Pod 的最高重启次数**，不是这 N 个的
    // 总和。不标出来，一行里就是两种度量语义。
    unitRestarts: '次重启 · 最高',
    unitWarningEvents: '个告警事件',
    recentActivity: '最近活动',
    recentActivityWindow: '最近 1h',
    recentActivityEmpty: '安静 — 1 小时内没有事件',
    frequentRestarts: '频繁重启',
    frequentRestartsEmpty: '无',
  },
  // ponytail: 判定的词汇只住在这里，一个事实一个说法。
  //
  // 「频繁重启」这个判断原来只在 dashboard 的名次表标题上，于是同一个
  // 事实在详情页说不出口——只能拿字段（「运行中 Running」）代替判定。
  // 现在两个地方都从这里取字，它们不可能写岔。
  verdict: {
    frequentRestarts: '频繁重启',
    // 重启轴的判定芯片的读屏名：光说「频繁重启」不说是多少次。
    frequentRestartsLabel: '频繁重启：已重启 {count} 次，需要人看一眼',
    // 「频繁重启」是这个产品的造词，不在 lib/k8sTerms 的 K8s 词典里 ——
    // 而只读账号分发给应用开发后，恰恰是这种词最需要点开看。走
    // ReasonChip 的显式解释，和 K8s 术语同一个入口。
    frequentRestartsWhat: '重启一过 10 次就标成「需要人看一眼」。这条阶梯是 10 / 100 / 1000，它只决定值不值得提，不判断好坏 —— 一个重启了 21,320 次的 Pod 仍然是 Running，它没失败，它需要人。',
    frequentRestartsNext: '先看日志底栏那个「当前实例自」的时刻：重启会换掉一次运行，日志只覆盖那之后的输出，更早的崩溃现场不在这块屏幕里。再看容器的 reason 和事件页。',
    // 证据窗口：只陈述自己的事实（容器的 started_at + 重启次数），
    // 不替 k8s 的行为下结论。
    evidenceWindow: '当前实例：{detail}',
  },
  // ponytail: phase 是 K8s API 的字段值，kubectl 的 STATUS 列写的就是
  // Running / Pending / Failed / Succeeded。值班的人同时盯着 kubectl 面板和
  // Culprit 面板，术语对不上是真实的认知成本；但全中文又让他在 kubectl
  // 里找不到对应词。所以首次出现的地方并列一次，之后一律用中文。
  phase: {
    Running: '运行中 Running',
    Pending: '等待中 Pending',
    Failed: '失败 Failed',
    Succeeded: '已成功 Succeeded',
    Unknown: '未知 Unknown',
  },
  // ponytail: 事件类型和 phase 是同一类东西 —— K8s API 的字段值，kubectl
  // 打印的就是 Warning / Normal。术语首次出现的地方并列一次。
  eventType: {
    Warning: '告警 Warning',
    Normal: '正常 Normal',
  },
  pods: {
    // 没权限读的时候，副标题不能说「0 个」——那是关于集群的假事实。
    subtitleDenied: 'Pod 列表不可读',
    subject: 'Pod 列表',
    subtitle: '{count} 个 · {namespace}',
    // 筛过之后两个数并排：表里是筛后的 N，集群里一共 M。
    subtitleFiltered: '筛后 {shown} / 共 {total} 个 · {namespace}',
    filterAll: '全部',
    filterBroken: '坏了',
    filterWatch: '需要人看一眼',
    filterOk: '正常',
    attentionOnly: '只看待处理',
    attentionOnlyCount: '只看待处理：{count} 个需要人看一眼的 Pod',
    filtersLabel: 'Pod 列表筛选',
    filterByStatus: '按状态筛选',
    searchPlaceholder: '搜索 pod / container / node',
    searchLabel: '搜索',
    filteringLabel: '过滤:',
    resultCount: '{count} 个结果',
    empty: '没有匹配的 Pod',
    emptySearch: '没有匹配「{query}」的 Pod',
    emptyStatus: '没有「{status}」的 Pod',
    emptyHint: '调整搜索词或切换 namespace / 状态过滤',
    emptyActiveFilters: '当前过滤：{filters}',
    filterSearch: '搜索「{query}」',
    filterStatus: '状态「{status}」',
    clearFilters: '清除过滤',
    refresh: '刷新',
    colName: '名称',
    colNamespace: '命名空间',
    colStatus: '状态',
    colContainers: '容器',
    colRestarts: '重启',
    colNode: '节点',
    colAge: '存在时间',
    densityCompact: '紧凑',
    densityStandard: '标准',
    densityLoose: '宽松',
    densityLabel: '行密度',
    largeListHint: '本次拉取了 {count} 个 Pod（当前是前端全量加载，排序和筛选都在本地完成）',
    viewDetail: '查看 {name} 详情',
    containersReady: '{total} 个容器中 {ready} 个就绪',
    containerNotReady: '在跑，但没就绪',
    containerReady: 'ready',
    restartsCount: '{count} 次重启',
    loading: '加载 Pod 列表…',
    pageRange: '第 {from}–{to} 条 / 共 {total} 条',
    perPage: '每页',
    perPageCount: '每页条数',
    pageOf: '第 {page} / {total} 页',
    prevPage: '上一页',
    nextPage: '下一页',
  },
  nodes: {
    subtitle: '{total} 个节点 · {ready} Ready · {pct}% 在线',
    subtitleEmpty: '尚无节点',
    subtitleDenied: '节点列表不可读',
    refresh: '刷新',
    issueNotReady: 'NotReady · 节点离线',
    issueCpuHeadroom: 'CPU 预留过高 · 可分配仅 {pct}%',
    issueMemoryHeadroom: '内存预留过高 · 可分配仅 {pct}%',
    statTotal: '节点总数',
    statReady: '就绪 Ready',
    statReadyHint: '{count} 未就绪',
    statPods: 'Pod 总数',
    podsRunning: '当前运行',
    podCapTitle: '节点上限 {max} 个 Pod（kubelet --max-pods，取自 allocatable.pods）',
    podCap: '上限',
    podOverCap: '超出节点上限 {count} 个，调度器会拒绝新 Pod',
    memory: '内存',
    loading: '加载节点…',
    emptyTitle: '没有节点',
    emptyDescription: '当前集群尚未注册任何 Node',
    // 50 个节点的集群里找那个 NotReady 的以前只能滚 —— 而顶部那张卡已经写着
    // 「2 个未就绪」，却没有任何动作能直接看到它们。
    filtersLabel: '筛选节点',
    filterByStatus: '按状态筛选',
    filterAll: '全部',
    filterReady: '就绪',
    filterNotReady: '未就绪',
    searchPlaceholder: '搜索节点名、角色、系统…',
    searchLabel: '搜索节点',
    clearSearch: '清空搜索',
    clearFilters: '清空筛选',
    // 筛选无匹配**不是**「集群里没有节点」—— 后者是关于集群的一句假事实。
    emptyFilteredTitle: '没有匹配的节点',
    emptyFilteredDescription: '当前筛选在 {total} 个节点里没有匹配。',
    // 节点列表被裁剪 ≠ 集群没有节点。前者要有专门的文案和出口，
    // 否则读者会把权限问题当成事实。
    permissionTitle: '没有权限查看节点',
    permissionDescription:
      '当前身份无权读取节点列表。这不是「集群没有节点」—— 集群里的 Pod 正在某些节点上运行，但节点资源被访问控制裁掉了。请让管理员给你的角色加上 nodes 的读权限。',
    permissionHint: '节点信息仍可从 Pod 详情页查看',
  },
  // 事件正文的句式解释。lib/eventExplain.ts 只列收录了哪些句式，文案在
  // 这里 —— 界面语言跟着浏览器走，英文界面弹出来的解释也必须是英文。
  eventExplain: {
    readinessProbeFailed: {
      what: '就绪探针没过：容器起来了，但健康检查不通过，还不接流量。',
      next: '看探针检查的地址和端口在容器里通不通；它依赖的服务没就绪也会让探针失败。',
    },
    livenessProbeFailed: {
      what: '存活探针没过：kubelet 认为容器已经不健康，会把它重启。',
      next: '看应用是不是卡死或假死；探针超时设得太短也会误杀慢启动的服务。',
    },
    startupProbeFailed: {
      what: '启动探针没过：容器还在起步阶段，kubelet 还没开始给它做存活和就绪检查。',
      next: '先确认探针检查的地址和端口在容器里通不通；应用启动得比探针的容忍时间还慢时，要调大 failureThreshold 或 periodSeconds，而不是去查存活探针。',
    },
    imagePullSecret: {
      what: '镜像拉取凭据（imagePullSecret）读不到，接下来拉镜像很可能失败。',
      next: '检查 secret 的名字和命名空间，确认它存在且装着仓库凭据。',
    },
    backoffRestart: {
      what: '容器反复崩溃，kubelet 正按退避间隔一轮轮重启它。',
      next: '看容器日志最后几行找崩溃原因：启动命令写错、配置缺失、依赖没就绪最常见。',
    },
    oomKilled: {
      what: '容器内存超过上限，被内核杀掉了。',
      next: '调高 resources.limits.memory，或者查应用的内存泄漏和缓存配置。',
    },
    imagePullFailed: {
      what: '拉镜像失败：镜像名、标签或仓库地址有问题。',
      next: '核对镜像引用；私有仓库还要检查拉取凭据和网络连通。',
    },
    volumeMountFailed: {
      what: '存储卷挂载失败，容器起不来。',
      next: '检查 PVC 是否已绑定、StorageClass 是否存在，以及存储插件（CSI）的报错。',
    },
    schedulingFailed: {
      what: '没有节点放得下这个 Pod：调度器把资源数了一圈都不够。',
      next: '看括号里缺的是哪种资源（CPU、内存、端口还是污点），再决定加节点还是调低 requests。',
    },
    evicted: {
      what: '节点资源紧张，kubelet 驱逐了这个 Pod。',
      next: '驱逐后控制器会重建它；根治要看节点压力来源（内存/磁盘）和 Pod 的资源上限。',
    },
    createContainerFailed: {
      what: '容器没建起来：配置有问题，kubelet 创建容器时就失败了。',
      next: '常见原因是启动命令、环境变量或挂载配置写错，对照 Deployment 的容器配置查一遍。',
    },
    clickToExplain: '点击看这句话的解释',
  },
  events: {
    subtitleDenied: '事件列表不可读',
    permissionTitle: '没有权限查看事件列表',
    subtitle: '{namespace} · {filtered} / {total} 个事件',
    refresh: '刷新',
    filterByType: '按类型过滤',
    filterAll: '全部',
    // 一次拉回来最多 1000 条，而以前只能按类型筛 —— 想找「那个
    // ImagePullBackOff 的 Pod」只能 Ctrl+F 或者滚。
    searchPlaceholder: '搜索原因、消息、对象…',
    searchLabel: '搜索事件',
    clearSearch: '清空搜索',
    // 搜不到**不是**「该命名空间下没有事件」—— 后者是关于集群的一句假事实。
    emptySearchTitle: '没有匹配的事件',
    emptySearchDescription: '「{query}」在最近 {total} 条事件里没有匹配。事件保留时间有限，更早的已经清理。',
    showingLatest: '仅显示最近 {count} 条事件',
    // 侧边栏徽标数的是「最近 5 分钟」，这一页列的是全部 Warning。两个数字
    // 并排说出来，读者不用猜哪个是真的（实测：徽标 7 / 页面 8）。
    recentWarnings: '其中最近 {minutes} 分钟 {count} 条',
    nsCurrent: '当前筛选 namespace: {namespace} · 切换到',
    nsAllHint: '查看全集群事件',
    emptyTitle: '该命名空间下没有事件',
    emptyFilteredTitle: '没有 {type} 事件',
    emptyDescription: '集群在该命名空间内未报告事件。事件保留时间有限，过期后会自动清理。',
    emptyFilteredDescription: '当前过滤：{type}。点上方「全部」切回完整列表，或切换到更宽松的 namespace。',
    viewAll: '查看全部',
    times: '次',
    collapse: '收起',
    expand: '展开',
    viewDetail: '查看详情',
    // 列表里一排链接都念「查看详情」，读屏用户不知道各自指向谁。
    viewDetailOf: '查看 {name} 详情',
    andMore: '等 {count} 个',
    folded: '{events} 条折成 {rows} 行',
  },
  favorites: {
    subtitle: '{count} 个收藏',
    emptyTitle: '还没有收藏',
    emptyDescription: '在 Pod 详情页点击星标即可添加收藏',
    open: '打开 {name}',
    delete: '删除',
    deleteFailed: '删除失败，收藏还在',
  },
  // 「没权限读」是它自己的一种状态，不是「加载失败」，也不是「这里是空的」。
  // 三个界面共用这一套说法（Pod 列表 / 事件 / 节点）。
  permission: {
    title: '没有权限查看这份数据',
    titleWith: '没有权限查看 {subject}',
    description: '当前身份无权读取这份数据 —— 它不是空的，是访问控制把它裁掉了。',
    hint: '请让管理员给你的角色加上 {permission} 权限。重试不会授予权限。',
    hintGeneric: '请让管理员给你的角色补上对应的权限。重试不会授予权限。',
  },
  term: {
    // 术语解释的入口在「那个词的芯片」上，而不是另加一个图标：
    // Pod 详情页的标题区只剩 111px 宽，加图标就没地方放标题了。
    clickToExplain: '点击看这个术语的含义',
    // 每个词的解释：是什么 + 怎么办。只解释「是什么」不够——
    // 读者知道了还是不知道该看哪儿。
    explain: {
      CrashLoopBackOff: {
        what: "容器反复启动失败，kubelet 每次重试之间把间隔拉长，所以叫「退避」。",
        next: "看容器日志最后几行：通常是启动命令写错、配置缺失，或依赖的服务还没就绪。",
      },
      ImagePullBackOff: {
        what: "拉不到容器镜像，kubelet 在退避后重试。",
        next: "检查镜像名和标签、私有仓库的拉取凭据，以及节点到仓库的网络。",
      },
      ErrImagePull: {
        what: "拉镜像时直接报错，还没进入退避重试——所以它比 ImagePullBackOff 更具体。",
        next: "凭据、镜像名或仓库地址有问题。kubelet 随后会退避重试，所以紧接着你会看到 ImagePullBackOff。",
      },
      CreateContainerConfigError: {
        what: "容器起不来，因为它的配置不对（引用的 ConfigMap / Secret 找不到，或环境变量缺失）。",
        next: "检查这个 Pod 引用的 ConfigMap 和 Secret 是否存在、名字是否对得上。",
      },
      CreateContainerError: {
        what: "容器进程创建失败，通常是启动命令不存在。",
        next: "检查容器的 command / args，以及镜像里那个路径真的存在吗。",
      },
      OOMKilled: {
        what: "容器超出了内存限制，被内核杀掉。",
        next: "先看它是不是在泄漏；确认不是之后再调高 limit。",
      },
      Error: {
        what: "容器以非零退出码结束了。",
        next: "日志里找退出前的最后几行，通常有具体原因。",
      },
      Completed: {
        what: "容器正常跑完并退出了。",
        next: "这一般不是故障——初始化容器和一次性任务就是这样。",
      },
      RunContainerError: {
        what: "容器运行时（不是应用自己）报错。",
        next: "看事件里的具体消息，多半是挂载或运行时插件的问题。",
      },
      BackOff: {
        what: "事件层的说法：容器在反复重启，退避间隔在拉长。",
        next: "和 CrashLoopBackOff 是同一件事的两种视角——去看容器的日志。",
      },
      Failed: {
        what: "某个动作失败了。具体是什么，看这条事件的消息。",
        next: "消息里写着细节（Failed to pull image / Failed to create pod sandbox…），按那行字查。",
      },
      FailedScheduling: {
        what: "调度器放不下这个 Pod：资源不够、亲和性不匹配、节点有污点，或者卷还没准备好。",
        next: "事件消息里会写缺什么，按它说的找。",
      },
      FailedMount: {
        what: "卷挂载失败。",
        next: "看 PVC 是不是还 Pending，以及节点上有没有挂载失败的残留。",
      },
      FailedAttachVolume: {
        what: "卷没能挂到节点上（和 FailedMount 不同：这一步是节点侧的挂载动作）。",
        next: "看节点的磁盘和挂载点状态，以及那条卷在节点上的残留。",
      },
      FailedToRetrieveImagePullSecret: {
        what: "取不到拉镜像要用的那个 Secret。",
        next: "检查 ServiceAccount 引着的 imagePullSecrets 是否存在。",
      },
      FailedCreatePodSandBox: {
        what: "给 Pod 准备运行环境（网络命名空间、挂载）失败了。",
        next: "常见于 CNI 插件或磁盘压力；先看节点状态。",
      },
      InvalidImageName: {
        what: "镜像名非法——写法不对，kubelet 连试都不用试。",
        next: "检查镜像名的格式（仓库地址 / 标签 / 大小写）。",
      },
      InspectFailed: {
        what: "kubelet 去读容器状态时失败了。",
        next: "多半是容器运行时的问题：看节点状态和该节点的 kubelet 日志。",
      },
      NetworkNotReady: {
        what: "Pod 的网络还没准备好（CNI 插件还没把它接进网络）。",
        next: "看节点的网络插件状态；节点正常的话，过一会儿它自己会好。",
      },
      Unhealthy: {
        what: "存活或就绪探针失败了。探针每失败一次，kubelet 就发一条这样的事件。",
        next: "liveness 探针失败会重启容器，readiness 失败会把 Pod 标成未就绪。先确认探针配置对不对（路径、端口），再看应用是不是真的卡住了。",
      },
      Evicted: {
        what: "Pod 被节点驱逐了，通常是节点内存压力。",
        next: "看节点上的事件；需要的话调高 Pod 的内存 request 或加 QoS 保障。",
      },
      NodeNotReady: {
        what: "节点自己没准备好——kubelet 或网络有问题。",
        next: "这不是 Pod 的问题，先修节点。",
      },
      KubeletNotReady: {
        what: "节点的 kubelet 没能及时汇报状态。",
        next: "先修节点：kubelet 停了、证书过期、或者节点网络断了。",
      },
      NodeHasDiskPressure: {
        what: "节点磁盘满了，kubelet 开始驱逐 Pod。",
        next: "清磁盘（镜像、日志、临时文件）；需要的话给节点加容量。",
      },
      NodeHasMemoryPressure: {
        what: "节点内存吃紧，kubelet 开始驱逐 Pod。",
        next: "看节点上谁占着内存；调度时把 request 调准，别让 Pod 挤在一起。",
      },
      Preempted: {
        what: "Pod 被更高优先级的 Pod 抢走了位置。",
        next: "调整优先级或资源 request，让它别被抢。",
      },
      Terminating: {
        what: "Pod 正在被删除。",
        next: "如果卡住不动，看节点上有没有残留的挂载。",
      },
      Killing: {
        what: "容器正在被终止——多半是 Pod 要更新或删除，也可能是 liveness 探针失败后要重启它。",
        next: "看这条事件前后的消息：更新/delete 会先发 Killing，探针重启也会。",
      },
      ContainersNotReady: {
        what: "Pod 已经创建，但它的容器还没就绪——kubelet 把它们拉起来了，容器却还没通过就绪探针。",
        next: "去「详情」页看是哪个容器没就绪，以及它卡在哪一步。",
      },
      PodCompleted: {
        what: "这个 Pod 的所有容器都正常跑完并退出了。",
        next: "这一般不是故障——Job 和一次性任务就是这样。要看输出看日志。",
      },
      Scheduled: {
        what: "调度器把 Pod 排到了某个节点上。",
        next: "这只是开始。容器起来之前还可能卡在拉镜像、准备卷或者启动本身。",
      },
      SuccessfulCreate: {
        what: "Pod 的沙箱（网络、挂载用的运行环境）创建成功了。",
        next: "这说明节点接受了它；接着看 Started 有没有来。",
      },
      Pulling: {
        what: "正在拉容器镜像。",
        next: "这一步慢或者失败都很常见。ImagePullBackOff 就是它没拉下来。",
      },
      Pulled: {
        what: "容器镜像拉好了。",
        next: "下一步是创建和启动容器。",
      },
      Created: {
        what: "容器创建成功了（还没启动）。",
        next: "看 Started 有没有跟着来。",
      },
      Started: {
        what: "容器已经启动。",
        next: "启动了不等于健康——去看就绪状态和日志。",
      },
      SuccessfulUpdate: {
        what: "一次更新成功了——通常指 Deployment 滚动更新时新副本起来了。",
        next: "想知道更新了什么，去看这个对象最近的变更。",
      },
      SuccessfulDelete: {
        what: "一次删除成功了。",
        next: "如果不是你删的，去看这个对象的审计记录。",
      },
      SawCompletedJob: {
        what: "控制器看到了一个已经完成的 Job（通常是这个 Pod 的父 Job）。",
        next: "这一般不是故障——是控制器在做收尾。",
      },
      ScalingReplicaSet: {
        what: "副本集被扩/缩容了，通常是 HPA 按指标触发的。",
        next: "想知道为什么缩容，去看 HPA 的指标和事件。",
      },
      FindingPod: {
        what: "备份任务找不到它要备份的那个 Pod（CloudNativePG 的 Backup 对象发的，不是 K8s 核心事件）。",
        next: "先看正文里点名的那个 Pod 还在不在：它被删了、重建了、或者名字改了，备份就会一直重试。确认目标 Pod 存在后，再看备份对象自己有没有写对目标。",
      },
    },
  },
  pod: {
    backToPods: '返回 Pod 列表',
    notFoundTitle: 'Pod 不存在或已被删除',
    notFoundMessage: '它可能已经被删掉，或者被重建了 —— ReplicaSet 滚动会换掉名字里的哈希后缀。',
    notFoundSearch: '按名字找',
    refresh: '刷新',
    favorite: '收藏',
    unfavorite: '取消收藏',
    unscheduled: '未调度',
    meta: '元数据',
    expandMeta: '展开元数据',
    collapseMeta: '收起元数据',
    expandMetaTitle: '展开 Pod 元数据',
    collapseMetaTitle: '收起 Pod 元数据',
    metaRestarts: '重启',
    metaAge: '存在时间',
    metaOwner: '属主',
    metaIp: 'Pod IP',
    metaNode: '节点',
    metaNamespace: '命名空间',
    metaContainers: '容器',
    tabLogs: '日志',
    tabEvents: '事件',
    tabDetails: '详情',
    containers: '容器 ({count})',
    containerLogs: '容器日志',
    aiAnalyze: 'AI 分析',
    aiAnalyzeSelected: '分析选中 {count} 行',
    askAiEvents: '问 AI：这些事件',
    eventsAiQuestion: '这些事件说明了什么？请给出根因、影响和下一步建议。',
    eventsAiSummary: '{pod} · {count} 条事件',
    eventsAiSummaryTruncated: '{pod} · {shown}/{total} 条事件（其余超出发送范围）',
    loadingEvents: '加载事件…',
    noEventsTitle: '该 Pod 无相关事件',
    noEventsDescription: 'Kubernetes 集群里没有报告与该 Pod 相关的事件。事件保留时间有限，短暂的事件（如调度成功）可能已过期。',
    logsLoadFailed: '日志加载失败',
    logsDisconnected: '日志连接中断',
  },
  ai: {
    subtitle: '通过 LiteLLM 统一适配 OpenAI / Anthropic / Azure / Gemini / Ollama / DeepSeek 等',
    addTitle: '添加 Provider',
    editTitle: '编辑 Provider',
    oneEnabledHint: '系统限制同时只能启用一个模型：启用新的 Provider 前需先禁用当前启用的。',
    emptyTitle: '没有 Provider',
    emptyDescription: '点击右上角添加',
    enabled: '已启用',
    isDefault: '默认',
    setDefault: '设为默认',
    edit: '编辑',
    delete: '删除',
    deleting: '删除中…',
    deleteTitle: '删除 Provider？',
    deleteDescription: '将删除 {name}。已使用此 Provider 的 AI 分析记录不会被清理，但新增分析将无法选择它。此操作不可撤销。',
    cancel: '取消',
    save: '保存',
    fieldName: '名称',
    fieldNamePlaceholder: '默认',
    fieldProvider: '服务商',
    fieldModel: '模型',
    fieldApiKey: 'API 密钥',
    fieldBaseUrl: 'Base URL（可选）',
    formSetDefault: '设为默认 provider',
    askTitle: '问 Culprit',
    // 数据流向告知。模型部署位置没有硬约束（内网自托管或外部 SaaS 都可能），
    // 所以这三句必须按当前配置选，不能写死。
    subject: 'AI 模型配置',
    askAdmin: '请让管理员给你的角色加上 {permission} 权限。',
    sendsLogsTo: '这会把 Pod 的日志片段发给',
    sendsContextTo: '这会把你输入的问题和当前集群的概况发给',
    // 判定的是地址的形状，不是事实：split-horizon DNS、跨网段的私网 IP
    // 都是反例。所以措辞是「看起来」，不是断言。
    endpointLocal: '。{host} 看起来是你自己网络里的地址，内容不会发到你的网络之外。',
    // 没有 api_base 时（Ollama 这类本地 provider 的默认端点）没有地址可印。
    endpointLocalNoAddress: '。它走本机默认端点，内容不会发到你的网络之外。',
    endpointDefaultRoute: '。它走 LiteLLM 的默认路由（按 provider 名选厂商端点，通常是外部的公开 API）。',
    endpointExternal: '。{host} 看起来在你的网络之外，内容会发到它上面。',
    askDescription: '带上当前集群的上下文提问',
    askContextLabel: '上下文',
    askContextLoading: '正在收集集群状态…',
    askContextFailed: '收集集群上下文失败',
    // ponytail: 面板原来把整份机器快照（英文 markdown，给模型看的）直接
    // 糊在面板上，占掉四成高度，读者一句都用不上。先给一句人话摘要，
    // 原始快照收进一个折叠里。
    askContextSummary: '集群 {cluster} · 命名空间 {namespace} · {total} 个 Pod（{running} 运行中 / {failed} 失败）· {nodes} · {warnings}',
    warningsCount: '{count} 个告警',
    warningsUnreadable: '告警数不可读',
    askContextShow: '查看原始上下文',
    askContextHide: '收起原始上下文',
    askQuestionLabel: '问题',
    askQuestionPlaceholder: '例如：哪个 Pod 在反复重启？',
    askSubmitHint: '回车换行 · ⌘/Ctrl + 回车提问',
    askSubmit: '提问',
    askConfigure: '去配置模型',
    answerLabel: '回答',
    answerMeta: '{model} · {seconds} 秒',
    answerCopy: '复制',
    answerCopied: '已复制',
    // 还回来的上一条答案旁边那个出口。误触 Esc 之后答案还在，但读者需要
    // 一个能主动丢掉它的动作 —— 否则他就被锁在上一条里了。
    newQuestion: '新问题',
    // 还回来的上一条答案上面那行。上一条的依据可能已经过时（重开时上下文
    // 会重新抓），不说清的话读者会把它当成对当前问题的回答。
    restoredAnswer: '这是上一次提问的答案，重开面板时保留下来的。上下文可能已经变了。',
    // 答案下面那行：引用里的行号指的是哪一次运行。重启过的 Pod 只留最后一次
    // 的输出 —— 不说清，读者会把「模型说这一行说明 X」当成「这一行说明 X」，
    // 而上一轮崩溃的行根本不在片段里。只陈述我们自己的 started_at。
    evidenceWindow: '引用的行号来自这一段输出：{window}。更早的运行不在片段里。',
    analyzePrompt: '请分析这些日志的根因、异常点和建议',
    analyzeQuestionHint: '留空则默认分析根因、异常点与建议。也可以就这些行提问——某个时间段、某个错误、某个 trace。',
    scopeLabel: '范围：',
    analyzeFailed: '分析失败',
    noProvider: '请先在「AI 设置」中配置并启用一个模型',
    // 配好之后能得到什么 —— 这两种问题的上下文来源不同（PRODUCT.md）：
    // 集群级的发集群快照，Pod 日志级的发日志片段。写在这里，让「去配置」
    // 这个动作值不值得做一眼可见。
    noProviderHint: '配好之后，这里能带集群上下文回答「哪个 Pod 在反复重启」，或带日志片段回答「它为什么起不来」。',
    askTimeout: '请求超时，模型没有在时限内返回',
    askNoActiveCluster: '还没有选中的集群',
    logAnalysisTitle: 'AI 日志分析',
    logAnalysisDescription: '把日志片段发给 AI 模型分析根因',
    logExcerpt: '日志片段（最近 {lines} 行 / {count} 字符）',
    // 「发出去多少」是读者的决定：日志里有敏感内容时想少发，找三小时前那次
    // OOMKilled 时想多发。
    excerptSizeLabel: '选择发给模型的日志行数',
    aiAnalyze: 'AI 分析',
    analyzing: 'AI 正在分析…',
    analyze: '分析',
    stop: '停止',
    retry: '重试',
    // 面板开着时换了集群/命名空间：快照是按旧范围取的，还照着它提问就是
    // 拿旧证据回答新范围。所以停掉提交，并说清为什么停。
    scopeStale: '集群或命名空间已切换，这份上下文已经失效。重新打开面板再问。',
    close: '关闭',
  },
  settings: {
    subtitle: '配置 Culprit 集群驾驶舱',
    aiDesc: '配置 OpenAI / Anthropic / 自定义端点，用于日志智能分析',
    configHeading: '配置',
    contextHeading: '当前集群上下文',
    clusterLabel: '集群',
    notSelected: '未选择',
    switchHint: '切换集群 / namespace 用顶栏的 combobox。',
    accountHeading: '账号',
    logout: '登出',
    logoutDesc: '清除本地会话，回到登录页',
    aboutHeading: '关于',
    aboutApp: '应用',
    aboutTheme: '模式',
    aboutStorage: '存储',
    aboutStorageValue: '主题 / 语言 / 当前集群 / namespace / 行密度（localStorage）',
    logoutConfirmTitle: '确认登出？',
    logoutConfirmBody: '登出后会回到登录页，本地会话将被清除。',
    cancel: '取消',
  },
  nav: {
    dashboard: '总览',
    // ponytail: 中文界面里不夹英文。
    //
    // 「总览 / Pods / Nodes / Events / 收藏夹」—— 三个英文夹在两个中文
    // 中间，读起来像翻译没做完。规则定成：Kubernetes 的资源名保留原样
    // （Pod 是专有名词，中文工程师也说 Pod），其余一律中文。
    pods: 'Pod',
    nodes: '节点',
    events: '事件',
    favorites: '收藏夹',
    ai: 'AI 模型',
    settings: '设置',
    main: '主导航',
    tagline: '集群驾驶舱',
    skipToContent: '跳到主内容',
    skipToNav: '跳到导航',
    openMenu: '打开菜单',
    home: 'Culprit 首页',
    drawerTitle: '导航菜单',
    // 徽标数的是最近 5 分钟的告警，不说窗口的话，「2」读起来像总数。
    warningBadgeHint: '最近 5 分钟的告警（{count} 条）',
    // 按钮用动作名，面板标题用产品名 —— 同名的话读屏用户会听到两个
    // 「问 Culprit」，分不清是按钮还是刚打开的面板。
    askAi: '问 AI',
    // 抽屉里的命令面板入口。⌘K 是键盘和弦，触屏上没有它 —— 而资源搜索
    // （搜 Pod 名直接跳详情）是这个产品最快的导航路径，不能在手机上结构性
    // 不可达。叫「搜索」而不叫「命令面板」：读者要的是那个能力，不是那个名字。
    search: '搜索 / 跳转',
  },
  route: {
    login: '登录',
    dashboard: '总览',
    pods: 'Pod',
    podDetail: 'Pod 详情',
    nodes: '节点',
    events: '事件',
    favorites: '收藏夹',
    ai: 'AI 模型',
    settings: '设置',
  },
  notFound: {
    title: '页面不存在',
    description: '这个地址没有对应的页面。',
    backHome: '回到总览',
  },
  state: {
    empty: '暂无数据',
    error: '加载失败',
    // 跟「加载失败」分开：请求没到后端，读者该去查网络或后端进程，
    // 而不是去猜后端返回了什么。
    networkError: '连不上后端（网络中断或超时）',
    loading: '加载中…',
    retry: '重试',
  },
  // 浏览器报告离线时的提示条。不整页降级：旧快照仍然能看，但要说清它多旧。
  offline: {
    banner: '你已离线，屏幕上是断网前的数据',
    bannerSeconds: '{seconds} 秒前',
    bannerMinutes: '{minutes} 分钟前',
  },
  // 「屏幕上的数据有多旧」——列表页断网后以前什么都不说，读者会把自己看到的
  // 那一版当成现在的真相（总览页早就有这句话）。
  stale: {
    seconds: '数据更新于 {seconds} 秒前',
    minutes: '数据更新于 {minutes} 分钟前',
    refreshFailed: '刷新失败，屏幕上是上一次的数据',
  },
  // 渲染出错（error boundary 接住）时的降级界面。
  // 「出错了」三个字不够：读者要知道自己能做什么 —— 重新载入，或者点侧栏离开。
  fatal: {
    title: '这个页面出了点问题',
    body: '这是界面的错误，不是集群的。重新载入通常能恢复。',
    reload: '重新载入',
    navStillWorks: '侧边栏还能用，可以先去看别的页面。',
    unhandled: '后台有一个操作没完成。界面其余部分不受影响。',
  },
  cluster: {
    select: '选择集群',
    search: '搜索集群…',
    empty: '没有匹配的集群',
    hintCurrent: '当前',
  },
  namespace: {
    select: '选择命名空间',
    search: '搜索命名空间…',
    empty: '没有匹配的命名空间',
    all: '所有命名空间',
    lockedOnDetail: 'Pod 详情页的命名空间由地址决定，这里改不了这一页',
  },
  // ponytail: vue-sonner 早就装好并挂载了 Toaster，但全项目 0 次调用 toast() ——
  // 删除 Provider、删除收藏、复制日志、清空日志全靠页面重渲染表达结果，
  // 用户拿不到任何确认。toast 段把「操作结果」和「界面语言」绑在一起。
  toast: {
    providerDeleted: '已删除 Provider「{name}」',
    providerSaved: '已保存 Provider「{name}」',
    providerDefault: '已把「{name}」设为默认',
    favoriteDeleted: '已删除收藏',
    favoriteAdded: '已收藏 {name}',
    providerActionFailed: '操作失败，请重试',
    logsCopied: '已复制 {count} 行日志到剪贴板',
    logsCopyFailed: '复制失败，请检查剪贴板权限',
    logsDownloaded: '已下载 {count} 行日志',
    logsCleared: '已清空日志视图',
    aiAnswerCopied: '已复制回答',
    aiAnswerCopyFailed: '复制失败，请检查剪贴板权限',
  },
  theme: {
    label: '主题',
    light: '亮色',
    dark: '暗色',
    system: '跟随系统',
  },
  select: {
    placeholder: '请选择',
    search: '搜索 {label}…',
    empty: '没有匹配项',
  },
  log: {
    filterAll: '全部',
    severityLines: '{bucket} · {count} 行',
    // ponytail: 分类器认不出来的行单独一档。它们以前被算进 INFO，
    // 于是「INFO+ 513」说的是 513 行都没被读懂。
    severityUnknown: '未识别',
    severityUnknownLines: '未识别 · {count} 行',
    severityUnknownRow: '这一行没有可识别的级别',
    severityMapLabel: '日志位置与严重度分布',
    severityMapTitle: '严重度分布 · 点击或拖动跳转，方向键滚动',
    // `aria-valuetext`：滑块的值是像素（读屏会念「滑块 43314」），换成能听懂的
    // 说法 —— 第几行 / 共几行。
    severityMapValue: '第 {line} 行，共 {total} 行',
    // trace 筛选生效时的可见指示（搜索框里那串 `trace:<uuid>` 不是自解释的）。
    traceFilterActive: '只看这条 trace',
    traceFilterTitle: '点一下清除 trace 筛选',
    // 引用跳转找不到那一行时说的话。它可能已经从缓冲里滚出去了（超出
    // 10000 行的上限），也可能已经不在了 —— 两种都是「你点的那一行不在这
    // 里」，而读者需要知道自己的引用不是假的。
    citeLineGone: '那一行已经不在当前的日志里了',
    // ponytail: 容器这一行是筛选器，不是页签。
    //
    // 它原来用 role="tablist" / role="tab" —— 没有 tabpanel，没有
    // 方向键导航，可读器却会把它念成「页签」。现在是一个按钮组，按钮
    // 用 aria-pressed 表达「选中了哪个容器」。
    containerFilterLabel: '按容器筛选',
    container: '容器',
    // 级别那一行已经有一个「全部」，这一行得说清楚自己筛的是什么。
    containerAll: '所有容器',
    searchPlaceholder: '过滤（内容 / 容器 / 级别） · / 聚焦搜索',
    selectedCount: '已选 {count} 行',
    selectionHint: '⌘/Ctrl+点击选中一行 · Shift+点击选区',
    clearSelection: '清除选择',
    regexToggle: '正则',
    caseToggle: '区分大小写',
    invalidRegex: '正则不合法 —— 按字面匹配',
    hitCounter: '命中 {n}/{total}',
    hitPrev: '上一处命中',
    hitNext: '下一处命中',
    timeRangeLabel: '时间范围',
    timeRangeAll: '不限',
    timeRange5m: '最近 5 分钟',
    timeRange15m: '最近 15 分钟',
    timeRange1h: '最近 1 小时',
    timeRange6h: '最近 6 小时',
    timeRange24h: '最近 24 小时',
    traceListLabel: 'Trace 列表',
    traceListTitle: '当前窗口的 Trace',
    traceListHint: '每行一个请求；点一条 trace 只看它的行。',
    traceListEmpty: '当前缓冲里没有带 trace 的行。',
    traceLines: '{count} 行',
    traceErrors: '{count} 个错误',
    searchLabel: '过滤日志',
    clearFilterLabel: '清除过滤',
    searchHistoryLabel: '搜索历史',
    searchHistoryClearAll: '清除全部',
    pauseLabel: '暂停 (P)',
    resumeLabel: '继续 (K)',
    followOffLabel: '关闭自动跟随',
    followOnLabel: '开启自动跟随',
    clearLabel: '清空',
    copyAllLabel: '复制全部 (C)',
    downloadLabel: '下载日志',
    shortcutsHelpLabel: '快捷键帮助 (?)',
    shortcutsTitle: '快捷键 (?)',
    shortcutsHeading: '快捷键',
    field: '字段',
    filterField: '过滤含 {field} 字段的行',
    clearFieldFilter: '清除字段过滤',
    outputLabel: '日志输出（最新在下）',
    newLines: '{count} 条新 · 跳转',
    emptyTitle: '暂无日志',
    // ponytail: 读取失败和「暂无日志」是两件事。之前它们同时出现，
    // 互相矛盾：上面一条红条说读取失败，下面说等待容器输出。
    emptyWaiting: '等待容器输出…',
    emptyPaused: '日志已暂停',
    emptyFilteredTitle: '当前过滤无匹配',
    filteredOut: '{count} 行被过滤掉，',
    currentFilter: '当前条件：',
    filterQuery: '「{query}」',
    clearFilters: '清空过滤',
    filterTraceTitle: '按 trace_id 过滤: {traceId}',
    filterTraceLabel: '按 trace_id {traceId} 过滤',
    collapseJson: '折叠 JSON',
    expandJson: '展开 JSON',
    toggleJsonLabel: '切换 JSON 展开',
    collapse: '收起',
    expandRemaining: '展开剩余 {count} 字',
    moreChars: '+{count} 字',
    moreActions: '更多',
    menuToggleWrap: '切换自动换行',
    menuClear: '清空当前屏幕',
    clearConfirmTitle: '清空当前日志？',
    clearConfirmBody: '这一屏的内容会被清掉，集群里的日志不受影响。',
    clearConfirmOk: '清空',
    clearConfirmCancel: '取消',
    wrapStateOn: '已开启',
    wrapStateOff: '已关闭',
    foldTooltip: '本组 ×{count}（点击展开全部）',
    foldMore: '… 共 {count} 条',
    foldTitle: '本组 {count} 条相同的日志 · 点击展开',
    linesUnit: '行',
    localTime: '本地时间 {tz}',
    localTimeHint: '时间列显示的是本机时区的时间',
    windowFull: '窗口只装最近 {lines} 行',
    // ponytail: 写清会拉多少。
    //
    // 这个动作把回填窗口从 500 行放大到后端上限 5000 行，而且**只给一次**
    // —— 再点没有更多可拿，按钮直接消失。读者点下去之前不知道它要拉 10 倍
    // 的数据（内网 apiserver 也会真的去读那 5000 行），所以写进按钮里。
    loadEarlier: '加载更早（最多 5000 行）',
    live: '实时',
    paused: '已暂停',
    disconnected: '连接已断开',
    // 403：既不是暂停也不是断开。重试不会授予权限，而「连接已断开」会把
    // 读者引去查网络 —— 方向是错的。
    denied: '没有权限读取',
    scrollHint: '滚动到底部查看最新',
    autoFollow: '自动跟随',
    help: {
      focusSearch: '聚焦搜索',
      errorsOnly: '仅显示 error（再按取消）',
      pause: '暂停 / 继续',
      clear: '清空日志',
      jumpError: '下一条 / 上一条 error',
      jumpHit: '下一处 / 上一处搜索命中',
      querySyntax:
        '直接输关键词就行（内容 / 容器 / 级别都会匹配）。可选语法：level:err · container:app · -排除 · "精确短语"。两个开关：.* 把词当正则，Aa 区分大小写。',
      scroll: '向下 / 向上滚动 5 行',
      toggle: '显示 / 隐藏快捷键说明',
    },
  },
  palette: {
    placeholder: '输入命令、页面或操作…',
    // 屏读器的名字和说明。视觉上不给它们位置：面板的标题就是搜索框的
    // placeholder，说明是底下那排页脚提示。
    dialogTitle: '命令面板',
    dialogDescription: '输入以搜索页面、操作和 Pod；方向键选择，回车打开。',
    noResults: '未找到结果。',
    navGroup: '导航',
    resourcesGroup: '资源',
    resourcesEmpty: '没有匹配的 Pod',
    resourcesTypeToSearch: '输入至少 2 个字符以搜索 Pod',
    actionsGroup: '操作',
    shortcutsTitle: '快捷键',
    footer: {
      select: '选择',
      open: '打开',
      close: '关闭',
      allShortcuts: '全部快捷键',
    },
    shortcuts: {
      openPalette: '打开命令面板',
      quickNav: '快速跳转：先按 g，再按 d 总览 / p Pod / n 节点 / e 事件 / f 收藏夹',
      showPanel: '显示快捷键面板',
      openAi: '打开 AI 助手',
      searchNative: 'LogViewer 搜索（保留原生行为）',
      logPanelScope: '仅在日志面板内生效',
    },
    actions: {
      refresh: '刷新当前页面',
      ai: '打开 AI 助手',
      jumpToPod: '跳到 Pod',
      shortcuts: '显示快捷键面板',
    },
  },
}
