#!/bin/sh
# Simulates an agent CLI for AgentMob's tests — never launch real Claude Code /
# Copilot / Codex from tests (CLAUDE.md). Modes:
#
#   fake-agent.sh hook <Event> <settings.json>
#       Acts like Claude Code firing a hook event: runs every AgentMob command the
#       settings file registers for <Event> (UserPromptSubmit, PreToolUse,
#       Notification, Stop), with a JSON payload on stdin like Claude does.
#   fake-agent.sh stream [seconds]   prints output continuously (looks busy)
#   fake-agent.sh ask                asks "(y/n)" and waits (looks waiting); on an
#                                    answer prints "Applied." and stays quiet (idle)
#   fake-agent.sh cycle [seconds]    stream, then ask
set -u
mode="${1:-}"

stream() {
  secs="${1:-2}"
  end=$(( $(date +%s) + secs ))
  i=0
  while [ "$(date +%s)" -lt "$end" ]; do
    i=$((i + 1))
    echo "fake-agent: working… step $i"
    sleep 0.1
  done
}

ask() {
  printf 'fake-agent: Apply this change? (y/n) '
  read -r answer
  echo "fake-agent: you said ${answer:-nothing}. Applied."
  # Stay in the foreground without printing, like an agent idling after a task.
  sleep 600
}

case "$mode" in
  hook)
    event="${2:?event}"
    settings="${3:?settings.json}"
    node -e '
      const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      for (const g of (s.hooks && s.hooks[process.argv[2]]) || [])
        for (const h of g.hooks || [])
          if (h.type === "command" && h.command.includes("agentmob-status-hook.sh")) console.log(h.command);
    ' "$settings" "$event" | while IFS= read -r cmd; do
      echo "{\"hook_event_name\":\"$event\"}" | sh -c "$cmd"
    done
    echo "fake-agent: fired $event"
    ;;
  stream) stream "${2:-2}" ;;
  ask) ask ;;
  cycle) stream "${2:-2}"; ask ;;
  *)
    echo "usage: fake-agent.sh hook <Event> <settings.json> | stream [s] | ask | cycle [s]" >&2
    exit 2
    ;;
esac
