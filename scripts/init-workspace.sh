#!/usr/bin/env bash
set -e

REQ_NAME="$1"
OUTPUT_ROOT="$2"

normalize_path() {
  local input="$1"

  if [ -z "$input" ]; then
    return
  fi

  if uname -s 2>/dev/null | grep -qi "linux"; then
    case "$input" in
      [A-Za-z]:/*|[A-Za-z]:\\*)
        local drive
        local rest
        drive="$(printf '%s' "${input:0:1}" | tr '[:upper:]' '[:lower:]')"
        rest="${input:2}"
        rest="${rest//\\//}"
        printf '/mnt/%s%s\n' "$drive" "$rest"
        return
        ;;
    esac
  fi

  printf '%s\n' "$input"
}

if [ -z "$REQ_NAME" ]; then
  echo "Usage: ./delivery-workflow/scripts/init-workspace.sh <demand-name> <output-root>"
  echo "Example: ./delivery-workflow/scripts/init-workspace.sh reverse-clear-fee-import C:/code/ai-workspaces"
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKFLOW_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ROOT_DIR="$(cd "$WORKFLOW_DIR/.." && pwd)"

if [ -z "$OUTPUT_ROOT" ]; then
  OUTPUT_ROOT="$ROOT_DIR/../ai-workspaces"
fi

OUTPUT_ROOT="$(normalize_path "$OUTPUT_ROOT")"

exec node "$SCRIPT_DIR/init-workspace.js" "$REQ_NAME" "$OUTPUT_ROOT"
