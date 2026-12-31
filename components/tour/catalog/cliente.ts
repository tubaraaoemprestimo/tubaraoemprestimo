import type { TourGuide, TourStep } from '../types';
import { must, step, when, win } from './helpers';

const base = { version: 1, area: 'cliente' as const };

const CHAT = win('atendimento', 'Atendimento por conversa', 'O ícone de conversa abre um painel para escrever sua dúvida. A mensagem só sai quando você toca em enviar.');
const AVISOS = win('avisos', 'Painel de avisos', 'O sino abre a lista de avisos da sua conta. Fechar o painel não apaga os avisos.');
const POPUP = win('campanha', 'Aviso de campanha', 'Às vezes uma campanha aparece ao abrir o Início. Feche para continuar usando o aplicativo. Ela não contrata nada sozinha.');

// ---------- Solicitação de serviço: um guia por etapa e por modalidade ----------

type Modalidade = 'CLT' | 'AUTONOMO' | 'MOTO' | 'GARANTIA' | 'LIMPA_NOME' | 'INVESTIDOR';
const NOME: Record<Modalidade, string> = {
  CLT: 'Empréstimo CLT', AUTONOMO: 'Capital para comércio', MOTO: 'Financiamento de moto',
  GARANTIA: 'Empréstimo com garantia', LIMPA_NOME: 'Limpa Nome', INVESTIDOR: 'Investidor',
};

const etapa = (m: Modalidade, n: number, nome: string, passos: TourStep[], janelas?: TourGuide['windows']): TourGuide => ({
  ...base, id: `cliente.solicitar.${m.toLowerCase().replace('_', '-')}-${n}`, module: `Solicitação: ${NOME[m]}`, name: `Etapa ${n}, ${nome}`,
  path: `Início, Solicitar Crédito, ${NOME[m]}, etapa ${n}`, contexts: [`cliente.solicitar.${m}.${n}`],
  steps: [...passos, must('cliente.solicitar.progresso', 'progresso', 'Onde você está', 'O topo mostra a etapa atual. Voltar uma etapa mantém o que já foi preenchido, e nada é enviado antes da última etapa.')],
  windows: janelas,
});

const CAPTURA = [
  win('camera', 'Câmera e galeria', 'Ao tocar em uma foto ou vídeo, o aparelho pede permissão e abre a câmera ou seus arquivos. O guia não funciona por cima da câmera e não acessa seus arquivos.'),
];
const ASSINATURA = [
  win('assinatura', 'Campo de assinatura', 'A assinatura é desenhada com o dedo ou o mouse. Limpe e refaça se não ficar parecida com a do seu documento. O guia não assina por você.'),
];

const termos = (m: Modalidade, n: number, texto: string) => etapa(m, n, 'Termos', [
  step('ler', 'Leia as condições', texto),
  step('aceite', 'O aceite é seu', 'Só marque que concorda depois de entender prazo, valor e o que acontece em caso de atraso. O guia não marca essa opção.'),
]);
const dados = (m: Modalidade, n: number, texto: string) => etapa(m, n, 'Dados pessoais', [
  step('dados', 'Dados do titular', texto),
  step('conferir', 'Confira antes de seguir', 'Compare nome e CPF com o seu documento. Campos incompletos são sinalizados na própria tela.'),
]);
const documentos = (m: Modalidade, n: number, texto: string) => etapa(m, n, 'Documentos', [
  step('separar', 'Separe os documentos', texto),
  step('qualidade', 'Fotos legíveis', 'Prefira um lugar claro, sem reflexo e com as bordas do documento aparecendo. Cada item mostra quando o arquivo foi recebido.'),
], CAPTURA);
const banco = (m: Modalidade, n: number) => etapa(m, n, 'Dados bancários', [
  step('conta', 'Conta do titular', 'Informe uma conta no seu nome. Um dado errado aqui pode atrasar um depósito, se o pedido for aprovado.'),
]);
const confirmar = (m: Modalidade, n: number, texto: string) => etapa(m, n, 'Confirmação', [
  step('revisar', 'Revise o resumo', texto),
  step('enviar', 'O que acontece ao enviar', 'O envio manda seu pedido para análise da equipe. Isso não garante aprovação nem liberação de valor.'),
], m === 'LIMPA_NOME' ? undefined : ASSINATURA);

