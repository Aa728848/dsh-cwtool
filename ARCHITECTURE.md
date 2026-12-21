# Architecture

[English](#english) | [中文](#中文)

<a id="english"></a>
## English

### Host and upstream ownership

`dsh-cwtools` depends on `cwtools-shared` for generated schemas, tool metadata, dispatch, readiness/cache annotations and targeting weights, and on `cwtools-node` for project detection, Node host services, the standalone LSP process and the native active-host HTTP client. It has no MCP SDK dependency and never calls the extension's MCP `/rpc` endpoint.

`CwtoolsWorkbenchService` is a Session-confined Typert Remote facade over `CwtoolsRuntimePool`. The Host derives the workspace from the wire Session and SandboxPolicy; browser paths are never authoritative. `snapshot` aggregates IDE context and diagnostics, `read` performs bounded realpath-contained editor document reads, `execute` admits catalogued read-only tools only, and `write` is restricted to named domain editors whose existing runtime allowlist must independently grant the call. `CwtoolsWorkbenchCore` keeps business logic testable without a decorator transform. Shared `gui_draft`, `ship_design_draft` and `static_galaxy_draft` mutations reuse the same candidate transaction as domain writes and require independent explicit grants; no browser-side text write path exists. `gui` returns bounded sprite-enriched documents; `event` builds a bounded cross-file graph from `get_semantic_catalog`; `ship` returns shared catalog/view/stats/sprites through a four-entry content-hash cache, and `shipAsset` lazily resolves one model node's mesh/attachment graph. `asset` resolves workspace files first and only then the Host-configured/detected vanilla root, enforcing realpath containment and byte limits at both layers. React lazy component boundaries are inlined into one `client.js` with `codeSplitting: false`: the DSH loader does not materialize emitted relative chunks. The build rejects every relative `require`/`import` request as well as Node builtins. React primitives and settings-form helpers are imported from DSH's `/client` subpaths; the production build keeps those specifiers external, and Vitest aliases them to the shipped TypeScript source so CSS Modules stay under Vite. The Client mounts explicit descriptors and registers `cwtools-workbench` through `sidebarRightTabs` plus the Session-scoped right pane slot. DSH owns guide entry, tab chrome, resizing, fullscreen and per-Session layout persistence; CWTools owns only the pane content. Its preview model is used only when explicitly supplied by a view/test, never as a live Host fallback.

`src/index.ts` owns one Cordis effect. It registers the CWTools system-prompt section, creates one `CwtoolsRuntimePool`, and disposes registrations and all runtimes together.

### Tool admission and execution

`cwtools-shared` owns the tool catalog: `listMcpToolSchemas` and `getMcpToolRegistryMetadata` publish every tool and its write flag. `src/contract/toolCatalog.ts` projects that set for Host and Client — it keeps no tool names, only the settings groups and a small table that files a tool under a group or records the game model it needs — so a tool added upstream is exposed without an edit here. `src/config.ts` validates Host configuration. A read tool is effective only when the master switch, its group, its own grant and project capability all allow it; a tool the catalog does not publish is never granted. Every write is off until its own name is stored in `writeTools` and stays subject to DSH tool policy.

Registration iterates the statically enabled catalog once, using generated input schemas, and registers those definitions in an `AgentToolRegistry` included in `ctx.tools`. Per-Agent visibility is recomputed asynchronously from `runtime.canExposeWithHost`, which performs read-only project detection without starting LSP and checks host capabilities; refreshes run for existing and newly created Agents, on working-directory and preset changes, at each pre-step for the following step, and after CWTools execution settles. Whether a tool is visible is therefore decided by configuration and capability, not fixed at registration. Execution resolves `ctx.workingDirectory.ensure(exec.agent, exec.signal)`; it never falls back to the plugin process cwd. Detection rejects unsupported or ambiguous projects before process creation. CWT-only and Stellaris-only filters apply again at execution.

The pool creates a `cwtools-node` host per resolved mod root, with single-flight reuse, a configured maximum, LRU and idle disposal. Calls marked `parallel` may overlap; other classes serialize per workspace. Disposal aborts active calls and releases watchers, timers, JSON-RPC connections and child processes.

### Backend lifecycle

Before creating a standalone process, the pool resolves a healthy active host for the exact mod root when `preferActiveBackend` is true (the default). An empty `activeManifestPath` uses standard manifest discovery. Missing/malformed manifests, stale pids, workspace mismatches, inactive hosts, and connection failures or timeouts are unavailable and permit standalone fallback. An unsupported native protocol or failed capability handshake returns `backend_incompatible` and never starts a competing process; cancellation remains cancellation.

An available `NativeBridgeLspHost` is injected into the same Node host services, so filesystem, indexing, rules, diagnostics, readiness, write policy and revalidation stay shared while no child process is created. Native traffic uses only bearer-authenticated `/cwtools/healthz` and `/cwtools/rpc`, not MCP methods or the MCP `/rpc` endpoint. Existing runtime entries do not hot-migrate; disabling `preferActiveBackend` skips discovery.

A standalone backend starts on the first LSP-dependent call with `startupTimeoutMs`. Immediately after `initialize`, the Node host invokes `cwtools.ai.getHostCapabilities` before `initialized` or `workspace/didChangeConfiguration`. It validates protocol version, assembly-independent release-manifest version and the 30 commands required by the shared dispatcher. An incompatible standalone backend is disposed and returns `backend_incompatible`.

`requestTimeoutMs` bounds subsequent requests. AbortSignal is linked to a vscode-jsonrpc `CancellationTokenSource`, so abort/deadline sends a real `$/cancelRequest`. Startup owns partial process cleanup even without an explicit caller dispose.

Null diagnostics while the game model is loading are represented as `pending`, not as an error. Load-dependent results gain readiness metadata, and vanilla-dependent results gain cache provenance.

### Canonical results

Successful calls return a validated, lossless-JSON envelope: `ok`, `status`, `source`, optional `data`, warnings, next steps, readiness and vanilla cache metadata. Undefined object fields are removed, non-finite numbers/non-plain objects are rejected, and error results become `CwtoolsToolError` with a stable code and actionable message. Native rendering alone truncates text with an explicit marker; canonical values are not truncated.

### Settings Client

The Client registers `settings.section` and its icon through `slots` while `configForms.whileServed(['cwtools'])` is active. `FlatSectionScope` expands the nested Host value/base/user snapshots into dotted field paths, then translates save operations back to nested `SettingsPathOpView` paths. One save is one revision-fenced `mutate` call. Group switches do not rewrite individual grants. Refusals preserve drafts and expose Host-accepted values; revision conflicts are distinguished from other failures.

The runtime Client export surface contains only `apply` and `inject`. Components, controller and pure helpers are tested through direct internal imports. Browser code uses typed locales, shared primitives, DSW tokens and CSS Modules without importing Host code or Node builtins. The shared `toolCatalog.ts` therefore imports the browser-safe `cwtools-shared/catalog` entry rather than the package root, and `pnpm run build` runs `scripts/check-client-bundle.mjs`, which fails if `lib/client.js` requests any Node builtin.

<a id="中文"></a>
## 中文

### Host 与上游职责

`dsh-cwtools` 依赖 `cwtools-shared` 提供生成 schema、工具元数据、分派、readiness/cache 标注和索敌权重，依赖 `cwtools-node` 提供项目识别、Node 宿主服务、独立 LSP 进程和原生活跃宿主 HTTP 客户端。它没有 MCP SDK 依赖，也绝不调用扩展的 MCP `/rpc` 端点。

`CwtoolsWorkbenchService` 是 `CwtoolsRuntimePool` 上按 Session 隔离的 Typert Remote 外观。Host 根据线上 Session 与 SandboxPolicy 推导工作区，浏览器路径不是授权依据。`snapshot` 聚合 IDE 上下文与诊断，`read` 执行有字节上限和 realpath 包含检查的编辑器文档读取，`execute` 只接受目录中的只读工具，`write` 仅接受指定领域编辑器且现有运行时白名单必须再次独立授权。`CwtoolsWorkbenchCore` 将业务逻辑与装饰器转换解耦以便测试。共享 `gui_draft`、`ship_design_draft` 与 `static_galaxy_draft` 复用同一候选事务并分别要求独立显式授权；浏览器侧不存在文本直写路径。`gui` 返回有界 sprite 增强文档；`event` 通过 `get_semantic_catalog` 构建有界跨文件图；`ship` 以四项内容哈希缓存返回共享 catalog/view/stats/sprites，`shipAsset` 按模型节点懒加载 mesh/附件图。`asset` 优先解析工作区，仅在文件不存在时回退到 Host 配置或自动识别的 vanilla 根，两层都执行 realpath 包含和字节上限检查。React lazy 组件边界通过 `codeSplitting: false` 内联到单一 `client.js`：DSH loader 不会物化额外相对 chunk。构建同时拒绝任何相对 `require`/`import` 请求和 Node builtin。React 原语与设置表单辅助函数从 DSH 的 `/client` 子路径导入；生产构建保留这些外部说明符，Vitest 则别名到随包 TypeScript 源码，让 CSS Modules 继续由 Vite 处理。Client 挂载显式描述符，通过 `sidebarRightTabs` 与 Session 级右侧 pane slot 注册 `cwtools-workbench`。DSH 拥有 guide 入口、Tab 外观、宽度调整、全屏和每会话布局持久化，CWTools 只拥有面板内容。预览模型只在视图/测试显式传入时使用，绝不作为实时 Host 失败的回退。

`src/index.ts` 拥有一个 Cordis effect，注册 CWTools 系统提示词区段，创建一个 `CwtoolsRuntimePool`，并统一释放注册项和所有运行时。

### 工具准入与执行

工具目录由 `cwtools-shared` 拥有：`listMcpToolSchemas` 与 `getMcpToolRegistryMetadata` 给出全部工具及其写入标记。`src/contract/toolCatalog.ts` 只是面向 Host 与 Client 的投影，不保存工具名，仅保留设置分组、把个别工具归入指定分组或记录所需游戏模型的少量数据表，因此上游新增工具无需修改本包即可暴露。`src/config.ts` 校验 Host 配置。只读工具只有在总开关、能力组、单工具和项目能力同时允许时才生效；共享目录未发布的工具一律不授权。每个写工具都默认关闭，只有在 `writeTools` 中显式写入其名称后才生效，并继续受 DSH 工具策略约束。

注册时遍历静态启用的目录项，使用生成的 input schema，并把定义注册到纳入 `ctx.tools` 的 `AgentToolRegistry`。每个 Agent 的可见集合通过 `runtime.canExposeWithHost` 异步重算：该检查只做只读项目识别、不启动 LSP，并核对宿主能力；刷新覆盖已有与新建 Agent、工作目录或预设变更、每次 pre-step（供下一步使用）以及 CWTools 调用结束之后。因此工具是否可见由配置与能力决定，而不是在注册时固定。执行通过 `ctx.workingDirectory.ensure(exec.agent, exec.signal)` 取得目录，绝不回退到插件进程 cwd。不支持或歧义项目在创建进程前被拒绝，CWT-only 和 Stellaris-only 过滤在执行时再次生效。

运行时池按解析后的 mod root 创建 `cwtools-node` 宿主，支持 single-flight 复用、配置上限、LRU 和 idle 释放。`parallel` 调用可重叠，其余类别按工作区串行。释放会中止活动调用，并清理 watcher、timer、JSON-RPC 连接和子进程。

### 后端生命周期

`preferActiveBackend` 默认开启。创建独立进程前，运行时池先为精确的 mod root 发现健康活跃宿主；`activeManifestPath` 为空时使用标准清单发现。清单缺失或畸形、pid 失效、工作区不匹配、宿主未活跃、连接失败或超时属于不可用，允许独立回退。原生协议不支持或能力握手失败返回 `backend_incompatible`，绝不启动竞争实例；取消始终按取消传播。

可用宿主以 `NativeBridgeLspHost` 注入同一套 Node Host Services，因此文件系统、索引、规则、诊断、readiness、写策略和复验仍然共用，但不创建子进程。原生流量只使用 bearer 认证的 `/cwtools/healthz` 与 `/cwtools/rpc`，不使用 MCP 方法或 MCP `/rpc`。已创建的运行时不热迁移；关闭 `preferActiveBackend` 会完全跳过发现。

独立后端在首个依赖 LSP 的调用中以 `startupTimeoutMs` 启动。Node 宿主在 `initialize` 后立即调用 `cwtools.ai.getHostCapabilities`，早于 `initialized` 和 `workspace/didChangeConfiguration`，校验协议版本、release 清单版本和共享分派需要的 30 条命令。不兼容独立后端会被释放并返回 `backend_incompatible`。

后续请求使用 `requestTimeoutMs`。AbortSignal 连接 vscode-jsonrpc 的 `CancellationTokenSource`，所以 abort/deadline 会发送真实的 `$/cancelRequest`。即使调用方没有显式 dispose，启动过程也负责清理部分创建的子进程。

游戏模型加载时返回的空诊断表示 `pending`，不是错误。依赖加载的结果附 readiness，依赖 vanilla 的结果附缓存来源。

### 规范结果

成功调用返回经过校验的无损 JSON envelope：`ok`、`status`、`source`，以及可选 `data`、warnings、nextSteps、readiness 和 vanillaCache。对象中的 undefined 字段被移除，非有限数值和非普通对象被拒绝，失败结果转成带稳定错误码和可操作信息的 `CwtoolsToolError`。只有 Native 渲染会带明确标记地截断文本，规范值不被截断。

### 设置 Client

Client 在 `configForms.whileServed(['cwtools'])` 有效时通过 `slots` 注册 `settings.section` 和图标。`FlatSectionScope` 把嵌套的 Host value/base/user 快照拉平成点号路径，保存时再还原为嵌套 `SettingsPathOpView` 路径。一次保存就是一次带 revision 围栏的 `mutate`。组开关不改写单工具授权。拒绝保留草稿并展示 Host 已接受值，revision 冲突与其他失败分开显示。

Client 运行时只导出 `apply` 和 `inject`。组件、控制器和纯辅助函数通过内部相对导入测试。浏览器代码使用 typed locale、共享原语、DSW token 和 CSS Modules，不导入 Host 代码或 Node 内置模块。因此共享的 `toolCatalog.ts` 从浏览器安全入口 `cwtools-shared/catalog` 导入，而不是包根；`pnpm run build` 会运行 `scripts/check-client-bundle.mjs`，`lib/client.js` 请求任何 Node 内置模块即失败。