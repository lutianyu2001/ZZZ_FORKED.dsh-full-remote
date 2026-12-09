/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 * Modified by Tianyu (Sky) Lu in 2026: add the remember-forever status field
 */
import type { TunnelStatus } from './tunnel.ts'

/** Stable status shape shared by the runtime and loopback control surface. */
export interface RuntimeStatus {
  enabled: boolean
  running: boolean
  target: string
  backend: string
  listen: { host: string, port: number }
  bound: { host: string, port: number }
  reachables: string[]
  wildcard: boolean
  approvalMode: boolean
  rememberForever: boolean
  tls: boolean
  auditLog: boolean
  trustForwardedFor: boolean
  reason?: string
  tunnel: TunnelStatus
}
