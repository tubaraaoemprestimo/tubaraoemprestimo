import type { ContratoConta } from './contratos';
import { emAberto } from './contratos';
import { dataBR, diasEntre } from '../operacao360/tempo';

/**
 * O que aparece no topo do início (H01 a H08) e em Minhas pendências. Função pura: recebe o que as fontes responderam e decide.
 * Ordem: 1. prazo vencido ou nos próximos 7 dias, do mais antigo para o mais novo; 2. tarefa sem prazo; 3. parcela mais adiante;
 * 4. o que depende da equipe; 5. convite para conhecer serviços. Empate: ordem do tipo e depois o identificador.
 * Fonte que não respondeu nunca vira "não tem": sem contratos, pedido ou comprovantes conferidos não há "Tudo em dia" nem oferta de serviço.
 */
export type Tipo = 'H01' | 'H02' | 'H03' | 'H04' | 'H05' | 'H06' | 'H07' | 'H08' | 'ATENDIMENTO' | 'CADASTRO' | 'COMPROVANTE_RECUSADO' | 'NEUTRO' | 'INDISPONIVEL';
export type Tarefa = {
    id: string; tipo: Tipo; grupo: 'AGIR' | 'EQUIPE' | 'INFO'; titulo: string; texto: string; motivo?: string | null; acao: { rotulo: string; destino: string } | null;
    prazo?: string | null; atrasada?: boolean; desde?: Date | string | null; valorCentavos?: number | null; consultarValor?: boolean;
};
export type Pedido = { id: string; status: string; valorCentavos: number | null; criadoEm: Date | string; aceitou: boolean; complementar: { pedido: string | null; revisao: string | null; motivo: string | null; pedidoEm: Date | string | null; enviadoEm: Date | string | null } | null };
export type Falta = { campo: string; rotulo: string };
export type Protocolo = { id: string; protocolo: string; tipo: string; assunto: string; status: string; em: Date | string };
export type Recusado = { id: string; contratoId: string; contratoFinal: string; obrigacaoId: string; vencimento: string; motivo: string | null; em: Date | string; podeReenviar: boolean };
export type Fonte<T> = { ok: true; dados: T } | { ok: false };
export type Entrada = {
    hoje: string; cadastro: Fonte<{ vinculado: boolean; antigo: boolean; faltas: Falta[] }>; contratos: Fonte<ContratoConta[]>; pedidos: Fonte<Pedido[]>;
    recusados: Fonte<Recusado[]>; protocolos: Fonte<Protocolo[]>; rascunho?: Fonte<{ etapa: number; em: Date | string } | null>;
};
export type Inicio = { destaque: Tarefa; outras: Tarefa[]; pendencias: Tarefa[]; quantidade: number; falhas: string[]; tudoEmDia: boolean };

export const PRAZO_CURTO = 7;
const ORDEM: Tipo[] = ['H05', 'H03', 'COMPROVANTE_RECUSADO', 'H04', 'ATENDIMENTO', 'H01', 'H06', 'H02', 'CADASTRO', 'H07', 'H08', 'NEUTRO', 'INDISPONIVEL'];
const ANDAMENTO = ['PENDING', 'RETURNING_PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE'];
const NOME: Record<string, string> = { contratos: 'contratos', pedidos: 'solicitações', recusados: 'comprovantes', protocolos: 'atendimentos', cadastro: 'cadastro', rascunho: 'rascunho da solicitação' };
export const destinoContrato = (c: Pick<ContratoConta, 'id' | 'modalidade'>, obrigacaoId?: string | null) => (c.modalidade === 'PHONE' ? '/client/financiamento-celulares' : `/client/contracts?contrato=${c.id}${obrigacaoId ? `&parcela=${obrigacaoId}` : ''}`);

