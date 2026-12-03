#!/usr/bin/env bash
# PreToolUse - blocks AGENT git operation outside the container that may SIGN or open SSH: on
# the host it would use the owner's signature and SSH (`~/.gitconfig`, op-ssh-sign) and the
# 1Password prompt would appear with no origin (Endurance, 01/11). Before only `commit` was blocked, and tag,
# merge, rebase, pull and push passed. Reading and local operation that does not sign stay free.
# A human does not go through here: the guard only exists in the agent's harness.
# Bypass: only with the owner's explicit approval, in a specific question and alone, per command.
# Outside that the agent STOPS and asks. A guard does not prove the approval: it is a conduct rule.
set -uo pipefail
source "$(dirname "$0")/lib-json.sh" || { echo "guard: lib-json.sh ausente - bloqueado ate o tars sync repor" >&2; exit 2; }
HOOK_INPUT="$(cat 2>/dev/null || true)"
CMD="$(jget tool_input.command)"; TOOL="$(jget tool_name)"
[ "$TOOL" = "Bash" ] || exit 0
LC="$(so_comando "$CMD" | tr '"\047' '  ')"
# They sign (commit.gpgsign/tag.gpgsign) or talk to the remote over SSH (insteadOf).
SUBS='commit|tag|merge|rebase|cherry-pick|revert|am|commit-tree|stash|pull|push|fetch|clone|ls-remote|submodule|remote[[:space:]]+update'
printf '%s' "$LC" | grep -Eq "(^|[;&|[:space:]])git([[:space:]]+-[^[:space:]]+([[:space:]]+[^[:space:]-][^[:space:]]*)?)*[[:space:]]+($SUBS)([[:space:]]|\$)" || exit 0
# TARS_GUARD_FORCE_HOST: only the test turns it on, to prove the block inside the container. It only
# hardens the guard; it never releases anything.
if [ -z "${TARS_GUARD_FORCE_HOST:-}" ]; then
  [ -f /.dockerenv ] || [ -f /run/.containerenv ] || [ -n "${REMOTE_CONTAINERS:-}" ] && exit 0
fi
printf '%s' "$LC" | grep -Eq '(^|[[:space:]])docker[[:space:]]+exec' && exit 0
case "$CMD" in TARS_HOST_COMMIT_OK=*) exit 0 ;; esac
{
  echo "BLOCKED by block-host-commit: git de agente fora do container que pode assinar ou usar o"
  echo "SSH do dono (commit, tag, merge, rebase, pull, push, fetch...)."
  echo "Rode dentro do container. Bypass so' com aprovacao do dono numa pergunta especifica e"
  echo "sozinha, para este comando (TARS_HOST_COMMIT_OK=<data/motivo> git ...)."
} >&2
exit 2
