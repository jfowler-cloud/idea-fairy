#!/bin/bash
# dev.sh — start the idea-fairy frontend locally
# Usage: ./dev.sh
#
# Connects to deployed AWS backend.
# Deploy infra first: cd apps/infra && npm run deploy
# Then configure env:  ./scripts/setup-env.sh

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v node &>/dev/null; then
  echo "❌  Node.js not found. Install from https://nodejs.org"
  exit 1
fi

WEB_DIR="$SCRIPT_DIR/apps/web"
if [[ ! -d "$WEB_DIR/node_modules" ]]; then
  echo "📦  Installing frontend dependencies..."
  (cd "$WEB_DIR" && npm install)
fi

if [[ ! -f "$WEB_DIR/.env" ]]; then
  echo "⚠️   No .env found — copying from .env.example"
  cp "$WEB_DIR/.env.example" "$WEB_DIR/.env" 2>/dev/null || true
  echo "    Update apps/web/.env with your deployed AWS resource values."
fi

echo "🚀  Starting web UI on :3000..."
(cd "$WEB_DIR" && npm run dev) &
FRONTEND_PID=$!

cleanup() {
  echo ""
  echo "🛑  Stopping..."
  kill $FRONTEND_PID 2>/dev/null
  wait $FRONTEND_PID 2>/dev/null
  echo "👋  Done"
}
trap cleanup EXIT INT TERM

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  🧚  Idea Fairy — local dev"
echo ""
echo "  Web UI  →  http://localhost:3000"
echo ""
echo "  Deploy infra first:  cd apps/infra && npm run deploy"
echo "  Then configure env:  ./scripts/setup-env.sh"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "Press Ctrl+C to stop"
echo ""

wait
