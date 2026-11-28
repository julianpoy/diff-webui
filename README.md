# diff-webui

A phone-first web UI to review the working diff of a git repository and its worktrees. Use it to read what Claude changed, mark files as viewed, leave line comments, and copy the review back into Claude as one message.

## Quick start

```sh
pnpm install
pnpm build
pnpm start /path/to/your/repo
```

Then open `http://127.0.0.1:4141`. With Coder, open port 4141 from the workspace ports panel. Coder's auth then protects the UI.

To build and start in one step:

```sh
pnpm serve /path/to/your/repo --allow-staging
```

## Options

| Flag                | Default     | Description                                                   |
| ------------------- | ----------- | ------------------------------------------------------------- |
| `[repo-path]`       | current dir | Any folder inside the git repo (or one of its worktrees).     |
| `-p, --port <port>` | `4141`      | Port to listen on.                                            |
| `-H, --host <host>` | `127.0.0.1` | Interface to bind. Use `0.0.0.0` to listen on all interfaces. |
| `--allow-staging`   | off         | Allow stage and unstage of files and hunks from the UI.       |

The server has no auth of its own. Without `--allow-staging` it only runs read-only git commands.

## Features

- GitHub style diff, one file after the other, with syntax highlighting (Shiki), word level change marks, diffstat blocks and light and dark themes.
- Unified view on phones. On wide screens you can switch to a split (side by side) view in Settings.
- Sticky file headers. The full path scrolls sideways and starts scrolled to the end, so the file name is always visible.
- A "Viewed" checkbox on each file. Checking it collapses the file. The state is saved in the browser, and it resets when the file changes again.
- A left drawer with:
  - a worktree dropdown, with the number of changed files in each worktree,
  - the comparison picker,
  - the changed files as a tree or a flat list, with colored status icons, a filter, and viewed marks.
- Comparison picker. Turn on any of **Commits**, **Staged**, **Unstaged** and **Untracked**:
  - Commits compares against the merge base with a base branch that you can choose (default `origin/HEAD`).
  - The tracked layers must touch each other, so Commits and Unstaged together also include Staged.
  - With Commits on, the drawer lists the branch commits with their titles. Tap one commit to show only that commit, or tap a second one to show the range between them. Uncommitted changes can only be added when the range ends at the latest commit.
  - Untracked files can be added to any selection.
  - Hide whitespace changes is a toggle.
- Tap a line number to comment. Tap a second line number to comment on a range. The review sheet shows all comments and a summary field. **Copy for Claude** (or Share) gives markdown with file paths, line numbers, the code and your notes.
- Expand hidden context above, below and between hunks.
- Large and generated files (lock files, minified files, `linguist-generated`) are collapsed until you tap **Load diff**.
- Before and after previews for changed images.
- Detects new changes on disk every few seconds and offers a refresh, or refreshes automatically if you turn that on.
- With `--allow-staging`: stage or unstage a file from its menu, all shown files from the top menu, or a single hunk when the view shows only unstaged or only staged changes.
- Keyboard shortcuts on desktop: `j` and `k` move between files, `v` toggles viewed, `n` jumps to the next unviewed file, `r` refreshes, `f` opens the file list.
- Add to Home Screen support (web app manifest and icons). The manifest request sends cookies, so it also loads behind Coder auth.

## Development

```sh
pnpm dev ../some-repo
```

This starts the API server with file watching and Vite with hot reload on port 4141.

| Command          | Description                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm typecheck` | Type check the client, server and tests.                                                            |
| `pnpm test`      | Unit tests (Vitest) for the parser, layers, diff and staging.                                       |
| `pnpm test:e2e`  | Builds the client and runs Playwright on phone and desktop viewports against a generated demo repo. |
| `pnpm format`    | Format with Prettier.                                                                               |

The end to end tests need a Playwright browser: `pnpm exec playwright install chromium`. The fixture repos are created in `.tmp/`.

## How it works

- `src/server` is a small Hono server that runs on Node's built-in TypeScript support. It runs `git` with `GIT_OPTIONAL_LOCKS=0`, so reads never fight with git commands that Claude runs at the same time.
- `src/server/parse.ts` parses unified diffs. Untracked files are read from disk and turned into new file diffs.
- `src/client` is a React app built with Vite. Viewed state, comments and settings are saved in `localStorage`.
- `src/shared` holds the zod schemas that both sides use to check the API data.
