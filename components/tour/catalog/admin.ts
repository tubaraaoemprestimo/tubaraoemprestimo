import type { TourGuide, TourStep, TourWindow } from '../types';
import { must, step, when, win } from './helpers';

const base = { version: 1, area: 'admin' as const };

const guide = (id: string, module: string, name: string, path: string, contexts: string[], steps: TourStep[], windows?: TourWindow[], extra: Partial<TourGuide> = {}): TourGuide =>
  ({ ...base, id, module, name, path, contexts, steps, ...(windows ? { windows } : {}), ...extra });

const ABERTURA: TourGuide[] = [
  {
    ...base, id: 'admin.visao-geral', module: 'Comece por aqui', name: 'Visão geral do painel', path: 'Qualquer tela', contexts: [], overview: true,
    steps: [
      when('admin.menu', 'menu', 'Menu por assunto', 'Principal reúne cadastros, contratos e solicitações. Abaixo ficam as centrais de finanças, comunicação, análises, segurança e IA.', { keepScroll: true }),
      when('admin.avisos', 'avisos', 'Ajuda e avisos', 'O sino mostra o que chegou para a equipe. O botão ao lado abre esta ajuda em qualquer tela.'),
      step('dia', 'Operação do dia', 'O Dashboard mostra as cobranças do dia, os vencimentos e os atrasos. É um bom começo para decidir as prioridades.'),
      step('pessoas', 'Pessoas e pedidos', 'Clientes guarda as fichas. Solicitações traz os pedidos em análise. Contratos cuida do que já foi aprovado.'),
      step('centrais', 'Centrais com abas', 'Cada central junta tarefas parecidas em abas. O guia muda conforme a aba aberta.'),
      step('proximo', 'Por onde continuar', 'Abra o Dashboard e use a ajuda de lá. Depois siga para Solicitações, se houver pedidos esperando análise.'),
    ],
  },
  guide('admin.painel', 'Principal', 'Dashboard, modo Padrão', 'Menu, Dashboard', ['admin.painel.standard'], [
    when('admin.painel.modos', 'modos', 'Dois modos de leitura', 'Padrão foca a rotina e as solicitações. KPIs Avançados mostra tendências e metas. Trocar o modo não muda nenhum dado.'),
    when('admin.painel.cartoes', 'hoje', 'Operação de hoje', 'Confira a data e compare o que há para cobrar, o que vence, o que atrasou e o que foi recebido no dia.'),
    when('admin.painel.atrasos', 'atrasos', 'Contratos em atraso', 'A lista ajuda a priorizar contatos. O botão de cobrança de cada linha envia mensagem de verdade ao cliente.'),
    when('admin.painel.solicitacoes', 'solicitacoes', 'Pedidos recentes', 'Confira tipo, valor e situação. Abrir um pedido mostra a análise completa.'),
    when('admin.painel.graficos', 'graficos', 'Volume e clientes novos', 'Use os eixos para saber o mês e a unidade. Os dois gráficos medem coisas diferentes.'),
    when('admin.painel.central', 'central', 'Central do dia', 'Abre as filas de trabalho em uma tela própria. O painel continua aqui e você volta por um botão.', { recurso: ['central'] }),
  ], [
    win('analise', 'Análise da solicitação', 'Reúne documentos e dados do pedido. Aprovar pode liberar saldo ao cliente e reprovar encerra o pedido. Confira tudo antes de usar esses botões.'),
    win('imagem', 'Visualizador de documentos', 'Abre a foto ou o PDF em tela cheia, com ampliação. Feche para voltar à análise.'),
    win('avisos', 'Painel de avisos', 'O sino abre a lista de avisos da equipe. Tocar em um aviso pode levar à tela relacionada.'),
  ]),
  guide('admin.painel-mais', 'Principal', 'Dashboard, contrapropostas e atividade', 'Menu, Dashboard, modo Padrão', ['admin.painel.standard'], [
    when('admin.painel.totais', 'contrapropostas', 'Contrapropostas', 'Mostra quantas propostas foram enviadas, quantas foram aceitas e quanto tempo os clientes levam para responder.'),
    when('admin.painel.atividade', 'atividade', 'Feed de atividade', 'Mostra os últimos acontecimentos do sistema. Use para confirmar se algo que você fez já foi registrado.'),
  ]),
  guide('admin.kpis', 'Principal', 'Dashboard, KPIs avançados', 'Menu, Dashboard, KPIs Avançados', ['admin.painel.advanced'], [
    when('admin.painel.cartoes', 'hoje', 'A operação do dia continua aqui', 'Os cartões do dia ficam no topo nos dois modos. Os indicadores abaixo olham períodos maiores.'),
    when('admin.painel.indicadores', 'carteira', 'Indicadores da carteira', 'Compare emprestado, recebido, clientes e inadimplência. A variação ao lado indica a direção, não a causa.'),
    when('admin.painel.tendencias', 'tendencias', 'Volume e projeção', 'O primeiro gráfico mostra valores já registrados. A projeção vem das metas definidas em Configurações.'),
    when('admin.painel.funil', 'funil', 'Funil, situação e clientes', 'O funil mostra quantos pedidos avançam em cada etapa. Os outros quadros separam contratos por situação e o crescimento da base.'),
    when('admin.painel.metas', 'metas', 'Meta e realizado', 'Compare o alcançado com a meta do mês. As metas são definidas em Configurações, aba Metas.'),
    when('admin.painel.central', 'central', 'Central do dia', 'Abre as filas de trabalho em uma tela própria. O painel continua aqui e você volta por um botão.', { recurso: ['central'] }),
  ]),
  guide('admin.central-dia', 'Principal', 'Central do dia', 'Menu, Dashboard, botão Central do dia', ['admin.painel.central'], [
    must('admin.central.filtros', 'filtros', 'Dia, pessoa e busca', 'Abre em Hoje. Minha fila mostra o que está com você e Equipe mostra tudo. Filas marcadas “agora” não mudam com a data.'),
    must('admin.central.cartoes', 'cartoes', 'Cada cartão conta uma coisa', 'Toque para ver a lista exata daquele número. Em “O que conta” está o critério. Conversas, parcelas e compromissos nunca são somados.'),
    when('admin.central.lista', 'lista', 'Abra no lugar certo', 'Cada linha leva à conversa, à ficha ou ao módulo original. Abrir um item não envia mensagem, não cobra e não troca o atendente.'),
    step('promessas', 'Promessa não é pagamento', 'O valor prometido fica separado do previsto e do recebido. Prazo vencido vai para conferência e ninguém é marcado sozinho.', undefined, { recurso: ['promessas'] }),
  ], [
    win('promessa', 'Registrar e acompanhar promessa', 'Escolha contrato, recorrência, valor, data e responsável. O registro acompanha o combinado. A cobrança e o vencimento continuam como estão.', { recurso: ['promessas'] }),
    win('protocolo', 'Protocolo do cliente', 'Responda, peça informação, transfira ou resolva. O cliente lê a resposta no aplicativo. O que é só da equipe vai em Anotações internas.', { recurso: ['cliente'] }),
    win('retorno', 'Retorno agendado', 'Lembrete interno com data, responsável e prioridade. Não é promessa de pagamento e não envia mensagem.', { recurso: ['cliente'] }),
  ], { recurso: ['central'] }),
];

