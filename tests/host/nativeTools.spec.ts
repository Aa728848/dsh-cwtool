import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import { CWTOOLS_READ_TOOL_GROUPS, CWTOOLS_READ_TOOL_NAMES } from '../../src/contract/toolCatalog.ts'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Config } from '../../src/config.ts'
import { registerNativeCwtoolsTools } from '../../src/host/nativeTools.ts'
import type { CwtoolsRuntimePool } from '../../src/host/runtime.ts'

function config(): Config {
  return {
    enabled: true,
    readGroups: {
      project: true, localisation: true, semantic: true, navigation: true,
      diagnostics: true, shader: true, ide: true,
    },
    readTools: {},
    writeTools: {},
    diagnostics: { ignoreCodes: [], ignoreFiles: [], localisationFilter: 'off' as const },
    backend: {
      serverPath: '', gamePath: '', rulesPath: '', cachePath: '', game: '', forceStart: false,
      startupTimeoutMs: 30_000, requestTimeoutMs: 20_000, idleShutdownMs: 600_000,
      maxWorkspaceRuntimes: 2,
      preferActiveBackend: false,
      activeManifestPath: '', debug: false,
    },
    output: { maxResultChars: 16_000 },
  }
}

type Listener = (...args: unknown[]) => unknown
const registries: AgentToolRegistry[] = []
const mounted: Array<() => void> = []
const listeners = new Map<string, Set<Listener>>()
const includeDisposer = vi.fn()
const include = vi.fn((registry: AgentToolRegistry) => {
  registries.push(registry)
  return includeDisposer
})
const on = vi.fn((event: string, listener: Listener) => {
  const set = listeners.get(event) ?? new Set<Listener>()
  set.add(listener)
  listeners.set(event, set)
  return () => { set.delete(listener) }
})
const existingAgents: Agent[] = []
const agentsById = new Map<string, Agent>()
const ensure = vi.fn(async (_agent: Agent, _signal?: AbortSignal) => '/mod')
const logger = { warn: vi.fn(), error: vi.fn() }
const ctx = {
  tools: { include },
  workingDirectory: { ensure },
  agents: {
    list: () => [...existingAgents],
    get: (id: string) => agentsById.get(id),
  },
  on,
  logger,
} as unknown as Context
const execute = vi.fn(async () => ({ ok: true, status: 'ready', source: 'test', data: { value: 1 } }))
const canExpose = vi.fn((_name: string) => true)
const canExposeWithHost = vi.fn(async (_name: string, _workspaceRoot: string, _signal: AbortSignal) => true)
const runtime = {
  canExpose,
  canExposeWithHost,
  execute,
} as unknown as CwtoolsRuntimePool

function agent(id = 'session'): Agent {
  return { id, session: { id } } as unknown as Agent
}

function mount(settings = config(), rt = runtime): () => void {
  const remove = registerNativeCwtoolsTools(ctx, settings, rt)
  mounted.push(remove)
  return remove
}

async function emit(event: string, ...args: unknown[]): Promise<void> {
  for (const listener of [...(listeners.get(event) ?? [])]) await listener(...args)
}

beforeEach(() => {
  registries.length = 0
  existingAgents.length = 0
  agentsById.clear()
  listeners.clear()
  vi.clearAllMocks()
  ensure.mockReset().mockResolvedValue('/mod')
  execute.mockReset().mockResolvedValue({ ok: true, status: 'ready', source: 'test', data: { value: 1 } })
  canExpose.mockReset().mockReturnValue(true)
  canExposeWithHost.mockReset().mockResolvedValue(true)
  logger.warn.mockReset()
  logger.error.mockReset()
  includeDisposer.mockReset()
})

afterEach(() => {
  for (const remove of mounted.splice(0).reverse()) remove()
})

