#!/bin/bash
# enforce-worktree.sh — PreToolUse hook for Bash
# Keeps feature work out of a repository's primary checkout.
#
# Creating or switching to a feature branch in the primary checkout leaves that
# directory sitting on someone else's branch, which is a surprise to come back
# to. A worktree is the isolated place for that work, and EnterWorktree also
# triggers worktree-install.sh, so dependencies arrive without being asked for.
#
# Only actual commands are checked. A file written through a heredoc may mention
# "git checkout -b" in its own documentation without that being a command to run.

INPUT=$(cat)
COMMAND=$(echo "$INPUT" | jq -r '.tool_input.command // empty')
CWD=$(echo "$INPUT" | jq -r '.cwd // empty')

[ -z "$COMMAND" ] && exit 0
[ -z "$CWD" ] && exit 0
[ -d "$CWD" ] || exit 0

HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
HEREDOC="$HOOK_DIR/heredoc.pl"

if [ ! -f "$HEREDOC" ]; then
    echo "enforce-worktree.sh: missing $HEREDOC — passing command through unchanged" >&2
    exit 0
fi

CMD_ONLY=$(printf '%s\n' "$COMMAND" | perl "$HEREDOC" strip)

# Deliberate, auditable opt-out: the command has to say so out loud.
case "$CMD_ONLY" in
    *CLAUDE_ALLOW_PRIMARY_BRANCH=1*) exit 0 ;;
esac

# Is DIR the primary checkout of a repository, rather than a linked worktree?
# A linked worktree's git dir is <common>/worktrees/<name>; the primary
# checkout's git dir is the common dir itself.
is_primary_checkout() {
    local dir="$1" gitdir commondir
    [ -d "$dir" ] || return 1
    git -C "$dir" rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 1
    gitdir=$(git -C "$dir" rev-parse --absolute-git-dir 2>/dev/null) || return 1
    commondir=$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null) || return 1
    case "$commondir" in
        /*) ;;
        *) commondir=$(cd "$dir" && cd "$commondir" 2>/dev/null && pwd) ;;
    esac
    [ -n "$commondir" ] || return 1
    [ "$gitdir" = "$commondir" ]
}

# main, master, or whatever origin actually points HEAD at.
default_branch() {
    local dir="$1" ref b
    ref=$(git -C "$dir" symbolic-ref --quiet refs/remotes/origin/HEAD 2>/dev/null)
    if [ -n "$ref" ]; then
        printf '%s\n' "${ref#refs/remotes/origin/}"
        return
    fi
    for b in main master; do
        if git -C "$dir" show-ref --verify --quiet "refs/heads/$b"; then
            printf '%s\n' "$b"
            return
        fi
    done
    printf 'main\n'
}

refuse() {
    local dir="$1" target="$2" toplevel
    toplevel=$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null || printf '%s' "$dir")
    cat >&2 <<MSG
BLOCKED: '$target' would be checked out in the primary checkout of $toplevel.

Feature work belongs in a worktree. Leaving the primary checkout on a feature
branch is what this hook exists to prevent.

Make a worktree for it, then work there by path or in a subshell, (cd <dir> && ...):
    git worktree add .claude/worktrees/<name> -b $target
The main session may use the EnterWorktree tool instead, which also installs
dependencies. A subagent never does: EnterWorktree moves the parent session too.

If this genuinely has to happen in the primary checkout, tell the user why and
re-run the command prefixed with:
    CLAUDE_ALLOW_PRIMARY_BRANCH=1
MSG
    exit 2
}

check_segment() {
    # Word splitting is what's wanted here: a shell command's arguments.
    # shellcheck disable=SC2086
    set -- $1

    # Leading environment assignments and command wrappers.
    while [ $# -gt 0 ]; do
        case "$1" in
            *=*) shift ;;
            command|sudo|time|nice|exec) shift ;;
            *) break ;;
        esac
    done

    # A cd from the primary checkout into a worktree inside it (.claude/worktrees)
    # moves the whole session there. Claude Code sends the shell back after a cd
    # that ends outside the project, so a sibling worktree passes. So does a
    # subshell, `(cd <dir> && ...)`.
    if [ "${1:-}" = "cd" ] && [ -n "${2:-}" ] && is_primary_checkout "$CWD"; then
        local to="$2" top wt
        to="${to%\"}"; to="${to#\"}"; to="${to%\'}"; to="${to#\'}"
        case "$to" in /*) ;; *) to="$CWD/$to" ;; esac
        top=$(git -C "$CWD" rev-parse --show-toplevel 2>/dev/null)
        wt=$( [ -d "$to" ] && git -C "$to" rev-parse --show-toplevel 2>/dev/null )
        if [ -n "$wt" ] && [ -n "$top" ] && ! is_primary_checkout "$wt" \
            && case "$wt/" in "$top"/*) true ;; *) false ;; esac; then
            cat >&2 <<MSG
BLOCKED: 'cd $2' would move this session into a worktree.

Stay in $CWD and reach the worktree by path: git -C <dir>, npm --prefix <dir>,
absolute file paths, or a subshell, (cd <dir> && ...).
MSG
            exit 2
        fi
        return 0
    fi

    [ "${1:-}" = "git" ] || return 0
    shift

    # git's own options, before the subcommand. -C picks a different directory,
    # which matters: `git -C some-worktree checkout -b x` is perfectly fine.
    local dir="$CWD"
    while [ $# -gt 0 ]; do
        case "$1" in
            -C) dir="$2"; shift 2 ;;
            -c) shift 2 ;;
            --git-dir=*|--work-tree=*|--namespace=*) shift ;;
            -*) shift ;;
            *) break ;;
        esac
    done

    case "${1:-}" in
        checkout|switch) ;;
        *) return 0 ;;
    esac
    shift

    case "$dir" in
        /*) ;;
        *) dir="$CWD/$dir" ;;
    esac
    is_primary_checkout "$dir" || return 0

    local creates=0 target=""
    while [ $# -gt 0 ]; do
        case "$1" in
            --) return 0 ;;                      # paths follow, not a branch
            -b|-B|-c|-C|--orphan) creates=1; target="$2"; shift 2 ;;
            --create=*|--force-create=*) creates=1; target="${1#*=}"; shift ;;
            -d|--detach) return 0 ;;             # detached HEAD names no branch
            -*) shift ;;
            *) [ -z "$target" ] && target="$1"; shift ;;
        esac
    done

    [ -z "$target" ] && return 0
    [ "$target" = "-" ] && return 0
    [ "$target" = "$(default_branch "$dir")" ] && return 0

    if [ "$creates" = "1" ]; then
        refuse "$dir" "$target"
    elif git -C "$dir" show-ref --verify --quiet "refs/heads/$target"; then
        # Not a stray filename or a commit-ish: a real local feature branch.
        refuse "$dir" "$target"
    fi
    return 0
}

while IFS= read -r SEGMENT; do
    [ -z "${SEGMENT// /}" ] && continue
    check_segment "$SEGMENT"
done <<EOF
$(printf '%s\n' "$CMD_ONLY" | sed -E 's/(\&\&|\|\||;|\|)/\n/g')
EOF

exit 0
