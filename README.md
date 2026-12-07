# diff-webui

A phone-first web UI to review the working diff of a git repository and its worktrees. Use it to read what your coding agent changed, mark files as viewed, leave line comments, and copy the review back to the agent as one message.

This project was created using AI.

<p>
  <img src="docs/screenshots/phone-diff.png" alt="A diff on a phone" width="260">
  <img src="docs/screenshots/phone-comment.png" alt="A comment with a suggested change, in the dark theme" width="260">
  <img src="docs/screenshots/phone-files.png" alt="The drawer with the comparison picker and the branch commits" width="260">
</p>

![The split view on a wide screen](docs/screenshots/desktop-split.png)

## Install

Each release has a standalone binary for Linux (x64, arm64) and macOS (arm64, x64). It needs only `git`:

```sh
gh release download --repo julianpoy/diff-webui --pattern 'diff-webui-linux-x64.tar.gz'
tar -xzf diff-webui-linux-x64.tar.gz
./diff-webui /path/to/your/repo --allow-staging
```

Use `linux-arm64`, `darwin-arm64` or `darwin-x64` for other machines. Check the download against `SHA256SUMS` in the same release. On macOS, a binary downloaded with a browser is quarantined. Clear that with `xattr -d com.apple.quarantine diff-webui`.

This uses Node's SEA (Single Executable Applications).

## Developing

It needs Node 26.

```sh
nvm use
pnpm install
pnpm build
pnpm start /path/to/your/repo
```

Then open `http://127.0.0.1:4141`.

To build and start in one step:

```sh
pnpm serve /path/to/your/repo --allow-staging
```
