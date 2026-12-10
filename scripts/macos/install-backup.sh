#!/usr/bin/env bash
# backup-job.sh를 매일 03:45에 도는 launchd 사용자 에이전트로 등록한다. 다시 실행하면 갱신한다.
# 잠자기 중에 지나간 실행은 깨어날 때 한 번 돈다(StartCalendarInterval의 동작).
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
LABEL="com.geniuskey.glossary.backup"
PLIST="$HOME/Library/LaunchAgents/${LABEL}.plist"
LOG_DIR="$HOME/Library/Logs/glossary"

mkdir -p "$LOG_DIR" "$(dirname "$PLIST")"
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>${REPO}/scripts/macos/backup-job.sh</string></array>
  <key>WorkingDirectory</key><string>${REPO}</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>3</integer><key>Minute</key><integer>45</integer></dict>
  <key>StandardOutPath</key><string>${LOG_DIR}/backup.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/backup.error.log</string>
</dict></plist>
EOF

launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "등록: ${PLIST}"
echo "지금 한 번 실행: launchctl kickstart gui/$(id -u)/${LABEL}"
echo "로그: ${LOG_DIR}/backup.log"
