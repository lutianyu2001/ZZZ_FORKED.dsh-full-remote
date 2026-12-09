/**
 * token-file — the access token kept in a file the user names (`accessTokenFile`).
 *
 * The file is the token's only home: it is read when the proxy loads and starts,
 * rewritten on rotation, and never copied into the state file, which keeps a
 * digest instead so a changed token can be told from an unchanged one.
 */
/*
 * SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
 * SPDX-License-Identifier: Apache-2.0
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Shortest token accepted, the same floor the state file applies. */
export const MIN_ACCESS_TOKEN_LENGTH = 24
const MAX_ACCESS_TOKEN_LENGTH = 512

/** Why a token cannot be used, in words for the log; undefined when it can. */
export function accessTokenProblem(token: string): string | undefined {
  if (token === '') return 'is empty'
  if (token.length < MIN_ACCESS_TOKEN_LENGTH) return `holds ${token.length} characters; at least ${MIN_ACCESS_TOKEN_LENGTH} are required`
  if (token.length > MAX_ACCESS_TOKEN_LENGTH) return `holds more than ${MAX_ACCESS_TOKEN_LENGTH} characters`
  // The token is typed into a form and compared byte for byte: whitespace and
  // control characters inside it cannot be told apart by eye.
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(token)) return 'contains whitespace or control characters'
  return undefined
}

/** Read the token: the file's content without surrounding whitespace. Throws with
 *  the reason when the file is missing, unreadable, or holds no usable token. */
export async function readAccessTokenFile(path: string): Promise<string> {
  let raw
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw new Error(`accessTokenFile ${path} ${code === 'ENOENT' ? 'does not exist' : `cannot be read (${code ?? 'error'})`}`, { cause: error })
  }
  const token = raw.trim()
  const problem = accessTokenProblem(token)
  if (problem !== undefined) throw new Error(`accessTokenFile ${path} ${problem}`)
  return token
}

/** Replace the file's token atomically, readable by its owner alone. */
export async function writeAccessTokenFile(path: string, token: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${process.pid}.${Date.now()}.tmp`
  await writeFile(temporary, `${token}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temporary, path)
}

/** What the state file keeps of a file-held token: enough to notice a change, not to log in. */
export function accessTokenDigest(token: string) {
  return createHash('sha256').update(`dsh-full-remote/access-token-digest/v1\0${token}`).digest('base64url')
}
