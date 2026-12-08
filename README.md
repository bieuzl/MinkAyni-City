# Ayllu

Orquestrador visual de agentes de IA para **macOS** e **Windows** com cidade 2.5D em tempo real, ciclo solar automático, painel lateral do Diretor Geral, janela flutuante persistente (Terminal, Notas Markdown e Navegador) e suporte nativo a CLIs locais, APIs e servidores MCP.

## Executar localmente

```bash
npm install
npm start            # Servidor web local (http://127.0.0.1:4760)
npm run electron:dev # Aplicativo desktop Electron
```

## Gerar instaladores desktop

```bash
npm run build:mac    # macOS Apple Silicon (arm64) -> dist/*.dmg e dist/*.zip
npm run build:win    # Windows (x64) -> dist/*.exe (NSIS e Portable)
```

Os dados de estado e entregas de cada projeto são armazenados em `.ayllu/` dentro da pasta do projeto, e as configurações do aplicativo desktop ficam salvas em `~/Library/Application Support/Ayllu` (macOS) ou `%APPDATA%\Ayllu` (Windows).
