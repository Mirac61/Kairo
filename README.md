<p align="center">
  <img src="frontend/public/icon-192.png" alt="Kairo app icon" width="96" height="96">
</p>

<h1 align="center">Kairo</h1>

<p align="center">
  <strong>Plan your day in the browser. Do the work in your editor. Kairo keeps both in sync.</strong>
</p>

<p align="center">
  <a href="https://go.dev"><img src="https://img.shields.io/badge/Go-1.27%2B-00ADD8?logo=go&logoColor=white" alt="Go 1.27+"></a>
  <img src="https://img.shields.io/badge/Vue-3-4FC08D?logo=vuedotjs&logoColor=white" alt="Vue 3">
  <img src="https://img.shields.io/badge/SQLite-embedded-003B57?logo=sqlite&logoColor=white" alt="SQLite">
  <a href="https://github.com/Mirac61/Kairo/actions/workflows/ci.yml"><img src="https://github.com/Mirac61/Kairo/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green.svg" alt="License: MIT"></a>
</p>

Kairo is a local-first personal planner for tasks, calendar events, habits, notes, goals, journaling, and flashcards. It ships as a **single Go binary** with the Vue 3 UI embedded and all data stored in one SQLite file — no cloud, no Docker daemon, and no subscription required.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/start-dark.png">
    <img src="docs/screenshots/start-light.png" alt="Kairo start page with a running timer, today's appointments, upcoming tasks, and habits" width="900">
  </picture>
</p>
<p align="center"><sub>Demo data. Screenshots follow your light or dark theme.</sub></p>

By default Kairo only listens on `127.0.0.1` and needs no account. When you bind it to another address, login is enabled automatically; behind a proxy such as Tailscale on a Raspberry Pi, turn it on with `KAIRO_AUTH=true`. Then the first start asks you to create the one account at `/setup`. On your laptop it stays login-free.

## Table of Contents

