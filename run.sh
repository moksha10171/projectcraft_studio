#!/bin/sh
# Sets up and starts ProjectCraft on Linux or macOS: ./run.sh  (options: ./run.sh --help)
# Needs Node.js 22 or newer and Python 3.12 to 3.14; it tells you how to install either if it is missing.
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)' 2>/dev/null; then
  echo "ProjectCraft needs Node.js 22 or newer." >&2
  if command -v node >/dev/null 2>&1; then echo "This computer has Node.js $(node --version)." >&2; fi
  case "$(uname -s)" in
    Darwin) echo "Install it with Homebrew (brew install node@22) or from https://nodejs.org/, then run ./run.sh again." >&2 ;;
    *) echo "Install it from https://nodejs.org/ or with nvm (https://github.com/nvm-sh/nvm), then run ./run.sh again." >&2 ;;
  esac
  exit 1
fi
exec node scripts/run-local.mjs "$@"
