/**
 * RemotePanel — the reverse-proxy page shown from the left sidebar entry.
 *
 * Top: the task console (connection, counts, jump-to-session list), which works
 * remotely. Below, only on the local machine: the full reverse-proxy settings,
 * whose control API the host refuses from any non-loopback client.
 */
/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Nino Kroesen
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 */
import type { ProxyApi } from './types.ts'
import type { ReverseProxyTranslate } from './i18n.ts'
import type { CockpitConnection } from './cockpit-connection.ts'
import { useState } from 'react'
import { RemoteConsole, type ConsoleSource } from './RemoteConsole.tsx'
import { RemoteSection } from './RemoteSection.tsx'
import css from './remote.module.css'

export type RemotePanelProps = {
  api: ProxyApi
  t: ReverseProxyTranslate
  connection?: CockpitConnection
  source: ConsoleSource
  canOpenSession?: boolean
  openSession: (id: string) => void
  isLoopback: boolean
}

export function RemotePanel({
  api, t, connection, source, canOpenSession, openSession, isLoopback,
}: RemotePanelProps) {
  const [tab, setTab] = useState<'console' | 'settings'>('console')
  // Mount the settings tab only once opened, then keep it mounted so an edit in
  // progress survives a tab switch (the console tab is the default and always on).
  const [settingsVisited, setSettingsVisited] = useState(false)
  const select = (next: 'console' | 'settings') => {
    setTab(next)
    if (next === 'settings') setSettingsVisited(true)
  }
  return (
    <div className={css.page} data-shot="section">
      <div className={css.pageColumn} style={{ maxWidth: 760, margin: '0 auto', width: '100%' }}>
        <div className={css.pageHead}>
          <div>
            <h2 className={css.title}>{t('section.title')}</h2>
            <p className={css.intro}>{t('cockpit.subtitle')}</p>
          </div>
        </div>

        <nav className={css.pageTabs} role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'console'}
            onClick={() => { select('console') }}>{t('tab.console')}</button>
          <button type="button" role="tab" aria-selected={tab === 'settings'}
            onClick={() => { select('settings') }}>{t('tab.settings')}</button>
        </nav>

        <div role="tabpanel" hidden={tab !== 'console'}>
          <RemoteConsole t={t} source={source} connection={connection}
            canOpenSession={canOpenSession} openSession={openSession} />
        </div>
        <div role="tabpanel" hidden={tab !== 'settings'}>
          {settingsVisited && <RemoteSection api={api} t={t} embedded locked={!isLoopback} />}
        </div>
      </div>
    </div>
  )
}
