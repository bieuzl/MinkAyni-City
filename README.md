<p align="center"><strong>English</strong> | <a href="README.pt-BR.md">Português (BR)</a></p>

<p align="center">
  <img src="docs/ayllu-mark.png" width="96" height="96" alt="Ayllu logo">
</p>

<h1 align="center">Ayllu</h1>

<p align="center"><strong>A city for your AI agents.</strong><br>Orchestrate agents across local projects and see where work is happening.</p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/latest"><img src="https://img.shields.io/github/v/release/bieuzl/ayllu?label=Release" alt="Latest GitHub release"></a>
  <a href="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml"><img src="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI and Docker validation"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/bieuzl/ayllu?label=License" alt="MIT license"></a>
  <a href="#desktop-app-recommended"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.0.2/Ayllu-2.0.2-mac-arm64.dmg?label=macOS%20arm64" alt="macOS arm64 DMG download count"></a>
  <a href="#desktop-app-recommended"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.0.2/Ayllu-Setup-2.0.2-win-x64.exe?label=Windows%20x64" alt="Windows x64 installer download count"></a>
  <a href="#docker-compose"><img src="https://img.shields.io/github/actions/workflow/status/bieuzl/ayllu/ci.yml?branch=main&amp;label=Docker%20CI&amp;logo=docker" alt="CI status for the workflow that validates Docker"></a>
</p>

<p align="center">
  <a href="#desktop-app-recommended">Download</a> · <a href="https://bieuzl.github.io/ayllu/">Documentation</a> · <a href="https://github.com/bieuzl/ayllu/releases">Releases</a> · <a href="README.pt-BR.md">Português</a>
</p>

<p align="center">
  <img src="docs/images/ayllu-city.png" width="1440" alt="Ayllu's 2.5D city with Atlas Studio open, showing rooms, an agent working and the project minimap">
</p>

## Why Ayllu?

When an agent hands work from one role to another, its progress can be hard to follow across separate terminals. Ayllu maps each project folder to a building, each team to rooms, and each agent to an avatar. Open a building to see who's working and where a request is waiting for review.

Agent configuration, chat history, and task runs are stored in local SQLite. Assign different engines to agents in the same project, using installed coding CLIs, hosted APIs, or an Ollama instance. Hosted engines process requests through the provider you configure.

## Key features

| Area | What you can do |
| --- | --- |
| Visual orchestration | Inspect agents in a 2.5D city with a local day/night cycle. Queue work by project, target a room or an agent, and use optional prompt approval and QA. |
| Multiple providers | Use APIs for Google Gemini, OpenAI, Anthropic, or OpenRouter and other OpenAI-compatible endpoints. Run local models through Ollama. Connect installed CLIs such as Codex, Claude Code, Gemini CLI, Kimi, and Antigravity. See the [CLI catalog](src/config/agent-profiles.ts). |
| MCP and automation | Configure global or project-scoped MCP servers over stdio or HTTP. Apply reusable Skills globally or per agent to add instructions to task prompts. Set routing rules and optional post-delivery checks. |
| Desktop and self-hosting | Run on macOS Apple Silicon or Windows x64 with Electron, or serve the browser UI with Docker Compose. Persist project settings and run history in SQLite. |

## Visual tour

**Chat, Task, and Terminal.** Use **Chat** for a short reply from the General Director. Use **Task** to queue work for the project team, or **Auto** to let Ayllu choose based on the request. The **Terminal** tab shows live output from CLI runs.

![The General Director panel with a completed chat reply and a project task running via Codex](docs/images/ayllu-chat.png)

<details>
<summary>Provider setup and MCP</summary>

**Connect an AI engine.** Choose an installed CLI or set up an API provider or Ollama endpoint.

![Ayllu's Connect AI dialog with the Ollama endpoint configuration](docs/images/ayllu-providers.png)

**Manage MCP servers.** Review active servers and browse the catalog under Integrations.

![The MCP servers tab in Ayllu Settings with the server catalog](docs/images/ayllu-mcp.png)

</details>

## Architecture

```mermaid
flowchart LR
    UI["Canvas 2D web UI<br/>Browser or Electron"] <-->|"HTTP + WebSocket"| Node["Node.js server<br/>Project queues and orchestration"]
    Node <-->|"Settings, chat and task history"| DB[("SQLite · WAL")]
    Node <-->|"HTTP adapters"| Models["Hosted LLM APIs / Ollama"]
    Node <-->|"Child processes and output"| CLI["Installed AI CLIs"]
    Node -->|"Per-project config export"| MCP[".ayllu/mcps.json"]
    MCP -.->|"Available to compatible clients"| CLI
```

Electron starts the same local Node.js server and loads the browser UI in a desktop window. Ayllu exports active MCP settings to each project's `.ayllu/mcps.json` and exposes them to CLI processes through `AYLLU_MCPS_JSON`. Tool use depends on how the chosen CLI consumes MCP configuration.

## Quick start

### Desktop app (recommended)

| Platform | v2.0.2 downloads |
| --- | --- |
| macOS Apple Silicon (arm64) | [DMG](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-mac-arm64.dmg) · [ZIP](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-mac-arm64.zip) |
| Windows (x64) | [NSIS installer](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-Setup-2.0.2-win-x64.exe) · [Portable EXE](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-win-x64-portable.exe) |

See the [unsigned builds guide](https://bieuzl.github.io/ayllu/#downloads) and verify your download against the [SHA-256 checksums](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/SHA256SUMS.txt).

Open Ayllu, choose a project folder, and connect an AI engine. Start with a question in **Chat** or send work to the team in **Task**.

### Run from source

Use Git and Node.js 22 with npm, as in CI.

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm ci
npm start
```

Open [http://127.0.0.1:4760](http://127.0.0.1:4760). Use `npm run electron:dev` to open the Electron window instead.

| Goal | Command |
| --- | --- |
| Type-check | `npm run typecheck` |
| Compile TypeScript | `npm run build:ts` |
| Run tests | `npm test` |
| Package for macOS arm64 | `npm run build:mac` |
| Package for Windows x64 | `npm run build:win` |

### Docker Compose

From the cloned repository, run the following command and open [http://127.0.0.1:4760](http://127.0.0.1:4760) on the Docker host.

```bash
docker compose up -d --build
```

The [Compose configuration](docker-compose.yml) binds the published port to loopback and keeps SQLite data in the `ayllu_data` volume. Mount project folders when the container needs access to them. Configure an Ollama URL reachable from the container if Ollama runs elsewhere. CLI engines must be available inside the container.

## Roadmap

| Status | Milestone |
| --- | --- |
| Shipped | [v2.0.2](https://github.com/bieuzl/ayllu/releases/tag/v2.0.2) includes guided onboarding, Auto/Chat/Task modes, and CLI output in the Terminal panel. |
| Shipped | macOS arm64 and Windows x64 downloads, CI on macOS/Windows/Linux with Docker validation, Ollama support, and MCP configuration. |
| Proposed | Real-time multiplayer for shared project sessions. |
| Proposed | macOS signing and notarization, plus Windows code signing. |

## Contributing & license

Report a reproducible issue or open a pull request with the behavior you changed and the checks you ran. See the [contribution guide](CONTRIBUTING.md) and [issue tracker](https://github.com/bieuzl/ayllu/issues).

Ayllu is released under the [MIT License](LICENSE).
