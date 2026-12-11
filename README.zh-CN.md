<div align="center">

<img src="assets/banner.svg" alt="Culprit —— 指名道姓，告诉你为什么的 K8s 仪表盘。" width="100%" />

<p>
  <a href="#快速开始"><img src="https://img.shields.io/badge/%E5%BF%AB%E9%80%9F%E5%BC%80%E5%A7%8B-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=5996F7" alt="快速开始" /></a>
  <a href="https://github.com/mcgrapeng/Culprit/issues"><img src="https://img.shields.io/badge/Issues-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=151A22" alt="Issues" /></a>
  <a href="./README.md"><img src="https://img.shields.io/badge/English-0B0E13?style=for-the-badge&logoColor=white&labelColor=0B0E13&color=151A22" alt="English" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/license-Apache_2.0-0B0E13?style=flat-square&labelColor=0B0E13" alt="Apache 2.0" />
  <img src="https://img.shields.io/badge/python-3.11%2B-326CE5?style=flat-square&logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/node-%E2%89%A520-42b883?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node 20+" />
  <img src="https://img.shields.io/badge/kubernetes-1.29%2B-326CE5?style=flat-square&logo=kubernetes&logoColor=white" alt="Kubernetes 1.29+" />
  <img src="https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/Vue-3-42b883?style=flat-square&logo=vuedotjs&logoColor=white" alt="Vue 3" />
</p>

[English](./README.md) · **简体中文**

</div>

---

`kubectl` 告诉你**正在发生什么**。
Kubernetes Dashboard 告诉你它**在哪里**。
Culprit 指认***是谁***——并告诉你**为什么**。

> 那个 Pod 在崩溃重启，`kubectl logs` 显示 21,320 次重启，而 Dashboard 却在
> 兴高采烈地报告它 `Running`。两个都没说为什么 —— 那行 `OOMKilled` 埋在 200
> 行日志的第 88 行。这个缺口，*只有仪表盘、没有诊断*，就是 Culprit 要补的。

它跑在你的笔记本上，直接读你的 kubeconfig —— 集群内不装任何组件，本机也不用装桌面客户端。自托管：没有 SaaS、没有遥测、不需要账号。你的集群、你的数据、你的模型。

<br/>

## 它长什么样

<img src="assets/screenshots/diagnosis-dark.jpeg" alt="暗色主题的 Pod 详情页：左侧是带严重度芯片和 JSON 字段筛选的日志舞台，右侧停靠着 AI 日志分析面板 —— 将要发出的日志片段、一份引用了 L3、L4、L5 三行的根因分析，以及修复建议。" width="100%" />

<sub>日志、模型的答案和它的证据在一屏之内。被引用的每一行都是一个角标（L3 · L4 · L5），点一下日志面板就跳到那一行。</sub>

**总览页**只回答一个问题 —— 先看谁 —— 而不是把所有东西一次性列出来。

<img src="assets/screenshots/dashboard-dark.jpeg" alt="Culprit 的总览页：一块分诊板，直接点名重启最多的三个 Pod、告警数量和 Pod 阶段分布，一屏看完。" width="100%" />

kubeconfig 里的每个 context 都能实时切换，不用重启，不用重新构建。

<details>
<summary>更多界面</summary>

**日志舞台，AI 停靠在旁边。** 读日志和问日志是同一件事，所以面板不会盖住日志。

<img src="assets/screenshots/analyze-dark.jpeg" alt="Pod 详情页：占满视口的日志查看器，带严重度芯片、JSON 字段筛选和右缘的严重度分布条；AI 面板停靠在右侧，显示将要发出去的那份日志片段。" width="100%" />

**能核对的答案。** 模型逐字引用的每一行日志都会变成 `L42` 这样的角标，点一下日志面板就跳到那一行。

<img src="assets/screenshots/answer-dark.jpeg" alt="AI 面板显示一份根因分析，引用的日志行旁边带 L3、L4、L5 三个引用角标。" width="100%" />

**键盘优先。** `⌘K` 打开一切，`g d/p/n/e/f` 在页面之间跳转。

<img src="assets/screenshots/palette-dark.jpeg" alt="总览页上打开的命令面板，列出导航目标和动作。" width="100%" />

**亮色主题是同等公民，不是把颜色反过来。**

<img src="assets/screenshots/dashboard-light.jpeg" alt="同一个总览页的亮色主题。" width="100%" />