const CADASTROS: TourGuide[] = [
  guide('admin.clientes', 'Principal', 'Gestão de clientes', 'Menu, Clientes', ['admin.clientes'], [
    must('admin.clientes.filtros', 'filtros', 'Grupos e filtros', 'O primeiro grupo usa a situação real dos contratos, o segundo o bloqueio e o terceiro a origem. Eles se somam e podem esconder resultados.'),
    must('admin.clientes.situacao', 'situacao', 'Acesso, ativação e cadastro', 'Filtra por último acesso ao aplicativo, situação do convite e dados que faltam. Convite gerado não quer dizer enviado.'),
    must('admin.clientes.busca', 'busca', 'Encontre a ficha', 'Procure por nome, CPF ou telefone. A busca respeita os filtros que estiverem ativos.'),
    must('admin.clientes.entrada', 'entrada', 'Entrada e saída de cadastros', 'Aqui ficam o cadastro pelo WhatsApp, a importação de contatos, o CSV, a sincronização e a limpeza de importados. A limpeza remove cadastros.'),
    must('admin.clientes.lista', 'lista', 'Ações da ficha', 'Confira o nome antes de agir. Cada linha tem a ficha completa. Mais ações leva a WhatsApp, contratos, comprovantes, protocolos e retornos.'),
    when('admin.clientes.mais', 'mais', 'Mais registros', 'A lista mostra uma parte de cada vez. O botão no fim carrega o restante.'),
  ], [
    win('atalhos', 'Mais ações', 'Abre o lugar certo já no cliente escolhido. Abrir o WhatsApp não envia mensagem nem muda quem atende.'),
    win('duplicidades', 'Possíveis duplicidades', 'Mostra pares com indícios em comum para uma pessoa conferir. Nenhum cadastro é unido por aqui.', { recurso: ['cliente'] }),
    win('ficha', 'Ficha completa', 'Reúne cadastro, contratos, resumo financeiro, conversas e linha do tempo. A consulta externa de dados tem custo e só acontece se você pedir.'),
    win('mensagem', 'Enviar WhatsApp', 'Envia uma mensagem real ao número do cadastro. Confira o nome e o telefone antes.'),
    win('pre-aprovado', 'Crédito pré-aprovado', 'Avisa o cliente sobre um limite. A oferta aparece no aplicativo dele assim que é enviada.'),
    win('taxas', 'Taxas personalizadas', 'Quando ligadas, valem no lugar das taxas gerais só para este cliente. Desligadas, volta a taxa geral.'),
    win('oferta', 'Oferta de parcelamento', 'Define valor, recorrências, taxa e validade. Confira o resumo calculado antes de salvar.'),
    win('editar', 'Editar cliente', 'Altera dados de contato e endereço. Telefone e e-mail são usados em cobranças e no acesso ao aplicativo.'),
    win('acesso', 'Criar acesso', 'Cria o login do cliente com uma senha provisória. Oriente a pessoa a trocar a senha no primeiro uso.'),
    win('historico', 'Histórico do cliente', 'Mostra pedidos e contratos anteriores para consulta.'),
    win('onboarding', 'Cadastrar via WhatsApp', 'O sistema envia as perguntas ao número informado e monta o cadastro com as respostas.'),
    win('risco', 'Bloquear, excluir e limpar', 'Bloquear impede o uso da conta. Excluir apaga o cadastro. São ações diferentes, com confirmação própria, e o guia não aciona nenhuma.'),
    win('mapa', 'Ver no mapa', 'Abre a localização de um endereço da ficha. Evite usar com outras pessoas vendo a tela.'),
  ]),
  guide('admin.contratos', 'Principal', 'Contratos da equipe', 'Menu, Contratos', ['admin.contratos'], [
    must('admin.contratos.filtros', 'filtros', 'Localize o contrato', 'Combine a busca com situação e tipo. Empréstimos e serviços aparecem separados pelos botões.'),
    must('admin.contratos.modalidade', 'modalidade', 'Modalidade', 'Restringe a lista a um produto. O número ao lado mostra quantos contratos restaram.'),
    when('admin.contratos.comprovantes', 'comprovantes', 'Comprovantes esperando você', 'Mostra arquivos enviados por clientes que ainda não foram conferidos. A cobrança só muda depois da análise.'),
    when('admin.contratos.lista', 'lista', 'Leia cada contrato', 'Compare o valor restante, o próximo vencimento e a situação. O detalhe traz as cobranças uma a uma.'),
  ], [
    win('detalhes', 'Detalhes do contrato', 'Mostra as cobranças, os pagamentos e a ficha do cliente. Confira se o contrato aberto é o que você procura.'),
    win('aprovar-comprovante', 'Conferir comprovante', 'O arquivo não dá baixa. Conferir procura o pagamento na InfinitePay e só muda o contrato se o valor for exato.'),
    win('validar-comprovante', 'Validar comprovante', 'Compare o arquivo com a cobrança. A baixa depende da confirmação da InfinitePay. Rejeitar devolve a pendência ao cliente.'),
    win('editar', 'Editar contrato', 'Altera valor da recorrência, vencimento e observações. As cobranças seguintes usam os novos dados.'),
  ]),
  guide('admin.solicitacoes', 'Principal', 'Histórico de solicitações', 'Menu, Solicitações', ['admin.solicitacoes'], [
    must('admin.solicitacoes.etapas', 'etapas', 'Etapa do pedido', 'Em Análise pede sua atenção. Aguardando Aceite depende do cliente. Aceitas ainda precisam ser ativadas.'),
    must('admin.solicitacoes.servicos', 'servicos', 'Tipo de serviço', 'Filtra por modalidade. O botão Celulares leva a outro módulo, com propostas próprias.'),
    must('admin.solicitacoes.lista', 'lista', 'Abra o pedido certo', 'Confira cliente, valor e situação. Marcar linhas seleciona pessoas para uma mensagem em grupo.'),
    must('admin.solicitacoes.lote', 'lote', 'Exportar e disparar', 'Exportar CSV só baixa a lista. Disparo em Massa envia mensagens reais a todos os selecionados.'),
  ], [
    win('analise', 'Análise da solicitação', 'Reúne documentos, risco e valores. Com documento adicional pendente, a aprovação fica bloqueada até a conferência dele.'),
    win('aprovar', 'Aprovar empréstimo', 'Define valor liberado, taxa, frequência e recorrências. O cliente recebe a proposta e precisa aceitar.'),
    win('ativar', 'Ativar contrato', 'Transforma o pedido aceito em contrato, com vencimentos e cobranças. Confira datas e valores com cuidado.'),
    win('pedir-documento', 'Solicitar documento', 'Escreva exatamente o que falta. O cliente recebe o aviso e o pedido fica aguardando.'),
    win('comprovante', 'Comprovante de transferência', 'Anexa o comprovante do valor enviado. O cliente é avisado e pode abrir o arquivo.'),
    win('enviar-acesso', 'Enviar acesso ao aplicativo', 'Cria ou atualiza o login e envia os dados por WhatsApp ao cliente.'),
    win('disparo', 'Disparo em massa', 'Revise o público, o texto e a prévia. Depois do envio, as mensagens não podem ser recolhidas.'),
    win('excluir', 'Excluir solicitação', 'Remove o pedido de forma definitiva e avisa o cliente. Para interromper por um tempo, use Pausar.'),
    win('avisos', 'Avisos das solicitações', 'Lista os pedidos com novidade e permite abrir cada um.'),
    win('imagem', 'Visualizador de documentos', 'Abre fotos, PDFs e vídeos em tela cheia. Feche para voltar à análise.'),
  ]),
  guide('admin.investidores', 'Principal', 'Solicitações de investidores', 'Menu, Solicitações de Investidores', ['admin.investidores'], [
    must('admin.investidores.totais', 'totais', 'Captação', 'O volume captado soma todas as fases. O aprovado considera só propostas aceitas, ativas ou concluídas.'),
    must('admin.investidores.filtros', 'filtros', 'Filtre as propostas', 'Combine situação, faixa, modelo de rendimento e ordem para chegar à proposta certa.'),
    must('admin.investidores.lista', 'lista', 'Confira o registro', 'Compare plano e situação antes de abrir a gestão da proposta.'),
  ], [win('gestao', 'Gestão de investidor', 'Mostra dados, documentos e condições. Mudar a situação altera o andamento da proposta. As observações são internas.')]),
  guide('admin.parceiros', 'Principal', 'Parceiros', 'Menu, Parceiros', ['admin.parceiros'], [
    must('admin.parceiros.totais', 'totais', 'Comissões em resumo', 'Separe o total gerado do que já foi pago e do que está pendente.'),
    must('admin.parceiros.busca', 'busca', 'Encontre o parceiro', 'Procure pelo nome ou e-mail do cadastro.'),
    must('admin.parceiros.lista', 'lista', 'Compare o desempenho', 'Indicações, comissões e pontuação aparecem lado a lado. O detalhe lista cada comissão.'),
  ], [win('ficha', 'Ficha do parceiro', 'Mostra comissões por situação. Registrar um pagamento ali muda o saldo do parceiro.')]),
];