function tarefasDoContrato(c: ContratoConta, hoje: string): Tarefa[] {
    const saida: Tarefa[] = [], nome = `Contrato final ${c.final}`;
    if (c.conferencia) saida.push({
        id: `conferencia:${c.id}`, tipo: 'H06', grupo: 'EQUIPE', titulo: 'Acompanhe a confirmação', desde: c.conferencia.desde,
        texto: c.conferencia.tipo === 'COMPROVANTE' ? `${nome}: recebemos seu comprovante e ele aguarda análise. Não pague de novo esta parcela.` : c.conferencia.divergente ? `${nome}: recebemos um valor diferente do cobrado. A equipe está conferindo. Não pague de novo.` : `${nome}: estamos confirmando seu pagamento. Não pague de novo.`,
        acao: { rotulo: 'Ver andamento', destino: c.conferencia.tipo === 'COMPROVANTE' ? `/client/documents?aba=comprovantes&item=${c.conferencia.comprovanteId || ''}` : destinoContrato(c, c.conferencia.obrigacaoId) },
    });
    // Um convite por contrato: a obrigação mais antiga que não está em conferência.
    const o = c.obrigacoes.filter(x => x.situacao === 'VENCIDO' || x.situacao === 'PREVISTO').sort((a, b) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : 0))[0];
    if (o && c.situacao === 'ATIVO') {
        // Pagamento em conferência trava o contrato inteiro: as outras parcelas dele só se consultam.
        const vencida = o.situacao === 'VENCIDO', dias = diasEntre(o.vencimento, hoje), nat = c.natureza === 'JUROS' ? 'juros' : 'parcela', pagar = !c.conferencia && !!c.pagamento?.podePagar && o.daVez;
        saida.push({
            id: `obrigacao:${o.id}`, tipo: 'H05', grupo: vencida || -dias <= PRAZO_CURTO ? 'AGIR' : 'INFO', atrasada: vencida, prazo: o.vencimento, valorCentavos: o.valorCentavos, consultarValor: o.valorCentavos === null,
            titulo: vencida ? 'Parcela em atraso' : 'Consulte o vencimento',
            texto: `${nome}, ${nat === 'juros' ? 'juros' : 'parcela'} ${vencida ? `com vencimento em ${dataBR(o.vencimento)}, há ${dias} ${dias === 1 ? 'dia' : 'dias'}` : dias === 0 ? 'com vencimento hoje' : `com vencimento em ${dataBR(o.vencimento)}`}.${c.vencidas > 1 && vencida ? ` Há ${c.vencidas} vencidas neste contrato.` : ''}`,
            acao: { rotulo: pagar && (vencida || -dias <= PRAZO_CURTO) ? 'Ver e pagar' : 'Ver parcela', destino: destinoContrato(c, o.id) },
        });
    }
    if (c.situacao === 'AGUARDANDO_LIBERACAO') saida.push({ id: `liberacao:${c.id}`, tipo: 'H02', grupo: 'EQUIPE', titulo: 'Contrato aprovado, liberação em andamento', texto: `${nome}: a liberação ainda não foi registrada. Não há nada a pagar agora.`, desde: c.criadoEm, acao: { rotulo: 'Ver contrato', destino: destinoContrato(c) } });
    return saida;
}

function tarefaDoPedido(p: Pedido): Tarefa | null {
    const x = p.complementar, ver = '/client/dashboard?ver=pedido';
    if (p.status === 'WAITING_DOCS') {
        const recusado = x?.revisao === 'REJECTED';
        return { id: `documento:${p.id}`, tipo: 'H03', grupo: 'AGIR', titulo: recusado ? 'Corrija seu documento' : 'Envie o documento solicitado', texto: x?.pedido ? `Pedido da equipe: ${x.pedido}` : 'A equipe pediu um documento para continuar a análise.', motivo: recusado ? x?.motivo || 'A equipe não informou o motivo. Abra um chamado se tiver dúvida.' : null, desde: x?.pedidoEm || p.criadoEm, acao: { rotulo: recusado ? 'Reenviar documento' : 'Enviar documento', destino: '/client/dashboard?abrir=documento' } };
    }
    if (p.status === 'PENDING_ACCEPTANCE' && !p.aceitou) return { id: `aceite:${p.id}`, tipo: 'H04', grupo: 'AGIR', titulo: 'Confira e assine seu contrato', texto: 'Sua proposta foi aprovada e espera sua conferência. O valor só é liberado depois do seu aceite.', desde: p.criadoEm, acao: { rotulo: 'Conferir proposta', destino: '/client/dashboard?ver=proposta' } };
    if (p.status === 'PENDING_ACCEPTANCE') return { id: `aceite:${p.id}`, tipo: 'H02', grupo: 'EQUIPE', titulo: 'Aceite recebido', texto: 'A equipe registrou seu aceite e vai seguir com a liberação.', desde: p.criadoEm, acao: { rotulo: 'Ver andamento', destino: ver } };
    if (['PENDING', 'RETURNING_PENDING'].includes(p.status)) return { id: `pedido:${p.id}`, tipo: 'H02', grupo: 'EQUIPE', titulo: 'Acompanhe sua análise', texto: x?.enviadoEm && x.revisao === 'PENDING' ? 'Recebemos seus documentos. A equipe vai conferir.' : 'Sua solicitação está com a equipe. Avisaremos quando houver resposta.', desde: p.criadoEm, acao: { rotulo: 'Ver andamento', destino: ver } };
    return null;
}