</details>

## 为什么做这个

Kubernetes 自己的字段会撒谎。容器处于 `CrashLoopBackOff` 时，`phase` 仍然报
`Running`。所以一个照着字段打印的仪表盘，会在你最需要它的那个场景里打印出
错误答案。

Culprit 从容器状态、事件和重启次数里算出一个**判定**，并且处处显示这个
判定，而不是字段。数据说没事，它就说没事；你没权限读，它说「你读不到这个」，
而不是「这个集群没有节点」—— 后者是关于集群的一句假话。

它还**刻意只读**。不重启、不扩缩容、不删除。它从不写你的集群，唯一写的是
自己的收藏夹。这是产品边界，不是待办缺口 —— 也正是它敢在凌晨三点对着生产
环境打开的原因。

## 核心能力

**诊断**

- **判定优先于字段** —— 一个共享函数决定 Pod 是健康、需要人看一眼、还是坏了。同一个判定处处一致，所以同一行永远不会说两件事。
- **AI 日志解读，任意模型** —— OpenAI · Anthropic · Azure · Gemini · Ollama · DeepSeek，或任何 OpenAI 兼容端点，走 LiteLLM 统一适配。集群级提问（「哪个 Pod 在反复重启」）和 Pod 级日志分析共用一个面板。
- **引用可点击** —— 被引用的日志行会变成角标，点一下日志面板跳到那一行。AI 答案原本是整个界面上唯一无法验证的表面。
- **数据流向被告知** —— 发送之前，面板就说清发给哪个模型、它的端点在不在你的网络里。
- **40 个 K8s 术语带解释** —— `CrashLoopBackOff`、`OOMKilled`、`ImagePullBackOff` 这些词可以点开看「是什么 + 怎么办」，中英文都有。把只读账号发给应用开发，不该要求对方先考一遍 K8s 词汇。

**读集群**

- **多集群，一个界面** —— kubeconfig 里的每个 context，实时切换。
- **实时日志流** —— SSE、一个 Pod 的全部容器（含 init 容器）、保留 ANSI 颜色、重连自动去重、可下载。
- **过滤框是一门查询语言** —— `level:err container:app -healthz "connection refused"`：级别按档位（err 及以上）、容器精确、trace 精确、`-` 排除、引号给短语，全部 AND。`.*` 正则 / `Aa` 区分大小写开关；非法正则按字面匹配并说清。
- **命中可以走完** —— 搜索框旁的 n/N 计数器，`n`/`N` 逐命中跳转（环绕），折叠组会展开落在那一行。
- **时间窗口** —— 不限 / 5m / 15m / 1h / 6h / 24h。换窗口走 loadEarlier 同一条受测路径重拉，重放不会插两遍。
- **trace 面板** —— 每行一个请求：ID、行数、错误数、首末活动时间，颜色与行竖条同一份 hash。点一行只看它。
- **严重度分布条** —— 右缘一张全流缩略图，点一下或用方向键跳到下一个错误。
- **事件会折叠** —— 同一句话出现在六个 Pod 上，就是一行，不是六行。
- **三档表格密度** —— 一张要用八小时的表格，应该能配合你今天的状态。
- **完整的暗色主题，改的是 token** —— 不是给界面套一层反色滤镜。这个产品被打开的时间点就是凌晨三点。

**运维**

- **鉴权可插拔** —— 开放模式 · 共享令牌 · Teleport `tsh` · 自带 kubeconfig · 堡垒机（SSH 隧道）· 你自己写一个插件，一个文件的事。
- **内置三个角色** —— `admin` / `user` / `viewer`。`viewer` 故意不含 `pods.logs`：日志内容是集群读取里敏感的那一半。
- **端到端类型安全** —— Pydantic v2 → OpenAPI → `openapi-typescript`。改了路由却没重新生成类型，CI 会失败。
- **无障碍是闸门，不是意愿** —— axe-core 扫 7 个页面 × 明暗双主题 × 桌面与移动；任何 `critical` 或 `serious` 违规让构建失败。
- **不走 CDN，不发遥测** —— 字体自托管，没有任何东西往外报。它能跑在没外网的机房里；唯一的出站请求是发给你自己配的那个模型。

## 快速开始

**开发**（两个进程）：

```bash
git clone https://github.com/mcgrapeng/Culprit.git && cd Culprit
bash scripts/start.sh
```

