#!/usr/bin/env bash
# Builds the npm package of this checkout into OUT_DIR (default release/): a clean install from
# pnpm-lock.yaml, the full check (lint, typecheck, tests, build), then pnpm pack. Run it in a
# clean checkout of the commit to release; the tarball is what publish-npm.sh and the GitHub
# release get. OUT_DIR is never lib/, the build's own output, whose files the package takes.
#
# Usage: scripts/pack-release.sh [OUT_DIR]
#
# SPDX-FileCopyrightText: 2026 Tianyu (Sky) Lu
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail

out=${1:-release}
if [ -n "$(git status --porcelain)" ]; then
  echo "pack-release: the checkout has uncommitted changes; pack from a clean one." >&2
  exit 1
fi
pnpm install --frozen-lockfile
pnpm run check:ci
mkdir -p "$out"
pnpm pack --pack-destination "$out"
