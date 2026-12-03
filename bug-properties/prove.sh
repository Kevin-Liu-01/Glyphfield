#!/bin/bash
# Prove that a bug property catches its bug: it must fail where the bug exists
# and pass on main. Runs in a scratch worktree ("slot") so the working tree
# other people edit is never mutated.
#
#   prove.sh <slot> parent <fix-sha> <test-file> [<name-pattern>]
#       Check out <fix-sha>^ in the slot, copy the property test (plus
#       property.ts, arbitraries/ and $SUPPORT files) into it, and run it.
#   prove.sh <slot> sync
#       Make the slot's src/ match this worktree (committed and uncommitted)
#       and record that state, so a mutant can be written on top of it.
#   prove.sh <slot> run <test-file> [<name-pattern>]
#       Run a test in the slot as it is (after sync and a hand-made mutant).
#   prove.sh <slot> save-mutant <id>
#       Save the slot's edits since sync as bug-properties/mutants/<id>.patch.
#   prove.sh <slot> mutant <id> <test-file> [<name-pattern>]
#       Sync, apply bug-properties/mutants/<id>.patch, and run the test.
#
# Every run prints one line: RESULT <PASS|PROPERTY-FAIL|OTHER-FAIL> ...
# PROPERTY-FAIL means fast-check found a counterexample; OTHER-FAIL means the
# file did not load or a non-property assertion failed. The full log is in
# <slot>/.prove.log.
set -euo pipefail

WT="$(cd "$(dirname "$0")/.." && pwd)"
WORKTREES="$(cd "$WT/.." && pwd)"
SLOT_NAME="$1"; MODE="$2"; shift 2
SLOT="$WORKTREES/$SLOT_NAME"
[ -d "$SLOT/.git" ] || [ -f "$SLOT/.git" ] || { echo "no slot worktree at $SLOT (create it with: wt add $SLOT_NAME)" >&2; exit 2; }

git_slot() { git -C "$SLOT" -c user.name=lane-c-prover -c user.email=prover@localhost "$@"; }

prepare_slot() {
  [ -e "$SLOT/node_modules" ] || ln -s "$WT/node_modules" "$SLOT/node_modules"
  # The alias in vitest.config.ts resolves against the config's own directory,
  # so the slot must use a copy, never this worktree's file.
  cp "$WT/vitest.config.ts" "$SLOT/vitest.config.ts"
}

copy_test_support() {
  local test_file="$1"
  mkdir -p "$SLOT/src/lib/__tests__" "$SLOT/$(dirname "$test_file")"
  cp "$WT/src/lib/__tests__/property.ts" "$SLOT/src/lib/__tests__/property.ts"
  if [ -d "$WT/src/lib/__tests__/arbitraries" ]; then
    rm -rf "$SLOT/src/lib/__tests__/arbitraries"
    cp -R "$WT/src/lib/__tests__/arbitraries" "$SLOT/src/lib/__tests__/arbitraries"
  fi
  cp "$WT/$test_file" "$SLOT/$test_file"
  local extra
  for extra in ${SUPPORT:-}; do
    mkdir -p "$SLOT/$(dirname "$extra")"
    cp "$WT/$extra" "$SLOT/$extra"
  done
}

run_test() {
  local test_file="$1" pattern="${2:-}" node_major status=0
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  local node_options="${NODE_OPTIONS:-}"
  if [ "$node_major" -ge 25 ]; then node_options="$node_options --no-experimental-webstorage"; fi
  local args=(run "$test_file" --reporter=default)
  [ -n "$pattern" ] && args+=(-t "$pattern")
  (cd "$SLOT" && NODE_OPTIONS="$node_options" ./node_modules/.bin/vitest "${args[@]}") > "$SLOT/.prove.log" 2>&1 || status=$?
  local summary
  summary="$(/usr/bin/grep -E 'Tests +[0-9]' "$SLOT/.prove.log" | tail -1 | sed 's/\x1b\[[0-9;]*m//g' | tr -s ' ' || true)"
  if [ "$status" -eq 0 ]; then
    echo "RESULT PASS $MODE $test_file :: $summary"
  elif /usr/bin/grep -q 'Property failed after' "$SLOT/.prove.log"; then
    local example
    example="$(/usr/bin/grep -m1 'Counterexample:' "$SLOT/.prove.log" | sed 's/^Counterexample: //' | cut -c1-400 || true)"
    echo "RESULT PROPERTY-FAIL $MODE $test_file :: $summary :: counterexample $example"
  else
    local why
    why="$(/usr/bin/grep -m1 -E 'Error|AssertionError|Cannot|is not' "$SLOT/.prove.log" | sed 's/\x1b\[[0-9;]*m//g' | cut -c1-300 || true)"
    echo "RESULT OTHER-FAIL $MODE $test_file :: $summary :: $why"
  fi
}

sync_slot() {
  local head
  head="$(git -C "$WT" rev-parse HEAD)"
  git_slot checkout -q --detach -f "$head"
  git_slot clean -fdq -e node_modules
  prepare_slot
  rsync -a --delete "$WT/src/" "$SLOT/src/"
  git_slot add -A src vitest.config.ts
  git_slot commit -q --allow-empty --no-verify -m "prove: sync from $head plus uncommitted work"
}

case "$MODE" in
  parent)
    FIX="$1"; TEST="$2"; PATTERN="${3:-}"
    git_slot checkout -q --detach -f "$FIX^"
    git_slot clean -fdq -e node_modules
    prepare_slot
    copy_test_support "$TEST"
    run_test "$TEST" "$PATTERN"
    ;;
  sync)
    sync_slot
    echo "synced $SLOT to $(git -C "$WT" rev-parse --short HEAD) plus uncommitted src/"
    ;;
  run)
    TEST="$1"; PATTERN="${2:-}"
    prepare_slot
    run_test "$TEST" "$PATTERN"
    ;;
  save-mutant)
    ID="$1"
    mkdir -p "$WT/bug-properties/mutants"
    git_slot diff -- src > "$WT/bug-properties/mutants/$ID.patch"
    [ -s "$WT/bug-properties/mutants/$ID.patch" ] || { echo "no edits in $SLOT since sync" >&2; rm -f "$WT/bug-properties/mutants/$ID.patch"; exit 2; }
    echo "saved bug-properties/mutants/$ID.patch ($(/usr/bin/grep -c '^[-+][^-+]' "$WT/bug-properties/mutants/$ID.patch") changed lines)"
    ;;
  mutant)
    ID="$1"; TEST="$2"; PATTERN="${3:-}"
    sync_slot
    git_slot apply "$WT/bug-properties/mutants/$ID.patch"
    run_test "$TEST" "$PATTERN"
    ;;
  *)
    echo "unknown mode $MODE" >&2; exit 2 ;;
esac
