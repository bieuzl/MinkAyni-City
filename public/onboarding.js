export function criarOnboarding({ $, enviar, vincularSeletorPasta, conectarCli, focarProjeto }) {
  const modal = $('modal-onboarding');
  const form = $('onboarding-form');
  const erro = $('onboarding-erro');
  const caminho = $('onboarding-pasta');
  const nome = $('onboarding-nome');
  const seletor = $('onboarding-cli-id');
  const status = $('onboarding-cli-status');
  const texto = $('onboarding-texto');
  const avancar = $('onboarding-avancar');
  const pular = $('onboarding-pular');
  const etapas = ['projeto', 'cli', 'pedido'];
  const titulos = ['Seu primeiro projeto', 'Conecte uma CLI de IA', 'Faça seu primeiro pedido'];
  let inicializado = false;
  let etapa = 0;
  let projetoId = '';
  let ctx = { projetos: [], clis: [], contas: [] };
  let pendente = '';
  let escaneando = false;
  let cliEmTeste;
  let testeId = 0;

  vincularSeletorPasta('onboarding-escolher', 'onboarding-pasta', 'onboarding-erro');

  function renderizar() {
    const projeto = ctx.projetos.find(p => p.id === projetoId);
    const atual = projeto || ctx.projetos.find(p => p.id === ctx.projetoAtivoId);
    const usarProjeto = $('onboarding-usar-projeto');
    usarProjeto.hidden = !atual?.pastaValida;
    usarProjeto.textContent = atual ? `Usar ${atual.nome}` : '';
    usarProjeto.disabled = Boolean(pendente);
    nome.required = caminho.required = etapa === 0;
    $('onboarding-voltar').hidden = etapa === 0;
    $('onboarding-voltar').disabled = Boolean(pendente);
    $('onboarding-pular-cli').hidden = etapa !== 1 || ctx.iaConectada;
    $('onboarding-pular-cli').disabled = Boolean(pendente && pendente !== 'testar');
    $('onboarding-title').textContent = titulos[etapa];
    $('onboarding-progresso').textContent = `Passo ${etapa + 1} de ${etapas.length}`;
    etapas.forEach((id, i) => { $(`onboarding-${id}`).hidden = i !== etapa; });

    if (etapa === 1) {
      const anterior = seletor.value;
      const instaladas = ctx.clis.filter(cli => cli.instalado);
      const opcoes = ctx.clis.map(cli => {
        const sufixo = cli.instalado ? (cli.versao || 'Detectada') : 'Não encontrada';
        const opcao = new Option(`${cli.nome} · ${sufixo}`, cli.id);
        opcao.disabled = !cli.instalado;
        return opcao;
      });
      if (!instaladas.length) opcoes.unshift(new Option('Nenhuma CLI disponível', ''));
      seletor.replaceChildren(...opcoes);
      seletor.value = (instaladas.find(cli => cli.id === anterior) || instaladas[0])?.id || '';
      seletor.disabled = Boolean(pendente);
      $('onboarding-scan').disabled = Boolean(pendente) || escaneando;
      const conectadas = ctx.contas.filter(c => c.pronta).map(c => c.nome);
      status.textContent = escaneando ? 'Procurando CLIs no computador…'
        : pendente ? 'Verificando o executável e salvando a conexão…'
        : conectadas.length ? `Conectada no Ayllu · ${conectadas.join(', ')}`
        : instaladas.length ? 'Executável detectado. A autenticação depende da sessão da CLI.'
        : 'Nenhuma CLI encontrada. Você pode continuar e conectar uma depois.';
    }

    $('onboarding-pedido-ajuda').textContent = ctx.iaConectada
      ? `O Diretor Geral vai receber o pedido em ${projeto?.nome || 'seu projeto'}.`
      : 'Conecte uma IA para enviar o pedido ou termine agora e faça isso depois.';
    avancar.textContent = etapa === 0 ? 'Criar projeto'
      : etapa === 1 ? (ctx.iaConectada ? 'Continuar' : 'Testar e conectar')
      : 'Enviar pedido';
    avancar.disabled = Boolean(pendente) ||
      (etapa === 1 && !ctx.iaConectada && !seletor.value) ||
      (etapa === 2 && (!ctx.iaConectada || !texto.value.trim()));
    pular.disabled = Boolean(pendente && pendente !== 'testar');
    pular.textContent = etapa === 2 ? 'Terminar sem enviar' : 'Pular onboarding';
  }

  function mudarEtapa(nova) {
    etapa = nova;
    erro.textContent = '';
    renderizar();
    $('onboarding-title').focus();
  }

  function abrir(retomar = false) {
    if (modal.open) return;
    form.reset();
    const ativo = ctx.projetos.find(p => p.id === ctx.projetoAtivoId && p.pastaValida);
    projetoId = ativo?.id || '';
    mudarEtapa(retomar && ativo ? (ctx.iaConectada ? 2 : 1) : 0);
    modal.showModal();
    $('onboarding-title').focus();
  }

  function pedir(acao, dados) {
    erro.textContent = '';
    if (!enviar(dados)) {
      erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
      return false;
    }
    pendente = acao;
    renderizar();
    return true;
  }

  function pularOnboarding() {
    if (!pendente || pendente === 'testar') pedir('pular', { t: 'pularOnboarding' });
  }

  modal.addEventListener('cancel', e => {
    e.preventDefault();
    pularOnboarding();
  });
  pular.addEventListener('click', pularOnboarding);
  $('onboarding-voltar').addEventListener('click', () => mudarEtapa(etapa - 1));
  $('onboarding-usar-projeto').addEventListener('click', () => {
    projetoId ||= ctx.projetoAtivoId;
    mudarEtapa(1);
  });
  $('onboarding-pular-cli').addEventListener('click', () => {
    pendente = '';
    mudarEtapa(2);
  });
  $('onboarding-scan').addEventListener('click', () => {
    escaneando = enviar({ t: 'escanearClis' });
    if (!escaneando) erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
    renderizar();
  });
  form.querySelectorAll('[data-pedido]').forEach(btn => {
    btn.addEventListener('click', () => {
      texto.value = btn.dataset.pedido;
      renderizar();
      texto.focus();
    });
  });
  texto.addEventListener('input', renderizar);
  seletor.addEventListener('change', renderizar);

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (avancar.disabled) return;
    if (etapa === 0) {
      pedir('projeto', {
        t: 'criarProjetoLote', onboarding: true, nome: nome.value.trim(), pasta: caminho.value.trim(),
        criarPasta: $('onboarding-criar-pasta').checked
      });
    } else if (etapa === 1 && ctx.iaConectada) {
      mudarEtapa(2);
    } else if (etapa === 1) {
      cliEmTeste = ctx.clis.find(cli => cli.id === seletor.value && cli.instalado);
      if (cliEmTeste) pedir('testar', {
        t: 'testarConta', onboarding: true,
        conta: { id: `onboarding-${++testeId}`, adapter: 'cli', comando: cliEmTeste.comando }
      });
    } else {
      pedir('pedido', {
        t: 'comando', onboarding: true, projetoId, texto: texto.value.trim(), modo: 'revisar'
      });
    }
  });

  function atualizar(snapshot) {
    ctx = snapshot;
    if (!inicializado) {
      inicializado = true;
      if (ctx.estado === 'pendente' || (ctx.estado === null && !ctx.projetos.length && !ctx.contas.length)) {
        abrir(ctx.estado === 'pendente');
      }
    }
    if (modal.open) renderizar();
  }

  function receber(m) {
    if (m.t === 'clisEscaneadas') {
      escaneando = false;
      if (modal.open) renderizar();
      return false;
    }
    const acao = {
      projetoCriado: 'projeto', resultadoTesteConta: 'testar', contasIaAtualizadas: 'conectar',
      onboardingPedido: 'pedido', onboardingPulado: 'pular'
    }[m.t];
    if (!acao || (!m.onboarding && acao !== 'pedido' && acao !== 'pular')) return false;
    if (!modal.open || pendente !== acao) return true;
    if (acao === 'testar' && m.id !== `onboarding-${testeId}`) return true;
    pendente = '';
    if (!m.ok) {
      erro.textContent = m.erro || m.detalhe || 'Não foi possível avançar. Tente novamente.';
    } else if (acao === 'projeto') {
      projetoId = m.projetoId;
      focarProjeto(projetoId);
      mudarEtapa(1);
    } else if (acao === 'testar') {
      if (conectarCli(cliEmTeste)) pendente = 'conectar';
      else erro.textContent = 'Não foi possível salvar a conexão. Tente novamente.';
    } else if (acao === 'conectar') {
      mudarEtapa(2);
    } else {
      modal.close();
      if (acao === 'pedido') focarProjeto(projetoId);
    }
    if (modal.open) renderizar();
    return true;
  }

  function desconectar() {
    if (!modal.open || (!pendente && !escaneando)) return;
    pendente = '';
    escaneando = false;
    erro.textContent = 'A conexão com o Ayllu caiu. Tente novamente em instantes.';
    renderizar();
  }

  return { abrir, atualizar, receber, desconectar };
}