const ANTIGOS: TourGuide[] = [
  ...([
    ['1', 'Cadastro, etapa Cliente', [step('procurar', 'Procure antes de criar', 'Informe telefone ou CPF e busque. Se a pessoa já existir, use o cadastro encontrado para não duplicar.')]],
    ['2', 'Cadastro, etapa Serviço', [step('servico', 'Qual era o vínculo', 'Escolha o serviço que a pessoa já tinha. Os campos mudam conforme a opção, e investimento tem dados próprios.')]],
    ['3', 'Cadastro, etapa Conferência', [step('conferir', 'Confira o saldo', 'Compare os dados com os comprovantes. Marcar o saldo como conferido permite que o contrato entre nas cobranças.')]],
    ['4', 'Cadastro concluído', [step('depois', 'E agora', 'Você pode preparar o convite do aplicativo, registrar outro serviço da mesma pessoa ou começar um cliente novo.')]],
  ] as [string, string, TourStep[]][]).map(([n, nome, passos]) => guide(`admin.antigos-cadastro-${n}`, 'Clientes antigos', nome, 'Menu, Clientes Antigos, Cadastrar', [`admin.antigos.cadastro-${n}`], [
    must('admin.antigos.etapas', 'etapas', 'Três etapas', 'Cliente, Serviço e Conferência. Nada é gravado antes de salvar na conferência.'),
    ...passos,
    must('admin.antigos.abas', 'abas', 'As outras abas', 'Cadastrados lista quem já entrou. Contestações trata dúvidas de saldo. Automações cuida das mensagens.'),
  ], [
    win('planilha', 'Importar planilha', 'Lê um arquivo CSV e mostra as linhas válidas e as com problema antes de importar. Revise a prévia.'),
    win('convite', 'Convite do aplicativo', 'Mostra a mensagem com o link de ativação. Copiar ou abrir no WhatsApp não envia nada sozinho.'),
  ])),
  guide('admin.antigos-lista', 'Clientes antigos', 'Clientes antigos cadastrados', 'Menu, Clientes Antigos, Cadastrados', ['admin.antigos.clientes'], [
    must('admin.antigos.lista', 'lista', 'Situação de cada pessoa', 'Veja quem já ativou a conta, quem está sem WhatsApp e quais contratos ainda pedem conferência.'),
    step('acoes', 'Ações por cadastro', 'Cada cartão permite registrar outro serviço, gerar convite e ajustar as preferências de comunicação.'),
  ], [
    win('convite', 'Convite e regularização', 'Mostra o texto pronto para envio. O envio automático depende da configuração da aba Automações.'),
    win('contestar', 'Abrir contestação', 'Registra o motivo e os documentos. Enquanto estiver aberta, as cobranças daquele contrato ficam suspensas.'),
    win('preferencias', 'Preferências de comunicação', 'Define por onde a pessoa aceita receber avisos. Uma suspensão pode ter data para terminar.'),
    win('conferir-saldo', 'Confirmar saldo', 'A confirmação libera o contrato para as cobranças. Faça isso só depois de comparar com os comprovantes.'),
  ]),
  guide('admin.antigos-contestacoes', 'Clientes antigos', 'Contestações', 'Menu, Clientes Antigos, Contestações', ['admin.antigos.contestacoes'], [
    must('admin.antigos.situacoes', 'situacoes', 'Escolha a situação', 'Em andamento traz o que ainda precisa de resposta. Resolvidas ficam para consulta.'),
    step('tratar', 'Trate com contexto', 'Confira o contrato e o histórico antes de mudar a situação. Resolver devolve o contrato ao fluxo normal.'),
  ]),
  guide('admin.antigos-automacoes', 'Clientes antigos', 'Automações de WhatsApp', 'Menu, Clientes Antigos, Automações WhatsApp', ['admin.antigos.automacoes'], [
    must('admin.antigos.automacoes', 'estado', 'Estado das automações', 'Confira a conexão e se as mensagens estão ligadas. Pausar aqui interrompe as mensagens automáticas na hora.'),
    step('teste', 'Modo de teste', 'Com um número de teste preenchido, convites e mensagens de serviço vão só para ele. Vazio, vão para os clientes.'),
    step('regua', 'Onde ficam os lembretes', 'Vencimentos e atrasos são configurados em Réguas de Cobrança, não aqui.'),
  ]),
];

const REGUAS: TourGuide[] = [
  guide('admin.reguas', 'Réguas de cobrança', 'Configurar a régua', 'Menu, Réguas de Cobrança, Configuração', ['admin.reguas', 'admin.reguas.config'], [
    must('admin.reguas.execucao', 'execucao', 'Última e próxima rodada', 'Compare o total enviado com os erros. O botão Executar Agora, no topo, faz uma rodada real fora do horário.'),
    must('admin.reguas.config', 'estado', 'Ligada ou desligada', 'Leia o texto ao lado do controle para saber o estado. Multas e juros continuam sendo calculados mesmo com a régua desligada.'),
    must('admin.reguas.lembretes', 'lembretes', 'Lembretes e mensagens', 'Escolha os dias antes do vencimento e o modelo de cada aviso. Um aviso sem modelo ativo não sai.'),
    step('salvar', 'Salvar não é executar', 'Salvar guarda as regras para as próximas rodadas. Executar envia mensagens agora. O guia não faz nenhum dos dois.'),
    when('admin.reguas.etapas', 'etapas', 'O que cada etapa faz', 'Os cartões descrevem quando cada mensagem é usada e por quais canais.'),
  ], [win('executar', 'Executar agora', 'A rodada começa assim que o botão é tocado, sem outra confirmação. Confira antes as regras salvas e a conexão do WhatsApp.')]),
  guide('admin.reguas-programadas', 'Réguas de cobrança', 'Mensagens programadas', 'Menu, Réguas de Cobrança, Programadas', ['admin.reguas.scheduled'], [
    must('admin.reguas.fila', 'fila', 'Próximos dias', 'Mostra o que está previsto. Programado não significa enviado, e as mensagens de atraso não aparecem nesta lista.'),
    must('admin.reguas.abas', 'abas', 'Confira o resultado depois', 'Para saber o que saiu de verdade, veja a aba Enviadas e falhas.'),
  ]),
  guide('admin.reguas-enviadas', 'Réguas de cobrança', 'Enviadas e falhas', 'Menu, Réguas de Cobrança, Enviadas e falhas', ['admin.reguas.history'], [
    must('admin.reguas.envios', 'envios', 'Resultado de cada envio', 'Filtre por situação e compare data, cliente e motivo. Consultar uma falha não reenvia a mensagem.'),
  ]),
];

const importar = (id: string, nome: string, ctx: string, titulo: string, texto: string) =>
  guide(`admin.importar-${id}`, 'Entrada de dados', nome, `Menu, Importar Contatos, ${nome.replace('Importar por ', '')}`, [ctx], [
    must('admin.importar.origens', 'origem', 'Escolha a origem', 'Cada opção busca contatos em um lugar diferente. Trocar de opção ainda não importa nada.'),
    must('admin.importar.conteudo', 'como', titulo, texto),
  ]);

const DADOS: TourGuide[] = [
  importar('vcf', 'Importar por arquivo VCF', 'admin.importar.vcf', 'Arquivo de contatos', 'Exporte a agenda do celular em formato VCF e escolha o arquivo aqui. Você revisa a lista antes de importar.'),
  importar('celular', 'Importar por contatos do celular', 'admin.importar.phone', 'Agenda do aparelho', 'Funciona no Chrome para Android. O próprio aparelho pede permissão e mostra os contatos para escolha.'),
  importar('whatsapp', 'Importar por WhatsApp', 'admin.importar.whatsapp', 'Contatos do WhatsApp', 'Usa a conexão configurada pela empresa. Buscar contatos não envia mensagens a eles.'),
  guide('admin.importar-revisao', 'Entrada de dados', 'Revisar contatos importados', 'Menu, Importar Contatos, depois de carregar uma lista', ['admin.importar.revisao'], [
    must('admin.importar.selecao', 'selecao', 'Revise a seleção', 'Confira quantos contatos estão marcados. Limpar descarta a lista carregada, sem apagar clientes já cadastrados.'),
    step('importar', 'Antes de importar', 'Contatos importados viram cadastros. O resultado mostra adicionados, duplicados e erros.'),
  ]),
  ...([
    ['cpf', 'cpf', 'Consulta por CPF', 'Informe só os números. Consulte apenas pessoas ligadas a uma análise em andamento.'],
    ['cnpj', 'cnpj', 'Consulta por CNPJ', 'Traz dados da empresa. Confira a razão social antes de usar o resultado em uma análise.'],
    ['contatos', 'contatos', 'Consulta por contatos', 'Preencha pelo menos um campo. Quanto mais específico, menor a chance de encontrar a pessoa errada.'],
    ['nome-endereco', 'nome-endereco', 'Consulta por nome e endereço', 'Nomes comuns trazem muitos resultados. Use estado e cidade para restringir.'],
    ['veiculo', 'veiculo', 'Consulta de veículo', 'Escolha o tipo de busca antes de digitar. Placa, Renavam e chassi levam a consultas diferentes.'],
  ]).map(([id, ctx, nome, texto]) => guide(`admin.investigacao-${id}`, 'Investigação', nome, 'Menu, Investigação', [`admin.investigacao.${ctx}`], [
    must('admin.investigacao.modalidades', 'modalidade', 'Escolha a modalidade', texto),
    step('cuidado', 'Consulta com registro', 'Cada consulta fica no histórico e pode ter custo. O guia não consulta ninguém.'),
    must('admin.investigacao.alternar', 'historico', 'Histórico', 'Antes de repetir uma busca, veja se ela já foi feita no histórico.'),
  ])),
  guide('admin.investigacao-historico', 'Investigação', 'Histórico de consultas', 'Menu, Investigação, Ver Histórico', ['admin.investigacao.historico'], [
    must('admin.investigacao.consultas', 'resumo', 'Consultas feitas', 'Mostra as consultas anteriores, com tipo, resultado e data, quando existirem.'),
    must('admin.investigacao.filtros', 'filtros', 'Filtre a lista', 'Combine período, situação e texto para achar uma consulta específica.'),
  ]),
  ...([
    ['cpf', 'Dados por CPF', 'Consulta uma pessoa pelo CPF. Use apenas em análises autorizadas.'],
    ['cnpj', 'Dados por CNPJ', 'Consulta dados públicos de uma empresa pelo CNPJ.'],
  ]).map(([id, nome, texto]) => guide(`admin.dados-${id}`, 'Investigação', `${nome}, tela anterior`, 'Endereço antigo da Investigação, sem item no menu', [`admin.dados.${id}`], [
    must('admin.dados.modalidades', 'modalidade', 'Duas opções ativas', `${texto} As buscas por nome e telefone estão desativadas nesta tela.`),
    must('admin.dados.busca', 'busca', 'Antes de consultar', 'Digite só números e confira o que foi digitado. Para as demais modalidades, use Investigação no menu.'),
  ])),
];