const SOLICITACAO: TourGuide[] = [
  {
    ...base, id: 'cliente.solicitar.servico', module: 'Solicitar crédito e serviços', name: 'Escolher o serviço', path: 'Início, Solicitar Crédito',
    contexts: ['cliente.solicitar', 'cliente.solicitar.servico'],
    steps: [
      step('opcoes', 'Compare as opções', 'Cada cartão é um serviço diferente, com documentos e etapas próprias. Leia a descrição antes de escolher.'),
      when('cliente.solicitar.rascunho', 'rascunho', 'Solicitação começada', 'O que você já preencheu fica salvo na sua conta. Continue de onde parou ou descarte. Aceite, selfie, fotos, vídeos e assinatura são refeitos.'),
      must('cliente.solicitar.progresso', 'etapas', 'Quantas etapas são', 'O número de etapas muda conforme o serviço. Escolher um cartão ainda não envia nenhum pedido.'),
    ],
  },
  etapa('CLT', 2, 'Valores', [step('valor', 'Quanto você precisa', 'Escolha o valor e compare com o total a pagar. As condições mostradas são as do momento e dependem de análise.'), step('garantia', 'Garantia, se pedida', 'Alguns valores pedem um bem em garantia, com fotos ou vídeo. A tela avisa quando isso for necessário.')], CAPTURA),
  termos('CLT', 3, 'Esta etapa explica juros, vencimento e regras do empréstimo CLT. Confira o dia de pagamento informado.'),
  dados('CLT', 4, 'Além dos seus dados, esta modalidade pede informações do seu trabalho e contatos de referência.'),
  documentos('CLT', 5, 'Tenha em mãos identidade, conta de água ou luz, um boleto no seu nome, comprovante de renda e a Carteira de Trabalho Digital em PDF. A etapa também pede selfie com o documento e vídeo da residência.'),
  banco('CLT', 6),
  confirmar('CLT', 7, 'Confira valor, recorrências, dados e documentos antes da declaração e da assinatura.'),

  etapa('AUTONOMO', 2, 'Valores', [step('valor', 'Capital para o comércio', 'Escolha o valor de acordo com o movimento do seu negócio. Compare o total e a cobrança prevista antes de seguir.')]),
  termos('AUTONOMO', 3, 'No capital para comércio, o prazo é contado em dias de pagamento. Confira a quantidade de dias e o valor de cada um.'),
  dados('AUTONOMO', 4, 'Informe seus dados e os do seu comércio, como endereço e atividade, além de contatos de referência.'),
  documentos('AUTONOMO', 5, 'Tenha em mãos identidade, CNH, conta de água ou luz, um boleto no seu nome e comprovante de renda. A etapa também pede selfie com o documento e vídeo do seu local de trabalho.'),
  banco('AUTONOMO', 6),
  confirmar('AUTONOMO', 7, 'Confira valor, dias de pagamento, dados do comércio e documentos antes da declaração e da assinatura.'),

  termos('MOTO', 2, 'Esta etapa apresenta entrada, recorrências e regras do financiamento de moto. Leia o que está incluído no valor.'),
  dados('MOTO', 3, 'Informe seus dados e os do seu trabalho. A CNH será pedida na etapa de documentos.'),
  etapa('MOTO', 4, 'Produto', [step('moto', 'Conheça a moto', 'Confira modelo, ano e o que acompanha o veículo. As fotos são ilustrativas do produto oferecido.'), step('condicao', 'Entrada e recorrências', 'Compare o valor de entrada com o das recorrências antes de continuar.')]),
  documentos('MOTO', 5, 'Tenha em mãos identidade, CNH, conta de água ou luz e comprovante de renda. A etapa também pede selfie com o documento e foto da fachada da sua casa.'),
  confirmar('MOTO', 6, 'Confira o modelo, a entrada, as recorrências e seus documentos antes da declaração e da assinatura.'),

  etapa('GARANTIA', 2, 'Valores', [step('valor', 'Quanto você precisa', 'O valor pedido será comparado com o bem oferecido em garantia. Confira o total a pagar antes de seguir.')]),
  termos('GARANTIA', 3, 'Esta etapa explica o que acontece com o bem dado em garantia durante o contrato e em caso de atraso.'),
  etapa('GARANTIA', 4, 'Garantia', [step('bem', 'Descreva o bem', 'Informe o tipo, a descrição e um valor estimado realista. É possível cadastrar mais de um item.'), step('fotos', 'Fotos do bem', 'Cada item precisa de pelo menos uma foto nítida. Mostre o estado real do bem.')], CAPTURA),
  dados('GARANTIA', 5, 'Informe os dados do titular do pedido. O bem oferecido precisa estar ligado a você, conforme pedido na tela.'),
  documentos('GARANTIA', 6, 'Tenha em mãos identidade, conta de água ou luz, um boleto no seu nome e comprovante de renda. A etapa também pede selfie com o documento e vídeo da residência.'),
  banco('GARANTIA', 7),
  confirmar('GARANTIA', 8, 'Confira valor, bem em garantia, dados e documentos antes da declaração e da assinatura.'),

  termos('LIMPA_NOME', 2, 'Limpa Nome é um serviço, não um empréstimo. Confira o que está incluído, o prazo informado e o valor cobrado.'),
  dados('LIMPA_NOME', 3, 'Informe o nome e o CPF ou CNPJ que será atendido pelo serviço, além de um contato válido.'),
  etapa('LIMPA_NOME', 4, 'Autorização', [step('termo', 'Termo de representação', 'Este documento autoriza a empresa a agir em seu nome no serviço contratado. Leia tudo antes de assinar.')], ASSINATURA),
  confirmar('LIMPA_NOME', 5, 'Confira os dados de quem será atendido e as condições do serviço. O envio depende da assinatura da etapa anterior.'),

  etapa('INVESTIDOR', 2, 'Saiba mais', [step('entender', 'Entenda como funciona', 'Leia as regras do investimento, o prazo e as condições de retirada antes de informar qualquer valor.')]),
  etapa('INVESTIDOR', 3, 'Seus dados', [step('contato', 'Dados para contato', 'A equipe usa estas informações para falar com você sobre a proposta. Informe o melhor horário para contato.')]),
  etapa('INVESTIDOR', 4, 'Investimento', [step('valor', 'Valor e modelo', 'Compare as faixas e a forma de remuneração. Os números mostrados descrevem a proposta e não substituem o contrato.')]),
  etapa('INVESTIDOR', 5, 'Segurança', [step('garantias', 'Leia as garantias', 'Confira como a empresa descreve a proteção do investimento e tire suas dúvidas antes de aceitar.')]),
  etapa('INVESTIDOR', 6, 'Confirmação', [step('revisar', 'Revise sua proposta', 'Confira valor, prazo e modelo. O envio registra seu interesse para análise da equipe, sem transferir dinheiro.')]),
];