**生产**（构建后单进程）：

```bash
bash scripts/start.sh --prod
# 打开 http://127.0.0.1:8002
```

也可以手动——先起后端，再起前端：

```bash
# 1 · 后端
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python -m app.server --reload --port 8002
```

```bash
# 2 · 前端，另开一个终端
cd frontend
pnpm install
```

默认代理端口与后端默认端口一致（`8002`）。改了后端端口的话，在 `frontend/.env`
里告诉前端：

```bash
# frontend/.env
VITE_API_PROXY=http://127.0.0.1:8002
```

```bash
pnpm dev
```

打开 Vite 打印的那个 URL。它会自己找空闲端口，所以不要假定 `5173`。

<details>
<summary>macOS：后端需要 <code>no_proxy</code></summary>

Kubernetes Python SDK 的 HTTP 客户端是从**系统**代理设置里读配置的，所以发往
本地集群（`127.0.0.1`）的请求会走代理，回来是一个 500，TLS 报 EOF。系统代理的
例外列表里没有本地 apiserver 的地址 —— k3d 写的 `0.0.0.0` 也不在里面。

```bash
no_proxy=127.0.0.1,localhost,0.0.0.0 python -m app.server --reload --port 8002
```

症状是 `/api/v1/pods` 报 500 而 `/api/v1/clusters` 还是 200 —— 集群列表直接从
磁盘上的 kubeconfig 读，其他请求都要走网络。

</details>

<details>
<summary>部署在反向代理后面？设 <code>TRUSTED_PROXY_IPS</code></summary>

不设的话，登录限流只会看到代理的 IP，全公司被算作同一个桶，5 分钟内第 11 次
登录就会被打挂，不管是谁点的。

```bash
# backend/.env
TRUSTED_PROXY_IPS=10.0.0.0/8,192.168.0.0/16
```

这是 uvicorn 层的配置，只有用自带的入口（`python -m app.server`）才生效，
直接 `uvicorn app.main:app` 会被忽略。

永远不要写 `*` 或一个公网可达的网段：那样任何客户端都能伪造 `X-Forwarded-For`
绕过限流。

</details>

### 鉴权

五选一，全部真实可用。

| 模式 | 设什么 | 意味着什么 |
|---|---|---|
| **开放** | 什么都不设 | 读服务端的 `$KUBECONFIG`，无需登录。适合笔记本或团队内部工具。 |
| **共享令牌** | `API_TOKEN` | 调用方带 `Authorization: Bearer <token>`。只决定谁能进来，不决定能看到什么。 |
| **Teleport** | `TELEPORT_PROXY` + `TELEPORT_AUTH` + `AUTH_PROVIDER=teleport` | 每个浏览器会话有独立的 `tsh login` 状态和 kubeconfig，真正的按人 RBAC。 |
| **自带凭据** | `AUTH_PROVIDER=credentials` | 用户粘贴自己的 kubeconfig，或填 API Server + 令牌 / 账号密码。按会话隔离，不进日志，绝不回退到运维自己的 kubeconfig。 |
| **堡垒机（SSH 隧道）** | `AUTH_PROVIDER=ssh_tunnel` | 用户用 SSH 登你的跳板机（私钥或密码，任意 SSH 服务都行，含 JumpServer）；目标 API Server 按会话转发到本机端口，kubeconfig 指向那里。主机密钥默认必须校验。 |

