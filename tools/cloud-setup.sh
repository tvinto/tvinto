#!/usr/bin/env bash
# Sets up a fresh Linux machine (a cloud session, a container) to test and
# build Tvinto, in one command:
#
#   bash tools/cloud-setup.sh                # everything
#   bash tools/cloud-setup.sh --no-android   # without the Android SDK
#
# Safe to run again: what is already there is kept. Needs Node.js 24, npm,
# curl, unzip, and JDK 21 for Android.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="${ANDROID_HOME:-$HOME/android-sdk}"

# CI's Node.js version. Cloud images may keep it beside an older default.
[ -x /opt/node24/bin/node ] && export PATH="/opt/node24/bin:$PATH"
case "$(node -v)" in
  v24.*) ;;
  *) echo "Node.js 24 is needed (found $(node -v))." >&2; exit 1 ;;
esac

# The same installs as .github/workflows/ci.yml. A folder whose lockfile has
# not changed since its last install is skipped.
install() {
  local dir="$ROOT/$1" stamp="$ROOT/$1/node_modules/.cloud-setup"
  shift
  if [ -f "$stamp" ] && cmp -s "$dir/package-lock.json" "$stamp"; then
    echo "$dir: up to date"
    return
  fi
  (cd "$dir" && npm ci --no-audit --no-fund "$@")
  cp "$dir/package-lock.json" "$stamp"
}
export ELECTRON_SKIP_BINARY_DOWNLOAD=1 PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
install . --ignore-scripts
install backend --ignore-scripts
install worker --ignore-scripts
install cli --ignore-scripts
install frontend
install frontend/electron --ignore-scripts
# Electron's own binary, for running the desktop app under Xvfb.
[ -d "$ROOT/frontend/electron/node_modules/electron/dist" ] || (cd "$ROOT/frontend/electron" && env -u ELECTRON_SKIP_BINARY_DOWNLOAD node node_modules/electron/install.js)

if [ "${1:-}" != "--no-android" ]; then
  # Google's command-line tools, at a fixed version and checked.
  TOOLS_ZIP=commandlinetools-linux-17093898_latest.zip
  TOOLS_SHA1=004febf4fc1c08a429c3a8bb9811ce5b48c69652
  if [ ! -x "$SDK/cmdline-tools/latest/bin/sdkmanager" ]; then
    TMP="$(mktemp -d)"
    curl -fsSL -o "$TMP/tools.zip" "https://dl.google.com/android/repository/$TOOLS_ZIP"
    echo "$TOOLS_SHA1  $TMP/tools.zip" | sha1sum -c -
    unzip -q "$TMP/tools.zip" -d "$TMP"
    mkdir -p "$SDK/cmdline-tools"
    mv "$TMP/cmdline-tools" "$SDK/cmdline-tools/latest"
    rm -rf "$TMP"
  fi
  # `yes` is cut off when sdkmanager stops reading, which pipefail would report.
  (set +o pipefail; yes | "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" --licenses >/dev/null)
  "$SDK/cmdline-tools/latest/bin/sdkmanager" --sdk_root="$SDK" 'platforms;android-36' 'build-tools;36.0.0' 'platform-tools' >/dev/null
  # Where Gradle looks for the SDK. Git ignores this file.
  echo "sdk.dir=$SDK" > "$ROOT/frontend/android/local.properties"
fi

echo "Ready. Commands: CLAUDE.md. Test APK: cd frontend && npm run build && npx cap sync android && cd android && sh gradlew assembleDebug"
