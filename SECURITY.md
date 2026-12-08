# Política de Segurança

## Versões Suportadas

| Versão | Suporte de Segurança |
| --- | --- |
| `1.9.x` (atual) | Sim |
| `< 1.9.0` | Não |

## Modelo de Segurança Local do Ayllu

O Ayllu foi projetado para operar localmente na máquina do usuário:

- O servidor HTTP/WebSocket escuta exclusivamente em loopback (`127.0.0.1`), validando o cabeçalho `Origin`.
- Todas as operações de leitura/escrita de arquivos em projetos e notas Markdown passam por verificação de fronteira de diretório (`estaDentroDe`), prevenindo *path traversal* em macOS, Linux e Windows.
- Comandos destrutivos conhecidos passam por filtro de segurança configurável na aba **Segurança**.
- Execuções de binários e CLIs evitam `shell: true` e aplicam escape estrito para scripts `.cmd`/`.bat` no Windows.
- Chaves de API e tokens informados pelo usuário permanecem apenas no `config.json` local do diretório de dados do sistema (`~/Library/Application Support/Ayllu` no macOS ou `%APPDATA%\Ayllu` no Windows).

## Como Reportar uma Vulnerabilidade

Por favor, **não** abra uma Issue pública para falhas de segurança críticas (como execução remota de código, escape de diretório ou vazamento de credenciais).

1. Utilize o recurso **Report a vulnerability** (GitHub Security Advisories) na aba **Security** de https://github.com/bieuzl/ayllu/security.
2. Inclua os passos para reproduzir, a versão afetada, o sistema operacional e o impacto esperado.
3. Responderemos em até 72 horas com avaliação inicial e plano de correção.
