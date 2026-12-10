/**
 * Client entry — the reverse-proxy page and its loopback control API.
 *
 * Registers a left-sidebar entry (`sidebar.panellist`) and the page it opens
 * (`main`, key `full-remote`): the cross-session task console at the top, and
 * below it, on a local browser, the full reverse-proxy settings. Every text
 * follows the active DeepSeek Harness language through the host locale service.
 */
/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Nino Kroesen
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 * Modified by Tianyu (Sky) Lu in 2026: register the settings section under the id full-remote
 */
import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { UiSession } from '@deepseek-ai/dsh-client-ui-session/client'
import type { UiWorkspace } from '@deepseek-ai/dsh-client-ui-workspace/client'
// Type-only: pulls the `ctx.slots` service merge (ui-renderer owns SlotRegistry in 0.2)
// and the `settings.section` slot types.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { RemotePanel } from './RemotePanel.tsx'
import { ReverseProxyIcon } from './ReverseProxyIcon.tsx'
import { createPendingSource } from './pending-source.ts'
import { createCockpitConnection, type ConnectionSourceHandle } from './cockpit-connection.ts'
import { bindTranslate } from './i18n.ts'
import { isLoopbackHost } from '../hosts.ts'
import type { AuditResult, InviteResult, ProxyApi, ProxyStatus, SelfCheckResult, SessionInfo } from './types.ts'
import { CONTROL_HEADER, CONTROL_HEADER_VALUE, CONTROL_PREFIX } from '../control.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'sidebar.panellist': {
      kind: 'list'
      scope: 'root'
      owner: { size?: number, active?: boolean }
    }
    'main': {
      kind: 'keyed'
      scope: 'root'
    }
  }
}

export const inject = ['slots', 'sessions', 'uiSession', 'locale']

/**
 * Map a control-surface HTTP failure to the Error `toastFromCaught` already
 * understands. The public proxy answers `/dsh-reverse-proxy/*` with plain
 * `403 forbidden` (not JSON), so a phone that opens Settings → Reverse proxy
 * must not surface a locale-stuck "请求失败 (403)".
 */
export function errorFromControlResponse(status: number, body: { error?: string }): Error {
  const code = typeof body.error === 'string' ? body.error.trim() : ''
  if (code !== '') return new Error(code)
  if (status === 403 || status === 401) return new Error('forbidden')
  return new Error(`HTTP ${status}`)
}

function withQuery(path: string, params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '') continue
    search.set(key, String(value))
  }
  const query = search.toString()
  return query === '' ? path : `${path}?${query}`
}

function controlFetch(path: string, init?: RequestInit) {
  return fetch(`${CONTROL_PREFIX}${path}`, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      [CONTROL_HEADER]: CONTROL_HEADER_VALUE,
    },
  })
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await controlFetch(path, init)
  const body = await response.json().catch(() => ({})) as { error?: string }
  if (!response.ok) throw errorFromControlResponse(response.status, body)
  return body as T
}

async function requestBlob(path: string): Promise<Blob> {
  const response = await controlFetch(path)
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string }
    throw errorFromControlResponse(response.status, body)
  }
  return response.blob()
}

function createApi(): ProxyApi {
  const post = <T = ProxyStatus>(path: string, body?: unknown) => request<T>(path, {
    method: 'POST',
    ...(body === undefined ? {} : {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  })
  return {
    status: () => request<ProxyStatus>('/status'),
    start: () => post('/start'),
    stop: () => post('/stop'),
    token: async () => (await request<{ accessToken: string }>('/token')).accessToken,
    rotateToken: () => post<ProxyStatus & { accessToken: string }>('/rotate-token'),
    setListen: (host, port) => post('/listen', { host, port }),
    sessions: async () => (await request<{ sessions: SessionInfo[] }>('/sessions')).sessions ?? [],
    approveSession: id => post<{ ok: boolean }>('/sessions/approve', { id }),
    revokeSession: id => post<{ ok: boolean }>('/sessions/revoke', { id }),
    renameSession: (id, label) => post<{ ok: boolean }>('/sessions/rename', { id, label }),
    selfCheck: async () => {
      const result = await post<SelfCheckResult>('/self-check')
      const trusted = (globalThis as { __DSH_FULL_REMOTE_TRUSTED__?: number }).__DSH_FULL_REMOTE_TRUSTED__ === 1
      const failed = (globalThis as { __DSH_FULL_REMOTE_BOOTSTRAP_FAILED__?: number }).__DSH_FULL_REMOTE_BOOTSTRAP_FAILED__ === 1
      return { ...result, trustBootstrap: trusted, bootstrapFailed: failed }
    },
    invite: (publicBase) => post<InviteResult>('/invite', publicBase === undefined ? {} : { publicBase }),
    audit: (limit, event) => request<AuditResult>(withQuery('/audit', { limit, event })),
    startTunnel: () => post('/tunnel/start'),
    stopTunnel: () => post('/tunnel/stop'),
    exportAudit: event => requestBlob(withQuery('/audit/export', { event })),
  }
}

export function apply(ctx: Context): void {
  // Remote settings persistence is decided inside `ui-settings` apply as
  // `ctx.remote.$host.isLoopback ? 'host' : 'memory'`, and `$host.isLoopback`
  // copies `connection.isLoopback` when Host facts are minted. The index tap in
  // `page-bootstrap.ts` pins that flag before official plugins apply; Harness
  // 0.2 removed the client `settingsScope` service, so there is no later
  // binder to wrap here.
  const api = createApi()
  const { t, dispose } = bindTranslate(ctx)
  if (dispose !== undefined) ctx.effect(() => dispose)
  // The host serves the Web UI over loopback; a LAN/tunnel client reaches a
  // non-loopback hostname. The control API is refused off loopback, so the
  // config half of the page is shown only when this browser is local.
  const isLoopback = isLoopbackHost(window.location.hostname)

  // Left sidebar entry: one icon that opens the reverse-proxy page.
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: 'full-remote',
    order: 30,
    label: () => t('action.label'),
    inject: () => ({ t }),
  }, ReverseProxyIcon))

  ctx.inject(['sessions', 'uiSession', 'connection', 'uiWorkspace'], (scope: Context) => {
    const sessions = scope.get('sessions') as ISessions | undefined
    const uiSession = scope.get('uiSession') as UiSession | undefined
    if (sessions === undefined || uiSession === undefined) return
    const source = createPendingSource(sessions, uiSession)
    // Structural public face keeps this bundle independent of connection internals.
    const handle = scope.get('connection') as ConnectionSourceHandle | undefined
    const workspace = scope.get('uiWorkspace') as UiWorkspace | undefined
    const connection = createCockpitConnection(handle, async () => {
      await sessions.refresh()
      // refresh() can resolve without a fresh baseline: this is only a projection.
      source.refresh()
    })
    scope.effect(() => () => { connection.dispose(); source.dispose() }, 'reverse-proxy: console')
    scope.slots.inject('main', () => scope.slots.register({
      name: 'main',
      key: 'full-remote',
      inject: () => ({
        api,
        t,
        connection,
        source,
        isLoopback,
        canOpenSession: workspace !== undefined,
        openSession: (id: string) => { workspace?.openSession(id as SessionId) },
      }),
    }, RemotePanel))
  })
}