// ---------- Financiamento de celular ----------

const celular = (id: string, nome: string, contexto: string, passos: TourStep[]): TourGuide => ({
  ...base, id: `cliente.celular.${id}`, module: 'Financiamento de celular', name: nome,
  path: 'Meus financiamentos de celulares, Nova solicitação', contexts: [`cliente.celular-pedido.${contexto}`], steps: passos,
});
const topoCelular = must('cliente.celular-pedido.etapa', 'etapa', 'Etapa do pedido', 'O topo mostra em que etapa você está. A seta volta uma etapa sem enviar nada.');

const CELULAR: TourGuide[] = [
  celular('apresentacao', 'Etapa 1, condições', '0', [step('condicoes', 'Condições gerais', 'Confira número de recorrências, entrada mínima e juros. Toda proposta passa por análise.'), topoCelular]),
  celular('indisponivel', 'Solicitação indisponível', 'indisponivel', [step('aguarde', 'Sem novas solicitações agora', 'O financiamento de celular não está aberto no momento. Propostas e contratos que você já tenha continuam em Meus financiamentos.')]),
  celular('aparelho', 'Etapa 2, aparelho', '1', [step('escolher', 'Compare os aparelhos', 'Confira armazenamento, cor e estado de cada opção. Sem o modelo que procura, você pode pedir uma cotação.'), topoCelular]),
  celular('simulacao', 'Etapa 3, simulação', '2', [step('simular', 'Entrada e recorrências', 'Mude a entrada e a quantidade de recorrências para comparar cenários. A simulação não aprova nem reserva o aparelho.'), topoCelular]),
  celular('dados', 'Etapa 4, seus dados', '3', [step('dados', 'Renda, ocupação e documentos', 'Informe valores reais e envie arquivos legíveis. Cada documento mostra quando foi recebido.'), topoCelular]),
  celular('revisao', 'Etapa 5, revisão', '4', [step('resumo', 'Confira o resumo', 'Compare aparelho, entrada, recorrências e total antes de decidir.'), step('aceites', 'Autorizações', 'Leia a autorização de uso dos dados e os termos. O guia não marca opções nem envia a proposta.'), topoCelular]),
  celular('enviada', 'Etapa 6, proposta enviada', '5', [step('protocolo', 'Guarde o protocolo', 'O número identifica sua proposta no atendimento. O envio não confirma a aprovação.'), topoCelular]),
];

