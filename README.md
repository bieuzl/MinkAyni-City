# MinkAyni — MVP
Escritório visual onde IAs trabalham juntas. Roda local.

## Rodar
1. Node 18 ou mais novo.
2. `npm install`
3. `npm start`
4. Abra http://127.0.0.1:4760

Vem com agentes `demo` (simulados). Funciona sem chave.

## Fluxo
Você → Líder → Prompter (refina) → [você aprova] → Dev → Líder.
Cada boneco gasta energia por token. Cansado a 50%. Exausto a 20%. Dorme a 0%.
Ao esgotar, o próximo dev assume com um briefing (estado + git).
Estado fica em `projeto/.minkayni/estado.md`.

## Conectar IAs reais (config.json)
Gemini por API:
`{"id":"dev1","nome":"Dev Alfa","papel":"codador","adapter":"gemini","modelo":"gemini-2.5-flash","chaveEnv":"GEMINI_API_KEY","limite":200000,"resetMin":1440}`
Defina `GEMINI_API_KEY` no terminal antes de `npm start`.

Ollama local:
`{"adapter":"ollama","modelo":"qwen2.5-coder:7b","limite":0}`  (`limite` 0 = nunca dorme)

Nos adaptadores `gemini` e `ollama`, blocos ```` ```arquivo:caminho/relativo.ext ```` retornados pelo codador são salvos automaticamente dentro de `./projeto`.

Por CLI (edita arquivos na pasta do projeto):
`{"adapter":"cli","comando":"gemini","args":["-p"],"limite":200000,"resetMin":1440}`

`limite` é seu orçamento de tokens (a cota real do provedor não é visível). Erro 429 ou mensagem de limite faz o boneco dormir na hora.

## Segurança
- Só escuta em 127.0.0.1. Rejeita outros sites.
- Comandos de CLI vêm só do config.json.
- "Parar tudo" encerra processos filhos.
- `checkpointGit: true` faz commit automático na pasta do projeto (precisa de repositório git).

## Teste
Clique num boneco para forçá-lo a dormir e ver o bastão.