- [Why Kairo](#why-kairo)
- [Prerequisites](#prerequisites)
- [Getting started](#getting-started)
- [Usage](#usage)
- [What's inside](#whats-inside)
- [Screenshots](#screenshots)
- [Your data](#your-data)
- [Development](#development)
- [Tests](#tests)
- [Contributing](#contributing)
- [License](#license)

## Why Kairo

- **One place for your day.** Calendar, tasks, and habits sit side by side so you see at a glance what is on and what is next.
- **Built for working in your editor.** The VSCodium/VS Code extension detects your open project, lists its tasks, and lets you start timers without leaving code.
- **Honest time tracking.** Timers only run when explicitly started. If you go idle, Kairo asks before counting the time.
- **Notes are just files.** Standard Markdown in a normal folder, editable in Kairo or any editor, with PDF/image annotation and embedded Excalidraw sketches.
- **Fast to type.** `Gym 30m @tomorrow #Uni !high` creates a 30-minute, high-priority task for tomorrow in project "Uni".
- **English & German.** Switch the entire interface, shortcuts, and error messages at any time in settings.

## Prerequisites

- **Running a release:** macOS, Windows, Linux, or Raspberry Pi — no Go, Node.js, Docker, or database server required.
- **Building from source:** Go 1.27+, Node.js 22.18+, `pnpm`, and GNU Make.
- **Optional:** VSCodium or VS Code for the companion extension.

## Getting started

1. **Download** the archive for your platform from the [latest release](https://github.com/Mirac61/Kairo/releases):

   | System | File |
   |---|---|
   | macOS (Apple Silicon) | `kairo_…_darwin_arm64.tar.gz` |
   | macOS (Intel) | `kairo_…_darwin_amd64.tar.gz` |
   | Windows | `kairo_…_windows_amd64.zip` |
   | Linux | `kairo_…_linux_amd64.tar.gz` (or `arm64`) |

2. **Unpack and run:**
   - **macOS / Linux:** `tar xzf kairo_*.tar.gz && ./kairo` (on macOS, run `xattr -d com.apple.quarantine kairo` once if Gatekeeper blocks it).
   - **Windows:** unzip and double-click `kairo.exe` (SmartScreen: *More info → Run anyway*).
3. **Open <http://127.0.0.1:8742>** in your browser. The binary serves the embedded web UI directly.

Optional: install `kairo-*.vsix` from the same release in VSCodium or VS Code (*Extensions → Install from VSIX…*).

<details>
<summary>Auto-start at login &amp; built-in self-updater</summary>

<br>

Run `kairo install` from a fixed location to register Kairo at login (`kairo uninstall` removes it):

| System | Mechanism | Log |
|---|---|---|
| macOS | LaunchAgent | `~/Library/Logs/kairo.log` |
| Linux | `systemd` user service | `journalctl --user -u kairo` |
| Windows | Startup folder script (no console window) | `%LOCALAPPDATA%\kairo\kairo.log` |

Use **Settings → System** or `kairo update` (`kairo update --check` for dry-run) to update from GitHub Releases. On Raspberry Pi, updates are deployed via `./deploy.sh`.

</details>

## Usage

Open <http://127.0.0.1:8742>. The Start page answers four questions: what is happening today, what is due, which habits are still open, and what to work on now.

- Start a task with its play button (at most one timer runs at a time).
- Quick-add tasks with `Gym 30m @tomorrow #Uni !high` (works in both web UI and extension).
- Press `?` for keyboard shortcuts and `Cmd/Ctrl+K` for global search.
- Click **In VSCodium** on a task or project to open its workspace and linked resources.

## What's inside

| View | What it does |
|---|---|
| **Start** | Running timer, next up, today's drag-and-drop plan |
| **Calendar** | Events, planned tasks, and tracked time in one week view + `.ics` import |
| **Tasks** | Quick-add syntax, keyboard shortcuts, subtasks, priorities |
| **Habits** | Daily or weekly habits with a 28-day grid |
| **Projects** | Colors, links, files, and tracked time per project |
| **Notes** | Markdown, PDFs, images, code, PDF drawing, Excalidraw embeds, split view |
| **Goals** | Long-term goals with milestones and progress |
| **Journal** | A daily page for reviewing the day and planning tomorrow |
| **Study** | One page per university module: overview and quiz from your own notes and PDFs (needs an Anthropic API key), and quiz questions as flashcards |
| **Flashcards** | Anki-style spaced repetition |
| **Review** | Weekly review comparing planned vs. tracked time |
| **Trash** | Soft-delete with one-click restore and instant undo |

## Screenshots

<details open>
<summary>Calendar &amp; Tasks</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/calendar-dark.png">
    <img src="docs/screenshots/calendar-light.png" alt="Kairo week calendar with events, planned tasks, and tracked time" width="900">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/tasks-dark.png">
    <img src="docs/screenshots/tasks-light.png" alt="Kairo task list with priorities, estimates, and quick add" width="900">
  </picture>
</p>

</details>

<details>
<summary>Journal &amp; Weekly Review</summary>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/journal-dark.png">
    <img src="docs/screenshots/journal-light.png" alt="Kairo journal page" width="900">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/review-dark.png">
    <img src="docs/screenshots/review-light.png" alt="Kairo weekly review" width="900">
  </picture>
</p>

</details>

## Your data

- **Database:** `~/.local/share/kairo/kairo.db` (Windows: inside your user folder). Automatic backups run before migrations and at most once per day; `kairo backup` creates one on demand.
- **Notes:** `~/Kairo` by default (configurable in settings). Plain Markdown, PDF, and image files.

---

## Development

### Build & run from source

```sh
make install   # install frontend & extension dependencies (frozen lockfile)
make build     # build Vue UI into backend/internal/web/dist and compile Go binary
make run       # build if needed, start server on :8742, and open browser
```

For hot-reloading frontend development:

```sh
(cd backend  && go run ./cmd/server)   # API on :8742
(cd frontend && pnpm dev)              # Vite UI on :5173 (proxies /api and /ws)
```

Build the VSCodium/VS Code extension with `pnpm compile` in `extension/` (see [`extension/README.md`](extension/README.md)).

### Architecture

```mermaid
flowchart LR
  Web["Web UI (Vue 3 · embedded)"] -->|HTTP + WS| API["Go Backend (:8742)"]
  Ext["VSCodium Extension (TS)"] -->|HTTP + WS| API
  Bar["SwiftBar Menu Plugin"] -->|HTTP| API
  API --> DB[("SQLite")]
  API --> Files["Notes Folder (Markdown / PDF / Images)"]
```

| Path | Responsibility |
|---|---|
| `backend/` | Go API, SQLite storage, service & repository layers |
| `frontend/` | Vue 3 + TypeScript + Vite SPA |
| `extension/` | VSCodium / VS Code companion extension |
| `tools/menubar/` | SwiftBar menu bar plugin |
| `docs/` | Vision, architecture, roadmap (German), and Raspberry Pi deployment |

More detail:

- [`backend/README.md`](backend/README.md): configuration and environment variables
- [`frontend/README.md`](frontend/README.md) and [`extension/README.md`](extension/README.md)
- [`docs/`](docs/): vision, architecture, and roadmap (in German)
- [`docs/PI_DEPLOYMENT.md`](docs/PI_DEPLOYMENT.md): how to run Kairo on a Raspberry Pi behind Tailscale (`./deploy.sh`)
- Releases are cut by [release-please](https://github.com/googleapis/release-please): Conventional Commits on `main` become a release PR with the version and `CHANGELOG.md`, and the tag it creates is built by `.goreleaser.yaml`

## Tests

```sh
make check   # gofmt, go vet, Go tests, type-check, lint, frontend unit tests, extension build
make e2e     # build binary and run Playwright smoke tests against a temporary database
```

`make check` is the exact gate executed in CI. Backend tests use isolated temporary databases and never touch your personal data.

## Contributing

Bug reports and pull requests are welcome. Run `make check` before opening a PR; for larger changes, open an issue first to align on the approach.

## License

[MIT License](LICENSE). Third-party licenses are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
