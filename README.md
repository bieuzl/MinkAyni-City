<p align="center">
  <img src="public/ayllu-mark.png" width="84" height="84" alt="Ayllu Logo" />
</p>

<h1 align="center">Ayllu</h1>

<p align="center">
  <strong>Orquestrador visual de agentes de IA para macOS, Windows e Docker</strong><br/>
  Cidade 2.5D em tempo real, ciclo solar automático, painel lateral do Diretor Geral, banco SQLite embutido (WAL), gerenciador Docker opcional por projeto e suporte nativo a CLIs locais, APIs e servidores MCP.
</p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/latest"><strong>Baixar Última Versão</strong></a> ·
  <a href="https://bieuzl.github.io/ayllu/">Página do Projeto</a> ·
  <a href="https://github.com/bieuzl/ayllu/actions">GitHub Actions</a> ·
  <a href="CONTRIBUTING.md">Contribuir</a>
</p>

---

## Downloads (macOS & Windows)

Baixe o instalador para o seu sistema operacional em [**Releases**](https://github.com/bieuzl/ayllu/releases/latest):

| Plataforma | Arquitetura | Pacotes disponíveis na Release |
| --- | --- | --- |
| **macOS** (Apple Silicon M1/M2/M3/M4) | `arm64` | `Ayllu-<versão>-mac-arm64.dmg` · `Ayllu-<versão>-mac-arm64.zip` |
| **Windows** | `x64` | `Ayllu-Setup-<versão>-win-x64.exe` (Instalador NSIS) · `Ayllu-<versão>-win-x64-portable.exe` (Portátil) |
| **Verificação** | Todas | `SHA256SUMS.txt` |

> **Nota de instalação no macOS (builds sem assinatura Apple Developer):**
> Após arrastar `Ayllu.app` para `/Applications`, se o Gatekeeper exibir o aviso *"Ayllu está danificado"* ou *"desenvolvedor não identificado"*, remova o atributo de quarentena pelo Terminal:
> ```bash
> xattr -cr /Applications/Ayllu.app
> ```
> No Windows, caso o SmartScreen exiba aviso, clique em **Mais informações → Executar assim mesmo**.

> **Zero dependências externas para o app desktop:** o usuário final **não precisa** instalar Docker, PostgreSQL ou Node.js para usar o Ayllu Desktop — o banco SQLite (`ayllu.db`) já vem embutido no aplicativo.

## Principais Recursos

- **Cidade 2.5D com Ciclo Solar Real:** mapa em perspectiva 3/4 com prédios detalhados, 6 lotes para projetos locais, fontes animadas e iluminação automática acompanhando o relógio do sistema (Amanhecer, Dia, Golden Hour, Crepúsculo e Noite).
- **Banco de Dados Embutido (SQLite · WAL):** persistência relacional real via `node:sqlite` (`ayllu.db`) com migrações versionadas (`settings`, `projects`, `teams`, `agents`, `chat_messages`, `tasks_runs`, `skills`, `orchestration_rules`, `integrations`), importação automática sem perda de `config.json` legado e backup/restauração JSON.
- **Suporte Completo a Docker (Opcional):**
  - Execute o próprio Ayllu em container com `docker compose up -d` e volume persistente `/data`.
  - Gerencie serviços Docker dos seus projetos direto em **Configurações → Projetos → Docker & Serviços Locais** (`Subir (up -d)`, `Parar (down)`, `Ver logs` e gerador em 1 clique de `docker-compose.yml` para PostgreSQL 17 e Redis 7).
- **Diretor Geral & Orquestração:** painel lateral direito dedicado ao chat persistente e despacho de tarefas com revisão de prompt opcional, roteamento por setor, passagem de bastão e checkpoints Git automáticos.
- **Agentes, Integrações & MCPs:** detecção automática de CLIs locais (`agy`, `claude`, `codex`, `gemini`, `copilot`, `kimi`, `aider`, `ollama`), integrações Git/Linear e catálogo de servidores MCP.
- **Janela Flutuante Persistente:** terminal real (macOS e Windows), Notas Markdown (`.ayllu/notas/`) e navegador embutido.

## Rodar com Docker (Self-Host)

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
docker compose up -d
```

Acesse em **http://127.0.0.1:4760**. Os dados do SQLite ficam salvos de forma persistente no volume nomeado `ayllu_data` (`/data/ayllu.db`). Para verificar a saúde do container:

```bash
curl http://127.0.0.1:4760/api/health
```

## Executar em Desenvolvimento

Requer **Node.js 22+** (com `node:sqlite` nativo).

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm install

# Servidor web local (http://127.0.0.1:4760)
npm start

# Aplicativo desktop nativo (Electron)
npm run electron:dev
```

## Compilar Instaladores Localmente

```bash
# macOS Apple Silicon (arm64) -> dist/Ayllu-<versão>-mac-arm64.dmg e .zip
npm run build:mac

# Windows (x64) -> dist/Ayllu-Setup-<versão>-win-x64.exe e portable.exe
npm run build:win
```

## Arquitetura & Persistência Local

- **Backend:** Node.js ESM (`server.js`) com HTTP + REST API (`/api/health`, `/api/db/info`, `/api/backup/*`, `/api/docker/*`) + WebSocket em `127.0.0.1` (ou `0.0.0.0` via `AYLLU_HOST` no Docker).
- **Banco Embutido:** `src/db/database.ts` usando `node:sqlite` nativo em modo `WAL` (sem módulos C++ nativos para compilar no macOS/Windows):
  - **macOS Desktop:** `~/Library/Application Support/Ayllu/ayllu.db`
  - **Windows Desktop:** `%APPDATA%\Ayllu\ayllu.db`
  - **Docker:** `/data/ayllu.db` (volume `ayllu_data`)
  - **Estado e entregas por projeto:** pasta `.ayllu/` dentro do diretório do projeto.
- **Frontend:** HTML/CSS/Canvas 2D nativo em `public/` sem frameworks pesados, rodando a 60fps.

## Licença

Distribuído sob a licença **MIT**. Consulte [LICENSE](LICENSE) para mais detalhes.
