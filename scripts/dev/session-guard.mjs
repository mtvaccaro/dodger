#!/usr/bin/env node
// Claude Code hooks that keep sessions out of each other's way (see CLAUDE.md,
// "Working alongside other sessions"). Wired up in .claude/settings.json.
//
//   session-guard.mjs start   SessionStart: tells the session where it is and what's in flight
//   session-guard.mjs pre     PreToolUse: blocks edits and git writes in the main checkout
//                             for every session but the coordinator, and risky git for everyone
//
// The coordinator is whichever session id is in <git common dir>/claude-coordinator
// (inside .git, so it's never committed and every worktree sees the same file).
// Claim it with: scripts/dev/session-guard.mjs claim <session id>
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const mode = process.argv[2]
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const real = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return path.resolve(p)
  }
}
const inside = (p, dir) => p === dir || p.startsWith(dir + path.sep)

function repo(cwd) {
  try {
    const common = real(path.resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir')))
    const main = path.dirname(common)
    return { common, main, worktrees: path.join(main, '.claude', 'worktrees') }
  } catch {
    return null
  }
}

const coordinatorFile = (r) => path.join(r.common, 'claude-coordinator')
const coordinator = (r) => (existsSync(coordinatorFile(r)) ? readFileSync(coordinatorFile(r), 'utf8').trim() : '')
const inMain = (r, p) => inside(real(p), r.main) && !inside(real(p), r.worktrees)

const out = (o) => process.stdout.write(JSON.stringify(o))
const deny = (reason) =>
  out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } })

const MOVE = (r) =>
  `This folder (${r.main}) belongs to the coordinator session. Work in your own worktree instead:\n` +
  `1. Pick your Notion task (Dodger → Backlog) and check In progress tasks for overlapping files.\n` +
  `2. Run: git -C ${r.main} worktree add .claude/worktrees/dodger-<n>-<slug> -b claude/dodger-<n>-<slug> beta-reminders\n` +
  `   (use main instead of beta-reminders once PR #1 has merged)\n` +
  `3. Do all edits, commits and test runs inside that folder (absolute paths, or EnterWorktree if you have it).\n` +
  `4. When done: rebase onto the integration branch, pass npm test, lint, build and e2e, push, open a PR, and hand it back to the coordinator to merge.`

if (mode === 'claim') {
  const r = repo(process.cwd())
  if (!r || !process.argv[3]) {
    console.error('usage: session-guard.mjs claim <session id>')
    process.exit(1)
  }
  writeFileSync(coordinatorFile(r), process.argv[3] + '\n')
  console.log(`coordinator is now ${process.argv[3]}`)
  process.exit(0)
}

let input = {}
try {
  input = JSON.parse(readFileSync(0, 'utf8') || '{}')
} catch {}
const cwd = input.cwd || process.cwd()
const r = repo(cwd)
if (!r) process.exit(0)
const isCoordinator = !!input.session_id && input.session_id === coordinator(r)

if (mode === 'start') {
  let worktrees = ''
  try {
    worktrees = git(r.main, 'worktree', 'list')
  } catch {}
  const where = inMain(r, cwd)
    ? isCoordinator
      ? `You are the coordinator: the only session that edits ${r.main}. Merge other sessions' branches, remove their worktrees after merging, and stage files by name.`
      : `You started in the main checkout, which only the coordinator edits. Reading is fine; edits and git writes here are blocked.\n${MOVE(r)}`
    : `You are in your own worktree (${real(cwd)}). Stay in it, commit files by name, and hand your pushed branch to the coordinator to merge. Don't merge it yourself.`
  out({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: `Dodger has several Claude sessions working at once (rules: CLAUDE.md, "Working alongside other sessions").\n${where}\nWork in flight:\n${worktrees}`,
    },
  })
  process.exit(0)
}

if (mode === 'pre') {
  const tool = input.tool_name
  const ti = input.tool_input || {}
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit' || tool === 'MultiEdit') {
    const file = ti.file_path || ti.notebook_path
    if (file && !isCoordinator && inMain(r, path.resolve(cwd, file)))
      deny(`Blocked: ${file} is in the main checkout.\n${MOVE(r)}`)
    process.exit(0)
  }
  if (tool === 'Bash') {
    // Only git commands themselves count: drop heredoc bodies and quoted text (commit
    // messages, docs being written), then look at each command that starts with git.
    const cmd = String(ti.command || '')
      .replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?\n\1(?=\n|$)/g, '')
      .replace(/'[^'\n]*'|"[^"\n]*"/g, "''")
    const gitCmds = cmd
      .split(/&&|\|\||[;|\n]/)
      .map((c) => c.trim().replace(/^(?:\w+=\S*\s+)*/, ''))
      .filter((c) => /^git\b/.test(c))
      .join('\n')
    if (!gitCmds || !inMain(r, cwd)) process.exit(0)
    // Commands aimed at a worktree with -C, or that only manage worktrees, are fine.
    const targetsWorktree = /git\s+-C\s+\S*\.claude\/worktrees\//.test(gitCmds) || /\bcd\s+\S*\.claude\/worktrees\//.test(cmd)
    if (targetsWorktree) process.exit(0)
    const risky = /^git\s+(add\s+(-A|--all|\.(\s|$))|commit\s+(\S+\s+)*-[a-zA-Z]*a[a-zA-Z]*\b|commit\s+(\S+\s+)*--all\b|reset\s+(\S+\s+)*--hard|stash(\s*$|\s*[;&|]|\s+(push|save|-))|checkout\s+(\S+\s+)*--\s|clean\s+-\w*f)/m
    if (risky.test(gitCmds)) {
      deny(
        "Blocked: this git command can sweep up or throw away other sessions' work in the shared checkout. Stage and commit files by name instead (git add path/to/file; git commit -m ...).",
      )
      process.exit(0)
    }
    const writes = /^git\s+(?:-c\s+\S+\s+)*(add|commit|stash|reset|checkout|switch|merge|rebase|cherry-pick|revert|restore|pull|push|am|apply|clean|rm|mv|tag|branch\s+-[dDmM])\b/m
    if (!isCoordinator && writes.test(gitCmds)) deny(`Blocked: git writes in the main checkout are for the coordinator only.\n${MOVE(r)}`)
  }
}
