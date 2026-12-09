export const PORTES_VALIDOS = new Set(['estudio', 'agencia', 'sede']);

export const DIRETRIZES_SETOR = {
  core: 'Diretrizes Técnicas do Setor (Engenharia Core): Priorize arquitetura modular, contratos claros entre módulos e tratamento explícito de erros.',
  frontend: 'Diretrizes Técnicas do Setor (Produto & UI): Construa interfaces semânticas, responsivas, acessíveis (WCAG AA) e com estados visuais bem definidos.',
  dados: 'Diretrizes Técnicas do Setor (Arquitetura & Dados): Valide entradas nas fronteiras, preserve idempotência e proteja contra injeção e path traversal.',
  qa: 'Diretrizes Técnicas do Setor (Qualidade & Verificação): Inspecione casos de borda, condições de corrida, vazamento de recursos e aderência ao pedido.',
  devops: 'Diretrizes Técnicas do Setor (Infra & Segurança): Endureça execuções locais (127.0.0.1, shell: false) e mantenha automações reprodutíveis.',
  entrega: 'Diretrizes Técnicas do Setor (Integração & Releases): Mantenha entregas coesas, changelogs objetivos e verificações limpas de build.',
  prompt: 'Diretrizes Técnicas do Setor (Prompt & Escopo): Converta objetivos em especificações acionáveis listando arquivos impactados e critérios de aceite.'
};

