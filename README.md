# diff-webui

A phone-first web UI to review the working diff of a git repository and its worktrees. Use it to read what your coding agent changed, mark files as viewed, leave line comments, and copy the review back to the agent as one message.

## Install

Each release has a standalone binary for Linux (x64, arm64) and macOS (arm64, x64). It needs only `git`:

```sh
gh release download --repo julianpoy/diff-webui --pattern 'diff-webui-linux-x64.tar.gz'
tar -xzf diff-webui-linux-x64.tar.gz
./diff-webui /path/to/your/repo --allow-staging
```

Use `linux-arm64`, `darwin-arm64` or `darwin-x64` for other machines. Check the download against `SHA256SUMS` in the same release. On macOS, a binary downloaded with a browser is quarantined. Clear that with `xattr -d com.apple.quarantine diff-webui`.

## Quick start

It needs Node 26 or newer (see `.nvmrc`, so `nvm use` picks it).

```sh
nvm use
pnpm install
pnpm build
pnpm start /path/to/your/repo
```

Then open `http://127.0.0.1:4141`. With Coder, open port 4141 from the workspace ports panel. Coder's auth then protects the UI.

To build and start in one step:

```sh
pnpm serve /path/to/your/repo --allow-staging
```

## Standalone binary

`pnpm build:sea` builds `dist/sea/diff-webui`, a single file that contains Node, the server and the built client. Copy it anywhere and run it. It needs only `git`:

```sh
./diff-webui /path/to/your/repo --allow-staging
```

It uses Node's [single executable applications](https://nodejs.org/api/single-executable-applications.html) support. The server is bundled into one ES module with rolldown, the client files are embedded as SEA assets, and `node --build-sea` writes them into a copy of the Node binary that runs the script. The binary is built for the platform it is built on, so build it on each target OS and CPU. On macOS the script signs the binary ad hoc with `codesign`.

`pnpm test:sea` copies the binary to an empty temp folder, runs it against a new repo and checks the page, the API and the highlighting. To run the end to end tests against a binary, set `DIFF_WEBUI_BIN=/path/to/diff-webui` before `pnpm test:e2e`.

### Releases

The `Release` workflow checks the code, builds and smoke tests the binary on each platform, and runs the end to end tests against the Linux x64 binary in Chromium and WebKit. Pushing a `v*` tag also creates a GitHub release with the binaries and `SHA256SUMS`. Run the workflow by hand from the Actions tab to build without releasing.

```sh
git tag v0.2.0
git push origin v0.2.0
```

## Options

| Flag                | Default     | Description                                                   |
| ------------------- | ----------- | ------------------------------------------------------------- |
| `[repo-path]`       | current dir | Any folder inside the git repo (or one of its worktrees).     |
| `-p, --port <port>` | `4141`      | Port to listen on.                                            |
| `-H, --host <host>` | `127.0.0.1` | Interface to bind. Use `0.0.0.0` to listen on all interfaces. |
| `--allow-staging`   | off         | Allow stage and unstage of files and hunks from the UI.       |
| `--no-persist`      | off         | Keep comments and viewed marks in each browser only.          |

The server has no auth of its own. Without `--allow-staging` it only runs read-only git commands. The only file it writes is its saved review state in `.git/diff-webui/state.json` (see below), and `--no-persist` turns that off too.

## Features

