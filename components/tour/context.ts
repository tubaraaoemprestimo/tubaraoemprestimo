import type { TourArea } from './types';

// Liga a rota já resolvida pelo roteador ao contexto simbólico da tela.
// Aba, etapa e estado local chegam pelo atributo inerte `data-tb-ctx`, escrito pela própria página.

export const ROUTE_CONTEXT: Record<string, { area: TourArea; base: string }> = {
  '/': { area: 'acesso', base: 'acesso.entrar' },
  '/login': { area: 'acesso', base: 'acesso.entrar' },
  '/register': { area: 'acesso', base: 'acesso.cadastro' },
  '/reset-password': { area: 'acesso', base: 'acesso.nova-senha' },
  '/ativar': { area: 'acesso', base: 'acesso.ativacao' },

  '/wizard': { area: 'cliente', base: 'cliente.solicitar' },
  '/client/wizard': { area: 'cliente', base: 'cliente.solicitar' },
  '/client/welcome': { area: 'cliente', base: 'cliente.boas-vindas' },
  '/client/returning': { area: 'cliente', base: 'cliente.retorno' },
  '/client/dashboard': { area: 'cliente', base: 'cliente.inicio' },
  '/client/contracts': { area: 'cliente', base: 'cliente.contratos' },
  '/pagamento/retorno': { area: 'cliente', base: 'cliente.pagamento' },
  '/client/profile': { area: 'cliente', base: 'cliente.perfil' },
  '/client/pendencias': { area: 'cliente', base: 'cliente.pendencias' },
  '/client/statement': { area: 'cliente', base: 'cliente.extrato' },
  '/client/help': { area: 'cliente', base: 'cliente.ajuda' },
  '/client/documents': { area: 'cliente', base: 'cliente.documentos' },
  '/client/referrals': { area: 'cliente', base: 'cliente.indicacoes' },
  '/client/partner': { area: 'cliente', base: 'cliente.parceiro' },
  '/client/financiamento-celulares/solicitar': { area: 'cliente', base: 'cliente.celular-pedido' },
  '/client/financiamento-celulares': { area: 'cliente', base: 'cliente.celulares' },
  '/acesso': { area: 'cliente', base: 'cliente.curso' },

  '/admin': { area: 'admin', base: 'admin.painel' },
  '/admin/requests': { area: 'admin', base: 'admin.solicitacoes' },
  '/admin/customers': { area: 'admin', base: 'admin.clientes' },
  '/admin/contracts': { area: 'admin', base: 'admin.contratos' },
  '/admin/investors': { area: 'admin', base: 'admin.investidores' },
  '/admin/legacy-clients': { area: 'admin', base: 'admin.antigos' },
  '/admin/collection-automation': { area: 'admin', base: 'admin.reguas' },
  '/admin/import-contacts': { area: 'admin', base: 'admin.importar' },
  '/admin/data-search': { area: 'admin', base: 'admin.investigacao' },
  '/admin/data-search-old': { area: 'admin', base: 'admin.dados' },
  '/admin/partners': { area: 'admin', base: 'admin.parceiros' },
  '/admin/qualification-leads': { area: 'admin', base: 'admin.qualificacao' },
  '/admin/phone-financing': { area: 'admin', base: 'admin.celulares' },
  '/admin/phone-financing/mdm': { area: 'admin', base: 'admin.mdm' },
  '/admin/settings': { area: 'admin', base: 'admin.ajustes' },
  '/admin/curso': { area: 'admin', base: 'admin.curso' },
  '/admin/metodo-tubarao': { area: 'admin', base: 'admin.metodo' },
  '/admin/finance-hub': { area: 'admin', base: 'admin.financeiro' },
  '/admin/communication-hub': { area: 'admin', base: 'admin.comunicacao' },
  '/admin/security-hub': { area: 'admin', base: 'admin.seguranca' },
  '/admin/ai-hub': { area: 'admin', base: 'admin.ia' },
  '/admin/analytics-hub': { area: 'admin', base: 'admin.analises' },
  '/admin/finance': { area: 'admin', base: 'admin.fluxo' },
  '/admin/agenda': { area: 'admin', base: 'admin.agenda' },
  '/admin/score': { area: 'admin', base: 'admin.score' },
  '/admin/documents': { area: 'admin', base: 'admin.documentos' },
};

/** Área que a sessão atual pode usar nesta rota. Usa o mesmo papel que os layouts já conferem. */
export function allowedArea(pathname: string, role: string | null | undefined): TourArea | null {
  const area = ROUTE_CONTEXT[pathname]?.area;
  if (!area) return null;
  if (area === 'admin') return role === 'ADMIN' ? 'admin' : null;
  if (area === 'cliente') return role ? 'cliente' : null;
  return 'acesso';
}

/** Escolhe o marcador mais específico da rota. Marcadores de outra tela são ignorados. */
export function pickContext(pathname: string, markers: string[]): string | null {
  const base = ROUTE_CONTEXT[pathname]?.base;
  if (!base) return null;
  const own = markers.filter(m => m === base || m.startsWith(`${base}.`));
  return own.length ? own[own.length - 1] : base;
}
