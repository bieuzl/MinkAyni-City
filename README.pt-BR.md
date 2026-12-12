<p align="center"><a href="README.md">English</a> | <strong>Português (BR)</strong></p>

<p align="center">
  <img src="docs/ayllu-mark.png" width="96" height="96" alt="Logo do Ayllu">
</p>

<h1 align="center">Ayllu</h1>

<p align="center"><strong>Uma cidade para seus agentes de IA.</strong><br>Orquestre agentes em projetos locais e veja onde o trabalho acontece.</p>

<p align="center">
  <a href="https://github.com/bieuzl/ayllu/releases/latest"><img src="https://img.shields.io/github/v/release/bieuzl/ayllu?label=Release" alt="Última release no GitHub"></a>
  <a href="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml"><img src="https://github.com/bieuzl/ayllu/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI e validação do Docker"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/bieuzl/ayllu?label=License" alt="Licença MIT"></a>
  <a href="#aplicativo-desktop-recomendado"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.0.2/Ayllu-2.0.2-mac-arm64.dmg?label=macOS%20arm64" alt="Total de downloads do DMG para macOS arm64"></a>
  <a href="#aplicativo-desktop-recomendado"><img src="https://img.shields.io/github/downloads/bieuzl/ayllu/v2.0.2/Ayllu-Setup-2.0.2-win-x64.exe?label=Windows%20x64" alt="Total de downloads do instalador para Windows x64"></a>
  <a href="#docker-compose"><img src="https://img.shields.io/github/actions/workflow/status/bieuzl/ayllu/ci.yml?branch=main&amp;label=Docker%20CI&amp;logo=docker" alt="Status do CI que valida o Docker"></a>
</p>

<p align="center">
  <a href="#aplicativo-desktop-recomendado">Baixar</a> · <a href="https://bieuzl.github.io/ayllu/">Documentação</a> · <a href="https://github.com/bieuzl/ayllu/releases">Releases</a> · <a href="README.md">English</a>
</p>

<p align="center">
  <img src="docs/images/ayllu-city.png" width="1440" alt="Cidade 2.5D do Ayllu com o Atlas Studio aberto, mostrando salas, um agente trabalhando e o minimapa dos projetos">
</p>

## Por que o Ayllu?

Quando o trabalho passa de um agente para outro, fica difícil acompanhar o progresso em terminais separados. No Ayllu, cada pasta de projeto vira um prédio, as equipes se distribuem em salas e cada agente tem um avatar. Abra um prédio para ver quem está trabalhando e onde um pedido aguarda revisão.

A configuração dos agentes, o histórico de conversas e o registro das tarefas ficam em um banco SQLite local. Atribua motores diferentes a agentes do mesmo projeto usando CLIs de programação instaladas, APIs hospedadas ou uma instância do Ollama. Os motores hospedados processam os pedidos no provedor configurado.

## Principais recursos

| Área | O que você pode fazer |
| --- | --- |
| Orquestração visual | Inspecione agentes em uma cidade 2.5D com ciclo de dia e noite. Organize tarefas em filas por projeto, direcione pedidos para uma sala ou um agente e use etapas opcionais de aprovação do prompt e QA. |
| Múltiplos provedores | Use as APIs do Google Gemini, OpenAI, Anthropic ou OpenRouter e outros endpoints compatíveis com OpenAI. Rode modelos locais com Ollama. Conecte CLIs instaladas como Codex, Claude Code, Gemini CLI, Kimi e Antigravity. Veja o [catálogo de CLIs](src/config/agent-profiles.ts). |
| MCP e automação | Configure servidores MCP globais ou por projeto via stdio ou HTTP. Aplique Skills reutilizáveis globalmente ou por agente para incluir instruções nos prompts de tarefas. Defina regras de roteamento e verificações opcionais após a entrega. |
| Desktop e hospedagem própria | Rode no macOS Apple Silicon ou Windows x64 com Electron, ou disponibilize a interface web com Docker Compose. Guarde configurações e histórico de execuções em SQLite. |

## Tour visual

**Chat, Tarefa e Terminal.** Use **Chat** para uma resposta breve do Diretor Geral. Use **Tarefa** para colocar trabalho na fila da equipe, ou **Auto** para que o Ayllu escolha o modo com base no pedido. A aba **Terminal** exibe a saída das CLIs em tempo real.

![Painel do Diretor Geral com uma resposta de chat concluída e uma tarefa em execução via Codex](docs/images/ayllu-chat.png)

<details>
<summary>Configuração de provedores e MCP</summary>

**Conecte um motor de IA.** Escolha uma CLI instalada ou configure um provedor por API ou um endpoint Ollama.

