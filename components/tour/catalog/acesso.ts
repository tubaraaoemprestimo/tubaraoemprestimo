import type { TourGuide } from '../types';
import { must, step, win } from './helpers';

// Ajuda pública e neutra: não cita áreas internas, não pede credenciais e não aponta para campos de senha.

const base = { version: 1, area: 'acesso' as const, module: 'Acesso' };

export const GUIDES: TourGuide[] = [
  {
    ...base, id: 'acesso.entrar', name: 'Entrar no aplicativo', path: 'Tela inicial do aplicativo', contexts: ['acesso.entrar'],
    steps: [
      step('instalar', 'Instalar o aplicativo', 'Quando o aparelho permite, a instalação aparece no topo desta tela. Instalar não cria uma conta.', 'acesso.entrar.instalar', { missing: 'omit' }),
      must('acesso.entrar.senha', 'senha', 'Esqueceu a senha', 'Use esta opção para receber um link de recuperação no e-mail cadastrado. Confira também a caixa de spam.'),
      step('google', 'Entrar com o Google', 'Quando o botão do Google aparece, ele entra na sua conta sem digitar senha. Na primeira vez, o aplicativo pode pedir a senha do seu cadastro ou os dados que faltam. Seus contratos não mudam.', 'acesso.entrar.google', { missing: 'omit' }),
      must('acesso.entrar.cadastro', 'cadastro', 'Primeiro acesso', 'Quem ainda não tem conta começa pelo cadastro. Se você já era cliente antes do aplicativo, peça à equipe o link de ativação.'),
      step('permissoes', 'Localização e notificações', 'Contas de cliente precisam permitir localização e notificações. O pedido aparece no próprio aparelho, e só você pode responder a ele.'),
    ],
    windows: [
      win('recuperar-senha', 'Recuperar senha', 'Informe o e-mail da conta para receber o link. A tela confirma o envio, mas não informa se o e-mail tem cadastro.'),
      win('google', 'Depois do Google', 'Se já existe um cadastro com o seu e-mail, a tela pede a senha dele uma vez para ligar os dois. Se é seu primeiro acesso, pede nome, WhatsApp e CPF. Dá para fechar e continuar depois, entrando com o Google de novo.'),
      win('biometria', 'Entrar com biometria', 'Depois do primeiro acesso, o ícone ao lado de Entrar abre a conta com a digital, o reconhecimento facial ou o PIN do aparelho, conforme o que ele oferece. A verificação é feita pelo próprio aparelho, e a senha continua funcionando.'),
      win('bloqueio-permissao', 'Permissão bloqueada', 'Se você negou a localização ou as notificações, libere nas configurações do navegador ou do aparelho. A tela mostra o passo a passo e confere sozinha quando você voltar.'),
      win('bloqueio-biometria', 'Aplicativo bloqueado', 'Ao reabrir o aplicativo, ele pode pedir a digital, o reconhecimento facial ou o PIN do aparelho antes de mostrar seus dados. Há sempre a opção de entrar com a senha.'),
    ],
  },
  {
    ...base, id: 'acesso.cadastro', name: 'Criar uma conta', path: 'Tela inicial, opção Cadastre-se', contexts: ['acesso.cadastro'],
    steps: [
      step('google', 'Cadastro com o Google', 'O Google confirma seu e-mail e o aplicativo pede só o que falta: nome, WhatsApp e CPF.', 'acesso.cadastro.google', { missing: 'omit' }),
      step('foto', 'Foto de perfil', 'É opcional. Dá para tirar ou escolher uma foto, ajustar o recorte ou seguir sem ela. Você pode trocar ou remover depois, em Meu Perfil.', 'acesso.cadastro.foto', { missing: 'omit' }),
      step('dados', 'Dados da conta', 'Use um e-mail e um WhatsApp aos quais você tenha acesso. É por eles que chegam os avisos da sua conta.'),
      must('acesso.cadastro.indicacao', 'indicacao', 'Código de indicação', 'Este campo é opcional. Preencha só se alguém tiver passado um código para você.'),
      must('acesso.cadastro.privacidade', 'privacidade', 'Antes de criar', 'Leia o aviso sobre seus dados. Criar uma conta não solicita crédito.'),
    ],
  },
  {
    ...base, id: 'acesso.nova-senha', name: 'Definir nova senha', path: 'Link recebido por e-mail', contexts: ['acesso.nova-senha.formulario'],
    steps: [
      step('nova', 'Escolha uma senha nova', 'Digite a mesma senha nos dois campos. Prefira uma que você não use em outros lugares.'),
      step('depois', 'Depois de salvar', 'Com a senha redefinida, volte para a tela de entrada e acesse com ela.'),
    ],
  },
  {
    ...base, id: 'acesso.nova-senha-link', name: 'Link de recuperação inválido', path: 'Link recebido por e-mail', contexts: ['acesso.nova-senha.link'],
    steps: [step('novo-link', 'Peça outro link', 'Links de recuperação incompletos ou antigos deixam de funcionar. Volte para a tela de entrada e use a opção Esqueceu sua senha.')],
  },
  {
    ...base, id: 'acesso.nova-senha-concluida', name: 'Senha redefinida', path: 'Link recebido por e-mail', contexts: ['acesso.nova-senha.concluida'],
    steps: [step('entrar', 'Acesse com a senha nova', 'A troca terminou. Vá para a tela de entrada e use a senha que você acabou de definir.')],
  },
  {
    ...base, id: 'acesso.ativacao', name: 'Ativar conta de cliente antigo', path: 'Link de convite enviado pela equipe', contexts: ['acesso.ativacao.form'],
    steps: [
      step('confirmar', 'Confirme que é você', 'A tela pede dados que a equipe já tem para comparar com o seu cadastro. Confira cada um com calma, porque há um limite de tentativas.'),
      step('senha', 'Escolha como entrar', 'Use o botão do Google, quando ele aparecer, ou crie uma senha. Nos dois casos seus contratos e pagamentos continuam no mesmo cadastro.'),
      step('termos', 'Leia os termos', 'O aceite é uma decisão sua. O guia não marca opções nem envia o formulário.'),
    ],
  },
  {
    ...base, id: 'acesso.ativacao-convite', name: 'Situação do convite', path: 'Link de convite enviado pela equipe',
    contexts: ['acesso.ativacao.loading', 'acesso.ativacao.invalid', 'acesso.ativacao.done'],
    steps: [step('situacao', 'Confira o aviso da tela', 'Um convite pode estar em verificação, já ter sido usado ou ter perdido a validade. Se não funcionar, peça um novo link ao atendimento. Se já ativou, basta entrar.')],
  },
  {
    ...base, id: 'acesso.assinar-link', name: 'Assinar um documento por link', path: 'Link de assinatura enviado pela equipe', contexts: [],
    steps: [
      step('ler', 'Leia o documento inteiro', 'Confira seu nome, os valores e as datas antes de assinar. Se algo estiver diferente do combinado, fale com a equipe.'),
      step('etapas', 'O que a tela pede', 'São três etapas: localização, assinatura desenhada e uma foto do seu rosto. O aparelho pede autorização para cada uma.'),
      step('decisao', 'A decisão é sua', 'O documento só é registrado depois das três etapas. Por segurança, a página de assinatura não tem guia por cima dela.'),
    ],
  },
];
