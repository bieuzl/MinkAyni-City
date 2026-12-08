<p align="center">
  <img src="public/ayllu-mark.png" width="84" height="84" alt="Ayllu Logo" />
</p>

<h1 align="center">Ayllu</h1>

<p align="center">
  <strong>Orquestrador visual de agentes de IA para macOS e Windows</strong><br/>
  Cidade 2.5D em tempo real, ciclo solar automático, painel lateral do Diretor Geral, janela flutuante persistente (Terminal, Notas Markdown e Navegador) e suporte nativo a CLIs locais, APIs e servidores MCP.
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

> **Nota no macOS (app sem assinatura paga):** ao abrir pela primeira vez, clique com o botão direito em `Ayllu.app` → **Abrir** (ou em *Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim*).

## Principais Recursos

- **Cidade 2.5D com Ciclo Solar Real:** mapa em perspectiva 3/4 com prédios detalhados, 6 lotes para projetos locais, fontes animadas e iluminação automática acompanhando o relógio do sistema (Amanhecer, Dia, Golden Hour, Crepúsculo e Noite com postes, janelas acesas, balizadores e faróis).
- **Diretor Geral & Orquestração:** painel lateral direito dedicado ao chat e despacho de tarefas com revisão de prompt opcional, roteamento por setor, passagem de bastão e checkpoints Git automáticos.
- **Agentes & CLIs Reais:** detecção automática de CLIs instaladas no sistema (`agy`, `claude`, `codex`, `gemini`, `copilot`, `kimi`, `aider`, `ollama` e 27 perfis configuráveis), permissões granulares e suporte a chaves de API.
- **Integrações & MCPs:** conexão com GitHub, GitLab, Bitbucket, Azure DevOps, Linear e catálogo de servidores MCP em 1 clique.
- **Janela Flutuante Persistente:** terminal real (compatível com macOS e Windows), editor/visualizador de Notas Markdown (`.ayllu/notas/`) e navegador embutido, arrastáveis e persistentes entre telas.

## Executar em Desenvolvimento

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

## Arquitetura & Dados Locais

- **Backend:** Node.js ESM (`server.js`) com HTTP + WebSocket em `127.0.0.1` (porta dinâmica a partir de `4760` no app Electron).
- **Frontend:** HTML/CSS/Canvas 2D nativo em `public/` sem frameworks pesados, rodando a 60fps.
- **Persistência local:**
  - Configurações globais do app desktop: `~/Library/Application Support/Ayllu/config.json` (macOS) ou `%APPDATA%\Ayllu\config.json` (Windows).
  - Estado, artefatos e notas por projeto: pasta `.ayllu/` dentro do diretório do projeto.

## Licença

Distribuído sob a licença **MIT**. Consulte [LICENSE](LICENSE) para mais detalhes.