export function gerarSalasPorPorte(porte = 'sede') {
  if (porte === 'estudio') {
    return [
      { id: 'copa', nome: 'Café & Copa', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
      { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
      { id: 'lounge', nome: 'Descanso & Lounge', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
      { id: 'core', nome: 'Estúdio Full-Stack & QA', caminho: '/Estúdio/Engenharia', tipo: 'trabalho', linha: 1, col: 1 }
    ];
  }
  if (porte === 'agencia') {
    return [
      { id: 'copa', nome: 'Copa Gourmet', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
      { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
      { id: 'frontend', nome: 'Produto, Prompt & UI', caminho: '/Agência/Produto-UI', tipo: 'trabalho', linha: 0, col: 2 },
      { id: 'lounge', nome: 'Lounge & Dormitório', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
      { id: 'core', nome: 'Engenharia & API', caminho: '/Agência/Engenharia', tipo: 'trabalho', linha: 1, col: 1 },
      { id: 'qa', nome: 'Qualidade & Releases', caminho: '/Agência/Qualidade-QA', tipo: 'trabalho', linha: 1, col: 2 }
    ];
  }
  return [
    { id: 'copa', nome: 'Copa', caminho: '/Comum/Copa', tipo: 'copa', linha: 0, col: 0 },
    { id: 'presidencia', nome: 'Sala do Diretor Geral', caminho: '/Executivo/Presidência', tipo: 'exclusiva-lider', linha: 0, col: 1 },
    { id: 'prompt', nome: 'Prompt & Escopo', caminho: '/Escritório/Prompt-Escopo', tipo: 'trabalho', linha: 0, col: 2 },
    { id: 'core', nome: 'Engenharia - Core', caminho: '/Escritório/Engenharia-Core', tipo: 'trabalho', linha: 0, col: 3 },
    { id: 'frontend', nome: 'Produto - Interface & UI', caminho: '/Escritório/Produto-UI', tipo: 'trabalho', linha: 0, col: 4 },
    { id: 'lounge', nome: 'Lounge & Dormitório', caminho: '/Comum/Dormitório', tipo: 'dormitorio', linha: 1, col: 0 },
    { id: 'qa', nome: 'Qualidade & Verificação', caminho: '/Escritório/Qualidade-QA', tipo: 'trabalho', linha: 1, col: 1 },
    { id: 'dados', nome: 'Arquitetura & Dados', caminho: '/Escritório/Dados-API', tipo: 'trabalho', linha: 1, col: 2 },
    { id: 'entrega', nome: 'Integração & Releases', caminho: '/Escritório/Releases', tipo: 'trabalho', linha: 1, col: 3 },
    { id: 'devops', nome: 'Infra & Segurança', caminho: '/Escritório/Infra-Sec', tipo: 'trabalho', linha: 1, col: 4 }
  ];
}

export function gerarEquipePorPorte(porte = 'sede', prefixoId = 'p0', contaA = 'A', contaB = 'B') {
  const pid = (s: string) => `${prefixoId}_${s}`;
  if (porte === 'estudio') {
    return [
      { id: pid('lider'), nome: 'Diretor do Estúdio', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene entregas enxutas e diretas neste estúdio.', visual: { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#b45309', estilo: 3, acessorio: 'gravata' } },
      { id: pid('pe'), nome: 'Líder de Escopo', papel: 'engenheiro-de-prompt', sala: 'core', conta: contaA, limite: 2200, resetMin: 2, promptSistema: 'Converta o pedido em um plano enxuto e acionável. Responda apenas com o prompt.', visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c3aed', estilo: 1, acessorio: 'oculos' } },
      { id: pid('dev1'), nome: 'Dev Full-Stack I', papel: 'codador', sala: 'core', conta: contaA, limite: 900, resetMin: 1, promptSistema: 'Construa código completo, limpo e pragmático.', visual: { pele: '#c6865c', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'headset' } },
      { id: pid('dev2'), nome: 'Dev Full-Stack II', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Assuma o bastão mantendo simplicidade e velocidade.', visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#059669', estilo: 2, acessorio: 'oculos' } },
      { id: pid('qa1'), nome: 'Inspetor QA', papel: 'revisor', sala: 'core', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Valide casos de borda rapidamente.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#0d9488', estilo: 1, acessorio: 'nenhum' } }
    ];
  }
  if (porte === 'agencia') {
    return [
      { id: pid('lider'), nome: 'Diretor Executivo', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene produto, engenharia e qualidade da agência.', visual: { pele: '#e0ac82', cabelo: '#1f1b18', camisa: '#1d4ed8', estilo: 0, acessorio: 'gravata' } },
      { id: pid('pe'), nome: 'Estrategista de Prompt', papel: 'engenheiro-de-prompt', sala: 'frontend', conta: contaA, limite: 2400, resetMin: 2, promptSistema: 'Estruture especificações técnicas claras de produto e engenharia. Responda apenas com o prompt.', visual: { pele: '#f6d2b8', cabelo: '#6e3b23', camisa: '#9333ea', estilo: 2, acessorio: 'oculos' } },
      { id: pid('ui1'), nome: 'Tech Designer UI', papel: 'codador', sala: 'frontend', conta: contaA, limite: 1400, resetMin: 1, promptSistema: 'Desenvolva interfaces refinadas, responsivas e acessíveis.', visual: { pele: '#f1c29b', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' } },
      { id: pid('ui2'), nome: 'Eng. Frontend', papel: 'codador', sala: 'frontend', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Implemente componentes modulares e interações fluidas.', visual: { pele: '#c6865c', cabelo: '#1a1718', camisa: '#0284c7', estilo: 1, acessorio: 'headset' } },
      { id: pid('dev1'), nome: 'Eng. Backend Alfa', papel: 'codador', sala: 'core', conta: contaA, limite: 900, resetMin: 1, promptSistema: 'Implemente APIs, regras de negócio e persistência seguras.', visual: { pele: '#8d5534', cabelo: '#181516', camisa: '#2563eb', estilo: 0, acessorio: 'oculos' } },
      { id: pid('dev2'), nome: 'Eng. Backend Beta', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Continue implementações backend preservando contratos e segurança.', visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#059669', estilo: 3, acessorio: 'bigode' } },
      { id: pid('dev3'), nome: 'Integrador de Sistemas', papel: 'codador', sala: 'core', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Una frontend, APIs e automações sem regressões.', visual: { pele: '#e0ac82', cabelo: '#2c221e', camisa: '#e11d48', estilo: 1, acessorio: 'headset' } },
      { id: pid('qa1'), nome: 'Analista QA', papel: 'revisor', sala: 'qa', conta: contaA, limite: 2000, resetMin: 1, promptSistema: 'Verifique qualidade funcional, acessibilidade e segurança.', visual: { pele: '#f6d2b8', cabelo: '#d49b38', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' } },
      { id: pid('qa2'), nome: 'Guardião de Release', papel: 'revisor', sala: 'qa', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Audite prontidão de entrega e casos extremos.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#ea580c', estilo: 3, acessorio: 'headset' } }
    ];
  }
  return [
    { id: pid('lider'), nome: 'Diretor Geral', papel: 'lider', sala: 'presidencia', conta: contaA, limite: 0, resetMin: 60, promptSistema: 'Coordene os esquadrões mantendo foco estrito no objetivo principal do projeto.', visual: { pele: '#f1c29b', cabelo: '#2c221e', camisa: '#d97724', estilo: 0, acessorio: 'gravata' } },
    { id: pid('pe'), nome: 'Arquiteto de Prompt', papel: 'engenheiro-de-prompt', sala: 'prompt', conta: contaA, limite: 2400, resetMin: 2, promptSistema: 'Reescreva o pedido como especificação técnica clara e acionável. Responda apenas com o prompt final.', visual: { pele: '#e0ac82', cabelo: '#4a2e1b', camisa: '#7c4dff', estilo: 1, acessorio: 'oculos' } },
    { id: pid('pauta'), nome: 'Curador de Escopo', papel: 'engenheiro-de-prompt', sala: 'prompt', conta: contaB, limite: 2400, resetMin: 2, promptSistema: 'Transforme o pedido em requisitos claros e critérios de aceite concisos. Responda apenas com o prompt.', visual: { pele: '#f6d2b8', cabelo: '#8c4a27', camisa: '#3b82f6', estilo: 2, acessorio: 'headset' } },
    { id: pid('dev1'), nome: 'Dev Alfa', papel: 'codador', sala: 'core', conta: contaA, limite: 600, resetMin: 1, promptSistema: 'Escreva código limpo, modular, seguro e sem dependências desnecessárias.', visual: { pele: '#c6865c', cabelo: '#1a1718', camisa: '#2563eb', estilo: 0, acessorio: 'oculos' } },
    { id: pid('dev2'), nome: 'Dev Beta', papel: 'codador', sala: 'core', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Continue o trabalho com atenção ao contexto recebido no bastão.', visual: { pele: '#f1c29b', cabelo: '#5c3824', camisa: '#059669', estilo: 3, acessorio: 'bigode' } },
    { id: pid('dev3'), nome: 'Integrador Core', papel: 'codador', sala: 'core', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Garanta integração coesa entre módulos e tratamento de erros.', visual: { pele: '#8d5534', cabelo: '#181516', camisa: '#e11d48', estilo: 1, acessorio: 'headset' } },
    { id: pid('ui1'), nome: 'Designer de UI', papel: 'codador', sala: 'frontend', conta: contaA, limite: 1500, resetMin: 1, promptSistema: 'Priorize hierarquia visual clara, responsividade e acessibilidade WCAG.', visual: { pele: '#f6d2b8', cabelo: '#b4532a', camisa: '#db2777', estilo: 2, acessorio: 'oculos' } },
    { id: pid('ui2'), nome: 'Dev Frontend', papel: 'codador', sala: 'frontend', conta: contaB, limite: 1800, resetMin: 1, promptSistema: 'Construa componentes HTML/CSS/JS semânticos e rápidos.', visual: { pele: '#e0ac82', cabelo: '#221d24', camisa: '#0284c7', estilo: 0, acessorio: 'nenhum' } },
    { id: pid('qa1'), nome: 'Verificador QA', papel: 'revisor', sala: 'qa', conta: contaA, limite: 2000, resetMin: 1, promptSistema: 'Verifique bugs de borda, segurança e aderência ao pedido.', visual: { pele: '#f1c29b', cabelo: '#d49b38', camisa: '#16a34a', estilo: 2, acessorio: 'oculos' } },
    { id: pid('qa2'), nome: 'Caçador de Bugs', papel: 'revisor', sala: 'qa', conta: contaB, limite: 2000, resetMin: 1, promptSistema: 'Inspecione falhas lógicas, vazamentos de estado e segurança.', visual: { pele: '#9c623e', cabelo: '#1a1718', camisa: '#ea580c', estilo: 3, acessorio: 'headset' } },
    { id: pid('db1'), nome: 'Arquiteto de Dados', papel: 'codador', sala: 'dados', conta: contaA, limite: 1800, resetMin: 2, promptSistema: 'Modele esquemas de dados, contratos de API e validações.', visual: { pele: '#e0ac82', cabelo: '#3b2820', camisa: '#4f46e5', estilo: 1, acessorio: 'bigode' } },
    { id: pid('db2'), nome: 'Engenheiro de API', papel: 'codador', sala: 'dados', conta: contaB, limite: 1800, resetMin: 2, promptSistema: 'Implemente rotas HTTP/WebSocket seguras e idempotentes.', visual: { pele: '#f6d2b8', cabelo: '#2c221e', camisa: '#0d9488', estilo: 0, acessorio: 'nenhum' } },
    { id: pid('rel1'), nome: 'Maestro de PRs', papel: 'codador', sala: 'entrega', conta: contaA, limite: 2000, resetMin: 2, promptSistema: 'Documente mudanças claramente e estruture scripts de release.', visual: { pele: '#c6865c', cabelo: '#1f1b18', camisa: '#9333ea', estilo: 3, acessorio: 'oculos' } },
    { id: pid('sec1'), nome: 'Guardião de Infra', papel: 'codador', sala: 'devops', conta: contaB, limite: 2000, resetMin: 2, promptSistema: 'Endureça configurações, automações e observabilidade local.', visual: { pele: '#f1c29b', cabelo: '#6e3b23', camisa: '#0f766e', estilo: 2, acessorio: 'headset' } }
  ];
}