const CELULARES: TourGuide[] = [
  guide('admin.celulares', 'Financiamento de celulares', 'Painel de celulares', 'Menu, Financiamento de Celulares, Painel', ['admin.celulares.dashboard'], [
    must('admin.celulares.abas', 'abas', 'Um módulo completo', 'Propostas, estoque, vendas, cobrança e configurações ficam nestas abas. Apple / MDM abre uma tela separada.'),
    when('admin.celulares.propostas', 'propostas', 'Propostas por situação', 'Mostra quantas foram enviadas, estão em análise, aprovadas ou recusadas.'),
    when('admin.celulares.estoque', 'estoque', 'Aparelhos em estoque', 'Separe os disponíveis dos reservados e dos já vendidos ou entregues.'),
    when('admin.celulares.carteira', 'carteira', 'Vendas e carteira', 'Compare o que há a receber, o que entrou e o que está vencido só deste produto.'),
  ]),
  guide('admin.celulares-propostas', 'Financiamento de celulares', 'Propostas', 'Menu, Financiamento de Celulares, Propostas', ['admin.celulares.applications'], [
    must('admin.celulares.busca', 'busca', 'Encontre a proposta', 'Filtre por situação ou procure pelo protocolo, nome ou CPF.'),
    step('analisar', 'Antes de decidir', 'Abra a proposta e confira documentos, renda e aparelho. Mudar a situação avisa o cliente.'),
    when('admin.celulares.detalhe', 'detalhe', 'Detalhe aberto', 'Reservar uma unidade segura o aparelho por tempo limitado. Alterar a situação é outra ação, com efeito próprio.'),
  ]),
  guide('admin.celulares-estoque', 'Financiamento de celulares', 'Estoque', 'Menu, Financiamento de Celulares, Estoque', ['admin.celulares.inventory'], [
    when('admin.celulares.produtos', 'produtos', 'Produto e variação', 'O produto é o modelo. A variação define armazenamento, cor, estado e preço.'),
    when('admin.celulares.cadastros', 'cadastros', 'Cadastre na ordem', 'Primeiro o produto, depois a variação e por fim cada unidade física.'),
    when('admin.celulares.unidades', 'unidades', 'Unidades físicas', 'Cada linha é um aparelho com série e IMEI. A coluna MDM mostra se ele está sob gestão.'),
  ], [win('csv', 'Importar unidades por CSV', 'Valide antes: a simulação mostra linhas com erro sem gravar. Só depois confirme a importação.')]),
  guide('admin.celulares-vendas', 'Financiamento de celulares', 'Vendas', 'Menu, Financiamento de Celulares, Vendas', ['admin.celulares.sales'], [
    when('admin.celulares.nova-venda', 'nova', 'Venda nasce de proposta aprovada', 'Escolha a proposta e a unidade. Confira se o aparelho físico é o mesmo da proposta.'),
    when('admin.celulares.vendas', 'vendas', 'Lista de vendas', 'Filtre por situação e abra uma venda para ver recorrências, pagamentos, contrato e entrega.'),
  ], [
    win('baixa', 'Guardar comprovante', 'O arquivo fica para conferência. A recorrência só é paga quando a InfinitePay confirma o valor exato.'),
    win('contrato', 'Contrato e entrega', 'Gerar contrato depende do modelo aprovado pelo jurídico. A entrega registra quem recebeu o aparelho.'),
    win('titularidade', 'Transferência de titularidade', 'Segue uma lista de liberação com evidências. Conclua cada item antes de liberar o aparelho.'),
  ]),
  guide('admin.celulares-cobranca', 'Financiamento de celulares', 'Cobrança', 'Menu, Financiamento de Celulares, Cobrança', ['admin.celulares.collection'], [
    when('admin.celulares.politica', 'politica', 'Política de lembretes', 'Define horários e intervalo dos avisos deste produto. Ela não altera a régua dos empréstimos.'),
    when('admin.celulares.pausa', 'pausa', 'Pausar uma recorrência', 'Escolha a venda e pause só a recorrência necessária. As demais continuam sendo cobradas.'),
  ]),
  guide('admin.celulares-config', 'Financiamento de celulares', 'Configurações', 'Menu, Financiamento de Celulares, Configurações', ['admin.celulares.settings'], [
    when('admin.celulares.juridico', 'juridico', 'Pendência jurídica', 'Enquanto o modelo de contrato não for aprovado, a oferta não pode ser ligada para clientes.'),
    when('admin.celulares.condicoes', 'condicoes', 'Condições comerciais', 'Entrada, juros e recorrências valem para novas simulações. Ligar a oferta torna o produto visível aos clientes.'),
  ]),
  guide('admin.mdm', 'Financiamento de celulares', 'Apple / MDM', 'Menu, iPhones da Empresa (MDM)', ['admin.mdm'], [
    when('admin.mdm.situacao', 'situacao', 'Situação do serviço', 'Confira se o adaptador é simulado ou real, se os comandos estão habilitados e a validade do certificado.'),
    when('admin.mdm.inscricao', 'inscricao', 'Inscrever um aparelho', 'Os perfis colocam um iPhone da empresa sob gestão. O arquivo contém um segredo e não deve circular.'),
    when('admin.mdm.dispositivos', 'dispositivos', 'Aparelhos registrados', 'Confira série e situação antes de abrir um aparelho.'),
  ], [win('comandos', 'Comandos do aparelho', 'Só valem para aparelhos da empresa. Bloqueio e modo perdido afetam quem está usando, e alguns pedem um segundo administrador.')]),
];

