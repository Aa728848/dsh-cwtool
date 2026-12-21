import type {} from '@deepseek-ai/dsh-working-directory'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { getMcpToolRegistryMetadata } from 'cwtools-shared'
import { isReadToolEnabled, isWriteToolEnabled, type Config } from '../config.ts'
import { CWTOOLS_CATALOG, isCwtoolsWriteToolName } from '../contract/toolCatalog.ts'
import { CwtoolsToolError } from './errors.ts'
import { errorFromSharedResult, normalizeSuccessfulResult, renderCwtoolsResult, SUCCESS_OUTPUT_SCHEMA } from './results.ts'
import type { CwtoolsRuntimePool } from './runtime.ts'

/**
 * Register one native DSH tool per shared-catalog entry.
 *
 * Every statically enabled tool is registered in an Agent-scoped registry;
 * whether an Agent sees it is recomputed from `runtime.canExposeWithHost`,
 * which applies the configuration gate, the project shape and the host
 * capability check. Registration therefore never encodes the catalog — a tool
 * added upstream is registered by this loop with no change here.
 */
export function registerNativeCwtoolsTools(ctx: Context, config: Config, runtime: CwtoolsRuntimePool): () => void {
  const registry = new AgentToolRegistry()
  const disposers: Array<() => void> = []
  const names: string[] = []
  const pending = new Set<AbortController>()
  const checks = new WeakMap<Agent, { controller: AbortController }>()
  let closed = false

  const report = (level: 'warn' | 'error', message: string, error: unknown): void => {
    if (!closed) ctx.logger[level](message + ': %o', error)
  }

  const refresh = async (agent: Agent): Promise<void> => {
    if (closed) return
    checks.get(agent)?.controller.abort()
    const controller = new AbortController()
    const latest = { controller }
    checks.set(agent, latest)
    pending.add(controller)
    let visible: string[] = []
    try {
      const workspaceRoot = await ctx.workingDirectory.ensure(agent, controller.signal)
      if (controller.signal.aborted) return
      const available = await Promise.all(names.map(async name =>
        await runtime.canExposeWithHost(name, workspaceRoot, controller.signal) ? name : undefined,
      ))
      visible = available.filter((name): name is string => name !== undefined)
    } catch (error) {
      if (!closed && !controller.signal.aborted) {
        report('warn', `cwtools: cannot check tool availability for Session ${agent.id}`, error)
      }
    } finally {
      pending.delete(controller)
    }
    if (!closed && !controller.signal.aborted && checks.get(agent) === latest) {
      registry.set(agent, visible)
    }
  }

  const refreshInBackground = (agent: Agent): void => {
    refresh(agent).catch((error: unknown) => {
      report('error', `cwtools: cannot refresh tool availability for Session ${agent.id}`, error)
    })
  }

  for (const entry of CWTOOLS_CATALOG) {
    // Reads are on by default; every write needs its name in the allowlist.
    if (isCwtoolsWriteToolName(entry.name) ? !isWriteToolEnabled(config, entry.name) : !isReadToolEnabled(config, entry.name)) {
      continue
    }
    names.push(entry.name)
    disposers.push(registry.register(createNativeDefinition(ctx, config, runtime, entry, agent => refreshInBackground(agent))))
  }
  disposers.push(ctx.tools.include(registry))
  disposers.push(ctx.on('agent/created', async ({ agent }) => { await refresh(agent) }))
  disposers.push(ctx.on('session/event', (session, event) => {
    if (event.type !== 'workspace-root/change' && event.type !== 'agent-preset/selected') return
    const agent = ctx.agents.get(session.id)
    if (agent !== undefined) refreshInBackground(agent)
  }))
  disposers.push(ctx.on('agent/pre-step', ({ agent }, next) => {
    refreshInBackground(agent)
    return next()
  }))
  for (const agent of ctx.agents.list()) refreshInBackground(agent)
  return () => {
    if (closed) return
    closed = true
    for (const controller of pending) controller.abort()
    pending.clear()
    for (const dispose of disposers.splice(0).reverse()) dispose()
  }
}

function createNativeDefinition(
  ctx: Context,
  config: Config,
  runtime: CwtoolsRuntimePool,
  schema: { name: string; description: string; inputSchema: Record<string, unknown> },
  onExecuted: (agent: Agent) => void,
): ToolDefinition {
  return {
    name: schema.name,
    description: schema.description,
    parameters: schema.inputSchema as ToolDefinition['parameters'],
    timeoutMs: Math.min(2_147_483_647, config.backend.startupTimeoutMs + config.backend.requestTimeoutMs),
    output: {
      schema: SUCCESS_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: renderCwtoolsResult(value, config.output.maxResultChars) }],
    },
    isConcurrencySafe: () => getMcpToolRegistryMetadata(schema.name)?.concurrencyClass === 'parallel',
    async execute(args: unknown, exec: ToolRunContext) {
      const agent = exec.agent
      if (agent === undefined) {
        throw new CwtoolsToolError('workspace_required', 'CWTools tools require an Agent Session working directory.')
      }
      const workspaceRoot = await ctx.workingDirectory.ensure(agent, exec.signal)
      const record = typeof args === 'object' && args !== null && !Array.isArray(args)
        ? args as Record<string, unknown>
        : {}
      try {
        const result = await runtime.execute(schema.name, record, workspaceRoot, exec.signal)
        if (!result.ok) throw errorFromSharedResult(result)
        return normalizeSuccessfulResult(result)
      } finally {
        // A runtime may gain host capabilities after this call; refresh before
        // the Agent's next step captures its tool set.
        onExecuted(agent)
      }
    },
    presentCall: () => ({ card: 'generic', title: 'CWTools: ' + schema.name }),
  }
}