- GitHub style diff, one file after the other, with syntax highlighting (Shiki), word level change marks, diffstat blocks and light and dark themes.
- Unified view on phones. On wide screens you can switch to a split (side by side) view in Settings.
- Sticky file headers. The full path scrolls sideways and starts scrolled to the end, so the file name is always visible.
- A "Viewed" checkbox on each file. Checking it collapses the file. When the file changes again it opens with a "Changed since you marked it as viewed" note, and **Show only new changes** shows only what changed after you checked it. The content you viewed is kept as a git object, so this also works after a restart.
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
- Comment like on GitHub: click a line number to select it, Shift+click or drag to select a range, then click the blue **+** to write the comment. On desktop the **+** also shows on the line under the mouse. On phones, tap a line number to select it, tap another to extend the range, and tap the **+**. Escape clears the selection. **Suggest** in the comment box adds a `suggestion` block with the selected lines, like on GitHub. Edit the lines in it, and the comment shows the change as a small diff. In the copied review it becomes a replacement for those lines. The review sheet shows all comments and a summary field. **Copy review** (or Share) gives markdown with file paths, line numbers, the code and your notes. Turn on **Clear comments after copying** to start the next round with an empty review. The toast then offers Undo. Review instructions for the agent go at the top. The default asks it to fix clear-cut comments right away and to group its reply into fixes, open points and answers. You can edit them or clear them in Settings, and they are saved with the review, so every device uses the same ones.
- Comments stay with their code. When the commented lines move, the comment moves with them. When the lines themselves change, the comment shows at the top of the file as outdated, with the code as it was, and the copied review says so.
- Expand hidden context above, below and between hunks.
- Large and generated files (lock files, minified files, `linguist-generated`) are collapsed until you tap **Load diff**.
- Before and after previews for changed images.
- Detects new changes on disk every few seconds and offers a refresh, or refreshes automatically if you turn that on.
- With `--allow-staging`: stage or unstage a file from its menu, all shown files from the top menu, or a single hunk when the view shows only unstaged or only staged changes.
- Find in the diff: the search button, `Ctrl+F` or `/` opens a find bar under the top bar. Matches are marked in the code, with a count and up and down buttons. On phones the floating up and down buttons step through the matches while the find bar is open. On desktop use `Enter` and `Shift+Enter` in the field, or `n` and `N` outside it. Every file is searched, also large and generated files that are not loaded yet. A collapsed or viewed file opens for a match and collapses again when you move to a match in another file or scroll away from it. A toggle limits matches to changed lines.
- All searches match the exact text you type, with smart case: lowercase text ignores case, and text with a capital letter matches case exactly.
- The file filter in the drawer also lists matching files that are not in the diff, under a "Files not in this diff" divider. Tap one to open it in the file viewer.
- Search the repo (the search button next to find on wide screens, **Search repo** in the top menu, or `Space s g`): an overlay that runs `git grep` as you type, with the results grouped by file. Each file header shows the same status, diff counts, comment count and viewed mark as the file list. On wide screens the selected result shows in a preview pane. Use the arrow keys or `Ctrl+N` and `Ctrl+P` to move and `Enter` to open. Untracked files are searched and ignored files are skipped. When older commits are selected it searches the files as they were at the last selected commit.
- File viewer: opens any file of the repo with highlighting and line numbers, at the line of a search result. It has its own find, a **Show changes** button for files in the diff, and line comments that go into the review like any other comment. The back button or a back swipe closes it, and the URL links straight to the file and line. The history button lists the commits that changed the file, also across renames. Pick one to read the file as it was then, and comment on it. Those comments show only on that version, and the copied review names the commit.
- Select text in the diff or the file viewer to get a bar with **Find in diff** and **Search repo** for that text. Opening find or repo search also starts with the selected text.
- Keyboard shortcuts on desktop. Every vim style key also has a regular one, and Cmd works in place of Ctrl on a Mac: `j` and `k` or `Alt+↓` and `Alt+↑` move between files, `v` toggles viewed, `n` jumps to the next unviewed file, `r` refreshes, `f` opens the file list, `Ctrl+F` or `/` finds, `n`/`N`, `F3` or `Ctrl+G` (with Shift for the previous one) step through matches, `Space s g` or `Ctrl+Shift+F` searches the repo, `Space s f` or `Ctrl+P` jumps to the file filter, and `Space t` or `Ctrl+Shift+E` opens the file tree. Space on its own still scrolls the page, after a short wait for the rest of the sequence.
- File tree (`Space t`, `Ctrl+Shift+E` or the tree button in the top bar): every file in the repo, opened at the file you are reading. Changed files show their status, diff counts, comment count and viewed mark, and folders show how many changed files they hold. Move with `j`/`k` or the arrow keys, open with `l`, `→` or Enter, and go up with `h` or `←`. A changed file opens its diff, any other file opens in the file viewer.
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
| `pnpm build:sea` | Build the standalone binary in `dist/sea`.                                                          |
| `pnpm test:sea`  | Smoke test the standalone binary.                                                                   |

The end to end tests need a Playwright browser: `pnpm exec playwright install chromium`. They run in Chromium by default. Set `E2E_BROWSERS=chromium,webkit` to also run them in WebKit (Safari), as the release workflow does. The fixture repos are created in `.tmp/`.

## How it works

- `src/server` is a small Hono server that runs on Node's built-in TypeScript support. It runs `git` with `GIT_OPTIONAL_LOCKS=0`, so reads never fight with git commands that your agent runs at the same time.
- `src/server/parse.ts` parses unified diffs. Untracked files are read from disk and turned into new file diffs.
- `src/client` is a React app built with Vite. Settings and unsent comment drafts stay in the browser's `localStorage`.
- Comments, the review summary and viewed marks are saved by the server in `.git/diff-webui/state.json`. The file is in the repo's shared git folder, so all worktrees use the same file, git never tracks it, and every device that opens the server sees the same review. Changes show on other devices within a few seconds. Comments saved in a browser by an older version move to the server the first time the page loads. With `--no-persist` they stay in each browser as before.
- `src/shared` holds the zod schemas that both sides use to check the API data.