const FINANCEIRO: TourGuide[] = [
  guide('admin.financeiro', 'Central Financeira', 'Visão geral financeira', 'Menu, Central Financeira, Visão Geral', ['admin.financeiro.overview'], [
    must('admin.financeiro.totais', 'totais', 'Recebido e pendente', 'Separe o que entrou do que ainda espera. Comprovante aguardando análise não conta como recebido.'),
    must('admin.financeiro.recentes', 'recentes', 'Movimento recente', 'À esquerda ficam pagamentos registrados. À direita, comprovantes enviados pelos clientes. São etapas diferentes.'),
    must('admin.financeiro.abas', 'abas', 'As outras abas', 'Pagamentos e Comprovantes tratam registros. Conciliação cruza divergências. Ranking mostra pontualidade.'),
    must('admin.financeiro.acoes', 'acoes', 'Atualizar', 'Busca os dados de novo. A baixa é automática quando a InfinitePay confirma o valor exato.'),
  ], [
    win('analisar', 'Analisar comprovante', 'Compare o arquivo com o valor e a cobrança. Para rejeitar, escreva um motivo que o cliente entenda.'),
  ]),
  guide('admin.pagamentos', 'Central Financeira', 'Pagamentos', 'Menu, Central Financeira, Pagamentos', ['admin.financeiro.payments'], [
    must('admin.financeiro.filtros', 'filtros', 'Separe por situação', 'Pendentes ainda precisam de confirmação. Confirmados já foram baixados.'),
    must('admin.financeiro.lista', 'lista', 'Confira o lançamento', 'Compare cliente, tipo, valor e data antes de confirmar qualquer registro.'),
  ], [win('conferir', 'Conferir pagamento', 'O sistema procura o pagamento na InfinitePay. Se o valor não for exato, nada muda.')]),
  guide('admin.comprovantes', 'Central Financeira', 'Comprovantes', 'Menu, Central Financeira, Comprovantes', ['admin.financeiro.receipts'], [
    must('admin.financeiro.filtros', 'filtros', 'Situação do comprovante', 'Os cartões mostram a quantidade em cada situação e também filtram a lista.'),
    must('admin.financeiro.lista', 'lista', 'Recebido não é confirmado', 'O arquivo é o que o cliente enviou. O pagamento só vale depois da análise.'),
  ], [win('analisar', 'Analisar comprovante', 'Confira nome, valor e data no arquivo. A cobrança só muda se a InfinitePay confirmar o valor exato. Rejeitar avisa o cliente.')]),
  guide('admin.conciliacao', 'Central Financeira', 'Conciliação', 'Menu, Central Financeira, Conciliação', ['admin.financeiro.reconciliation'], [
    must('admin.conciliacao.abas', 'abas', 'Duas filas', 'Parcelas em aberto traz comprovantes que ainda esperam uma decisão. Parcelas já pagas traz os que sobraram depois da baixa.'),
    when('admin.conciliacao.abertos.lista', 'abertos', 'Comprovante em aberto', 'Compare o valor informado com o exigido no dia do envio. Conferir na InfinitePay só dá baixa com pagamento confirmado no valor exato.'),
    when('admin.conciliacao.aviso', 'aviso', 'Parcelas já pagas', 'Aqui ficam comprovantes pendentes de cobranças que já mudaram de situação. Leia o aviso antes de começar.'),
    when('admin.conciliacao.filtros', 'filtros', 'Separe o que precisa de revisão', 'Já conciliado, possível duplicidade, excedente, divergência de valor e análise manual pedem cuidados diferentes.'),
    when('admin.conciliacao.lista', 'lista', 'Compare antes de decidir', 'Veja o valor do comprovante, o da recorrência e o que já foi aprovado. O guia não confirma nem rejeita pagamentos.'),
    step('rejeitar', 'Rejeição com motivo', 'Rejeitar pede confirmação e registra o motivo da classificação. O saldo, a recorrência e o contrato não mudam. A seleção múltipla rejeita vários de uma vez.'),
  ], [win('conferencia', 'Registrar conferência', 'Anota o que a equipe verificou no extrato, com motivo e data. Não dá baixa e não avisa o cliente.'), win('rejeitar', 'Rejeitar com motivo', 'O motivo registrado vem da classificação do item, como duplicidade ou valor divergente. O navegador pede uma confirmação antes. Este guia não decide por você.')]),
  guide('admin.ranking', 'Central Financeira', 'Ranking de clientes', 'Menu, Central Financeira, Ranking', ['admin.financeiro.ranking'], [
    must('admin.financeiro.ranking', 'ranking', 'Pontualidade em pontos', 'Os pontos vêm de pagamentos em dia. A posição não representa limite nem aprovação de crédito.'),
    must('admin.financeiro.conquistas', 'conquistas', 'Conquistas', 'Mostra o que cada selo significa e como o cliente chega até ele.'),
  ]),
  guide('admin.fluxo', 'Fluxo de caixa', 'Resumo do período', 'Menu, Central Financeira, Fluxo de Caixa', ['admin.fluxo.overview'], [
    must('admin.fluxo.visoes', 'visoes', 'Três visões', 'Visão Geral resume o período. Fluxo de Caixa mostra os dias. Ranking separa bons pagadores e riscos.'),
    must('admin.fluxo.periodo', 'periodo', 'Mês ou ano', 'Confira o período antes de comparar. Os cartões e gráficos mudam junto.'),
    when('admin.fluxo.totais', 'totais', 'Receita, despesa e lucro', 'Emprestado é dinheiro que saiu para clientes e não conta como despesa.'),
    when('admin.fluxo.dre', 'dre', 'Resultado simplificado', 'O quadro resume o resultado do período. Para fechamento contábil, use os registros oficiais.'),
    must('admin.fluxo.cobrancas', 'cobrancas', 'Botão separado da consulta', 'Disparar Cobranças envia mensagens reais aos clientes. Consultar os números não exige usar esse botão.'),
  ]),
  guide('admin.fluxo-caixa', 'Fluxo de caixa', 'Entradas e saídas', 'Menu, Central Financeira, Fluxo de Caixa, aba Fluxo de Caixa', ['admin.fluxo.cashflow'], [
    when('admin.fluxo.grafico', 'grafico', 'Últimos sete dias', 'Use as cores da legenda para separar entradas de saídas.'),
    when('admin.fluxo.tabela', 'tabela', 'Dia a dia', 'A tabela traz os mesmos valores do gráfico, com o saldo de cada data.'),
  ]),
  guide('admin.fluxo-ranking', 'Fluxo de caixa', 'Pagadores e riscos', 'Menu, Central Financeira, Fluxo de Caixa, aba Ranking', ['admin.fluxo.ranking'], [
    when('admin.fluxo.pagadores', 'pagadores', 'Quem paga em dia', 'Lista clientes com melhor pontuação e contratos ativos.'),
    when('admin.fluxo.risco', 'risco', 'Quem precisa de atenção', 'Mostra dívida e pontuação de clientes em risco. Confira a ficha antes de tomar uma decisão.'),
  ]),
  guide('admin.agenda-mes', 'Agenda', 'Agenda do mês', 'Menu, Central Financeira, Agenda, Mês', ['admin.agenda.month'], [
    must('admin.agenda.periodo', 'periodo', 'Mês exibido', 'As setas mudam o mês. Os totais acima acompanham o que foi carregado.'),
    must('admin.agenda.filtros', 'filtros', 'A vencer, atrasados e pagos', 'Filtre para enxergar um tipo de cada vez no calendário.'),
    must('admin.agenda.calendario', 'dias', 'Leia cada dia', 'Cada marca é um lançamento. Quando há muitos, o dia mostra quantos ficaram de fora.'),
  ]),
  guide('admin.agenda-semana', 'Agenda', 'Agenda da semana', 'Menu, Central Financeira, Agenda, Semana', ['admin.agenda.week'], [
    must('admin.agenda.totais', 'totais', 'Totais por situação', 'A vencer, em atraso e recebido continuam visíveis nesta visão.'),
    must('admin.agenda.visoes', 'visoes', 'Se nada aparecer', 'Quando esta visão não listar lançamentos, confira Mês ou Lista para ver as datas e os detalhes.'),
  ]),
  guide('admin.agenda-lista', 'Agenda', 'Agenda em lista', 'Menu, Central Financeira, Agenda, Lista', ['admin.agenda.list'], [
    must('admin.agenda.filtros', 'filtros', 'Reduza a lista', 'Escolha uma situação para trabalhar só com ela.'),
    must('admin.agenda.lista', 'lista', 'Detalhe de cada lançamento', 'Compare cliente, vencimento, valor e situação. A lista é só para consulta.'),
  ]),
  guide('admin.scores', 'Score e renegociação', 'Scores', 'Menu, Central Financeira, Score & Renegociação, Scores', ['admin.score.scores'], [
    must('admin.score.abas', 'abas', 'Nota, cenário e proposta', 'Scores mostra a pontuação. Simulador testa um acordo. Propostas acompanha o que foi criado.'),
    must('admin.score.niveis', 'niveis', 'Faixas de pontuação', 'Mostra quantos clientes há em cada nível.'),
    must('admin.score.lista', 'lista', 'Leia junto com a ficha', 'Pontuação, atrasos e limite aparecem lado a lado. Uma nota sozinha não decide um pedido.'),
    step('recalcular', 'Recalcular é uma ação', 'Recalcular Todos atualiza a pontuação de toda a base. O guia não faz isso.'),
  ]),
  guide('admin.simulador', 'Score e renegociação', 'Simulador de renegociação', 'Menu, Central Financeira, Score & Renegociação, Simulador', ['admin.score.simulator'], [
    must('admin.score.dados', 'dados', 'Monte o cenário', 'Escolha cliente e contrato, depois ajuste desconto, recorrências e taxa.'),
    must('admin.score.resultado', 'resultado', 'Simulação não é acordo', 'Compare a dívida original com a nova. O cliente só recebe algo se você criar a proposta.'),
  ]),
  guide('admin.propostas', 'Score e renegociação', 'Propostas de renegociação', 'Menu, Central Financeira, Score & Renegociação, Propostas', ['admin.score.proposals'], [
    must('admin.score.propostas', 'propostas', 'Acompanhe cada proposta', 'Confira desconto, situação e validade. Proposta vencida precisa ser refeita.'),
  ]),
];

const docs = (id: string, nome: string, ctx: string, passos: TourStep[], janelas: TourWindow[]) =>
  guide(`admin.documentos-${id}`, 'Documentos', nome, `Menu, Central Financeira, Documentos, ${nome}`, [`admin.documentos.${ctx}`], [...passos, must('admin.documentos.acoes', 'criar', 'Dois botões diferentes', 'Novo Template cria um modelo. Gerar Contrato cria um documento para um cliente.')], janelas);

const DOCUMENTOS: TourGuide[] = [
  docs('contratos', 'Contratos', 'contracts', [
    must('admin.documentos.abas', 'abas', 'Quatro tipos', 'Contratos, recibos, quitações e modelos têm listas separadas.'),
    must('admin.documentos.totais', 'totais', 'Assinados e pendentes', 'Pendente significa que o documento existe, mas ainda não foi assinado.'),
    must('admin.documentos.busca', 'busca', 'Encontre pelo cliente ou código', 'O código de verificação também está impresso no documento.'),
    must('admin.documentos.lista', 'lista', 'Consulte antes de gerar', 'Confira se já existe um contrato para o mesmo empréstimo.'),
  ], [
    win('gerar', 'Gerar contrato', 'Escolha modelo, cliente e empréstimo. O documento usa os dados cadastrados, então confira-os antes.'),
    win('previa', 'Prévia do documento', 'Mostra o texto final. Leia nomes, valores e datas antes de enviar.'),
  ]),
  docs('recibos', 'Recibos', 'receipts', [must('admin.documentos.lista', 'lista', 'Recibos emitidos', 'Compare cliente, valor, data e forma de pagamento com o lançamento original.')],
    [win('gerar-recibo', 'Gerar recibo', 'Informe cliente, valor e forma de pagamento. O recibo não dá baixa em cobrança.')]),
  docs('quitacoes', 'Quitações', 'declarations', [must('admin.documentos.lista', 'lista', 'Declarações de quitação', 'Cada declaração vale para um contrato encerrado. Confira o contrato antes de entregar.')],
    [win('gerar-quitacao', 'Gerar quitação', 'Só faz sentido para empréstimo quitado. Confirme o saldo zerado antes de gerar.')]),
  docs('modelos', 'Templates', 'templates', [must('admin.documentos.lista', 'lista', 'Modelos disponíveis', 'Veja tipo, validade e se o modelo é o padrão. Mudar um modelo afeta os próximos documentos.')],
    [win('editor', 'Editor de template', 'Os campos entre chaves são trocados pelos dados do cliente. Não apague um campo sem saber onde ele é usado.')]),
];

