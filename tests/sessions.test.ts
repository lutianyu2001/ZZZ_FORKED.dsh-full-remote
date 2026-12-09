/*
 * SPDX-FileCopyrightText: 2026 JUANWANG-BUAA
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: MIT AND Apache-2.0
 * Modified by Tianyu (Sky) Lu in 2026: cover remember credentials and renewal
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  createSessionStore,
  decodeSessionCookie,
  deviceLabel,
  encodeSessionCookie,
  hashRememberSecret,
  hashSessionSecret,
  newSessionId,
  newSessionSecret,
} from '../src/sessions.ts'

describe('session primitives', () => {
  it('round-trips cookie encoding and hashes secrets', () => {
    const id = newSessionId()
    const secret = newSessionSecret()
    const cookie = encodeSessionCookie(id, secret)
    assert.deepEqual(decodeSessionCookie(cookie), { id, secret })
    assert.equal(decodeSessionCookie('malformed'), undefined)
    assert.equal(decodeSessionCookie(''), undefined)
    assert.equal(decodeSessionCookie('onlyid.'), undefined)
    assert.equal(decodeSessionCookie('.onlysecret'), undefined)
    assert.equal(hashSessionSecret(secret).length, 43)
  })

  it('derives readable labels from User-Agent strings', () => {
    assert.equal(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/126.0 Safari/537.36'), 'Chrome on macOS')
    assert.equal(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5) Safari/604.1'), 'Safari on iOS')
    assert.equal(deviceLabel('Mozilla/5.0 (Linux; Android 14) Firefox/127.0'), 'Firefox on Android')
    assert.equal(deviceLabel('Mozilla/5.0 (Windows NT 10.0) Edg/126.0'), 'Edge on Windows')
    assert.equal(deviceLabel('curl/8.7.1'), 'Unknown device')
    assert.equal(deviceLabel(undefined), 'Unknown device')
  })
})

describe('session store', () => {
  it('approves, kicks, and expires devices independently', async () => {
    const changes = []
    const store = createSessionStore({ maxAgeSeconds: 3600, onChange: () => changes.push(true) })
    const a = store.login({ userAgent: 'Chrome/126' })
    const b = store.login({ userAgent: 'Safari/604' })
    const cookieA = encodeSessionCookie(a.id, a.secret)
    const cookieB = encodeSessionCookie(b.id, b.secret)
    assert.equal(store.list().length, 2)
    assert.equal(store.validate(cookieA)?.id, a.id)

    assert.equal(store.revoke(b.id), true)
    assert.equal(store.revoke(b.id), false)
    assert.equal(store.validate(cookieB), undefined)
    assert.equal(store.validate(cookieA)?.id, a.id)
    assert.equal(store.list().length, 1)
    assert.equal(changes.length > 0, true)
  })

  it('keeps approval mode pending until approved, then rejected devices cannot advance', () => {
    const store = createSessionStore({ approvalRequired: true })
    const session = store.login({ userAgent: 'Chrome/126' })
    assert.equal(session.status, 'pending')
    const cookie = encodeSessionCookie(session.id, session.secret)

    // Pending sessions never pass the auth gate.
    assert.equal(store.validate(cookie), undefined)
    // The wait-page resolver sees them regardless of status.
    assert.equal(store.pending(cookie, session.id)?.status, 'pending')
    assert.equal(store.pending(cookie, 'other-id'), undefined)

    assert.equal(store.approve(session.id), true)
    assert.equal(store.approve(session.id), false)
    assert.equal(store.validate(cookie)?.status, 'active')

    const other = store.login({ userAgent: 'Safari/604' })
    assert.equal(store.revoke(other.id), true)
    assert.equal(store.pending(encodeSessionCookie(other.id, other.secret), other.id)?.status, 'rejected')
    assert.equal(store.validate(encodeSessionCookie(other.id, other.secret)), undefined)
    assert.equal(store.list().some(s => s.id === other.id), false)
  })

  it('does not evict an active device when approval admission is full', () => {
    const store = createSessionStore({ approvalRequired: true, maxSessions: 1 })
    const first = store.login({ userAgent: 'Chrome/126' })
    assert.equal(store.approve(first.id), true)
    assert.throws(() => store.login({ userAgent: 'Safari/604' }), /session capacity reached/)
    assert.equal(store.validate(encodeSessionCookie(first.id, first.secret))?.id, first.id)
    assert.deepEqual(store.list().map(session => session.id), [first.id])
  })

  it('evicts the stalest session past the cap', () => {
    const store = createSessionStore({ maxSessions: 2, maxAgeSeconds: 3600 })
    const first = store.login({ userAgent: 'Mozilla/5.0 (Macintosh) Chrome/126' })
    const second = store.login({ userAgent: 'Mozilla/5.0 (Macintosh) Safari/604' })
    const third = store.login({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Firefox/127' })
    assert.equal(store.list().length, 2)
    // The first device (oldest lastSeen) was evicted.
    assert.equal(store.validate(encodeSessionCookie(first.id, first.secret)), undefined)
    assert.equal(store.list().some(s => s.id === third.id), true)
    assert.equal(store.list().some(s => s.id === second.id), true)
  })

  it('expires sessions by age', async () => {
    const store = createSessionStore({ maxAgeSeconds: 0.05 })
    const session = store.login({ userAgent: 'Chrome/126' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    assert.notEqual(store.validate(cookie), undefined)
    await new Promise(resolve => setTimeout(resolve, 80))
    assert.equal(store.validate(cookie), undefined)
    assert.equal(store.list().length, 0)
  })

  it('keeps continuously active sessions alive beyond a short idle window', () => {
    let at = 0
    const store = createSessionStore({ maxAgeSeconds: 3600, idleSeconds: 1, now: () => at })
    const session = store.login({ userAgent: 'Chrome/126' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    for (const next of [400, 800, 1_200, 1_600, 2_000]) {
      at = next
      assert.equal(store.validate(cookie)?.id, session.id)
    }
    at = 3_001
    assert.equal(store.validate(cookie), undefined)
  })

  it('records stream bytes across idle windows but never extends absolute lifetime', () => {
    let at = 0
    const store = createSessionStore({ maxAgeSeconds: 3, idleSeconds: 1, now: () => at })
    const session = store.login({ userAgent: 'Chrome/126' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    const activity = store.trackActivity(cookie)
    for (const next of [500, 1000, 1500, 2000, 2500, 3000]) {
      at = next
      assert.equal(activity(), true)
      assert.equal(store.serialize()[0].lastSeenAt, at)
      assert.equal(store.list()[0].createdAt, 0)
    }
    at = 3001
    assert.equal(activity(), false)
    assert.equal(store.isActive(cookie), false)
    assert.equal(store.list().length, 0)
  })

  it('does not renew idle state by checking credentials or creating a stream tracker', () => {
    let at = 0
    let changes = 0
    const store = createSessionStore({ maxAgeSeconds: 60, idleSeconds: 1, now: () => at, onChange: () => { changes++ } })
    const session = store.login({ userAgent: 'Chrome/126' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    at = 999
    const activity = store.trackActivity(cookie)
    assert.equal(store.isActive(cookie), true)
    assert.equal(store.list()[0].lastSeenAt, 0)
    assert.equal(changes, 1)
    at = 1000
    assert.equal(store.isActive(cookie), true)
    at = 1001
    assert.equal(store.isActive(cookie), false)
    assert.equal(activity(), false)
    assert.equal(changes, 2)
    assert.equal(activity(), false)
    assert.equal(changes, 2)
    assert.equal(store.validate(cookie), undefined)
  })

  it('invalidates stream trackers on rotation, revocation, hydration, clearing and eviction', () => {
    for (const invalidate of ['reissue', 'revoke', 'hydrate', 'clear', 'evict'] as const) {
      let at = 0
      const store = createSessionStore({ maxSessions: 1, now: () => at })
      const session = store.login({ userAgent: 'Chrome/126' })
      const cookie = encodeSessionCookie(session.id, session.secret)
      const activity = store.trackActivity(cookie)
      assert.equal(activity(), true)
      at = 100
      if (invalidate === 'reissue') store.reissue(session.id)
      else if (invalidate === 'revoke') store.revoke(session.id)
      else if (invalidate === 'hydrate') store.hydrate(store.serialize())
      else if (invalidate === 'clear') store.clear()
      else store.login({ userAgent: 'Safari/604' })
      at = 200
      assert.equal(activity(), false, invalidate)
      if (invalidate === 'hydrate') {
        assert.equal(store.isActive(cookie), true)
        assert.equal(store.list()[0].lastSeenAt, 0)
        assert.equal(store.trackActivity(cookie)(), true)
      } else if (invalidate === 'reissue') {
        assert.equal(store.isActive(cookie), false)
        assert.equal(store.list()[0].lastSeenAt, 100)
      }
    }
  })

  it('never turns an invalid or pending stream tracker into an active credential', () => {
    const store = createSessionStore({ approvalRequired: true })
    const session = store.login({ userAgent: 'Chrome/126' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    const pending = store.trackActivity(cookie)
    for (const value of [undefined, 'malformed', encodeSessionCookie(session.id, 'wrong')]) {
      assert.equal(store.isActive(value), false)
      assert.equal(store.trackActivity(value)(), false)
    }
    assert.equal(store.isActive(cookie), false)
    assert.equal(pending(), false)
    store.approve(session.id)
    assert.equal(pending(), false)
    assert.equal(store.isActive(cookie), true)
    assert.equal(store.trackActivity(cookie)(), true)
  })

  it('throttles only stream persistence notifications while retaining every activity timestamp', () => {
    let at = 0
    let changes = 0
    const store = createSessionStore({ now: () => at, onChange: () => { changes++ } })
    const session = store.login({ userAgent: 'Chrome/126', ip: '203.0.113.9' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    const activity = store.trackActivity(cookie)
    assert.equal(changes, 1)
    assert.equal(activity(), true)
    assert.equal(changes, 2)
    for (const next of [1, 500, 999]) {
      at = next
      assert.equal(activity(), true)
      assert.equal(store.serialize()[0].lastSeenAt, at)
      assert.equal(changes, 2)
    }
    at = 1000
    assert.equal(activity(), true)
    assert.equal(changes, 3)
    at = 1001
    assert.equal(activity(), true)
    assert.equal(changes, 3)
    assert.equal(store.validate(cookie)?.lastSeenAt, at)
    assert.equal(changes, 4)
    at = 1002
    assert.equal(store.validate(cookie, '198.51.100.2')?.lastSeenIp, '198.51.100.2')
    assert.equal(changes, 6)
    at = 2000
    assert.equal(activity(), true)
    assert.equal(changes, 7)
  })

  it('hydrates persisted data and drops malformed entries', () => {
    const store = createSessionStore({ maxSessions: 4 })
    const good = store.login({ userAgent: 'Chrome/126' })
    const serialized = store.serialize()
    store.hydrate([
      ...serialized,
      { id: 'bad', secretHash: 'x' }, // missing fields
      { id: 'x', secretHash: 'y', label: 42, status: 'active', createdAt: 0, lastSeenAt: 0 },
      { id: 'z', secretHash: 'y', label: 'ok', status: 'weird', createdAt: 0, lastSeenAt: 0 },
      null,
    ])
    const restored = store.list()
    assert.equal(restored.length, 1)
    assert.equal(restored[0].id, good.id)
    assert.equal(store.validate(encodeSessionCookie(good.id, good.secret))?.id, good.id)
  })

  it('clear() invalidates every device', () => {
    const store = createSessionStore()
    const session = store.login({ userAgent: 'Chrome/126' })
    store.clear()
    assert.equal(store.validate(encodeSessionCookie(session.id, session.secret)), undefined)
    assert.equal(store.list().length, 0)
  })

  it('reissue rotates the secret but keeps one device record', () => {
    const store = createSessionStore()
    const session = store.login({ userAgent: 'Chrome/126', ip: '203.0.113.9' })
    const oldCookie = encodeSessionCookie(session.id, session.secret)
    const next = store.reissue(session.id, '198.51.100.2')
    assert.notEqual(next, undefined)
    assert.equal(next!.id, session.id)
    assert.equal(store.list().length, 1)
    assert.equal(store.validate(oldCookie), undefined)
    assert.equal(store.validate(encodeSessionCookie(next!.id, next!.secret))?.id, session.id)
    assert.equal(store.list()[0].lastSeenIp, '198.51.100.2')
    assert.equal(store.reissue('missing'), undefined)
  })

  it('records login and last-seen IPs and carries them through persistence', () => {
    const store = createSessionStore()
    const session = store.login({ userAgent: 'Chrome/126', ip: '203.0.113.9' })
    const cookie = encodeSessionCookie(session.id, session.secret)
    assert.equal(store.list()[0].createdIp, '203.0.113.9')
    assert.equal(store.list()[0].lastSeenIp, '203.0.113.9')

    // A later request from a different network updates only lastSeenIp.
    assert.notEqual(store.validate(cookie, '198.51.100.2'), undefined)
    assert.equal(store.list()[0].lastSeenIp, '198.51.100.2')
    assert.equal(store.list()[0].createdIp, '203.0.113.9')

    const restored = createSessionStore()
    restored.hydrate(store.serialize())
    assert.equal(restored.list()[0].createdIp, '203.0.113.9')
    assert.equal(restored.list()[0].lastSeenIp, '198.51.100.2')
    assert.notEqual(restored.validate(cookie)?.id, undefined)
  })

  it('drops malformed IP fields on hydrate but keeps the record', () => {
    const store = createSessionStore()
    const now = Date.now()
    store.hydrate([{
      id: 'd1',
      secretHash: 'h',
      label: 'Chrome on macOS',
      status: 'active',
      createdAt: now,
      lastSeenAt: now,
      createdIp: 42,
      lastSeenIp: '203.0.113.9',
    }])
    const listed = store.list()
    assert.equal(listed.length, 1)
    assert.equal(listed[0].createdIp, undefined)
    assert.equal(listed[0].lastSeenIp, '203.0.113.9')
  })

  describe('remembered devices', () => {
    const DAY = 24 * 3600 * 1000
    function remembering(options: Parameters<typeof createSessionStore>[0] = {}) {
      const clock = { at: 1_000_000 }
      const store = createSessionStore({ maxAgeSeconds: 3600, now: () => clock.at, ...options })
      const issued = store.login({ userAgent: 'Chrome/126', remember: true })
      return {
        clock,
        store,
        issued,
        session: encodeSessionCookie(issued.id, issued.secret),
        remember: encodeSessionCookie(issued.id, issued.remember!),
      }
    }

    it('issues a remember credential only on request and stores only its hash', () => {
      const store = createSessionStore()
      assert.equal('remember' in store.login({ userAgent: 'Chrome/126' }), false)
      const issued = store.login({ userAgent: 'Chrome/126', remember: true })
      assert.equal(typeof issued.remember, 'string')
      assert.notEqual(issued.remember, issued.secret)
      const saved = store.serialize().find(entry => entry.id === issued.id)!
      assert.equal(saved.rememberHash, hashRememberSecret(issued.remember!))
      assert.equal(JSON.stringify(store.serialize()).includes(issued.remember!), false)
      assert.notEqual(hashRememberSecret('x'), hashSessionSecret('x'))
    })

    it('keeps the device past its session and renews it as the same device', () => {
      const { clock, store, issued, session, remember } = remembering()
      clock.at += 3601 * 1000
      assert.equal(store.validate(session), undefined)
      assert.deepEqual(store.list().map(device => [device.id, device.remembered]), [[issued.id, true]])

      const renewed = store.renew(remember, '203.0.113.9')
      assert.equal(renewed.ok, true)
      if (!renewed.ok) return
      assert.equal(renewed.id, issued.id)
      assert.equal(store.validate(session), undefined)
      const live = store.validate(encodeSessionCookie(renewed.id, renewed.secret))
      assert.equal(live?.createdAt, clock.at)
      assert.equal(live?.lastSeenIp, '203.0.113.9')
      assert.equal(store.list().length, 1)
    })

    it('never accepts a session secret, a wrong secret or another device as the credential', () => {
      const { store, issued, session, remember } = remembering()
      const other = store.login({ userAgent: 'Safari/604', remember: true })
      const plain = store.login({ userAgent: 'Firefox/127' })
      for (const value of [
        session,
        encodeSessionCookie(issued.id, 'wrong'),
        encodeSessionCookie(other.id, issued.remember!),
        encodeSessionCookie(plain.id, plain.secret),
        'malformed',
        undefined,
      ]) {
        assert.deepEqual(store.renew(value), { ok: false, reason: 'invalid' })
      }
      assert.equal(store.renew(remember).ok, true)
    })

    it('throttles a second renewal for 30 s', () => {
      const { clock, store, remember } = remembering()
      assert.equal(store.renew(remember).ok, true)
      clock.at += 29_000
      assert.deepEqual(store.renew(remember), { ok: false, reason: 'throttled' })
      clock.at += 1_000
      assert.equal(store.renew(remember).ok, true)
    })

    it('ends with the device: revoke, forget and clear all refuse the credential', () => {
      const revoked = remembering()
      revoked.store.revoke(revoked.issued.id)
      assert.deepEqual(revoked.store.renew(revoked.remember), { ok: false, reason: 'invalid' })

      const forgotten = remembering()
      assert.equal(forgotten.store.forget(forgotten.session), false)
      assert.equal(forgotten.store.forget(forgotten.remember), true)
      assert.deepEqual(forgotten.store.renew(forgotten.remember), { ok: false, reason: 'invalid' })
      assert.notEqual(forgotten.store.validate(forgotten.session), undefined)
      forgotten.clock.at += 3601 * 1000
      assert.equal(forgotten.store.list().length, 0)

      const cleared = remembering()
      cleared.store.clear()
      assert.deepEqual(cleared.store.renew(cleared.remember), { ok: false, reason: 'invalid' })
    })

    it('forgets a device unused for the remember window and keeps one that never expires', () => {
      const windowed = remembering({ rememberMaxAgeSeconds: 7 * 24 * 3600 })
      windowed.clock.at += 7 * DAY
      assert.equal(windowed.store.list().length, 1)
      windowed.clock.at += 1000
      assert.deepEqual(windowed.store.renew(windowed.remember), { ok: false, reason: 'invalid' })
      assert.equal(windowed.store.list().length, 0)

      const forever = remembering({ rememberMaxAgeSeconds: 0 })
      forever.clock.at += 3650 * DAY
      assert.equal(forever.store.list().length, 1)
      assert.equal(forever.store.renew(forever.remember).ok, true)
    })

    it('counts the remember window from the last activity, not from the login', () => {
      const { clock, store, remember } = remembering({ maxAgeSeconds: 30 * 24 * 3600, rememberMaxAgeSeconds: 7 * 24 * 3600 })
      const first = store.renew(remember)
      assert.equal(first.ok, true)
      if (!first.ok) return
      clock.at += 20 * DAY
      assert.notEqual(store.validate(encodeSessionCookie(first.id, first.secret)), undefined)
      clock.at += 6 * DAY
      assert.equal(store.renew(remember).ok, true)
    })

    it('does not renew a pending or rejected device', () => {
      const { clock, store, issued, remember } = remembering({ approvalRequired: true })
      assert.deepEqual(store.renew(remember), { ok: false, reason: 'invalid' })
      store.approve(issued.id)
      clock.at += 3601 * 1000
      assert.equal(store.renew(remember).ok, true)

      const rejected = remembering({ approvalRequired: true })
      rejected.store.revoke(rejected.issued.id)
      assert.deepEqual(rejected.store.renew(rejected.remember), { ok: false, reason: 'invalid' })
    })

    it('carries the credential through persistence and drops a malformed hash alone', () => {
      const { clock, store, issued, remember } = remembering()
      const restored = createSessionStore({ maxAgeSeconds: 3600, now: () => clock.at })
      restored.hydrate(store.serialize())
      const broken = createSessionStore({ maxAgeSeconds: 3600, now: () => clock.at })
      broken.hydrate(store.serialize().map(entry => ({ ...entry, rememberHash: 42 })))
      assert.deepEqual(broken.list().map(device => [device.id, 'remembered' in device]), [[issued.id, false]])

      clock.at += 3601 * 1000
      assert.equal(restored.renew(remember).ok, true)
      assert.equal(broken.list().length, 0)
    })
  })
})
