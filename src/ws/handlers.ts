import type { IncomingMessage } from 'node:http';
import { PROVEDORES_INTEGRACAO, type ProvedorIntegracao } from '../config/settings.js';
import { objetoConfig } from '../config/values.js';
import { verificarHandshakeWs, type OpcoesSegurancaWs } from '../security/auth.js';
import type { criarRuntimeServidor } from '../server/runtime.js';
import {
  buscarSessoesCidade, criarAgentesMd, lerArquivoProjeto, lerArtefatoProjeto, limparEstadoProjeto
} from '../services/project-files.js';
import { cancelarFilaProjeto } from '../services/project-queue.js';
import type { ConexaoWs, EventoWs, criarConexoesWs } from './connections.js';

interface DependenciasWs {
  runtime: ReturnType<typeof criarRuntimeServidor>;
  conexoes: ReturnType<typeof criarConexoesWs>;
  obterSessao: () => OpcoesSegurancaWs;
}

function ehProvedorIntegracao(valor: unknown): valor is ProvedorIntegracao {
  return PROVEDORES_INTEGRACAO.some(provedor => provedor === valor);
}

function mensagemErro(erro: unknown) {
  return erro instanceof Error ? erro.message : String(erro);
}

export function criarHandlersWs({ runtime, conexoes, obterSessao }: DependenciasWs) {
  const {
    config, projetos, orquestrador, cli, integracoes, conexoesIa, git, notas, snap, salvarOnboarding,
    executarTerminal, lerRecursos, resetarEstadoLimpo, pararFilhos, atualizarGitInfoCidade, raizesBloqueadasProjeto
  } = runtime;
  const { amb, aprovacoesCmd } = config;
  const {
    PROJETOS, CONTAS, sincronizarCidade, persistirConfigDisco, localizarProjeto,
    localizarAgenteGlobal, validarPastaExistente, criarProjetoLote, removerProjeto, atualizarProjeto
  } = projetos;
  const {
    acorda, descansarAgente, enfileirarPedidoProjeto, registrarAtividade, resetarContadores, resolverRevisao
  } = orquestrador;
  const { abrirPastaNoApp, instalarAgenteCli, cancelarInstalacaoCli, escanearClisSistema } = cli;
  const { escanearIntegracoesSistema, testarIntegracao } = integracoes;
  const { algumaIaConectada, testarConta, testarMcp } = conexoesIa;
  const { atualizarGitInfoProjeto, iniciarGitProjeto, reverterCheckpoint } = git;
  const { listarNotasMd, lerNotaMd, salvarNotaMd } = notas;
  const { send } = conexoes;

  return function conectar(ws: ConexaoWs, req: IncomingMessage) {
    if (!verificarHandshakeWs({ req, origin: req.headers.origin }, obterSessao())) {
      ws.close(1008, 'Unauthorized');
      return;
    }
    const responder = (evento: EventoWs) => ws.send(JSON.stringify(evento));

    conexoes.adicionar(ws);
    snap();
    for (const rt of PROJETOS.values()) {
      if (rt.revisaoAtiva) responder({ t: 'revisar', ...rt.revisaoAtiva });
    }

    ws.on('message', async dados => {
      let d: Record<string, unknown>;
      try {
        const mensagem: unknown = JSON.parse(String(dados));
        d = objetoConfig(mensagem);
      } catch { return; }
      const idProjeto = typeof d.projetoId === 'string' ? d.projetoId : undefined;

      if (d.t === 'comando' && String(d.texto || '').trim()) {
        const onboarding = d.onboarding === true;
        const rt = onboarding ? PROJETOS.get(idProjeto ?? '') : localizarProjeto(idProjeto);
        const avisar = (tipo: string, mensagem: string) => responder(onboarding
          ? { t: 'onboardingPedido', ok: false, erro: mensagem }
          : { t: 'avisoSistema', tipo, mensagem });
        if (!rt) {
          avisar('sem-projeto', 'Nenhum projeto ativo. Funde um projeto em um lote apontando para uma pasta local existente.');
          return;
        }
        if (!Object.values(CONTAS).some(c => c.adapter && c.adapter !== 'demo') || (onboarding && !algumaIaConectada())) {
          avisar('sem-ia', 'Nenhuma IA conectada. Configure uma CLI local, API Key ou Ollama em Motores IA antes de enviar pedidos.');
          return;
        }
        if (!Object.keys(rt.A).length) {
          avisar('sem-agentes', 'Este projeto ainda não possui agentes. Crie sua equipe em Equipes antes de enviar pedidos.');
          return;
        }
        if (onboarding && !rt.pastaValida) {
          avisar('sem-projeto', 'A pasta do projeto está indisponível. Volte ao primeiro passo e selecione uma pasta válida.');
          return;
        }
        if (onboarding) {
          try {
            salvarOnboarding('concluido');
          } catch (err) {
            avisar('onboarding', mensagemErro(err));
            return;
          }
        }
        enfileirarPedidoProjeto(rt, {
          texto: String(d.texto).trim().slice(0, 4000),
          modo: d.modo === 'chat' ? 'chat' : d.modo === 'tarefa' || (onboarding && d.modo === 'revisar') ? 'tarefa' : 'auto',
          revisarPrompt: d.revisarPrompt === true || d.modo === 'revisar',
          salaAlvo: String(d.salaAlvo || 'auto'),
          agenteAlvo: d.agenteAlvo ? String(d.agenteAlvo) : ''
        });
        if (onboarding) responder({ t: 'onboardingPedido', ok: true });
      } else if (d.t === 'definirRevisaoPadrao' && typeof d.valor === 'boolean') {
        try {
          config.definirRevisaoPadrao(d.valor);
          persistirConfigDisco();
          snap();
        } catch (err) {
          responder({ t: 'configSalva', ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'pularOnboarding') {
        try {
          salvarOnboarding('pulado');
          responder({ t: 'onboardingPulado', ok: true });
          snap();
        } catch (err) {
          responder({ t: 'onboardingPulado', ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'aprovar') {
        if (typeof d.id === 'number') resolverRevisao(d.id, String(d.prompt ?? '').slice(0, 8000));
      } else if (d.t === 'descartar') {
        if (typeof d.id === 'number') resolverRevisao(d.id, null);
      } else if (d.t === 'parar') {
        const alvos = d.todos ? [...PROJETOS.values()] : [localizarProjeto(idProjeto)];
        for (const rt of alvos) {
          if (!rt) continue;
          cancelarFilaProjeto(rt);
          registrarAtividade(rt, 'Execução interrompida pelo usuário', 'sistema', 'warn');
          send({ t: 'parado', projetoId: rt.id });
        }
        if (d.todos) pararFilhos();
        snap();
      } else if (d.t === 'dormir') {
        const par = localizarAgenteGlobal(String(d.id));
        if (!par || par.ag.papel === 'lider') return;
        descansarAgente(par.rt, par.ag);
      } else if (d.t === 'acordar') {
        const par = localizarAgenteGlobal(String(d.id));
        if (par) acorda(par.rt, par.ag, true);
      } else if (d.t === 'criarProjetoLote') {
        const onboarding = d.onboarding === true;
        try {
          let loteLivre = 0;
          if (onboarding) {
            const ocupados = new Set([...PROJETOS.values()].map(rt => rt.lote));
            while (ocupados.has(loteLivre)) loteLivre++;
          }
          const { id, lote } = criarProjetoLote(onboarding
            ? { ...d, lote: loteLivre, equipeInicial: 'estrutura', criarPasta: d.criarPasta === true }
            : { ...d, criarPasta: false });
          try {
            if (onboarding) salvarOnboarding('pendente');
            sincronizarCidade();
            persistirConfigDisco();
          } catch (err) {
            removerProjeto(id);
            sincronizarCidade();
            throw err;
          }
          const novoRt = PROJETOS.get(id);
          if (novoRt) await atualizarGitInfoProjeto(novoRt);
          snap();
          responder({ t: 'projetoCriado', ok: true, projetoId: id, lote, onboarding });
        } catch (err) {
          responder({ t: 'projetoCriado', ok: false, erro: mensagemErro(err), onboarding });
        }
      } else if (d.t === 'removerProjeto' && d.projetoId) {
        removerProjeto(d.projetoId);
        sincronizarCidade();
        persistirConfigDisco();
        snap();
      } else if (d.t === 'salvarConfigCompleta' && d.cfg && typeof d.cfg === 'object') {
        try {
          config.aplicarConfigCompleta(objetoConfig(d.cfg), CONTAS, validarPastaExistente);
          sincronizarCidade();
          persistirConfigDisco();
          await escanearClisSistema();
          await atualizarGitInfoCidade();
          snap();
          responder({ t: 'configSalva', ok: true });
        } catch (err) {
          responder({ t: 'configSalva', ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'salvarContasIa') {
        const onboarding = d.onboarding === true;
        try {
          config.salvarContasIa(d.contas, d.agentePadrao, CONTAS);
          sincronizarCidade();
          persistirConfigDisco();
          snap();
          responder({ t: 'contasIaAtualizadas', ok: true, total: Object.keys(CONTAS).length, onboarding });
        } catch (err) {
          responder({ t: 'contasIaAtualizadas', ok: false, erro: mensagemErro(err), onboarding });
        }
      } else if (d.t === 'testarConta' && d.conta) {
        responder({ t: 'resultadoTesteConta', onboarding: d.onboarding === true, ...await testarConta(d.conta as Parameters<typeof testarConta>[0]) });
      } else if (d.t === 'testarMcp' && d.mcp) {
        responder({ t: 'resultadoTesteMcp', ...await testarMcp(d.mcp as Parameters<typeof testarMcp>[0]) });
      } else if (d.t === 'verificarIntegracoes') {
        await escanearIntegracoesSistema();
        snap();
      } else if (d.t === 'salvarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        try {
          config.salvarIntegracao(d.provedor, d);
          persistirConfigDisco();
          await escanearIntegracoesSistema();
          snap();
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: true });
        } catch (err) {
          responder({ t: 'integracaoSalva', provedor: d.provedor, ok: false, erro: mensagemErro(err) });
        }
      } else if (d.t === 'desconectarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        config.desconectarIntegracao(d.provedor);
        persistirConfigDisco();
        await escanearIntegracoesSistema();
        snap();
        responder({ t: 'integracaoSalva', provedor: d.provedor, ok: true });
      } else if (d.t === 'testarIntegracao' && ehProvedorIntegracao(d.provedor)) {
        const resultado = await testarIntegracao(d.provedor, d);
        responder({ t: 'resultadoTesteIntegracao', provedor: d.provedor, ...resultado });
      } else if (d.t === 'instalarAgenteCli' && typeof d.id === 'string') {
        instalarAgenteCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }), snap);
      } else if (d.t === 'cancelarInstalacaoCli' && typeof d.id === 'string') {
        cancelarInstalacaoCli(d.id, status => send({ t: 'statusInstalacaoCli', ...status }));
      } else if (d.t === 'escanearClis') {
        const l = await escanearClisSistema();
        snap();
        responder({ t: 'clisEscaneadas', total: l.length });
      } else if (d.t === 'abrirExterno') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        try {
          await abrirPastaNoApp(rt.WD, String(d.app || amb().editorPadrao));
          responder({ t: 'abertoExterno', ok: true, app: d.app });
        } catch (err) {
          responder({ t: 'abertoExterno', ok: false, app: d.app, erro: mensagemErro(err) });
        }
      } else if (d.t === 'criarAgentesMd') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        if (criarAgentesMd(rt)) {
          registrarAtividade(rt, 'Arquivo AGENTS.md criado na raiz do projeto', 'sistema', 'ok');
          snap();
        }
      } else if (d.t === 'gitInit') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        await iniciarGitProjeto(rt);
        registrarAtividade(rt, `Repositório Git inicializado em ${rt.pasta}`, 'sistema', 'ok');
        snap();
      } else if (d.t === 'atualizarGit') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        await atualizarGitInfoProjeto(rt);
        snap();
      } else if (d.t === 'reverterCheckpoint') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        const alvo = await reverterCheckpoint(rt);
        if (!alvo) {
          responder({ t: 'resultadoGit', ok: false, detalhe: 'É necessário ter ao menos 2 commits no repositório para reverter o último checkpoint.' });
          return;
        }
        registrarAtividade(rt, `Checkpoint ${alvo.hash} ("${alvo.msg}") revertido com segurança`, 'sistema', 'warn');
        snap();
        responder({ t: 'resultadoGit', ok: true, detalhe: `Checkpoint ${alvo.hash} revertido com sucesso.` });
      } else if (d.t === 'resetarContadores') {
        resetarContadores();
        snap();
      } else if (d.t === 'limparEstadoProjeto') {
        const rt = localizarProjeto(idProjeto);
        if (!rt) return;
        limparEstadoProjeto(rt);
        registrarAtividade(rt, 'Memória estado.md reiniciada', 'sistema', 'info');
        snap();
      } else if (d.t === 'lerArquivo' && typeof d.caminho === 'string') {
        const arquivo = lerArquivoProjeto(localizarProjeto(idProjeto), d.caminho, raizesBloqueadasProjeto);
        if (arquivo) responder({ t: 'arquivo', ...arquivo });
      } else if (d.t === 'lerArtefato' && typeof d.nome === 'string') {
        const arquivo = lerArtefatoProjeto(localizarProjeto(idProjeto), d.nome, raizesBloqueadasProjeto);
        if (arquivo) responder({ t: 'arquivo', ...arquivo });
      } else if (d.t === 'confirmarAprovacaoComando' && typeof d.approvalId === 'string') {
        const confirmado = aprovacoesCmd.confirmar(d.approvalId);
        if (!confirmado) {
          responder({ t: 'aprovacaoComandoResultado', ok: false, approvalId: d.approvalId, erro: 'Aprovacao invalida, expirada ou ja utilizada.' });
          return;
        }
        responder({
          t: 'aprovacaoComandoResultado',
          ok: true,
          approvalId: confirmado.approvalId,
          projetoId: confirmado.projetoId,
          sessaoId: confirmado.sessaoId,
          origem: confirmado.origem,
          comando: confirmado.comando
        });
      } else if (d.t === 'rejeitarAprovacaoComando' && typeof d.approvalId === 'string') {
        aprovacoesCmd.rejeitar(d.approvalId);
        responder({ t: 'aprovacaoComandoResultado', ok: false, rejeitada: true, approvalId: d.approvalId });
      } else if (d.t === 'executarTerminal' && typeof d.comando === 'string') {
        const rt = d.projetoId
          ? (idProjeto === undefined ? undefined : PROJETOS.get(idProjeto))
          : localizarProjeto('');
        executarTerminal(rt, { comando: d.comando, sessaoId: d.sessaoId, approvalId: d.approvalId }, evento => {
          if (ws.readyState === 1) responder(evento);
        });
      } else if (d.t === 'lerRecursos') {
        responder({ t: 'recursosSistema', ...lerRecursos() });
      } else if (d.t === 'listarNotasMd') {
        const resultado = listarNotasMd(localizarProjeto(idProjeto));
        responder({ t: 'listaNotasMd', tabId: String(d.tabId || ''), ...resultado });
      } else if (d.t === 'lerNotaMd' && typeof d.caminho === 'string') {
        const resultado = lerNotaMd(localizarProjeto(idProjeto), d.caminho);
        responder({ t: 'notaMdConteudo', tabId: String(d.tabId || ''), ...resultado });
      } else if (d.t === 'salvarNotaMd' && typeof d.conteudo === 'string') {
        const resultado = salvarNotaMd(localizarProjeto(idProjeto), { caminho: d.caminho, nome: d.nome, conteudo: d.conteudo });
        responder({ t: 'notaMdSalva', tabId: String(d.tabId || ''), ...resultado });
      } else if (d.t === 'buscarSessoes') {
        responder({ t: 'resultadoBuscaSessoes', termo: String(d.termo || ''), itens: buscarSessoesCidade(PROJETOS.values(), d.termo) });
      } else if (d.t === 'definirManterAtivo') {
        config.definirManterAtivo(d.valor);
        persistirConfigDisco();
        snap();
      } else if (d.t === 'atualizarProjeto' && d.projetoId) {
        try {
          const projetoId = atualizarProjeto({ ...d, projetoId: d.projetoId });
          sincronizarCidade();
          persistirConfigDisco();
          await atualizarGitInfoCidade();
          snap();
          responder({ t: 'configSalva', ok: true, projetoId });
        } catch (err) {
          responder({ t: 'configSalva', ok: false, projetoId: d.projetoId, erro: mensagemErro(err) });
        }
      } else if (d.t === 'resetarEstadoLimpo') {
        try {
          await resetarEstadoLimpo();
          snap();
          responder({ t: 'estadoResetado', ok: true });
        } catch (err) {
          responder({ t: 'estadoResetado', ok: false, erro: mensagemErro(err) });
        }
      }
    });
  };
}