const COMUNICACAO: TourGuide[] = [
  guide('admin.templates', 'Comunicação', 'Modelos de mensagem', 'Menu, Central de Comunicação, Templates', ['admin.comunicacao.templates'], [
    must('admin.comunicacao.abas', 'abas', 'Quatro frentes', 'Modelos, campanhas, status do WhatsApp e indicações ficam nestas abas.'),
    must('admin.comunicacao.modelos', 'modelos', 'Confira a finalidade', 'Leia categoria e campos variáveis. Alguns modelos são usados por mensagens automáticas.'),
  ], [win('modelo', 'Criar ou editar modelo', 'Alterar o texto muda as próximas mensagens que usam este modelo. As já enviadas não mudam.')]),
  guide('admin.campanhas', 'Comunicação', 'Campanhas e cupons', 'Menu, Central de Comunicação, Campanhas', ['admin.comunicacao.campaigns'], [
    must('admin.comunicacao.campanhas', 'campanhas', 'Campanhas', 'Uma campanha ativa aparece para clientes dentro do prazo. Conferir e enviar mostra quem receberia em cada canal e só envia depois da sua confirmação.'),
    must('admin.comunicacao.cupons', 'cupons', 'Cupons', 'Confira desconto, validade e limite de uso. Cupom de um cliente só vai para aquela pessoa.'),
    must('admin.comunicacao.envios', 'envios', 'Envios', 'Mostra o resultado gravado de cada envio: aceitos pelo provedor, falhas, sem confirmação e quem ficou de fora. Aceito não é entregue nem lido.'),
  ], [
    win('campanha', 'Criar ou editar campanha', 'Defina nome, descrição, início, término, imagem e link. Salvar não envia mensagem.'),
    win('cupom', 'Criar ou editar cupom', 'Defina código, desconto, limite e validade. O código precisa ser fácil de digitar.'),
  ]),
  guide('admin.status', 'Comunicação', 'Status do WhatsApp', 'Menu, Central de Comunicação, Agendar Status', ['admin.comunicacao.status'], [
    must('admin.comunicacao.status', 'agendados', 'Publicações agendadas', 'Confira imagem, legenda e horário. Postar Agora publica na hora.'),
  ], [win('agendar', 'Agendar status', 'Sem data, a publicação sai imediatamente. Confira também a repetição escolhida.')]),
  guide('admin.indicacoes', 'Comunicação', 'Indicações da equipe', 'Menu, Central de Comunicação, Indicações', ['admin.comunicacao.referrals'], [
    must('admin.comunicacao.indicacoes', 'totais', 'Situação das indicações', 'Pendentes esperam análise. Aprovadas geram bônus, que pode ainda não ter sido pago.'),
    must('admin.comunicacao.registros', 'registros', 'Quem indicou quem', 'Confira as duas pessoas antes de aprovar, rejeitar ou marcar como pago.'),
  ]),
];

const ANALISES: TourGuide[] = [
  guide('admin.relatorios', 'Análises', 'Relatórios', 'Menu, Central de Análises, Relatórios', ['admin.analises.reports'], [
    must('admin.analises.abas', 'abas', 'Quatro análises', 'Relatórios exporta dados. Auditoria mostra eventos. Geolocalização e Open Finance tratam de um cliente por vez.'),
    must('admin.analises.relatorios', 'relatorios', 'Escolha o relatório', 'Cada cartão exporta um assunto. Nos relatórios com filtro, confira a situação escolhida antes de baixar.'),
    step('formatos', 'Excel ou PDF', 'Excel gera um arquivo CSV. PDF abre uma janela de impressão. Os arquivos contêm dados pessoais, então guarde com cuidado.'),
  ]),
  guide('admin.auditoria', 'Análises', 'Auditoria', 'Menu, Central de Análises, Auditoria', ['admin.analises.audit'], [
    must('admin.analises.eventos', 'eventos', 'Tipo de evento', 'Filtre por criação, alteração, exclusão, aprovação ou entrada no sistema.'),
    must('admin.analises.registros', 'registros', 'Quem fez o quê', 'Data, usuário e ação ajudam a reconstruir um acontecimento. Os registros são só para consulta.'),
  ]),
  guide('admin.geolocalizacao', 'Análises', 'Geolocalização', 'Menu, Central de Análises, Geolocalização', ['admin.analises.geo'], [
    must('admin.analises.busca', 'busca', 'Procure pelo cliente', 'A lista traz só quem tem localização registrada. São dados pessoais: evite abrir com outras pessoas por perto.'),
    step('mapas', 'Abrir em mapas', 'Os botões de mapa levam a localização para um serviço externo. O guia não consulta nem mostra coordenadas.'),
  ]),
  guide('admin.open-finance', 'Análises', 'Open Finance', 'Menu, Central de Análises, Open Finance', ['admin.analises.openfinance'], [
    must('admin.analises.cliente', 'cliente', 'Análise por cliente', 'Escolha a pessoa antes de pedir a análise. Use apenas quando houver autorização dela.'),
    step('leitura', 'Leia como apoio', 'Pontuação e renda estimada ajudam na decisão, mas não substituem a conferência dos documentos.'),
  ]),
  guide('admin.qualificacao', 'Análises', 'Qualificação de leads', 'Menu, Central de Análises, Qualificação de Leads', ['admin.qualificacao'], [
    must('admin.qualificacao.totais', 'totais', 'Quantidade e pontuação', 'Leads com nota alta merecem contato primeiro. A taxa mostra quantos foram qualificados.'),
    must('admin.qualificacao.distribuicao', 'distribuicao', 'Situação e etiquetas', 'Veja onde os leads estão parados e o que eles têm em comum.'),
    must('admin.qualificacao.filtros', 'filtros', 'Filtre antes de exportar', 'Busca, situação e etiqueta reduzem a lista. Confira o que está ativo antes de interpretar os números.'),
    must('admin.qualificacao.lista', 'lista', 'Abra o lead certo', 'Compare pontuação, etiquetas e situação. O detalhe traz as respostas completas.'),
    must('admin.qualificacao.acoes', 'exportar', 'Exportar CSV', 'O arquivo contém dados pessoais. Compartilhe só com quem precisa.'),
  ], [win('detalhe', 'Detalhes do lead', 'Mostra as respostas e a pontuação. Mudar a situação registra o andamento do contato.')]),
];

const SEGURANCA: TourGuide[] = [
  guide('admin.antifraude', 'Segurança', 'Antifraude', 'Menu, Central de Segurança, Antifraude', ['admin.seguranca.antifraud'], [
    must('admin.seguranca.abas', 'abas', 'Três frentes', 'Antifraude analisa acessos. Blacklist guarda restrições por CPF. Acessos cuida de quem entra no sistema.'),
    must('admin.antifraude.totais', 'totais', 'Acessos por risco', 'Risco alto pede revisão, mas não prova fraude.'),
    must('admin.antifraude.filtros', 'filtros', 'Período e nível', 'Combine texto, datas e nível de risco para chegar ao acesso que você procura.'),
    must('admin.antifraude.acessos', 'acessos', 'Contexto do acesso', 'Aparelho, horário e ação ajudam a decidir se vale abrir o detalhe.'),
    must('admin.antifraude.aparelhos', 'aparelhos', 'Aparelhos confiáveis', 'Remover um aparelho faz a pessoa ter de entrar de novo por ele.'),
  ], [win('acesso', 'Detalhes do acesso', 'Mostra os fatores que formaram o risco. Consultar não bloqueia ninguém.')]),
  guide('admin.blacklist', 'Segurança', 'Blacklist', 'Menu, Central de Segurança, Blacklist', ['admin.seguranca.blacklist'], [
    must('admin.seguranca.busca', 'busca', 'Procure antes de incluir', 'Confira se o CPF já está na lista e qual foi o motivo.'),
    must('admin.seguranca.restricoes', 'restricoes', 'Restrições ativas', 'Bloqueado impede novos pedidos. Inativo fica só no histórico.'),
  ], [win('adicionar', 'Adicionar à blacklist', 'Exige CPF e motivo. O bloqueio vale na hora, então confira o número duas vezes.')]),
  guide('admin.acessos', 'Segurança', 'Acessos', 'Menu, Central de Segurança, Acessos', ['admin.seguranca.users'], [
    must('admin.seguranca.contas', 'contas', 'Encontre a conta', 'Procure pelo nome ou e-mail antes de criar um usuário novo.'),
    must('admin.seguranca.usuarios', 'usuarios', 'Função e vínculo', 'Administrador acessa todo o painel. Cliente acessa só a própria conta. Reveja com frequência quem é administrador.'),
  ], [
    win('usuario', 'Criar ou editar usuário', 'A função define o que a pessoa enxerga. Dê acesso de administrador só a quem precisa.'),
    win('senha', 'Redefinir senha', 'Cria uma senha nova para a conta. Avise a pessoa por um canal seguro.'),
    win('biometria', 'Resetar biometria', 'Remove o aparelho cadastrado. A pessoa precisará ativar a biometria de novo.'),
    win('registro', 'Detalhes do registro', 'Mostra o risco e o aparelho de um acesso, só para consulta.'),
  ]),
];

