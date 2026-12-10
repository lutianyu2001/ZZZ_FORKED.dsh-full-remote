/**
 * RemoteConsole — inline task console for the sidebar page.
 *
 * Summary counts plus a list of the interactions waiting on the user. A row
 * jumps to its session; answering happens in the conversation itself, not here.
 */
/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Nino Kroesen
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 */
import { useSyncExternalStore } from 'react'
import type { ReverseProxyTranslate } from './i18n.ts'
import type { RemotePendingItem, RemotePendingState } from './pending-source.ts'
import type { CockpitConnection } from './cockpit-connection.ts'
import css from './cockpit.module.css'

const UNKNOWN = { state: 'unknown' as const, refreshing: false, refreshFailed: false }
const noSubscribe = () => () => {}
const unknownSnapshot = () => UNKNOWN

export type ConsoleSource = {
  getSnapshot: () => RemotePendingState
  subscribe: (fn: () => void) => () => void
}

type Props = {
  t: ReverseProxyTranslate
  source: ConsoleSource
  connection?: CockpitConnection
  canOpenSession?: boolean
  openSession: (id: string) => void
}

function kindLabel(item: RemotePendingItem, t: ReverseProxyTranslate) {
  return t(item.presentation === 'plan-review' ? 'interact.kind.plan'
    : item.kind === 'approval' ? 'interact.kind.approval' : 'interact.kind.question')
}

export function RemoteConsole({ t, source, connection, canOpenSession = true, openSession }: Props) {
  const state = useSyncExternalStore(source.subscribe, source.getSnapshot)
  const channel = useSyncExternalStore(connection?.subscribe ?? noSubscribe,
    connection?.getSnapshot ?? unknownSnapshot, unknownSnapshot)
  const offline = channel.state !== 'connected'
  const items = state.items
  const sessions = state.sessions ?? []
  const running = sessions.filter(session => session.running === true).length
  const channelLabel = t(channel.state === 'connected' ? 'cockpit.connected'
    : channel.state === 'connecting' ? 'cockpit.connecting'
      : channel.state === 'disconnected' ? 'cockpit.disconnected' : 'cockpit.connectionUnknown')
  const jump = (id: string) => { if (canOpenSession) openSession(id) }

  return (
    <section className={css.console} data-remote-console="">
      <div className={css.connection}>
        <span className={css.channel}>
          <span className={css.indicator} data-state={channel.state} aria-hidden="true" />{channelLabel}
        </span>
        {connection !== undefined && (
          <button type="button" className={css.textButton} disabled={channel.refreshing}
            onClick={() => { if (offline) connection.reconnect(); else void connection.refresh() }}>
            {channel.refreshing ? t('cockpit.refreshing') : t(offline ? 'cockpit.reconnect' : 'cockpit.refresh')}
          </button>
        )}
      </div>
      <p className={css.hint}>{t(offline ? 'cockpit.offlineHint' : 'cockpit.snapshotHint')}</p>
      {channel.refreshFailed && <p className={css.warning} role="status">{t('cockpit.refreshFailed')}</p>}

      <div className={css.summary}>
        <span><b>{items.length}</b>{t('cockpit.pending')}</span>
        <span><b>{running}</b>{t('cockpit.running')}</span>
        <span><b>{sessions.length}</b>{t('cockpit.sessions')}</span>
      </div>

      <h4 className={css.listHeading}>{t('console.pendingHeading')}</h4>
      <div className={css.list}>
        {state.phase === 'pending' && <p className={css.hint} role="status">{t('cockpit.loading')}</p>}
        {state.phase !== 'pending' && items.length === 0 && (
          <div className={css.empty}><h3>{t('cockpit.empty')}</h3><p>{t('cockpit.emptyHint')}</p></div>
        )}
        {items.map(item => (
          <button type="button" key={item.key} className={css.row} disabled={!canOpenSession}
            title={!canOpenSession ? t('cockpit.openUnavailable') : undefined}
            onClick={() => { jump(item.sessionId) }}>
            <span className={css.rowTop}><span className={css.kind}>{kindLabel(item, t)}</span><span aria-hidden="true">↗</span></span>
            <strong>{item.sessionTitle}</strong>
            <span className={css.preview}>{item.approval?.reason ?? item.approval?.toolName ?? item.questions?.[0]?.question ?? t('interact.open.hint')}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