export const GUIDES: TourGuide[] = [
  {
    ...base, id: 'cliente.visao-geral', module: 'Comece por aqui', name: 'Visão geral do aplicativo', path: 'Qualquer tela', contexts: [], overview: true,
    steps: [
      when('cliente.privacidade', 'privacidade', 'Sua privacidade', 'O ícone de olho esconde ou mostra os valores do Início, dos avisos e do calendário. A escolha fica guardada neste aparelho.'),
      when('cliente.avisos', 'avisos', 'Avisos', 'O sino reúne os avisos da sua conta. Tocar em um aviso abre o assunto dele. Ler o aviso não resolve a pendência.'),
      when('cliente.navegacao', 'navegacao', 'As quatro áreas', 'Início resume sua conta. Contratos mostra valores e cobranças. Documentos guarda seus arquivos. Perfil cuida do seu acesso.'),
      when('cliente.menu', 'menu', 'Menu do aplicativo', 'Aqui ficam contratos, extrato, documentos, perfil, ajuda e indicações. Escolha pelo assunto que você procura.'),
      when('cliente.atendimento', 'atendimento', 'Falar com a gente', 'O ícone de conversa abre o atendimento. Abrir a conversa não envia nenhuma mensagem.'),
      step('proximo', 'Por onde continuar', 'Se você tem um contrato, comece por Contratos e confira o próximo vencimento. Em cada tela, este mesmo botão explica o que está nela.'),
    ],
  },
  {
    ...base, id: 'cliente.inicio', module: 'Início', name: 'Sua tela inicial', path: 'Início', contexts: ['cliente.inicio'],
    steps: [
      must('cliente.inicio.destaque', 'destaque', 'O que importa agora', 'O primeiro quadro traz a ação mais importante da sua conta. Abaixo dele ficam os outros assuntos e o atalho para Minhas pendências.'),
      when('cliente.inicio.pendencia', 'pendencia', 'Documento pendente', 'Há um documento esperando você. Leia o pedido da equipe antes de escolher o arquivo.'),
      when('cliente.inicio.aceite', 'aceite', 'Proposta aguardando decisão', 'Compare o valor solicitado, o valor aprovado e as recorrências. O aceite tem uma tela própria de conferência e é uma decisão sua.'),
      when('cliente.inicio.pedido', 'pedido', 'Andamento do pedido', 'A etapa destacada mostra em que ponto está sua solicitação. Um pedido em análise ainda não é dinheiro liberado.'),
      must('cliente.inicio.saldo', 'saldo', 'Saldo e vencimento', 'O saldo é o total em aberto. O vencimento mostra a cobrança mais antiga, com o contrato dela. Sem cobrança para pagar, a tela explica o motivo.'),
      must('cliente.inicio.servicos', 'servicos', 'Meus serviços', 'Daqui você chega ao pedido de crédito, aos contratos e ao extrato.'),
    ],
    windows: [
      win('enviar-documento', 'Enviar documento', 'Aparece quando a equipe pede um arquivo. Leia o que foi pedido, escolha fotos, PDF ou vídeo e confira a lista antes de enviar.'),
      win('nivel-ouro', 'Nível Ouro', 'Explica como o nível é alcançado e quais benefícios ele descreve. Ativar um benefício é uma escolha feita nessa janela.'),
      win('aceitar-proposta', 'Conferir e aceitar', 'Mostra os valores mesmo com o modo de esconder ligado. Nada é aceito até você tocar em Aceitar proposta.'),
      win('ofertas', 'Suas ofertas', 'Reúne crédito pré-aprovado e propostas de parcelamento, quando existem. Compare valor, taxa, total e validade.'),
      win('cupons', 'Seus cupons', 'Mostra código, validade e limite de uso. Copiar o código não aplica o desconto sozinho.'),
      win('historico', 'Histórico de solicitações', 'Lista seus pedidos anteriores com valor, data e situação de cada um.'),
      win('campanhas', 'Campanhas e parceiros', 'Traz campanhas ativas. Alguns itens abrem páginas de parceiros fora do aplicativo.'),
      AVISOS, CHAT, POPUP,
    ],
  },
  {
    ...base, id: 'cliente.oportunidades', module: 'Início', name: 'Oportunidades, benefícios e arquivos', path: 'Início, seção Oportunidades', contexts: ['cliente.inicio'],
    steps: [
      when('cliente.inicio.oferta', 'oferta', 'Oferta disponível', 'Este cartão mostra uma oferta para consulta. Ela é diferente de um pedido já enviado e depende das condições exibidas.'),
      must('cliente.inicio.oportunidades', 'ofertas', 'Ofertas, cupons e campanhas', 'Cada botão abre uma consulta própria. Uma marca no botão indica que há algo disponível.'),
      must('cliente.inicio.beneficios', 'beneficios', 'Nível, indicações e histórico', 'Nível Ouro mostra sua evolução. Indicações abre seu código. Histórico lista os pedidos já feitos.'),
      when('cliente.inicio.contrato', 'contrato', 'Contrato em PDF', 'Quando o contrato está pronto, dá para baixar uma cópia por aqui.'),
      when('cliente.inicio.transferencia', 'transferencia', 'Comprovante de transferência', 'Mostra o comprovante do valor enviado a você. Confira a data e o valor.'),
    ],
  },
  {
    ...base, id: 'cliente.contratos', module: 'Contratos', name: 'Meus contratos', path: 'Contratos', contexts: ['cliente.contratos.carteira'],
    steps: [
      when('cliente.contratos.seletor', 'seletor', 'Escolha o contrato', 'Com mais de um contrato, confira o código selecionado. Tudo abaixo muda junto com ele.'),
      must('cliente.contratos.abas', 'abas', 'Contratos ou calendário', 'Contratos mostra um de cada vez. Calendário mostra os vencimentos e os pagamentos confirmados do mês.'),
      when('cliente.contratos.resumo', 'resumo', 'Situação do contrato', 'Compare o valor contratado com o que ainda falta. Quitado se refere ao contrato inteiro, não a uma cobrança.'),
      when('cliente.contratos.situacao', 'situacao', 'O que vale agora', 'Mostra a cobrança da vez com o valor de agora. Se há comprovante ou pagamento em conferência, avisa para não pagar de novo.'),
      when('cliente.contratos.cobrancas', 'cobrancas', 'Situação de cada cobrança', 'Confira vencimento, valor e situação de cada linha. O botão de pagar aparece na cobrança mais antiga, quando ela pode ser paga.'),
      step('duvida', 'Algo não confere', 'Se um valor parecer errado, use o pedido de conferência do próprio contrato antes de pagar.'),
    ],
    windows: [
      win('tipo-pagamento', 'Tipo de pagamento', 'Cada botão mostra o valor fechado da cobrança. Pagar só os juros mantém o valor emprestado em aberto. A quitação encerra a dívida.'),
      win('cobranca-gerada', 'Cobrança gerada', 'Mostra o valor e a forma de pagar. Se o pagamento for on-line, a confirmação é automática. Em Pix com chave, confira o nome de quem recebe.'),
      win('pix', 'Pagamento por Pix', 'Traz o código e a opção de enviar o comprovante. O comprovante passa por conferência antes de a cobrança mudar de situação.'),
      win('recibo', 'Recibo de pagamento', 'Aparece nas cobranças já pagas. Confira contrato, data e valor antes de guardar ou compartilhar.'),
      win('conferencia', 'Pedir conferência', 'Descreva o que parece errado no contrato. O pedido segue para a equipe e não altera valores na hora.'),
      CHAT,
    ],
  },
  {
    ...base, id: 'cliente.calendario', module: 'Contratos', name: 'Calendário financeiro', path: 'Contratos, Calendário', contexts: ['cliente.contratos.calendario'],
    steps: [
      when('cliente.contratos.calendario', 'calendario', 'Vencimentos do mês', 'Toque em um dia marcado para ver os itens dele. O dia é sempre o vencimento do contrato, e a legenda explica cada situação.'),
    ],
  },
  {
    ...base, id: 'cliente.contratos-vazio', module: 'Contratos', name: 'Sem contratos', path: 'Contratos', contexts: ['cliente.contratos.vazio'],
    steps: [must('cliente.contratos.sem-contrato', 'vazio', 'Seus contratos aparecerão aqui', 'Ainda não há contrato ligado a esta conta. Se você já era cliente antes do aplicativo, peça à equipe o link de ativação.')],
  },
  {
    ...base, id: 'cliente.pagamento', module: 'Contratos', name: 'Retorno do pagamento', path: 'Abre sozinho ao voltar da página de pagamento', contexts: ['cliente.pagamento'],
    steps: [
      must('cliente.pagamento.resultado', 'resultado', 'Leia a situação', 'Voltar para esta tela, sozinho, não confirma o pagamento. Vale a situação escrita aqui.'),
      step('repetir', 'Antes de pagar de novo', 'Se a situação ainda não mudou, espere alguns minutos e confira a cobrança em Contratos.'),
    ],
  },
  ...(['all', 'contracts', 'receipts', 'comprovantes', 'enviados'] as const).map((aba, i): TourGuide => {
    const nome = ['Todos os documentos', 'Documentos: contratos', 'Documentos: recibos', 'Comprovantes enviados', 'Documentos enviados'][i];
    const texto = [
      'Aqui estão contratos, recibos e declarações de quitação juntos. Use as opções para ver um tipo de cada vez.',
      'A lista mostra só contratos. Compare o número final e a data para abrir o contrato certo.',
      'A lista mostra recibos de pagamento confirmado, quitações e a transferência que a empresa fez para você.',
      'A lista mostra os comprovantes que você enviou e a situação de cada um. Recebido ainda não quer dizer pagamento confirmado.',
      'A lista mostra os documentos que você enviou na análise. Quando um é recusado, o motivo e o botão de reenvio aparecem nele.',
    ][i];
    return {
      ...base, id: `cliente.documentos-${['todos', 'contratos', 'recibos', 'comprovantes', 'enviados'][i]}`, module: 'Documentos', name: nome, path: `Documentos, ${['Todos', 'Contratos', 'Recibos', 'Comprovantes enviados', 'Documentos enviados'][i]}`,
      contexts: [`cliente.documentos.${aba}`],
      steps: [
        must('cliente.documentos.totais', 'totais', 'Quantos de cada tipo', 'Os totais contam contratos, recibos e quitações da sua conta, mesmo com um filtro ativo.'),
        must('cliente.documentos.filtros', 'filtro', 'O que está na lista', texto),
        when('cliente.documentos.lista', 'lista', 'Confira o arquivo', 'Compare o título, a data e a situação antes de ver ou baixar. Um documento recusado mostra o motivo e o botão para reenviar.'),
        must('cliente.documentos.busca', 'busca', 'Encontre mais rápido', 'Procure por nome ou escolha o contrato e a situação. Os filtros se somam.'),
        when('cliente.documentos.vazio', 'vazio', 'Nenhum documento aqui', 'Seus documentos aparecerão nesta lista. Confira se o filtro atual não está escondendo outros tipos.'),
      ],
      windows: [
        win('visualizar', 'Visualizar documento', 'Abre o documento inteiro para leitura. Dali você baixa, imprime ou salva em PDF.'),
      ],
    };
  }),
  {
    ...base, id: 'cliente.extrato', version: 2, module: 'Conta', name: 'Pagamentos confirmados', path: 'Início, Extrato', contexts: ['cliente.extrato.pagamentos'],
    steps: [
      must('cliente.extrato.topo', 'topo', 'Só pagamentos confirmados', 'Aqui ficam os pagamentos com baixa no sistema, só dos seus contratos. Comprovante enviado e promessa não entram.'),
      must('cliente.extrato.abas', 'abas', 'Pagamentos ou histórico', 'Pagamentos serve para conferir valores. Meu histórico mostra também contratos iniciados e concluídos.'),
      when('cliente.extrato.periodo', 'periodo', 'Escolha o período', 'A lista, a soma e o PDF usam o mesmo período. Sem datas, aparece tudo o que há registrado.'),
      when('cliente.extrato.itens', 'itens', 'Encontre um pagamento', 'Compare data, contrato e valor. Quando existe recibo, o atalho abre o documento.'),
      when('cliente.extrato.vazio', 'vazio', 'Nenhum pagamento', 'Quando um pagamento seu for confirmado, ele aparecerá aqui. Confira também se há um período escolhido.'),
    ],
  },
  {
    ...base, id: 'cliente.historico', module: 'Conta', name: 'Meu histórico', path: 'Início, Extrato, Meu histórico', contexts: ['cliente.extrato.historico'],
    steps: [
      when('cliente.extrato.historico', 'resumo', 'Desde quando você é cliente', 'Cliente desde e conta no aplicativo são datas diferentes. Contratos cancelados não contam como concluídos.'),
    ],
  },
  {
    ...base, id: 'cliente.pendencias', module: 'Conta', name: 'Minhas pendências', path: 'Início, Minhas pendências', contexts: ['cliente.pendencias'],
    steps: [
      must('cliente.pendencias.topo', 'grupos', 'Você ou a equipe', 'Preciso agir é o que depende de você. Aguardando a equipe é o que está em análise. Cada item sai da lista quando é resolvido.'),
    ],
  },
  {
    ...base, id: 'cliente.perfil', module: 'Conta', name: 'Meu perfil', path: 'Perfil', contexts: ['cliente.perfil'],
    steps: [
      must('cliente.perfil.foto', 'foto', 'Foto de perfil', 'Toque na foto para ver, ajustar, trocar ou remover. É opcional e serve só para personalizar seu perfil. A equipe autorizada pode vê-la no atendimento.'),
      when('cliente.perfil.dados', 'dados', 'Seus dados', 'O lápis pede uma correção. Nome, telefone e e-mail valem depois que a equipe confere. O endereço muda na hora.'),
      must('cliente.perfil.conta', 'conta', 'Segurança e preferências', 'Senha, Google, dispositivos, histórico de acessos e avisos ficam aqui. Termos e Política de Privacidade abrem em outra página.'),
      must('cliente.perfil.sair', 'sair', 'Sair do aplicativo', 'Encerra a sessão neste aparelho. Use em celulares emprestados ou compartilhados.'),
    ],
    windows: [
      win('alterar-senha', 'Alterar senha', 'Pede a senha atual e a nova, duas vezes. Feche a janela se quiser desistir; nada muda até você confirmar.'),
      win('google', 'Conta Google', 'Vincular pede sua senha e a escolha da conta Google. Desvincular só funciona quando há uma senha, para você não ficar sem forma de entrar.'),
      win('conta', 'Dados, aparelhos e avisos', 'Cada opção abre uma janela própria. Pedidos de alteração e de remoção de aparelho geram um protocolo para você acompanhar.'),
    ],
  },
  {
    ...base, id: 'cliente.ajuda', version: 2, module: 'Conta', name: 'Ajuda e perguntas frequentes', path: 'Menu, Ajuda', contexts: ['cliente.ajuda.perguntas'],
    steps: [
      must('cliente.ajuda.canais', 'canais', 'Chat ou chamado', 'O chat responde na hora às dúvidas simples. O chamado vai para a equipe e gera um protocolo.'),
      must('cliente.ajuda.abas', 'abas', 'Perguntas ou chamados', 'Perguntas reúne as dúvidas mais comuns. Meus chamados mostra os protocolos abertos por você.'),
      when('cliente.ajuda.perguntas', 'perguntas', 'Perguntas frequentes', 'Procure sua dúvida nesta lista antes de abrir um chamado. Toque na pergunta para ver a resposta.'),
      step('guias', 'Rever os guias', 'O botão de ajuda no topo guarda todos os guias. Você pode retomar um pausado ou começar de novo.', 'ajuda.guia'),
    ],
    windows: [CHAT, win('abrir-chamado', 'Abrir chamado', 'Escreva o assunto e o que aconteceu. Dá para escolher o contrato e anexar foto ou PDF. Não escreva senhas.')],
  },
  {
    ...base, id: 'cliente.chamados', module: 'Conta', name: 'Meus chamados', path: 'Ajuda, Meus chamados', contexts: ['cliente.ajuda.protocolos'],
    steps: [
      when('cliente.ajuda.chamados', 'lista', 'Acompanhe pelo protocolo', 'Cada chamado mostra a situação e a data da última resposta. Abra para ler a conversa e completar informações.'),
    ],
    windows: [win('protocolo', 'Conversa do protocolo', 'Mostra o que você escreveu e o que a equipe respondeu. Depois de resolvido, abra outro chamado se precisar.')],
  },
  {
    ...base, id: 'cliente.indicacoes', module: 'Indicações', name: 'Indicação e recompensas', path: 'Início, Indicações', contexts: ['cliente.indicacoes'],
    steps: [
      must('cliente.indicacoes.topo', 'codigo', 'Seu código', 'Seu código fica logo abaixo deste título. Compartilhe só com quem você conhece.'),
      must('cliente.indicacoes.pontos', 'pontos', 'Pontos e situações', 'Compare indicações aprovadas e pendentes. Uma indicação pendente ainda não gera recompensa.'),
      must('cliente.indicacoes.historico', 'historico', 'Acompanhe cada indicação', 'A lista mostra a situação de cada pessoa que usou seu código.'),
      must('cliente.indicacoes.regras', 'regras', 'Leia as regras', 'Confira quando a recompensa passa a valer e as condições de uso dos pontos.'),
    ],
  },
  {
    ...base, id: 'cliente.parceiro', module: 'Indicações', name: 'Área do parceiro', path: 'Menu, Parceiro', contexts: ['cliente.parceiro.painel'], onlyInContext: true,
    steps: [
      must('cliente.parceiro.totais', 'totais', 'Ganhos e pendências', 'Separe o total acumulado do que já foi recebido e do que ainda está pendente.'),
      must('cliente.parceiro.tabela', 'tabela', 'Tabela de comissões', 'Mostra o valor por tipo de contrato e quando cada parte é liberada.'),
      must('cliente.parceiro.comissoes', 'comissoes', 'Comissões recentes', 'Compare a situação de cada comissão com o contrato que a gerou.'),
      must('cliente.parceiro.metas', 'metas', 'Metas do mês', 'As metas dependem da quantidade de contratos e da inadimplência das suas indicações.'),
    ],
  },
  {
    ...base, id: 'cliente.parceiro-convite', module: 'Indicações', name: 'Parceria não ativada', path: 'Menu, Parceiro', contexts: ['cliente.parceiro', 'cliente.parceiro.sem-vinculo'],
    steps: [step('sem-vinculo', 'Esta área é para parceiros', 'Sua conta ainda não tem uma parceria ativa. Leia a orientação da tela para saber com quem falar.')],
  },
  {
    ...base, id: 'cliente.boas-vindas', module: 'Primeiros passos', name: 'Boas-vindas', path: 'Primeiro acesso', contexts: ['cliente.boas-vindas'],
    steps: [
      must('cliente.boas-vindas.opcoes', 'caminho', 'Escolha seu caminho', 'Já sou cliente é para quem tinha contrato antes do aplicativo. Sou cliente novo começa um pedido do zero.'),
      must('cliente.boas-vindas.entrar', 'entrar', 'Já tem acesso', 'Se você já tem e-mail e senha, use a opção de login.'),
    ],
  },
  {
    ...base, id: 'cliente.retorno', module: 'Primeiros passos', name: 'Já sou cliente', path: 'Boas-vindas, Já sou cliente', contexts: ['cliente.retorno.pedir'],
    steps: [
      must('cliente.retorno.explicacao', 'como', 'Como funciona', 'A equipe confere seus contratos antigos e envia um link de ativação pelo WhatsApp. Não é preciso contratar de novo.'),
      step('recado', 'Recado opcional', 'O recado ajuda a equipe a achar seu cadastro. Não escreva senhas nem dados de cartão.'),
    ],
  },
  {
    ...base, id: 'cliente.retorno-enviado', module: 'Primeiros passos', name: 'Pedido de ativação enviado', path: 'Boas-vindas, Já sou cliente', contexts: ['cliente.retorno.enviado'],
    steps: [step('aguarde', 'Aguarde o link', 'O pedido chegou à equipe. O link de ativação será enviado pelo WhatsApp do seu cadastro.')],
  },
  ...SOLICITACAO,
  {
    ...base, id: 'cliente.celulares', module: 'Financiamento de celular', name: 'Meus financiamentos de celulares', path: 'Menu, Meus financiamentos de celulares', contexts: ['cliente.celulares'],
    steps: [
      when('cliente.celulares.contratos', 'contratos', 'Contratos', 'Cada contrato mostra o aparelho, os valores e as recorrências. Confira o vencimento antes de pagar.'),
      when('cliente.celulares.propostas', 'propostas', 'Propostas', 'Acompanhe a situação pelo protocolo. Uma proposta em análise ainda não é um contrato.'),
      step('nova', 'Nova solicitação', 'Quando o serviço está aberto, o pedido começa no fim desta tela. Se ele não aparecer, não há novas solicitações no momento.'),
    ],
  },
  ...CELULAR,
  {
    ...base, id: 'cliente.curso', module: 'Método Tubarão', name: 'Assistir às aulas', path: 'Início, Método Tubarão', contexts: ['cliente.curso.aulas'], onlyInContext: true,
    steps: [
      must('cliente.curso.progresso', 'progresso', 'Seu progresso', 'A barra mostra quantas aulas você concluiu. Ver este guia não conclui nenhuma.'),
      when('cliente.curso.modulos', 'modulos', 'Módulos e aulas', 'Abra um módulo para ver as aulas dele. Em telas pequenas, a lista fica no botão do topo.', { keepScroll: true }),
      when('cliente.curso.aula', 'aula', 'Sobre a aula', 'Abaixo do vídeo ficam a descrição e os materiais. Marcar como concluída é uma escolha sua.'),
    ],
    windows: [win('certificado', 'Certificado', 'Fica disponível com todas as aulas concluídas. A janela permite imprimir ou salvar em PDF.')],
  },
  {
    ...base, id: 'cliente.curso-restrito', module: 'Método Tubarão', name: 'Conteúdo do curso', path: 'Início, Método Tubarão', contexts: ['cliente.curso', 'cliente.curso.restrito'], onlyInContext: true,
    steps: [step('acesso', 'Acesso separado', 'O curso é contratado à parte do crédito. Se você já comprou e vê esta tela, fale com o atendimento.')],
  },
];