const IA: TourGuide[] = [
  guide('admin.ia-config', 'Central de IA', 'Configurar o assistente', 'Menu, Central de IA, Assistente de IA', ['admin.ia.config'], [
    must('admin.ia.abas', 'abas', 'Configurar, conversar e testar', 'WhatsApp ao vivo é o atendimento do dia a dia. Configurações guarda as regras dele. Logs e Testar servem para revisar a IA.'),
    must('admin.ia.geral', 'geral', 'Estado e provedor', 'Confira se as respostas automáticas estão ativas e qual serviço de IA é usado. Chaves ficam protegidas.'),
    must('admin.ia.mensagens', 'mensagens', 'Mensagens fixas', 'Boas-vindas, resposta padrão e as palavras que chamam uma pessoa da equipe.'),
    must('admin.ia.instrucoes', 'instrucoes', 'Instruções da IA', 'Este texto orienta todas as respostas. Uma mudança pequena pode alterar muito o atendimento.'),
  ]),
  guide('admin.conversas', 'Central de IA', 'WhatsApp ao vivo', 'Menu, Central de IA, WhatsApp ao vivo', ['admin.ia.conversations', 'admin.ia.conversations.lista'], [
    when('admin.conversas.filtros', 'filtros', 'Encontre a conversa', 'Busque por nome, telefone ou mensagem. O botão ao lado tem etiqueta, responsável, número e período. O guia não abre conversas nem marca mensagens como lidas.', { keepScroll: true }),
    step('abrir', 'Ao abrir uma conversa', 'Abrir uma conversa marca as mensagens dela como lidas. Confira o nome antes de tocar.'),
    step('regra', 'IA ou pessoa', 'O ícone de cada conversa diz quem está atendendo: o bot, a IA, alguém da equipe ou a fila.'),
  ]),
  guide('admin.conversas-atendimento', 'Central de IA', 'Conversa em atendimento', 'Menu, Central de IA, WhatsApp ao vivo, com uma conversa aberta', ['admin.ia.conversations.atendimento', 'admin.ia.conversations.atendimento-360'], [
    when('admin.conversas.modo', 'modo', 'Confira quem está atendendo', 'Assumir tira o bot e a IA da conversa. Depois, o mesmo botão abre transferir, devolver e finalizar. Esta explicação não muda o atendente.', { keepScroll: true }),
    step('resposta', 'Antes de responder', 'Confira o destinatário e o modo da conversa. Ao enviar, você assume o atendimento e a IA para.'),
    step('ficha', 'Detalhes do cliente', 'Toque no nome para abrir. Mostra contratos e preferências do cliente vinculado. Pagamentos e ajustes são feitos nas telas próprias.'),
  ], [
    win('transferir', 'Transferir atendimento', 'Escolha a pessoa da equipe que vai continuar. Ela passa a ser responsável pela conversa.'),
    win('audio', 'Enviar áudio e arquivos', 'Arquivo e áudio aparecem para conferir antes de enviar. O navegador pede acesso ao microfone.'),
    win('teste', 'Recursos em teste', 'Teste técnico fica no menu de três pontos da conversa. Use só se souber qual conexão está ativa.'),
  ]),
  guide('admin.conversas-360', 'Central de IA', 'Cliente 360 e promessas na conversa', 'Menu, Central de IA, WhatsApp ao vivo, com uma conversa aberta', ['admin.ia.conversations.atendimento-360'], [
    when('admin.cliente360', 'ficha', 'Cliente 360', 'Reúne contratos, atrasos, pagamentos confirmados e promessas. É consulta: nada aqui recalcula, cobra ou dá baixa.', { keepScroll: true, recurso: ['cliente'] }),
    when('admin.cliente360.atendimento', 'atendimento', 'Resumo, notas e retornos', 'Abra cada parte para ver protocolos, retornos, anotações da equipe, linha do tempo e alterações do cadastro. O cliente não vê as anotações.', { recurso: ['cliente'] }),
    when('admin.cliente360.vinculo', 'vinculo', 'Conta com dois cadastros', 'Aparece quando a mesma conta tem mais de um cadastro. Confirme só com documento conferido. Nada é unido nem transferido, e dá para desfazer.', { recurso: ['cliente'] }),
    step('identidade', 'Confirme quem é', 'Sem vínculo, escolha o cadastro e confira os quatro últimos números do CPF com o cliente. Telefone igual não basta.'),
    step('promessa', 'Registrar uma promessa', 'Use o botão da ficha ou o menu da mensagem. A mensagem sozinha não cria nada: você escolhe contrato, valor e data.', undefined, { recurso: ['promessas'] }),
  ], [
    win('promessa', 'Registrar e acompanhar promessa', 'Mostra um resumo antes de salvar. Salvar não envia mensagem ao cliente e não muda contrato, vencimento nem cobrança.', { recurso: ['promessas'] }),
  ], { recurso: ['cliente', 'promessas'], nomeCom: { cliente: 'Cliente 360 na conversa', promessas: 'Promessas na conversa' } }),
  guide('admin.whatsapp', 'Central de IA', 'Configurações do atendimento', 'Menu, Central de IA, Configurações', ['admin.ia.inbox-settings'], [
    when('admin.central.historico', 'historico', 'Sincronizar histórico', 'Traz conversas guardadas dos últimos dias. Não envia mensagens.'),
    when('admin.central.atendimento', 'atendimento', 'Regras do atendimento', 'Define para onde vai uma conversa reaberta e se os lembretes pausam durante o atendimento. A mensagem de espera salva ao sair do campo.'),
  ]),
  guide('admin.whatsapp-respostas', 'Central de IA', 'Respostas rápidas', 'Menu, Central de IA, Respostas rápidas', ['admin.ia.quick-replies'], [
    when('admin.central.respostas', 'respostas', 'Textos prontos', 'Na conversa, digite uma barra para procurar. O texto entra no campo e só sai quando você envia. Não coloque valores, saldo nem CPF neles.'),
  ]),
  guide('admin.whatsapp-indicadores', 'Central de IA', 'Indicadores do WhatsApp', 'Menu, Central de IA, Indicadores', ['admin.ia.indicators'], [
    when('admin.central.indicadores', 'indicadores', 'Hoje e por período', 'O primeiro bloco mostra o dia. O segundo conta cada demanda uma vez, no dia em que começou.'),
  ]),
  guide('admin.ia-logs', 'Central de IA', 'Logs', 'Menu, Central de IA, Logs e diagnóstico', ['admin.ia.logs'], [
    must('admin.ia.busca', 'busca', 'Procure um registro', 'Filtre por texto para chegar a uma interação específica.'),
    must('admin.ia.registros', 'registros', 'Mensagem, intenção e resposta', 'Mostra como a IA entendeu cada mensagem. O conteúdo é privado e não deve sair daqui.'),
  ]),
  guide('admin.ia-teste', 'Central de IA', 'Testar a IA', 'Menu, Central de IA, Testar IA', ['admin.ia.test'], [
    must('admin.ia.teste', 'teste', 'Teste sem cliente', 'A resposta usa a configuração salva e aparece só aqui. Cada teste consome o serviço de IA. O guia não envia testes.'),
  ]),
];

