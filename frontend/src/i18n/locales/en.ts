export default {
  login: {
    username: 'Username',
    usernamePlaceholder: 'Your username',
    bearerOnly: 'This deployment accepts an API token only. Send it as an Authorization header from a script or CLI — there is nothing to type here.',
    openHint: 'This deployment runs without login — no credentials needed.',
    openEnter: 'Enter',
    clustersUnavailable: 'Could not list the clusters available to you.',
    clustersUnavailableHint: 'Connecting now would show the server\'s own cluster, not yours, so Culprit stopped here. This is usually temporary — try again, or sign out and back in.',
    retryClusters: 'Try again',
    optional: '(optional)',
    otpPlaceholder: 'e.g. 123456',
    submitting: 'Signing in…',
    submit: 'Sign in',
    verifiedAs: 'Authenticated as {user}',
    clusterLabel: 'K8s cluster',
    clusterCount: '({count} available)',
    clusterPlaceholder: 'Select the cluster to manage',
    connecting: 'Connecting…',
    connect: 'Connect',
    relogin: 'Sign in again',
    failed: 'Sign-in failed',
    clusterFailed: 'Failed to select cluster',
    // The dynamic field labels belong to the frontend — see the zh-CN
    // note. The backend still sends a label (its own wording, and what a
    // third-party plugin would use); the frontend prefers its own
    // translation and falls back to that one when it has none.
    field: {
      token: 'Access token',
      password: 'Password',
      otp: 'MFA one-time code (6-digit TOTP)',
      kubeconfig: 'kubeconfig',
      server: 'API Server URL',
      bearer_token: 'Bearer token',
      cluster_user: 'Cluster username',
      cluster_password: 'Cluster password',
      insecure: 'Skip TLS certificate verification',
    },
    fieldHint: {
      kubeconfig: 'Pick one: paste a full kubeconfig; or API Server + token; or API Server + username and password',
      insecure: 'Only for clusters with self-signed certificates',
    },
  },
  dashboard: {
    updatedAt: 'Updated {time}',
    updatedTitle: '{stamp} · {rel}',
    // ponytail: scale only — see the zh-CN note. Every number in this line
    // used to be repeated further down the same screen.
    compactStats: '{total} pods · {nodes}',
    nodesReadyCount: '{ready}/{total} nodes ready',
    nodesUnreadable: 'node info not readable',
    refresh: 'Refresh',
    refreshFailed: 'Refresh failed — still showing the last snapshot',
    // The old snapshot stays on screen across a namespace switch (see
    // staleScope) but no longer describes the current scope — say so.
    switchingScope: 'Switching scope — still showing {scope}',
    actionRequired: 'More to handle',
    actionHint: 'Follow a link to investigate',
    // Verdict-bucket names, not phase names — the same words as
    // `pods.filterBroken` (Broken) and `pods.filterWatch` (Needs a look).
    actionBrokenPods: '{count} pods broken',
    actionBrokenPodsDetail: 'The Pods page is already filtered to Broken',
    actionWarningEvents: '{count} Warning events',
    actionWarningEventsDetail: 'The Events page is already filtered to Warning',
    actionWarningEventsRepeated: 'the same alert has repeated {count} times',
    actionNodesNotReady: '{count} nodes not ready',
    actionNodesNotReadyDetail: 'Node Ready {ready}/{total}',
    actionNeedsAttention: '{count} pods need a look',
    statHealth: 'Health',
    statPods: 'Total pods',
    statPodsRunning: 'Running {count}',
    statAlerts: 'Alerts',
    statAlertsHint: 'Last 5 min',
    statNodes: 'Nodes',
    nodesReady: 'Ready',
    heroEyebrow: 'The one thing to handle',
    heroAllClear: 'All good',
    heroAllClearHint: 'Nothing needs your attention',
    heroRunningFact: '{running} / {total} pods are Running',
    heroOpen: 'Take a look',
    // The "Ask AI" entry on the triage board. The prefilled question has to be
    // this action item's own words — "what happened" hands the work back.
    askAi: 'Ask AI',
    askAiAbout: 'Ask AI: {topic}',
    askAiQuestionWhy: '{topic} — why?',
    askAiQuestionWhat: '{topic} — what does that mean?',
    phaseDistribution: 'Pod phase distribution',
    actionNeedsAttentionDetail: 'Sorted by restarts, worst first',
    restartLeadGap: '{count} more than 2nd place',
    restartLeadTie: 'Level with 2nd place',
    unitBrokenPods: 'broken pods',
    unitNotReadyNodes: 'nodes not ready',
    // 「最高」的对照：这一行的标签是条目计数（N pods），主位上的大数字是
    // 单个 Pod 的最高重启次数。不标出来就是一行两种度量语义。
    unitRestarts: 'restarts · worst',
    unitWarningEvents: 'warning events',
    recentActivity: 'Recent activity',
    recentActivityWindow: 'Last 1h',
    recentActivityEmpty: 'Quiet — no events in the last hour',
    frequentRestarts: 'Frequent restarts',
    frequentRestartsEmpty: 'None',
  },
  // ponytail: verdict vocabulary lives here only — one fact, one wording.
  // See zh-CN.ts. These are the interface's own judgements, not K8s field
  // values, so the English locale says them in English.
  verdict: {
    frequentRestarts: 'Frequent restarts',
    frequentRestartsLabel: 'Frequent restarts: restarted {count} times, needs a look',
    // 「频繁重启」 is this product's own coinage, not a K8s field value, so it
    // is not in the lib/k8sTerms dictionary — and the read-only `viewer` is
    // exactly the reader who needs it explained. Same entry point as the K8s
    // terms, via ReasonChip's explicit explanation.
    frequentRestartsWhat: 'Anything past 10 restarts is marked "needs a look". The ladder is 10 / 100 / 1000 and it only decides whether a pod is worth mentioning, not whether it is well — a pod that restarted 21,320 times is still Running. It has not failed. It needs a person.',
    frequentRestartsNext: 'Start from the "current instance since" line in the log status bar: a restart replaces a run, so the log only covers what came after it, and the earlier crashes are not on this screen. Then read the container reason and the events tab.',
    evidenceWindow: 'Current instance: {detail}',
  },
  // ponytail: see zh-CN.ts. The phase names are K8s API field values — the
  // same words kubectl prints — so the English locale keeps them verbatim.
  phase: {
    Running: 'Running',
    Pending: 'Pending',
    Failed: 'Failed',
    Succeeded: 'Succeeded',
    Unknown: 'Unknown',
  },
  // ponytail: see zh-CN.ts. Event types are K8s API field values too.
  eventType: {
    Warning: 'Warning',
    Normal: 'Normal',
  },
  pods: {
    // When the list is not readable, the subtitle must not say "0" \u2014
    // that is a false fact about the cluster.
    subtitleDenied: 'Pod list not readable',
    subject: 'the pod list',
    subtitle: '{count} · {namespace}',
    // Filtered: the table shows {shown}, the cluster holds {total}.
    subtitleFiltered: '{shown} of {total} after filtering · {namespace}',
    filterAll: 'All',
    filterBroken: 'Broken',
    filterWatch: 'Needs a look',
    filterOk: 'Healthy',
    attentionOnly: 'needs attention',
    attentionOnlyCount: 'needs attention: {count} pods need a look',
    filtersLabel: 'Pod list filters',
    filterByStatus: 'Filter by status',
    searchPlaceholder: 'Search pod / container / node',
    searchLabel: 'Search',
    filteringLabel: 'Filter:',
    resultCount: '{count} results',
    empty: 'No matching pods',
    emptySearch: 'No pods match “{query}”',
    emptyStatus: 'No pods match “{status}”',
    emptyHint: 'Adjust the search term, or switch the namespace / status filter',
    emptyActiveFilters: 'Current filters: {filters}',
    filterSearch: 'search “{query}”',
    filterStatus: 'status “{status}”',
    clearFilters: 'Clear filters',
    refresh: 'Refresh',
    colName: 'Name',
    colNamespace: 'Namespace',
    colStatus: 'Status',
    colContainers: 'Containers',
    colRestarts: 'Restarts',
    colNode: 'Node',
    colAge: 'Age',
    densityCompact: 'Compact',
    densityStandard: 'Standard',
    densityLoose: 'Comfortable',
    densityLabel: 'Row density',
    largeListHint: '{count} pods loaded at once (the list is currently fetched whole and sorted/filtered in the browser)',
    viewDetail: 'View details for {name}',
    containersReady: '{ready} of {total} containers ready',
    containerNotReady: 'running, but not ready',
    containerReady: 'ready',
    restartsCount: '{count} restarts',
    loading: 'Loading pods…',
    pageRange: '{from}–{to} of {total}',
    perPage: 'Per page',
    perPageCount: 'Items per page',
    pageOf: 'Page {page} of {total}',
    prevPage: 'Previous page',
    nextPage: 'Next page',
  },
  nodes: {
    subtitle: '{total} nodes · {ready} Ready · {pct}% online',
    subtitleEmpty: 'No nodes yet',
    subtitleDenied: 'Node list not readable',
    refresh: 'Refresh',
    issueNotReady: 'NotReady · node offline',
    issueCpuHeadroom: 'CPU over-committed · only {pct}% allocatable',
    issueMemoryHeadroom: 'Memory over-committed · only {pct}% allocatable',
    statTotal: 'Total nodes',
    statReady: 'Ready',
    statReadyHint: '{count} not ready',
    statPods: 'Total pods',
    podsRunning: 'running now',
    podCapTitle: 'Node cap: {max} pods (kubelet --max-pods, from allocatable.pods)',
    podCap: 'cap',
    podOverCap: '{count} over the node cap — the scheduler will refuse new pods',
    memory: 'Memory',
    loading: 'Loading nodes…',
    emptyTitle: 'No nodes',
    emptyDescription: 'This cluster has not registered any node yet',
    // Finding the NotReady one among 50 nodes used to mean scrolling — while
    // the stat card at the top already said "2 not ready" with no way to see
    // them.
    filtersLabel: 'Filter nodes',
    filterByStatus: 'Filter by status',
    filterAll: 'All',
    filterReady: 'Ready',
    filterNotReady: 'Not ready',
    searchPlaceholder: 'Search name, role, OS…',
    searchLabel: 'Search nodes',
    clearSearch: 'Clear search',
    clearFilters: 'Clear filters',
    // "No match" is NOT "this cluster has no nodes" — the latter is a false
    // statement about the cluster.
    emptyFilteredTitle: 'No matching nodes',
    emptyFilteredDescription: 'The current filter matches none of the {total} nodes.',
    // A filtered node list is not "this cluster has no nodes". The two
    // need different words and different exits, or the reader mistakes a
    // permission problem for a fact about the cluster.
    permissionTitle: 'Not allowed to view nodes',
    permissionDescription:
      'Your current identity cannot read the node list. This does not mean the cluster has no nodes — pods are running on nodes that the access control has filtered out. Ask an admin to add read access to nodes for your role.',
    permissionHint: 'Node details are still available from the pod detail page',
  },
  // Message-sentence explanations for events. lib/eventExplain.ts lists which
  // patterns are covered; the copy lives here — the UI follows the browser
  // language, so an English UI must pop English explanations.
  eventExplain: {
    readinessProbeFailed: {
      what: 'The readiness probe failed: the container is up but its health check does not pass, so it is not serving traffic yet.',
      next: 'Check that the probed address and port work inside the container; an unready dependency also fails probes.',
    },
    livenessProbeFailed: {
      what: 'The liveness probe failed: kubelet considers the container unhealthy and will restart it.',
      next: 'Look for a hung or deadlocked app; a probe timeout that is too short also kills slow-starting services.',
    },
    startupProbeFailed: {
      what: 'The startup probe failed: the container is still starting, so kubelet has not begun liveness or readiness checks yet.',
      next: 'First check that the probed address and port work inside the container; when the app starts slower than the probe tolerates, raise failureThreshold or periodSeconds rather than looking at the liveness probe.',
    },
    imagePullSecret: {
      what: 'An image pull secret could not be retrieved, so pulling the image will likely fail next.',
      next: 'Check the secret name and namespace, and that it exists with registry credentials in it.',
    },
    backoffRestart: {
      what: 'The container keeps crashing; kubelet is restarting it on a back-off interval.',
      next: 'Read the last lines of the container log: wrong command, missing config, or an unready dependency is the usual cause.',
    },
    oomKilled: {
      what: 'The container exceeded its memory limit and the kernel killed it.',
      next: 'Raise resources.limits.memory, or look for memory leaks and oversized caches in the app.',
    },
    imagePullFailed: {
      what: 'Pulling the image failed: the image name, tag, or registry address is wrong.',
      next: 'Verify the image reference; for private registries also check pull credentials and network reachability.',
    },
    volumeMountFailed: {
      what: 'A volume mount failed, so the container cannot start.',
      next: 'Check that the PVC is bound, the StorageClass exists, and read the storage plugin (CSI) errors.',
    },
    schedulingFailed: {
      what: 'No node can fit this pod: the scheduler found no node with enough resources.',
      next: 'Read what the parentheses say is missing (cpu, memory, ports, or taints), then add nodes or lower the requests.',
    },
    evicted: {
      what: 'The node was under resource pressure and kubelet evicted this pod.',
      next: 'Its controller will recreate it; to prevent it, fix the node pressure (memory or disk) or the pod resource limits.',
    },
    createContainerFailed: {
      what: 'The container was never created: kubelet failed while setting it up.',
      next: 'Usually a wrong command, environment variable, or mount in the container spec — compare against the Deployment.',
    },
    clickToExplain: 'Click for what this message means',
  },
  events: {
    subtitleDenied: 'Event list not readable',
    permissionTitle: 'Not allowed to view the event list',
    subtitle: '{namespace} · {filtered} / {total} events',
    refresh: 'Refresh',
    filterByType: 'Filter by type',
    filterAll: 'All',
    // A pull returns up to 1000 events and this page could only filter by
    // type — finding "that ImagePullBackOff pod" meant Ctrl+F or scrolling.
    searchPlaceholder: 'Search reason, message, object…',
    searchLabel: 'Search events',
    clearSearch: 'Clear search',
    // "No match" is NOT "no events in this namespace" — the latter is a false
    // statement about the cluster.
    emptySearchTitle: 'No matching events',
    emptySearchDescription: '"{query}" matches nothing in the latest {total} events. Events are kept for a limited time, so older ones are already gone.',
    showingLatest: 'Showing the latest {count} events',
    // The sidebar badge counts the last 5 minutes; this page lists every
    // Warning. Stating both side by side means the reader never has to guess
    // which one is right (measured: badge 7 / page 8).
    recentWarnings: '{count} of them in the last {minutes} min',
    nsCurrent: 'Current namespace: {namespace} · switch to',
    nsAllHint: 'to see all cluster events',
    emptyTitle: 'No events in this namespace',
    emptyFilteredTitle: 'No {type} events',
    emptyDescription: 'The cluster reported no events in this namespace. Events are kept for a limited time and cleaned up automatically.',
    emptyFilteredDescription: 'Current filter: {type}. Click "All" above to restore the full list, or switch to a broader namespace.',
    viewAll: 'View all',
    times: 'times',
    collapse: 'Collapse',
    expand: 'Expand',
    viewDetail: 'View details',
    // A row of links all announced as "View details" tells a screen
    // reader nothing about which one is which.
    viewDetailOf: 'View {name} details',
    andMore: '+{count} more',
    folded: '{events} events in {rows} rows',
  },
  favorites: {
    subtitle: '{count} favorites',
    emptyTitle: 'No favorites yet',
    emptyDescription: "Click the star on a Pod's detail page to add a favorite",
    open: 'Open {name}',
    delete: 'Delete',
    deleteFailed: 'Could not delete it — the favorite is still there',
  },
  // "Not allowed to read" is its own state, not "failed to load" and not
  // "this is empty". Three surfaces share this wording (pods / events / nodes).
  permission: {
    title: 'Not allowed to read this data',
    titleWith: 'Not allowed to view {subject}',
    description: 'Your current identity cannot read this \u2014 it is not empty, the access control filtered it out.',
    hint: 'Ask an admin to add {permission} to your role. Retrying will not grant permission.',
    hintGeneric: 'Ask an admin to add the matching permission to your role. Retrying will not grant permission.',
  },
  term: {
    // The explanation hangs off the term's own chip rather than a separate
    // icon: the pod-detail header has 111px left for the title, and an
    // extra icon would take it.
    clickToExplain: 'click to see what this term means',
    // Two sentences per term: what it is, and what to do next. Explaining
    // only what it is leaves the reader knowing and still stuck.
    explain: {
      BackOff: {
        what: "The event-level wording for the same thing: the container keeps restarting and the delay between attempts is growing.",
        next: "This is CrashLoopBackOff seen from the event side — go and read the container log.",
      },
      Completed: {
        what: "The container ran to completion and exited normally.",
        next: "This is normally not a fault — init containers and one-shot tasks look exactly like this.",
      },
      ContainersNotReady: {
        what: "The pod was created but its containers are not ready — kubelet started them, and they have not passed their readiness probes.",
        next: "Open the detail page to see which container is not ready and what it is stuck on.",
      },
      CrashLoopBackOff: {
        what: "The container keeps failing to start; kubelet retries with a growing delay between attempts — hence \"back-off\".",
        next: "Read the last few lines of the container log: usually the start command is wrong, a config is missing, or a dependency is not up yet.",
      },
      CreateContainerConfigError: {
        what: "The container cannot start because its configuration is wrong: a referenced ConfigMap or Secret is missing, or an env var is absent.",
        next: "Check that the ConfigMaps and Secrets this pod references exist and that the names match.",
      },
      CreateContainerError: {
        what: "The container process could not be created — usually the start command does not exist.",
        next: "Check the container's command / args, and whether that path really exists inside the image.",
      },
      Created: {
        what: "The container was created successfully (but not started yet).",
        next: "Watch for Started to follow.",
      },
      ErrImagePull: {
        what: "Pulling the image failed outright — this one has not started backing off yet, so it is more specific than ImagePullBackOff.",
        next: "The credentials, the image name or the registry address are wrong. It failed once and stopped; kubelet then backs off, so you will see ImagePullBackOff next.",
      },
      Error: {
        what: "The container exited with a non-zero status code.",
        next: "Find the last few lines before it exited in the log — they usually carry the reason.",
      },
      Evicted: {
        what: "The pod was evicted from its node, usually because of memory pressure.",
        next: "Read the node's events; if needed raise the pod's memory request or give it QoS guarantees.",
      },
      Failed: {
        what: "Something failed. The event message says what.",
        next: "The message carries the detail (Failed to pull image / Failed to create pod sandbox…); follow it.",
      },
      FailedAttachVolume: {
        what: "The volume could not be attached to the node — a different step from FailedMount: this one is the node-side attach.",
        next: "Check the node's disk and mount points, and any leftovers for that volume on the node.",
      },
      FailedCreatePodSandBox: {
        what: "The pod's sandbox (the network namespace and mounts it needs) could not be created.",
        next: "Usually a CNI plugin or disk pressure; start with the node's state.",
      },
      FailedMount: {
        what: "A volume could not be mounted.",
        next: "Check whether the PVC is still Pending, and whether the node has leftover mounts.",
      },
      FailedScheduling: {
        what: "The scheduler could not place this pod: not enough resources, an affinity mismatch, a taint on the node, or a volume that is not ready yet.",
        next: "The event message says what was missing — work from that.",
      },
      FailedToRetrieveImagePullSecret: {
        what: "The Secret used to pull images could not be read.",
        next: "Check that the imagePullSecrets referenced by the ServiceAccount exist.",
      },
      FindingPod: {
        what: "A backup job cannot find the pod it is meant to back up. Emitted by a CloudNativePG Backup object, not by Kubernetes itself.",
        next: "Start with the pod the message names: if it was deleted, recreated, or renamed, the backup retries forever. Once that pod exists again, check that the Backup object points at the right target.",
      },
      ImagePullBackOff: {
        what: "The image cannot be pulled; kubelet retries with a growing delay.",
        next: "Check the image name and tag, the pull credentials for a private registry, and the node's network path to the registry.",
      },
      InspectFailed: {
        what: "kubelet failed while reading the container's status.",
        next: "Usually a container runtime problem: look at the node's state and the kubelet log on that node.",
      },
      InvalidImageName: {
        what: "The image name is invalid — malformed, so kubelet does not even try.",
        next: "Check the image name format (registry / tag / capitalisation).",
      },
      Killing: {
        what: "The container is being terminated — usually because the pod is being updated or deleted, but a failed liveness probe also restarts it this way.",
        next: "Read the messages around this event: an update or a delete emits Killing first, and so does a probe restart.",
      },
      KubeletNotReady: {
        what: "The node's kubelet stopped reporting status in time.",
        next: "Fix the node first: kubelet is down, its certificate expired, or the node's network broke.",
      },
      NetworkNotReady: {
        what: "The pod's network is not ready yet — the CNI plugin has not attached it.",
        next: "Check the node's network plugin; on a healthy node this resolves itself.",
      },
      NodeHasDiskPressure: {
        what: "The node is out of disk and kubelet starts evicting pods.",
        next: "Free disk (images, logs, temp files); add capacity if it keeps happening.",
      },
      NodeHasMemoryPressure: {
        what: "The node is short on memory and kubelet starts evicting pods.",
        next: "See who is holding the memory on that node; set accurate requests so pods are not packed together.",
      },
      NodeNotReady: {
        what: "The node itself is not ready — kubelet or the network is unwell.",
        next: "This is not the pod's problem; fix the node.",
      },
      OOMKilled: {
        what: "The container exceeded its memory limit and was killed by the kernel.",
        next: "First check whether it is leaking; only raise the limit once you know it is not.",
      },
      PodCompleted: {
        what: "All of this pod's containers ran to completion and exited.",
        next: "This is normally not a fault — Jobs and one-shot tasks look like this. Read the log for the output.",
      },
      Preempted: {
        what: "The pod was preempted by a higher-priority pod.",
        next: "Adjust the priority or the resource request so it is not evicted.",
      },
      Pulled: {
        what: "The container image was pulled successfully.",
        next: "Next the container is created and started.",
      },
      Pulling: {
        what: "The container image is being pulled.",
        next: "This step is commonly slow or it fails outright; ImagePullBackOff is what it looks like when the pull never succeeds.",
      },
      RunContainerError: {
        what: "The container runtime itself failed (not the application).",
        next: "Read the event message; it is usually about mounts or a runtime plugin.",
      },
      SawCompletedJob: {
        what: "The controller saw a Job that has already completed — usually this pod's parent Job.",
        next: "This is normally not a fault; the controller is wrapping up.",
      },
      ScalingReplicaSet: {
        what: "A ReplicaSet was scaled up or down, usually by a HorizontalPodAutoscaler reacting to a metric.",
        next: "To find out why it scaled, look at the HPA's metrics and events.",
      },
      Scheduled: {
        what: "The scheduler placed the pod on a node.",
        next: "This is only the beginning. The container can still get stuck pulling the image, preparing a volume, or starting up.",
      },
      Started: {
        what: "The container has started.",
        next: "Started is not the same as healthy — check the readiness state and the log.",
      },
      SuccessfulCreate: {
        what: "The pod's sandbox (the runtime it needs) was created.",
        next: "The node accepted it; next check whether Started arrives.",
      },
      SuccessfulDelete: {
        what: "A delete succeeded.",
        next: "If you did not do it, check the object's audit trail.",
      },
      SuccessfulUpdate: {
        what: "An update succeeded — usually a Deployment rolling out a new replica.",
        next: "To see what changed, look at the object's recent revisions.",
      },
      Terminating: {
        what: "The pod is being deleted.",
        next: "If it is stuck, look for leftover mounts on the node.",
      },
      Unhealthy: {
        what: "A liveness or readiness probe failed. kubelet emits one of these events per failed probe.",
        next: "A failing liveness probe restarts the container; a failing readiness probe marks the pod not-ready. Check the probe config first (path, port), then whether the app is genuinely stuck.",
      },
    },
  },
  pod: {
    backToPods: 'Back to Pods',
    notFoundTitle: 'This pod does not exist or was deleted',
    notFoundMessage: 'It may have been removed, or rebuilt — a ReplicaSet rollout changes the hash in the name.',
    notFoundSearch: 'Find by name',
    refresh: 'Refresh',
    favorite: 'Add to favorites',
    unfavorite: 'Remove from favorites',
    unscheduled: 'Unscheduled',
    meta: 'Metadata',
    expandMeta: 'Expand metadata',
    collapseMeta: 'Collapse metadata',
    expandMetaTitle: 'Expand pod metadata',
    collapseMetaTitle: 'Collapse pod metadata',
    metaRestarts: 'Restarts',
    metaAge: 'Age',
    metaOwner: 'Owner',
    metaIp: 'Pod IP',
    metaNode: 'Node',
    metaNamespace: 'Namespace',
    metaContainers: 'Containers',
    tabLogs: 'Logs',
    tabEvents: 'Events',
    tabDetails: 'Details',
    containers: 'Containers ({count})',
    containerLogs: 'Container logs',
    aiAnalyze: 'AI analysis',
    aiAnalyzeSelected: 'Analyze {count} selected lines',
    askAiEvents: 'Ask AI about these events',
    eventsAiQuestion: 'What do these events say? Give the root cause, the impact, and what to do next.',
    eventsAiSummary: '{pod} · {count} events',
    eventsAiSummaryTruncated: '{pod} · {shown} of {total} events (the rest out of range)',
    loadingEvents: 'Loading events…',
    noEventsTitle: 'No events for this pod',
    noEventsDescription: 'The cluster reported no events for this pod. Events are kept for a limited time, so short-lived ones (such as a successful scheduling) may already have expired.',
    logsLoadFailed: 'Failed to load logs',
    logsDisconnected: 'Log stream disconnected',
  },
  ai: {
    subtitle: 'Unified access to OpenAI / Anthropic / Azure / Gemini / Ollama / DeepSeek and more through LiteLLM',
    addTitle: 'Add provider',
    editTitle: 'Edit provider',
    oneEnabledHint: 'Only one model can be enabled at a time: disable the current one before enabling a new provider.',
    emptyTitle: 'No providers',
    emptyDescription: 'Use the button in the top right to add one',
    enabled: 'Enabled',
    isDefault: 'Default',
    setDefault: 'Set as default',
    edit: 'Edit',
    delete: 'Delete',
    deleting: 'Deleting…',
    deleteTitle: 'Delete provider?',
    deleteDescription: '{name} will be deleted. Existing AI analysis records that used this provider are kept, but new analyses will no longer be able to select it. This cannot be undone.',
    cancel: 'Cancel',
    save: 'Save',
    fieldName: 'Name',
    fieldNamePlaceholder: 'default',
    fieldProvider: 'Provider',
    fieldModel: 'Model',
    fieldApiKey: 'API key',
    fieldBaseUrl: 'Base URL (optional)',
    formSetDefault: 'Set as the default provider',
    askTitle: 'Ask Culprit',
    // Where the content goes. There is no hard constraint on where the
    // model runs (self-hosted in-cluster or an external API), so these
    // three are chosen by the current configuration.
    subject: 'the AI model settings',
    askAdmin: 'Ask an admin to add {permission} to your role.',
    sendsLogsTo: 'This sends the pod\u2019s log excerpt to ',
    sendsContextTo: 'This sends your question and a summary of the current cluster to ',
    // The judgement is about the shape of the address, not a fact:
    // split-horizon DNS and private IPs across segments are both
    // counterexamples. So the wording is "looks like", not an assertion.
    endpointLocal: '. {host} looks like an address on your own network, so content does not go off it.',
    // No api_base (the default endpoint of a local provider such as Ollama):
    // there is no address to print.
    endpointLocalNoAddress: '. It goes to a default endpoint on this machine, so content does not go off it.',
    endpointDefaultRoute: '. It goes through LiteLLM\u2019s default route (the vendor endpoint for the provider, usually a public API).',
    endpointExternal: '. {host} looks like it is outside your network, so content is sent there.',
    askDescription: 'Ask with the current cluster context',
    askContextLabel: 'Context',
    askContextLoading: 'Collecting cluster state…',
    askContextFailed: 'Could not collect the cluster context',
    askContextSummary: 'cluster {cluster} · namespace {namespace} · {total} pods ({running} running / {failed} failed) · {nodes} · {warnings}',
    warningsCount: '{count} warnings',
    warningsUnreadable: 'warning count not readable',
    askContextShow: 'Show the raw context',
    askContextHide: 'Hide the raw context',
    askQuestionLabel: 'Question',
    askQuestionPlaceholder: 'e.g. which pod is restarting in a loop?',
    askSubmitHint: 'Enter for a new line · ⌘/Ctrl + Enter to ask',
    askSubmit: 'Ask',
    askConfigure: 'Configure a model',
    answerLabel: 'Answer',
    answerMeta: '{model} · {seconds}s',
    answerCopy: 'Copy',
    answerCopied: 'Copied',
    // The exit next to a restored answer. After a stray Esc the answer is
    // still there, but the reader needs a way to drop it deliberately —
    // otherwise they are locked into the previous question.
    newQuestion: 'New question',
    // The line above a restored answer. Its evidence may be stale (the
    // context is re-fetched on reopen), and without saying so the reader
    // takes it as the answer to the question they are asking now.
    restoredAnswer: 'This is the answer to your previous question, kept when the panel reopened. The context may have changed.',
    // The line under an answer: which run the cited line numbers belong to.
    // A pod that restarted keeps only its last run's output — without saying
    // so, the reader takes "the model says this line means X" as "this line
    // means X", while the lines from the crash before it are not in the
    // excerpt at all. States our own started_at, nothing more.
    evidenceWindow: 'The cited line numbers come from this run: {window}. Earlier runs are not in the excerpt.',
    analyzePrompt: 'Find the root cause, the anomalies and what to do about them',
    analyzeQuestionHint: 'Leave empty for the default root-cause analysis. Or ask anything about these lines — a time window, one error, one trace.',
    scopeLabel: 'Scope:',
    analyzeFailed: 'The analysis failed',
    noProvider: 'Configure and enable a model in AI settings first',
    // What it does once configured — PRODUCT.md names these two questions,
    // and their context sources differ (a cluster snapshot vs a log excerpt).
    noProviderHint: 'Once configured, it can answer “which pod keeps restarting” with cluster context, or “why will not it start” with a log excerpt.',
    askTimeout: 'The request timed out — the model did not answer in time',
    askNoActiveCluster: 'No cluster is selected',
    logAnalysisTitle: 'AI log analysis',
    logAnalysisDescription: 'Send a log excerpt to an AI model to find the root cause',
    logExcerpt: 'Log excerpt (last {lines} lines / {count} chars)',
    // How much to send is the reader's call: less when the logs hold
    // something sensitive, more when hunting an OOMKilled from three hours ago.
    excerptSizeLabel: 'Choose how many log lines to send to the model',
    aiAnalyze: 'AI analysis',
    analyzing: 'AI is analyzing…',
    analyze: 'Analyze',
    stop: 'Stop',
    retry: 'Retry',
    // The scope changed while the panel was open: the snapshot was taken for
    // the old one, so asking with it answers about the wrong scope.
    scopeStale: 'The cluster or namespace changed, so this context is stale. Reopen the panel to ask again.',
    close: 'Close',
  },
  settings: {
    subtitle: 'Configure the Culprit cluster cockpit',
    aiDesc: 'Set up OpenAI / Anthropic / custom endpoints for AI log analysis',
    configHeading: 'Configuration',
    contextHeading: 'Current cluster context',
    clusterLabel: 'Cluster',
    notSelected: 'Not selected',
    switchHint: 'Use the comboboxes in the top bar to switch cluster / namespace.',
    accountHeading: 'Account',
    logout: 'Sign out',
    logoutDesc: 'Clear the local session and return to the sign-in page',
    aboutHeading: 'About',
    aboutApp: 'App',
    aboutTheme: 'Theme',
    aboutStorage: 'Storage',
    aboutStorageValue: 'Theme / language / current cluster / namespace / row density (localStorage)',
    logoutConfirmTitle: 'Sign out?',
    logoutConfirmBody: 'You will be returned to the sign-in page and the local session will be cleared.',
    cancel: 'Cancel',
  },
  nav: {
    dashboard: 'Overview',
    pods: 'Pods',
    nodes: 'Nodes',
    events: 'Events',
    favorites: 'Favorites',
    ai: 'AI Models',
    settings: 'Settings',
    main: 'Main navigation',
    tagline: 'Cluster Cockpit',
    skipToContent: 'Skip to main content',
    skipToNav: 'Skip to navigation',
    openMenu: 'Open menu',
    home: 'Culprit home',
    drawerTitle: 'Navigation menu',
    // The badge counts the last 5 minutes. Without the window, "2" reads
    // like a total.
    warningBadgeHint: 'Warnings in the last 5 minutes ({count})',
    // The button names the action; the panel keeps the product name.
    // Same string for both → a screen reader hears "Ask Culprit" twice
    // and cannot tell the button from the panel it just opened.
    askAi: 'Ask AI',
    // The drawer's command-palette entry. ⌘K is a keyboard chord and does
    // not exist on a touchscreen — yet resource search (type a pod name,
    // jump straight to it) is this product's fastest navigation path and
    // must not be structurally unreachable on a phone. "Search", not
    // "command palette": readers want the capability, not its name.
    search: 'Search / jump to',
  },
  route: {
    login: 'Sign in',
    dashboard: 'Overview',
    pods: 'Pods',
    podDetail: 'Pod detail',
    nodes: 'Nodes',
    events: 'Events',
    favorites: 'Favorites',
    ai: 'AI Models',
    settings: 'Settings',
  },
  notFound: {
    title: 'Page not found',
    description: 'There is no page at this address.',
    backHome: 'Back to overview',
  },
  state: {
    empty: 'No data',
    error: 'Failed to load',
    // Distinct from "Failed to load": the request never reached the backend,
    // so the reader should check the network or the backend process.
    networkError: 'Cannot reach the backend (network down or timed out)',
    loading: 'Loading…',
    retry: 'Retry',
  },
  // The banner shown when the browser reports being offline. No full-page
  // degradation: the last snapshot is still worth reading, but say how old.
  offline: {
    banner: 'You are offline — this is the data from before the connection dropped',
    bannerSeconds: '{seconds}s ago',
    bannerMinutes: '{minutes} min ago',
  },
  // "How old is what is on screen" — list pages used to say nothing after a
  // disconnect, so the reader took the stale snapshot as the current truth.
  stale: {
    seconds: 'Data updated {seconds}s ago',
    minutes: 'Data updated {minutes} min ago',
    refreshFailed: 'Refresh failed — still showing the last data',
  },
  // Degradation UI when a render error is caught by the error boundary.
  // "Something went wrong" is not enough: the reader needs to know what they
  // can DO — reload, or navigate away via the sidebar.
  fatal: {
    title: 'This page hit a problem',
    body: 'This is a fault in the interface, not in the cluster. Reloading usually clears it.',
    reload: 'Reload',
    navStillWorks: 'The sidebar still works — you can go look at another page first.',
    unhandled: 'A background operation did not finish. The rest of the interface is unaffected.',
  },
  cluster: {
    select: 'Select cluster',
    search: 'Search clusters…',
    empty: 'No matching clusters',
    hintCurrent: 'Current',
  },
  namespace: {
    select: 'Select namespace',
    search: 'Search namespaces…',
    empty: 'No matching namespaces',
    all: 'All namespaces',
    lockedOnDetail: 'A pod detail page takes its namespace from the URL, so this cannot change it',
  },
  toast: {
    providerDeleted: 'Deleted provider “{name}”',
    providerSaved: 'Saved provider “{name}”',
    providerDefault: '“{name}” is now the default provider',
    favoriteDeleted: 'Favorite removed',
    favoriteAdded: 'Added {name} to favorites',
    providerActionFailed: 'Action failed, please retry',
    logsCopied: 'Copied {count} log lines to the clipboard',
    logsCopyFailed: 'Copy failed — check the clipboard permission',
    logsDownloaded: 'Downloaded {count} log lines',
    logsCleared: 'Cleared the log view',
    aiAnswerCopied: 'Answer copied',
    aiAnswerCopyFailed: 'Copy failed — check the clipboard permission',
  },
  theme: {
    label: 'Theme',
    light: 'Light',
    dark: 'Dark',
    system: 'System',
  },
  select: {
    placeholder: 'Select',
    search: 'Search {label}…',
    empty: 'No matches',
  },
  log: {
    filterAll: 'All',
    severityLines: '{bucket} · {count} lines',
    // ponytail: see the zh-CN note — unclassified lines get their own bucket.
    severityUnknown: 'Unclassified',
    severityUnknownLines: 'Unclassified · {count} lines',
    severityUnknownRow: 'This line has no recognisable level',
    severityMapLabel: 'Log position and severity map',
    severityMapTitle: 'Severity map · click or drag to jump, arrow keys to scroll',
    // aria-valuetext: the raw value is pixels ("slider 43314"). Say lines.
    severityMapValue: 'Line {line} of {total}',
    // Visible indicator for the trace filter (the raw `trace:<uuid>` is not self-explanatory).
    traceFilterActive: 'This trace only',
    traceFilterTitle: 'Click to clear the trace filter',
    // See the zh-CN note: the quoted line has rolled out of the buffer.
    citeLineGone: 'That line is no longer in the current log',
    // ponytail: the container row is a filter, not a tab list. It used
    // role="tablist" / role="tab" with no tabpanel and no arrow-key
    // navigation, so a screen reader announced a tab. It is a group of
    // toggle buttons now.
    containerFilterLabel: 'Filter by container',
    container: 'Container',
    // The level row already has an "All"; this one says what it filters.
    containerAll: 'All containers',
    searchPlaceholder: 'Filter (content / container / level) · / to focus search',
    selectedCount: '{count} lines selected',
    selectionHint: '⌘/Ctrl+click selects a row · Shift+click selects a range',
    clearSelection: 'Clear selection',
    regexToggle: 'Regex',
    caseToggle: 'Match case',
    invalidRegex: 'Invalid regex — matching literally',
    hitCounter: 'Match {n} of {total}',
    hitPrev: 'Previous match',
    hitNext: 'Next match',
    timeRangeLabel: 'Time window',
    timeRangeAll: 'All time',
    timeRange5m: 'Last 5 minutes',
    timeRange15m: 'Last 15 minutes',
    timeRange1h: 'Last hour',
    timeRange6h: 'Last 6 hours',
    timeRange24h: 'Last 24 hours',
    traceListLabel: 'Traces',
    traceListTitle: 'Traces in this window',
    traceListHint: 'One row per request. Click a trace to see only its lines.',
    traceListEmpty: 'No trace-tagged lines in the current buffer.',
    traceLines: '{count} lines',
    traceErrors: '{count} errors',
    searchLabel: 'Filter logs',
    clearFilterLabel: 'Clear filter',
    searchHistoryLabel: 'Search history',
    searchHistoryClearAll: 'Clear all',
    pauseLabel: 'Pause (P)',
    resumeLabel: 'Resume (K)',
    followOffLabel: 'Turn off auto-follow',
    followOnLabel: 'Turn on auto-follow',
    clearLabel: 'Clear logs',
    copyAllLabel: 'Copy all (C)',
    downloadLabel: 'Download logs',
    shortcutsHelpLabel: 'Keyboard shortcuts (?)',
    shortcutsTitle: 'Shortcuts (?)',
    shortcutsHeading: 'Shortcuts',
    field: 'Fields',
    filterField: 'Filter lines with the {field} field',
    clearFieldFilter: 'Clear field filter',
    outputLabel: 'Log output (newest on the bottom)',
    newLines: '{count} new · Jump',
    emptyTitle: 'No logs yet',
    // ponytail: see the zh-CN note — a failed read is not an empty log.
    emptyWaiting: 'Waiting for container output…',
    emptyPaused: 'Log stream paused',
    emptyFilteredTitle: 'No matches for the current filter',
    // ponytail: trailing space inside the message — the Chinese form carries
    // its own separator, English needs one before the filter list that follows.
    filteredOut: '{count} lines hidden, ',
    currentFilter: 'Current filter: ',
    filterQuery: '"{query}"',
    clearFilters: 'Clear filters',
    filterTraceTitle: 'Filter by trace_id: {traceId}',
    filterTraceLabel: 'Filter by trace_id {traceId}',
    collapseJson: 'Collapse JSON',
    expandJson: 'Expand JSON',
    toggleJsonLabel: 'Toggle JSON expansion',
    collapse: 'Collapse',
    expandRemaining: 'Expand {count} more chars',
    moreChars: '+{count} chars',
    moreActions: 'More',
    menuToggleWrap: 'Toggle line wrap',
    menuClear: 'Clear the screen',
    clearConfirmTitle: 'Clear the current log?',
    clearConfirmBody: 'The rows on screen are cleared. The logs in the cluster are not affected.',
    clearConfirmOk: 'Clear',
    clearConfirmCancel: 'Cancel',
    wrapStateOn: 'On',
    wrapStateOff: 'Off',
    foldTooltip: 'This group ×{count} (click to expand all)',
    foldMore: '… {count} total',
    foldTitle: '{count} identical lines in this group · click to expand',
    linesUnit: 'lines',
    localTime: 'Local time {tz}',
    localTimeHint: 'The time column shows this machine\u2019s time zone',
    windowFull: 'window holds the last {lines} lines',
    // ponytail: say how much it fetches. This widens the backfill window from
    // 500 lines to the backend's 5000-line cap, and it is offered only ONCE —
    // the button disappears afterwards. Say so before the click, not after.
    loadEarlier: 'Load earlier (up to 5000 lines)',
    live: 'Live',
    paused: 'Paused',
    disconnected: 'Disconnected',
    // 403: neither paused nor disconnected. Retrying does not grant
    // permission, and "Disconnected" sends the reader to check the network —
    // the wrong direction.
    denied: 'No permission to read',
    scrollHint: 'Scroll down for the latest',
    autoFollow: 'Auto-follow',
    help: {
      focusSearch: 'Focus search',
      errorsOnly: 'Show errors only (press again to cancel)',
      pause: 'Pause / resume',
      clear: 'Clear logs',
      jumpError: 'Next / previous error line',
      jumpHit: 'Next / previous search match',
      querySyntax:
        'Plain words just work — level, container and content all match. Optional syntax: level:err · container:app · -noise · "exact phrase". The two switches: .* turns a word into a regex, Aa makes matching case-sensitive.',
      scroll: 'Scroll down / up 5 lines',
      toggle: 'Show / hide the shortcut sheet',
    },
  },
  palette: {
    placeholder: 'Type a command, page, or action…',
    // The screen-reader name and description. Neither is drawn: the panel's
    // title is the search box placeholder, its description the footer hints.
    dialogTitle: 'Command palette',
    dialogDescription: 'Type to search pages, actions and pods; arrow keys to choose, Enter to open.',
    noResults: 'No results found.',
    navGroup: 'Navigation',
    resourcesGroup: 'Resources',
    resourcesEmpty: 'No matching pod',
    resourcesTypeToSearch: 'Type at least 2 characters to search pods',
    actionsGroup: 'Actions',
    shortcutsTitle: 'Shortcuts',
    footer: {
      select: 'Select',
      open: 'Open',
      close: 'Close',
      allShortcuts: 'All shortcuts',
    },
    shortcuts: {
      openPalette: 'Open the command palette',
      quickNav: 'Quick jump — press g, then d overview / p pods / n nodes / e events / f favorites',
      showPanel: 'Show the shortcuts panel',
      openAi: 'Open the AI assistant',
      searchNative: 'Search (browser default)',
      logPanelScope: 'Only inside the log panel',
    },
    actions: {
      refresh: 'Refresh the current page',
      ai: 'Open AI assistant',
      jumpToPod: 'Jump to a pod',
      shortcuts: 'Show the shortcuts panel',
    },
  },
}
