#!/bin/sh
# Checks the title of a commit and that it credits only people. See docs/engineering/git-workflow.md.
#   check-commit-message.sh <file>            a message that is about to be used
#   check-commit-message.sh --range <range>   every commit in a range, such as origin/main..HEAD
set -u

types='feat|fix|refactor|perf|docs|test|build|ci|chore|revert'
tools='claude|anthropic|codex|openai|chatgpt|gpt-?[0-9]|copilot|cursor|gemini|\[bot\]'

refuse() {
  printf '%s\n  in: %s\n' "$1" "${title:-an empty message}" >&2
  exit 1
}

# Reads the message from standard input.
check() {
  message=$(cat)
  title=$(printf '%s\n' "$message" | sed -n 1p)
  second=$(printf '%s\n' "$message" | sed -n 2p)
  length=$(printf '%s' "$title" | LC_ALL=C.UTF-8 wc -m | tr -d ' ')

  [ -n "$title" ] || refuse "The first line is the title, and it is missing."
  printf '%s\n' "$title" | grep -Eq "^($types)(\([a-z0-9-]+\))?!?: [^A-Z ]" ||
    refuse "The title has the form type(scope): what now happens, in small letters."
  [ "$length" -le 72 ] || refuse "The title has $length characters. 72 are allowed."
  case $title in *.) refuse "The title ends without a full stop." ;; esac
  [ -z "$second" ] || refuse "The line after the title stays empty."

  if printf '%s\n' "$message" | grep -Eiq \
    -e "^[a-z-]+-by:.*($tools)" \
    -e "^($tools)-[a-z-]+:" \
    -e "(generated|written|made|built|created|reviewed|authored|assisted) (with|by|using) .{0,20}($tools)" ||
    printf '%s\n' "$message" | grep -Eq -e '^[^A-Za-z]*Generated (with|by) ' -e '🤖'; then
    refuse "Credit people only, no tools and no generated footers."
  fi
}

if [ "${1:-}" = --range ]; then
  commits=$(git rev-list "$2") || exit 1
  for commit in $commits; do
    git log -1 --format=%B "$commit" | check || exit 1
  done
else
  # Git leaves out the lines with a # when it opens an editor.
  grep -v '^#' "$1" | check
fi