![Janela Conectar IA do Ayllu com a configuração do endpoint Ollama](docs/images/ayllu-providers.png)

**Gerencie servidores MCP.** Confira os servidores ativos e explore o catálogo em Integrações.

![Aba Servidores MCP nas Configurações do Ayllu com o catálogo de servidores](docs/images/ayllu-mcp.png)

</details>

## Arquitetura

```mermaid
flowchart LR
    UI["Interface Canvas 2D<br/>Navegador ou Electron"] <-->|"HTTP + WebSocket"| Node["Servidor Node.js<br/>Filas por projeto e orquestração"]
    Node <-->|"Configuração, conversas e tarefas"| DB[("SQLite · WAL")]
    Node <-->|"Adaptadores HTTP"| Models["APIs de LLMs / Ollama"]
    Node <-->|"Processos filhos e saída"| CLI["CLIs de IA instaladas"]
    Node -->|"Exportação de configuração por projeto"| MCP[".ayllu/mcps.json"]
    MCP -.->|"Disponível para clientes compatíveis"| CLI
```

O Electron inicia o mesmo servidor Node.js local e carrega a interface web em uma janela desktop. O Ayllu exporta os servidores MCP ativos para o arquivo `.ayllu/mcps.json` de cada projeto e disponibiliza as configurações aos processos das CLIs via `AYLLU_MCPS_JSON`. O uso das ferramentas depende de como a CLI escolhida consome a configuração MCP.

## Início rápido

### Aplicativo desktop (recomendado)

| Plataforma | Downloads da v2.0.2 |
| --- | --- |
| macOS Apple Silicon (arm64) | [DMG](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-mac-arm64.dmg) · [ZIP](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-mac-arm64.zip) |
| Windows (x64) | [Instalador NSIS](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-Setup-2.0.2-win-x64.exe) · [EXE portátil](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/Ayllu-2.0.2-win-x64-portable.exe) |

Consulte o [guia de instalação de builds sem assinatura](https://bieuzl.github.io/ayllu/#downloads) e confira a integridade do download com os [checksums SHA-256](https://github.com/bieuzl/ayllu/releases/download/v2.0.2/SHA256SUMS.txt).

Abra o Ayllu, selecione a pasta do projeto e conecte um motor de IA. Comece com uma pergunta no **Chat** ou envie um pedido para a equipe em **Tarefa**.

### Rodar a partir do código-fonte

Use Git e Node.js 22 com npm, como no CI.

```bash
git clone https://github.com/bieuzl/ayllu.git
cd ayllu
npm ci
npm start
```

Abra [http://127.0.0.1:4760](http://127.0.0.1:4760). Para rodar em uma janela do Electron, use `npm run electron:dev`.

| Objetivo | Comando |
| --- | --- |
| Verificar tipos | `npm run typecheck` |
| Compilar TypeScript | `npm run build:ts` |
| Rodar os testes | `npm test` |
| Empacotar para macOS arm64 | `npm run build:mac` |
| Empacotar para Windows x64 | `npm run build:win` |

### Docker Compose

Na pasta do repositório clonado, rode o comando abaixo e abra [http://127.0.0.1:4760](http://127.0.0.1:4760) no host do Docker.

```bash
docker compose up -d --build
```

A [configuração do Compose](docker-compose.yml) publica a porta em loopback e guarda os dados do SQLite no volume `ayllu_data`. Monte as pastas dos projetos que o contêiner precisa acessar. Se o Ollama rodar fora do contêiner, configure uma URL acessível de dentro dele. Os motores CLI precisam estar disponíveis no contêiner.

## Roadmap

| Status | Marco |
| --- | --- |
| Entregue | A [v2.0.2](https://github.com/bieuzl/ayllu/releases/tag/v2.0.2) inclui onboarding guiado, modos Auto/Chat/Tarefa e saída das CLIs no painel Terminal. |
| Entregue | Downloads para macOS arm64 e Windows x64, CI em macOS/Windows/Linux com validação do Docker, suporte a Ollama e configuração de MCP. |
| Proposto | Multiplayer em tempo real para sessões compartilhadas de projeto. |
| Proposto | Assinatura e notarização no macOS, além de assinatura de código no Windows. |

## Contribuição e licença

Abra uma issue com passos para reproduzir um problema ou envie um pull request explicando a mudança e as verificações que você rodou. Consulte o [guia de contribuição](CONTRIBUTING.md) e as [issues do projeto](https://github.com/bieuzl/ayllu/issues).

O Ayllu é distribuído sob a [licença MIT](LICENSE).