const CURSO: TourGuide[] = [
  guide('admin.curso', 'Método Tubarão', 'Conteúdo e vídeos', 'Menu, Conteúdo & Vídeos', ['admin.curso.conteudo'], [
    must('admin.curso.abas', 'abas', 'Conteúdo e acesso', 'Uma aba organiza módulos e aulas. A outra controla quem pode assistir.'),
    must('admin.curso.novo', 'modulo', 'Comece pelo módulo', 'Toda aula pertence a um módulo. Dentro de cada módulo, as aulas aparecem na ordem em que o aluno vai assistir.'),
  ], [
    win('modulo', 'Criar ou editar módulo', 'Defina título e descrição. Excluir um módulo afeta as aulas dentro dele.'),
    win('aula', 'Criar ou editar aula', 'Envie o vídeo e os materiais. Mantenha a janela aberta até o fim do envio.'),
  ]),
  guide('admin.curso-acesso', 'Método Tubarão', 'Acesso dos alunos', 'Menu, Conteúdo & Vídeos, Acesso dos Alunos', ['admin.curso.usuarios'], [
    must('admin.curso.busca', 'busca', 'Encontre o aluno', 'Procure por nome ou e-mail. O número mostra quantas pessoas têm acesso.'),
    step('controle', 'Liberar e retirar acesso', 'O controle de cada linha muda o acesso na hora. Confira a pessoa antes.'),
  ]),
  guide('admin.cursos', 'Método Tubarão', 'Cursos', 'Menu, Leads & Quiz & Automação, Cursos', ['admin.metodo.courses'], [
    must('admin.metodo.abas', 'abas', 'Administração do método', 'Cursos, quiz, leads, comentários e WhatsApp do curso ficam nestas abas.'),
    must('admin.metodo.cursos', 'cursos', 'Publicado ou rascunho', 'Rascunho não aparece para o aluno. Confira o curso e o módulo antes de mudar uma aula.'),
  ], [win('aula', 'Criar ou editar aula', 'Aqui o vídeo é informado por endereço. Teste se ele abre antes de salvar.')]),
  guide('admin.quiz', 'Método Tubarão', 'Quiz e pontuação', 'Menu, Leads & Quiz & Automação, Quiz & Scoring', ['admin.metodo.quiz'], [
    must('admin.metodo.perguntas', 'perguntas', 'Perguntas por passo', 'O quiz tem passos em ordem. Confira o passo e o tipo de resposta de cada pergunta.'),
    must('admin.metodo.pontuacao', 'pontuacao', 'Regras de pontuação', 'As regras transformam respostas em temperatura do lead. Mudar uma regra vale para os próximos envios.'),
  ]),
  guide('admin.leads', 'Método Tubarão', 'Leads do curso', 'Menu, Leads & Quiz & Automação, Leads', ['admin.metodo.leads'], [
    must('admin.metodo.temperatura', 'temperatura', 'Quente, morno e frio', 'HOT são os mais prontos para contato. O número mostra quantos leads há em cada grupo.'),
    step('contexto', 'Antes de falar com a pessoa', 'Abra o lead e leia as respostas do quiz para entender o interesse.'),
  ], [win('lead', 'Detalhes do lead', 'Mostra respostas e contato. Depois de falar com a pessoa, anote o resultado e marque como contatado.')]),
  guide('admin.comentarios', 'Método Tubarão', 'Comentários', 'Menu, Leads & Quiz & Automação, Comentários', ['admin.metodo.comments'], [
    must('admin.metodo.comentarios', 'comentarios', 'Dúvidas dos alunos', 'Confira a aula e o módulo de cada comentário antes de responder.'),
  ], [win('gerenciar', 'Gerenciar comentário', 'Permite responder, fixar ou remover. A resposta fica visível para outros alunos.')]),
  guide('admin.metodo-whatsapp', 'Método Tubarão', 'WhatsApp do curso', 'Menu, Leads & Quiz & Automação, WhatsApp', ['admin.metodo.automation'], [
    when('admin.metodo.envios', 'envios', 'Resultado dos envios', 'Compare enviadas, falhadas e pendentes das mensagens do curso.'),
    must('admin.metodo.teste', 'teste', 'O teste envia de verdade', 'Use um número seu para testar. O guia não preenche nem envia.'),
  ]),
];

const ajuste = (id: string, nome: string, ctx: string, passos: TourStep[], janelas?: TourWindow[]) =>
  guide(`admin.ajustes-${id}`, 'Configurações', nome, `Menu, Configurações, ${nome}`, [`admin.ajustes.${ctx}`], passos, janelas);

const AJUSTES: TourGuide[] = [
  ajuste('financeiro', 'Financeiro', 'FINANCIAL', [
    must('admin.ajustes.abas', 'abas', 'Um assunto por aba', 'Taxas, metas, mensagens, integrações, marca, cores, pagamentos e região ficam separados.'),
    must('admin.ajustes.taxas', 'taxas', 'Taxa geral', 'Vale para quem não tem taxa personalizada. Contratos já assinados mantêm as próprias condições.'),
    must('admin.ajustes.atraso', 'atraso', 'Multa e juros de atraso', 'São cobranças diferentes. Confira a unidade de cada campo antes de editar.'),
    must('admin.ajustes.pacotes', 'pacotes', 'Pacotes de empréstimo', 'Cada pacote tem faixa de valor, juros e limite de recorrências.'),
  ], [win('pacote', 'Criar ou editar pacote', 'Defina faixa, juros e recorrências. Evite faixas que se sobreponham.')]),
  ajuste('metas', 'Metas', 'GOALS', [
    when('admin.ajustes.metas', 'metas', 'Metas do mês', 'Volume, clientes novos e aprovação aparecem no Dashboard, em KPIs Avançados.'),
    when('admin.ajustes.projecoes', 'projecoes', 'Projeções do ano', 'Alimentam o gráfico de receita projetada. São expectativas, não valores recebidos.'),
  ]),
  ajuste('automacao', 'Automação', 'AUTOMATION', [
    must('admin.ajustes.regua', 'regras', 'Regras de mensagem', 'Cada regra tem um dia, um canal e um texto. O horário e o liga e desliga ficam em Réguas de Cobrança.'),
  ], [win('regra', 'Criar ou editar regra', 'Escolha quando enviar, por qual canal e o texto. Os campos entre chaves são trocados pelos dados do cliente.')]),
  ajuste('integracoes', 'Integrações', 'INTEGRATION', [
    step('whatsapp', 'WhatsApp da empresa', 'Mostra se a conexão está ativa. Desconectar interrompe o atendimento pelo número.'),
    must('admin.ajustes.email', 'email', 'E-mail do sistema', 'O teste envia um e-mail real ao endereço informado. O guia não revela chaves nem testa conexões.'),
    must('admin.ajustes.teste-push', 'teste-push', 'Teste de notificação', 'Envia uma única notificação neutra para este aparelho e mostra cada etapa confirmada. Nenhum cliente recebe.'),
  ], [win('conectar', 'Conectar WhatsApp', 'O pareamento usa um código no aparelho da empresa. Faça só com o celular certo em mãos.')]),
  ajuste('identidade', 'Identidade Visual', 'BRANDING', [
    step('marca', 'Nome, logotipo e cores da marca', 'Aparecem no aplicativo e nas telas de entrada. A paleta da interface tem outra aba, chamada Cores.'),
    must('admin.ajustes.empresa', 'empresa', 'Dados da marca', 'Nome e contato mostrados nas telas. A empresa dos documentos fica logo abaixo, em Empresa por função.'),
    must('admin.ajustes.funcoes', 'funcoes', 'Empresa por função', 'Define quem assina documentos novos. Copie do cartão da Receita Federal. Documento já emitido não muda.'),
  ]),
  ajuste('cores', 'Cores', 'TEMA', [
    when('admin.ajustes.paleta', 'paleta', 'Paleta da interface', 'Muda fundo, texto, cartões e avisos do sistema. É diferente das cores da marca.'),
    when('admin.ajustes.previa', 'previa', 'Prévia', 'Confira a leitura dos textos na prévia. O restante do sistema só muda depois de salvar.'),
  ]),
  ajuste('pagamentos', 'Pagamentos', 'PAYMENTS', [
    must('admin.ajustes.recebimento', 'recebimento', 'Chave de recebimento', 'É para esta chave que os clientes pagam. Confira tipo, chave e nome do recebedor com muita atenção.'),
    step('conferir', 'Teste antes de confiar', 'Depois de salvar, confira o nome que aparece no aplicativo do banco. O guia não copia nem altera a chave.'),
  ]),
  ajuste('regiao', 'Região', 'GEOFENCING', [
    must('admin.ajustes.regiao', 'ativar', 'Restrição por região', 'Ligada, limita novos pedidos às regiões permitidas. Desligada, todas são aceitas.'),
    must('admin.ajustes.estados', 'estados', 'Estados e cidades', 'Use a sigla do estado. Listas vazias não restringem por aquele critério.'),
    must('admin.ajustes.bloqueio', 'mensagem', 'Mensagem ao cliente', 'É o texto que a pessoa vê quando está fora da área. Escreva de forma clara e respeitosa.'),
  ]),
];

export const GUIDES: TourGuide[] = [
  ...ABERTURA, ...CADASTROS, ...ANTIGOS, ...REGUAS, ...DADOS, ...CELULARES, ...FINANCEIRO,
  ...DOCUMENTOS, ...COMUNICACAO, ...ANALISES, ...SEGURANCA, ...IA, ...CURSO, ...AJUSTES,
];
