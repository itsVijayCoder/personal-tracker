#!/bin/sh
# Checks one exact commit from a clean install, and leaves a receipt for it.
#   gate.sh                 checks the commit that is checked out
#   gate.sh --verify <sha>  says READY if that commit has passed and still contains origin/main
# GATE_SLOTS names a folder where heavy runs on one computer wait for each other. Two run at once.
set -u

refuse() {
  echo "Not ready: $1" >&2
  exit 1
}

cd "$(git rev-parse --show-toplevel)" || exit 1
# Every worktree writes to the main checkout, so a receipt outlives the worktree.
receipts=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.build/receipts

contains_main() {
  git fetch --quiet origin main:refs/remotes/origin/main || refuse "origin/main could not be read."
  git merge-base --is-ancestor origin/main "$1" ||
    refuse "$1 does not contain origin/main. Rebase on it first."
}

if [ "${1:-}" = --verify ]; then
  sha=$(git rev-parse --verify --quiet "${2:-}^{commit}") || refuse "'${2:-}' is not a commit."
  [ -f "$receipts/$sha" ] || refuse "there is no receipt for $sha."
  contains_main "$sha"
  echo "READY $sha"
  exit 0
fi

sha=$(git rev-parse HEAD)
[ -z "$(git status --porcelain)" ] || refuse "some files are not committed."
contains_main "$sha"
base=$(git rev-parse origin/main)
sh "$(dirname "$0")/check-commit-message.sh" --range origin/main..HEAD || exit 1
if git log --format='%ae%n%ce' origin/main..HEAD | grep -v '@users\.noreply\.github\.com$'; then
  refuse "a commit shows a private address. Use GitHub's no-reply address."
fi
wanted=$(cat .node-version)
case $(node --version) in v"$wanted".*) ;; *) refuse "Node $wanted is needed, as in .node-version." ;; esac

slot=
clone=
clearing=
clean_up() {
  [ -z "$clone" ] || rm -rf "$clone"
  [ -z "$clearing" ] || rmdir "$clearing"
  [ -z "$slot" ] || rm -rf "$slot"
}
trap clean_up EXIT
trap 'exit 1' HUP INT TERM

take() {
  mkdir "$1" 2>/dev/null || return 1
  slot=$1
  echo $$ >"$slot/pid"
}

is_dead() {
  owner=$(cat "$1/pid" 2>/dev/null)
  [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null
}

# Frees a slot whose process is gone. One gate at a time, and it looks again once it is alone:
# another gate may have freed and taken the slot since.
free_if_dead() {
  is_dead "$1" || return
  mkdir "$GATE_SLOTS/clearing" 2>/dev/null || return
  clearing=$GATE_SLOTS/clearing
  if is_dead "$1"; then rm -rf "$1"; fi
  rmdir "$clearing"
  clearing=
}

# A slot is a folder with the id of the process that holds it.
take_slot() {
  mkdir -p "$GATE_SLOTS"
  while :; do
    for place in "$GATE_SLOTS/1" "$GATE_SLOTS/2"; do
      free_if_dead "$place"
      take "$place" && return
    done
    [ -n "${said:-}" ] || echo "Waiting for another heavy run to end."
    said=yes
    # In the background, so that stopping the gate does not wait for it.
    sleep 10 >/dev/null 2>&1 &
    wait $!
  done
}

mkdir -p "$receipts"
rm -f "$receipts/$sha"
[ -z "${GATE_SLOTS:-}" ] || take_slot

# A clone holds what is committed and nothing else, as on a computer that has never seen this.
clone=$(mktemp -d)
git clone --quiet --no-checkout . "$clone"
cd "$clone" || exit 1
git checkout --quiet --detach "$sha"

run() {
  echo "== pnpm $*"
  pnpm "$@" || refuse "'pnpm $1' failed on $sha."
}
# A working run tries each rule about money with 2,000 cases.
export PROPERTY_CASES=60000
run install --frozen-lockfile
run check
run audit
run build
run test:e2e

{
  echo "commit: $sha"
  echo "contains: $base"
  echo "passed: install, check, audit, build, test:e2e"
  echo "at: $(date -u +%Y-%m-%dT%H:%M:%SZ), $(uname -sm), node $(node --version)"
} >"$receipts/$sha"
echo "READY $sha"
