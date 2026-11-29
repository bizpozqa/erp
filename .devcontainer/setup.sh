#!/usr/bin/env bash
# Runs once when the codespace is created: install dependencies and build the app.
set -e
npm install -g pnpm@9.15.0
pnpm install --frozen-lockfile
pnpm build