堡垒机模式基于开源 [asyncssh](https://github.com/ronf/asyncssh)：每个浏览器会话一条
SSH 本地端口转发，会话死（过期 / 登出 / 重启）即断。隧道只通网络，K8s 认证
仍走用户的令牌；到 API Server 的 TLS 按目标主机名校验（`tls-server-name`），
降级需显式勾选。

模式 1 和 2 共用同一个 K8s 身份。需要「每位工程师只看到自己 RBAC 范围内」的
话，用 Teleport 或 credentials 插件。

<details>
<summary>自己写一个鉴权插件</summary>

在 `backend/app/infrastructure/auth/plugins/` 实现 `AuthPlugin`，在该包的
`REGISTRY` 里注册，然后设 `AUTH_PROVIDER=<你的插件 id>`。登录表单会依据插件的
`form_fields()` 自动适配。`acquire()` 返回要写进会话私有目录的 kubeconfig
即可 —— 按会话隔离、客户端池化和清理都已处理好。

</details>

## AI 是怎么用的

在 **设置 → AI** 里配一个模型。没有 `AI_PROVIDER` 环境变量 —— 切换模型是一个
UI 动作，不重启、不重建。API key 落库前加密；主密钥来自 `SECRET_KEY` 或自动
生成的 `data/.secret_key`。

任何页面按 `⌘J`，或点 Pod 上的机器人按钮。两种模式，一个面板：

- **问** —— 集群级问题，用一份紧凑的集群快照回答。发送之前面板会把快照给你看。
- **分析** —— 某个 Pod 最近 100 / 200 / 500 行日志。发多少由你选；面板会说清这是
  多少行、多少字符，以及它们要去哪里。

**分析的范围由你决定**：默认是面板打开时的过滤后视图，之后你在日志面板里改过滤
（级别 / 容器 / trace / 时间窗口），片段跟着变；选中几行就只分析那几行；
问题框留空则默认分析根因，也可以自己写「只看 17:42 前后那段 OOMKilled」。

事件页签有独立的「问 AI：这些事件」入口：事件原文（reason / message / 次数 / 时间）
作为上下文发给模型，与集群快照不混。

分析是流式的：答案边写边出，超时或断网时已经写出的部分不会丢。

```
▸ AI · claude-3-5-sonnet · 1.42s · tokens 412 in / 286 out

  Root cause
    The container is being OOMKilled. RSS reached the 512 MiB limit at
    17:42:08, the kernel sent SIGKILL (exit 137), and Kubernetes restarted
    it 21,320 times in the last five minutes. The pod still reports
    Running because that is the phase of the last container state.

  Evidence
    connection refused  L3
    retry failed        L4
    giving up           L5

  Suggested fix
    1. Raise memory.limit to 768 MiB in the Helm values, or
    2. Drop WAL retention from 24h to 6h in the ingester config, or
    3. Shard the tenant across 3 replicas.
```

每个角标都是一个真实的跳转目标。匹配是精确的 —— 被引用的那一行要么在你发出去
的片段里，要么就不给角标 —— 因为一个指向错误行的「证据」比没有证据更糟。

## 横向对比

| | `kubectl` | Dashboard | Lens | k9s | **Culprit** |
|---|:---:|:---:|:---:|:---:|:---:|
| 多集群实时切换 | 靠 `kubectx` | 手动 | 支持 | 支持 | **支持** |
| Pod 实时日志流 | `-f` | 支持 | 支持 | 支持 | **支持，自动去重** |
| 带引用的 AI 诊断 | — | — | — | — | **支持，任意 LLM** |
| 给判定而不是原始 `phase` | — | — | — | — | **支持** |
| 鉴权可插拔 | — | — | 部分 | — | **支持，一个文件** |
| API → UI 类型安全 | — | — | — | — | **支持，Pydantic → TS** |
| 没有部署权限的集群也能用 | 支持 | 不支持 | 支持 | 支持 | **支持** |
| 需要装进集群 | — | 每个集群装一次 | 不需要 | 不需要 | **不需要** |
| 跑在哪里 | 终端 | 集群里 | 桌面应用 | 终端 | **你的笔记本，浏览器 UI** |
| 自托管，无需账号 | 支持 | 支持 | 支持 | 支持 | **支持** |

Culprit 不是用来替代 `kubectl` 的 —— 它叠加在其上，并给出诊断。k9s 是终端里
最快的那个，Lens 是一个完整的 IDE，Culprit 是中间那一档：带诊断的 Web 仪表盘。

部署形态这一行，决定了你能把它指向哪里。官方 Dashboard 要部署进每个想看的集群
—— 对别人管理的集群来说，看第一行日志之前先要走一个变更申请；KubeSphere 每个
集群装一次，Rancher 要起一台管理服务器并向每个纳管集群塞一个 agent。Lens 和 k9s
同样不在集群里留东西，但一个是桌面应用，一个是终端。Culprit 是第三种形态：
跑在你笔记本上的浏览器 UI，读的就是 `kubectl` 用的那份 kubeconfig —— 集群内零
安装，本机除这个仓库外零安装。

## 架构

六边形架构。领域层和应用层不认识 Kubernetes、HTTP 或 LLM，这些都交给基础设施
适配器。

```mermaid
flowchart TB
  classDef ui    fill:#151A22,stroke:#5996F7,stroke-width:1.5px,color:#EEF1F5
  classDef api   fill:#151A22,stroke:#5996F7,stroke-width:1.5px,color:#EEF1F5
  classDef app   fill:#151A22,stroke:#F5B13D,stroke-width:1.5px,color:#EEF1F5
  classDef port  fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef dom   fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef infra fill:#0B0E13,stroke:#2B323D,stroke-width:1px,color:#A6ADB9
  classDef store fill:#0B0E13,stroke:#F5B13D,stroke-width:1px,color:#F5B13D

  subgraph Browser["Browser · Vue 3"]
    UI["shadcn-vue · Pinia · Router · Sonner"]:::ui
  end

  subgraph Edge["Interface · HTTP + SSE"]
    API["FastAPI routers · deps · CORS"]:::api
    SSE["SSE routes · log streaming"]:::api
  end

  subgraph App["Application · use cases"]
    UC["commands · queries · handlers"]:::app
    PK["port: K8s"]:::port
    PL["port: LLM"]:::port
  end

  subgraph Dom["Domain · pure"]
    ENT["entities · value objects · services"]:::dom
  end

  subgraph Infra["Infrastructure · adapters"]
    K8S["multi-context k8s pool"]:::infra
    LLM["LiteLLM — any provider"]:::infra
    DB[("SQLite")]:::store
  end

  UI <-->|"axios + OpenAPI · type-safe"| API
  UI <-->|SSE| SSE
  API --> UC
  SSE --> UC
  UC --> ENT
  UC --> PK & PL
  PK -. implemented by .-> K8S
  PL -. implemented by .-> LLM
  K8S --> DB
  LLM --> DB
```

**一条规则：** `domain/` 和 `application/` 永不直接 import `kubernetes` 或
`litellm`。一切都通过 `application/ports/` 声明的 port。要加一个鉴权提供商、
一个 LLM 或一个日志源 —— 在 `infrastructure/` 实现对应适配器并注册，别的一行
都不用动。

**技术栈** —— 后端：FastAPI · Pydantic v2 · kubernetes-python · LiteLLM ·
SQLAlchemy（async + aiosqlite）· structlog。前端：Vue 3 · Vite · Tailwind CSS ·
shadcn-vue · Pinia · axios。测试：pytest · Vitest · Playwright · axe-core。

## 快捷键

| 按键 | 作用 |
|---|---|
| `⌘K` / `Ctrl+K` | 命令面板 —— 页面、Pod、动作 |
| `⌘J` / `Ctrl+J` | 在任何页面叫出 Culprit 提问 |
| `g d` `g p` `g n` `g e` `g f` | 总览 · Pods · 节点 · 事件 · 收藏夹 |
| `?` | 快捷键面板 |
| `f` `/` | 聚焦日志搜索 |
| `e` | 只看待处理 |
| `g` / `G` | 下一个 / 上一个错误 |
| `j` / `k` | 逐行移动 |
| `p` `c` | 暂停日志流 · 清空 |

## 路线图

- [x] **v2.0** —— 多集群 kubeconfig、SSE 日志流、LiteLLM、六边形后端
- [x] **v2.1** —— 用户自带集群凭据 · 日志流上的严重度分布条
- [x] **v2.2** —— 日志筛选与搜索并成一行 · 权限与角色
- [x] **v2.3** —— 事件折叠
- [x] **v2.4** —— 带引用的 AI 答案 · 停靠面板不怕点击日志 · 字号跟随读者的系统设置 · 返回时保留筛选
- [ ] **v2.5** —— Helm chart · 单二进制模式 · SQLite → Postgres
- [x] **v3.0** —— 插件 SDK（bearer / session / Teleport `tsh` / exec 凭据 / SSH 隧道）
- [ ] 带鉴权的只读分享链接

如果你有在意的能力，开个 issue —— 路线图是跟着真实使用走的。

## 常见问题

<details>
<summary><b>能上生产吗？</b></summary>

除 AI 解读外，可以。AI 那一半完全取决于你配的模型。其余部分 —— 六边形后端、
强类型 API 契约、SSE 日志流、axe-core 无障碍闸门，以及那些真的起子进程、真的起
HTTP 服务器、真的调 Kubernetes SDK 的测试 —— 完全离线运行。

</details>

<details>
<summary><b>能用我自己的推理端点吗？</b></summary>

能。**设置 → AI → 添加 Provider**，选一个 provider，然后粘贴任意 OpenAI 兼容
端点的 base URL —— Ollama、vLLM、LM Studio 都可以。发送之前，面板会告诉你这个
地址在不在你的网络里。配置存进 SQLite，下次调用直接生效，不用重启。

</details>

<details>
<summary><b>它会存我的集群凭据吗？</b></summary>

不会。Culprit 只在运行时读取 `KUBECONFIG`，从不持久化集群凭据。用 credentials
插件时，你的 kubeconfig 落在按会话隔离的 `0700` 目录里，登出或进程清理孤儿时
整个删掉。`API_TOKEN` 放在 `backend/.env`（已在 gitignore 中）。

</details>

<details>
<summary><b>它会写我的集群吗？</b></summary>

从不。后端没有任何一条代码路径调用会改动集群的 Kubernetes API。收藏夹写的是
Culprit 自己的库。

</details>

<details>
<summary><b>有 Docker 镜像吗？</b></summary>

暂时没有 —— Helm chart 和单二进制模式在路线图下一项。构建前端后跑单进程即可：
`bash scripts/start.sh --prod`（或 `frontend/dist` 存在时 `python -m app.server`）。
见[快速开始](#快速开始)。

</details>

<details>
<summary><b>为什么界面上的 K8s 术语不翻译？</b></summary>

因为你要能把 `CrashLoopBackOff` 复制出来，粘到搜索框或 `kubectl` 命令里。
Culprit 自己的判断（「需要人看一眼」「坏了」）是中文的，Kubernetes 的词汇不是。
界面跟随浏览器语言（中文或英文），并就地解释其中 40 个术语。

</details>

## 参与贡献

任何规模的贡献都欢迎 —— 修 bug、写文档、写代码、加 provider 适配器。

完整贡献指南见 [`CONTRIBUTING.md`](./CONTRIBUTING.md)：环境、CI 跑哪些检查、
代码依赖的那些规则（判定优先于字段、只读、`domain/` 与 `application/` 保持纯净、
不可信文本始终不可信、两种语言同等对待）。安全问题请走
[`SECURITY.md`](./SECURITY.md)，不要开 issue。

分包开发指南：[`backend/README.md`](./backend/README.md) ·
[`frontend/README.md`](./frontend/README.md) · [`frontend/e2e/README.md`](./frontend/e2e/README.md)

<details>
<summary>仓库结构</summary>

```text
Culprit/
├── backend/                   FastAPI · 六边形架构
│   ├── app/
│   │   ├── application/       用例 + port
│   │   ├── domain/            实体 · 值对象 · 领域服务
│   │   ├── infrastructure/    适配器：ai, auth, cache, config, crypto, k8s, logging, persistence
│   │   ├── interface/         api/v1/（路由 · DTO · 依赖）
│   │   └── main.py
│   ├── tests/                 pytest —— 单元 + 集成
│   └── requirements.txt
├── frontend/                  Vue 3 + Vite + Tailwind + shadcn-vue
│   ├── src/
│   │   ├── components/        ui/, layout/, common/, pod/, log/, ai/
│   │   ├── views/             10 个页面
│   │   ├── stores/            Pinia
│   │   ├── domain/            纯服务：日志折叠、引用匹配、格式化
│   │   ├── i18n/              en-US · zh-CN
│   │   └── styles/            设计 token
│   ├── e2e/                   Playwright —— mock 的 UI 规格 + 连真实后端的规格
│   └── package.json
├── assets/                    品牌 SVG（脚本生成）+ README 截图
├── scripts/gen-brand-assets.py
├── DESIGN.md · PRODUCT.md     设计系统与产品定位
├── LICENSE                    Apache-2.0
└── README.md · README.zh-CN.md
```

</details>

## 星标增长

<div align="center">

<a href="https://star-history.com/#mcgrapeng/Culprit&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date" />
    <img alt="mcgrapeng/Culprit 的星标增长" src="https://api.star-history.com/svg?repos=mcgrapeng/Culprit&type=Date" width="100%" />
  </picture>
</a>

</div>

---

<div align="center">

[Apache License 2.0](./LICENSE) © Culprit contributors

<br/>

[Issues](https://github.com/mcgrapeng/Culprit/issues) ·
[Releases](https://github.com/mcgrapeng/Culprit/releases) ·
[English](./README.md)

</div>