describe('native CWTools registration', () => {
  it('registers every shared read tool and no write until it is allowlisted', () => {
    const reads = [...CWTOOLS_READ_TOOL_NAMES]
    const settings = config()
    const remove = mount(settings)
    expect(registries).toHaveLength(1)
    const names = registries[0]!.getAll().map(tool => tool.name)
    expect([...names].sort()).toEqual([...reads].sort())
    // A shared read tool this package never named is registered too: the catalog
    // is the source of truth, not a compiled first-release list.
    expect(names).toContain('get_ide_context')
    expect(names).not.toContain('write_localisation')
    remove()
    expect(includeDisposer).toHaveBeenCalledTimes(1)

    settings.writeTools.write_localisation = true
    mount(settings)
    expect(registries).toHaveLength(2)
    const writes = registries[1]!.getAll().map(tool => tool.name)
    expect(writes).toHaveLength(reads.length + 1)
    expect(writes).toContain('write_localisation')
  })

  it('removes exactly the disabled group and individual tool', () => {
    const shader = CWTOOLS_READ_TOOL_GROUPS.shader
    expect(shader.length).toBeGreaterThan(0)
    const settings = config()
    settings.readGroups.shader = false
    settings.readTools.query_rules = false
    mount(settings)
    const names = registries[0]!.getAll().map(tool => tool.name)
    expect(names).not.toContain('query_rules')
    for (const name of shader) expect(names).not.toContain(name)
    expect(names).toHaveLength(CWTOOLS_READ_TOOL_NAMES.length - shader.length - 1)
    expect(names).toContain('query_game_definitions')
  })

  it('exposes tools per Agent through runtime capability checks', async () => {
    const current = agent('session')
    existingAgents.push(current)
    agentsById.set('session', current)
    canExposeWithHost.mockImplementation(async name => name !== 'open_in_visual_editor')
    mount()
    const registry = registries[0]!
    await vi.waitFor(() => { expect(registry.get('query_game_definitions', current)).toBeDefined() })
    expect(registry.get('open_in_visual_editor', current)).toBeUndefined()
    expect(registry.get('open_in_visual_editor')).toBeDefined()
    expect(canExposeWithHost).toHaveBeenCalledWith('query_game_definitions', '/mod', expect.any(AbortSignal))
    expect(canExposeWithHost).toHaveBeenCalledWith('open_in_visual_editor', '/mod', expect.any(AbortSignal))
  })

  it('adds tools to an Agent created after registration', async () => {
    mount()
    const current = agent('new-session')
    const registry = registries[0]!
    expect(registry.get('query_game_definitions', current)).toBeUndefined()
    await emit('agent/created', { agent: current })
    expect(registry.get('query_game_definitions', current)).toBeDefined()
  })

  it('rechecks visibility after a workspace change', async () => {
    const current = agent('session')
    existingAgents.push(current)
    agentsById.set('session', current)
    let root = '/mod'
    ensure.mockImplementation(async () => root)
    let queryTypesAvailable = false
    canExposeWithHost.mockImplementation(async name => name === 'query_game_definitions' ? queryTypesAvailable : true)
    mount()
    const registry = registries[0]!
    await vi.waitFor(() => { expect(registry.get('query_rules', current)).toBeDefined() })
    expect(registry.get('query_game_definitions', current)).toBeUndefined()

    root = '/other-mod'
    queryTypesAvailable = true
    await emit('session/event', current.session, { type: 'workspace-root/change', data: { cwd: root } })
    await vi.waitFor(() => { expect(registry.get('query_game_definitions', current)).toBeDefined() })
    expect(ensure).toHaveBeenLastCalledWith(current, expect.any(AbortSignal))
    expect(canExposeWithHost).toHaveBeenCalledWith('query_game_definitions', '/other-mod', expect.any(AbortSignal))
  })

  it('rechecks visibility after a CWTools execution settles', async () => {
    const current = agent('session')
    existingAgents.push(current)
    agentsById.set('session', current)
    let queryTypesAvailable = false
    canExposeWithHost.mockImplementation(async name => name === 'query_game_definitions' ? queryTypesAvailable : true)
    mount()
    const registry = registries[0]!
    await vi.waitFor(() => { expect(registry.get('query_rules', current)).toBeDefined() })
    expect(registry.get('query_game_definitions', current)).toBeUndefined()

    queryTypesAvailable = true
    const definition = registry.get('query_game_definitions')!
    await definition.execute({}, { agent: current, signal: new AbortController().signal } as ToolRunContext)
    await vi.waitFor(() => { expect(registry.get('query_game_definitions', current)).toBeDefined() })
  })

  it('requires an Agent workspace before execution', async () => {
    mount()
    const definition = registries[0]!.get('query_game_definitions')
    expect(definition).toBeDefined()
    await expect(definition!.execute({}, { signal: new AbortController().signal } as ToolRunContext)).rejects.toMatchObject({ code: 'workspace_required' })
    expect(execute).not.toHaveBeenCalled()
  })

  it('uses the Session cwd and returns the canonical result', async () => {
    mount()
    const definition = registries[0]!.get('query_game_definitions')!
    const current = agent('session')
    const result = await definition.execute({ kind: 'type', typeName: 'ship_size' }, {
      agent: current,
      signal: new AbortController().signal,
    } as ToolRunContext)
    expect(ensure).toHaveBeenCalledWith(current, expect.any(AbortSignal))
    expect(execute).toHaveBeenCalledWith('query_game_definitions', { kind: 'type', typeName: 'ship_size' }, '/mod', expect.any(AbortSignal))
    expect(result).toMatchObject({ ok: true, status: 'ready', data: { value: 1 } })
  })
})