const passo = (t: Tarefa, hoje: string) => (t.prazo && diasEntre(hoje, t.prazo) <= PRAZO_CURTO ? 0 : t.grupo === 'AGIR' ? 1 : t.prazo ? 2 : t.grupo === 'EQUIPE' ? 3 : 4);
export function ordenar(ts: Tarefa[], hoje: string) {
    const chave = (t: Tarefa) => [passo(t, hoje), t.prazo || '9999', ORDEM.indexOf(t.tipo), t.id] as const;
    return ts.map(t => ({ t, k: chave(t) })).sort((a, b) => { for (let i = 0; i < 4; i++) if (a.k[i] !== b.k[i]) return a.k[i] < b.k[i] ? -1 : 1; return 0; }).map(x => x.t);
}

export function decidirInicio(e: Entrada): Inicio {
    const falhas = (['contratos', 'pedidos', 'recusados', 'protocolos', 'cadastro', 'rascunho'] as const).filter(k => e[k] && !e[k]!.ok), t: Tarefa[] = [];
    const contratos = e.contratos.ok ? e.contratos.dados : [], pedidos = e.pedidos.ok ? e.pedidos.dados : [], cad = e.cadastro.ok ? e.cadastro.dados : null;
    // Dado já pedido à equipe não volta como tarefa da pessoa: aparece como alteração em análise.
    const jaPedido = (f: Falta) => e.protocolos.ok && e.protocolos.dados.some(p => p.tipo === 'CADASTRO' && p.status !== 'RESOLVIDO' && p.assunto.toLowerCase() === `alterar ${f.rotulo.toLowerCase()}`), faltas = (cad?.faltas || []).filter(f => !jaPedido(f));
    for (const c of contratos) t.push(...tarefasDoContrato(c, e.hoje));
    for (const p of pedidos) { const x = tarefaDoPedido(p); if (x) t.push(x); }
    if (e.rascunho?.ok && e.rascunho.dados) t.push({ id: 'rascunho', tipo: 'H01', grupo: 'AGIR', titulo: 'Continue sua solicitação', texto: 'Você começou um pedido e ele está salvo. Nada foi enviado ainda.', desde: e.rascunho.dados.em, acao: { rotulo: 'Continuar de onde parei', destino: '/client/wizard?continuar=1' } });
    if (cad && !cad.vinculado) t.push({ id: 'cadastro', tipo: 'H01', grupo: 'AGIR', titulo: 'Complete seu cadastro', texto: 'Sua conta ainda não está ligada a um cadastro. Se você já era cliente, peça o link de ativação para a equipe em vez de criar outro.', acao: { rotulo: 'Falar com a equipe', destino: '/client/help?novo=1&assunto=ativacao' } });
    else if (faltas.length) t.push({ id: 'cadastro', tipo: 'H01', grupo: 'AGIR', titulo: 'Complete seu cadastro', texto: `Falta informar: ${faltas.map(f => f.rotulo).join(', ')}.`, acao: { rotulo: 'Completar agora', destino: `/client/profile?editar=${faltas[0].campo}` } });
    if (e.recusados.ok) for (const r of e.recusados.dados) {
        // Aviso velho não fica: só vale para obrigação ainda aberta e fora de conferência.
        const o = contratos.find(c => c.id === r.contratoId)?.obrigacoes.find(x => x.id === r.obrigacaoId);
        if (e.contratos.ok && (!o || o.situacao === 'PAGO' || o.situacao === 'CONFERENCIA')) continue;
        t.push({ id: `recusado:${r.id}`, tipo: 'COMPROVANTE_RECUSADO', grupo: 'AGIR', titulo: 'Comprovante recusado', texto: `Contrato final ${r.contratoFinal}, vencimento em ${dataBR(r.vencimento)}. ${r.podeReenviar ? 'Envie um comprovante correto da mesma parcela.' : 'O pagamento desta parcela é confirmado pelo pagamento online.'}`, motivo: r.motivo, desde: r.em, acao: { rotulo: r.podeReenviar ? 'Corrigir comprovante' : 'Ver parcela', destino: destinoContrato({ id: r.contratoId, modalidade: 'LOAN' }, r.obrigacaoId) } });
    }
    if (e.protocolos.ok) for (const p of e.protocolos.dados) {
        if (p.status === 'RESOLVIDO') continue;
        const agir = p.status === 'AGUARDANDO_CLIENTE';
        t.push({ id: `protocolo:${p.id}`, tipo: p.tipo === 'CADASTRO' ? 'CADASTRO' : 'ATENDIMENTO', grupo: agir ? 'AGIR' : 'EQUIPE', titulo: agir ? 'A equipe pediu uma informação' : p.tipo === 'CADASTRO' ? 'Alteração de cadastro em análise' : 'Atendimento em andamento', texto: `Protocolo ${p.protocolo}: ${p.assunto}`, desde: p.em, acao: { rotulo: agir ? 'Responder' : 'Acompanhar', destino: `/client/help?protocolo=${p.id}` } });
    }
    const essenciais = e.contratos.ok && e.pedidos.ok && e.recusados.ok && e.protocolos.ok && e.cadastro.ok, abertos = contratos.filter(c => emAberto(c.situacao)), quitados = contratos.filter(c => c.situacao === 'QUITADO');
    const andamento = pedidos.some(p => ANDAMENTO.includes(p.status)), pendente = t.some(x => x.grupo !== 'INFO');
    const tudoEmDia = essenciais && !abertos.length && !andamento && !pendente && quitados.length > 0;
    if (tudoEmDia) t.push({ id: 'em-dia', tipo: 'H07', grupo: 'INFO', titulo: 'Tudo em dia!', texto: quitados.length === 1 ? 'Seu contrato foi concluído e não há pendências abertas.' : `Seus ${quitados.length} contratos foram concluídos e não há pendências abertas.`, acao: { rotulo: 'Ver histórico e recibos', destino: '/client/statement?aba=historico' } });
    else if (essenciais && !abertos.length && !andamento && !pendente && !quitados.length) t.push({ id: 'servicos', tipo: 'H08', grupo: 'INFO', titulo: 'Conheça os serviços disponíveis', texto: 'Seu cadastro está completo. Veja as opções e simule antes de pedir. Nada é solicitado sem você confirmar.', acao: { rotulo: 'Ver serviços', destino: '/client/wizard' } });
    else if (quitados.length && e.contratos.ok) {
        const c = [...quitados].sort((a, b) => +new Date(b.concluidoEm || 0) - +new Date(a.concluidoEm || 0) || (a.id < b.id ? -1 : 1))[0];
        t.push({ id: `quitado:${c.id}`, tipo: 'H07', grupo: 'INFO', titulo: `Contrato final ${c.final} quitado`, texto: 'Este contrato foi concluído. Os outros itens da conta continuam valendo.', desde: c.concluidoEm, acao: { rotulo: 'Ver histórico', destino: '/client/statement?aba=historico' } });
    }
    const fila = ordenar(t, e.hoje), aviso: Tarefa = { id: 'indisponivel', tipo: 'INDISPONIVEL', grupo: 'INFO', titulo: 'Não foi possível conferir tudo agora', texto: `Sem resposta de: ${falhas.map(f => NOME[f]).join(', ')}. O que aparece aqui pode estar incompleto.`, acao: null };
    // Há o que fazer: fica no topo, e a falha é dita ao lado. Nada confirmado para fazer: a falha é a notícia, não um "tudo certo".
    const haFazer = fila.some(x => x.grupo !== 'INFO' || x.prazo);
    const destaque = falhas.length && !haFazer ? aviso : fila[0] || { id: 'sem-pendencias', tipo: 'NEUTRO' as const, grupo: 'INFO' as const, titulo: 'Nenhuma pendência agora', texto: 'Seus contratos continuam em Meus Contratos.', acao: { rotulo: 'Ver contratos', destino: '/client/contracts' } };
    const outras = fila.filter(x => x !== destaque), pendencias = fila.filter(x => x.grupo !== 'INFO');
    return { destaque, outras, pendencias, quantidade: pendencias.length, falhas, tudoEmDia };
}
