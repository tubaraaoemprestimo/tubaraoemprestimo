import { Request, Response, Router } from 'express';
import { authenticate } from '../middleware/auth';
import { allowRequest } from '../services/passwordReset';
import { agendaDoMes } from '../services/conta/agenda';
import { listarAcessos } from '../services/conta/acessos';
import { listarAparelhos, naoReconheco, pedirRemocao } from '../services/conta/aparelhos';
import { CAMPOS, confirmarConta, faltasDoCadastro, historicoCadastral, lerNovoValor, lerPerfil, salvarEndereco } from '../services/conta/cadastro';
import { contratosDaConta } from '../services/conta/contratos';
import { comprovantesDaConta, documentosDaConta, pedidosDaConta, recusadosEmAberto } from '../services/conta/documentos';
import { extrato, historico, pagamentosDaConta } from '../services/conta/extrato';
import { decidirInicio, Fonte } from '../services/conta/inicio';
import { lerPreferencias, salvarPreferencia } from '../services/conta/preferencias';
import { abrirAjuda, abrirProtocolo, complementar, detalheDoCliente, lerChave, listarDoCliente } from '../services/conta/protocolos';
import { descartarRascunho, lerRascunho, resumoDoRascunho, salvarRascunho } from '../services/conta/rascunho';
import { ErroConta, Titular, titular } from '../services/conta/titular';
import { prisma } from '../services/prisma';
import { diaDoInstante } from '../services/operacao360/tempo';

/**
 * /api/minha-conta: o que a pessoa da sessão vê e pede sobre a própria conta. Nenhuma rota aceita id de usuário ou de cadastro:
 * a conta sai do token e o cadastro, do vínculo gravado. Nada aqui cria cobrança, dá baixa, envia mensagem ou muda contrato.
 */
export const minhaContaRouter = Router();
minhaContaRouter.use(authenticate);

type Rota = (t: Titular, req: Request) => Promise<unknown>;
const rota = (f: Rota) => async (req: Request, res: Response) => {
    try { res.json(await f(await titular(req.user!.id), req)); }
    catch (e: any) {
        if (e instanceof ErroConta) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
        console.error('[MinhaConta]', req.method, req.route?.path, e?.code || e?.name); // sem corpo nem dado da pessoa
        res.status(503).json({ error: 'Não foi possível consultar agora. Tente de novo.', codigo: 'INDISPONIVEL' });
    }
};
/** Gravação: até 30 por conta a cada 15 minutos. */
const grava = (f: Rota) => rota((t, req) => { if (!allowRequest(`minha-conta:${req.user!.id}`, 30)) throw new ErroConta(429, 'MUITAS_TENTATIVAS', 'Muitas alterações seguidas. Aguarde alguns minutos.'); return f(t, req); });
const comCadastro = (t: Titular) => { if (!t.cliente) throw new ErroConta(409, 'SEM_VINCULO', 'Sua conta ainda não está ligada a um cadastro.'); return t.cliente; };
async function fonte<T>(nome: string, f: () => Promise<T>): Promise<Fonte<T>> { try { return { ok: true, dados: await f() }; } catch (e: any) { console.error('[MinhaConta] seção indisponível:', nome, e?.code || e?.name); return { ok: false }; } }

/** Início e pendências em uma consulta: cada parte falha sozinha e diz que falhou. */
minhaContaRouter.get('/inicio', rota(async t => {
    const agora = new Date(), c = t.cliente, vazio = async () => [];
    const [contratos, pedidos, recusados, protocolos, rascunho] = await Promise.all([
        fonte('contratos', c ? () => contratosDaConta(t.conta.id, t.ids, agora) : vazio), fonte('pedidos', () => pedidosDaConta(t.conta.id)),
        fonte('comprovantes', c ? () => recusadosEmAberto(t.ids) : vazio), fonte('protocolos', async () => (await listarDoCliente(t.conta.id)).map(p => ({ id: p.id, protocolo: p.protocolo, tipo: p.tipo, assunto: p.assunto, status: p.status, em: p.atualizadoEm }))),
        fonte('rascunho', () => resumoDoRascunho(t.conta.id)),
    ]);
    const decisao = decidirInicio({ hoje: diaDoInstante(agora), cadastro: { ok: true, dados: { vinculado: !!c, antigo: !!c?.isLegacy, faltas: c ? faltasDoCadastro(c) : [] } }, contratos, pedidos, recusados, protocolos, rascunho });
    const ativos = contratos.ok ? contratos.dados.filter(x => x.situacao === 'ATIVO') : null;
    const somar = (k: 'saldoCentavos' | 'vencidoCentavos') => (!ativos || ativos.some(x => x[k] === null) ? null : ativos.reduce((s, x) => s + x[k]!, 0));
    // A próxima obrigação é a mais antiga que ainda não está em conferência: contrato, data e valor saem juntos.
    const vez = ativos?.filter(x => x.daVez && x.daVez.situacao !== 'CONFERENCIA').sort((a, b) => (a.daVez!.vencimento < b.daVez!.vencimento ? -1 : a.daVez!.vencimento > b.daVez!.vencimento ? 1 : +new Date(a.criadoEm) - +new Date(b.criadoEm) || (a.id < b.id ? -1 : 1)))[0];
    return {
        geradaEm: agora, nome: c?.name || t.conta.name, vinculado: !!c, ...decisao, contratos: contratos.ok ? contratos.dados.map(({ obrigacoes: _o, ...x }) => x) : null,
        resumo: contratos.ok ? { ativos: ativos!.length, saldoCentavos: somar('saldoCentavos'), vencidoCentavos: somar('vencidoCentavos'), vencidas: ativos!.reduce((s, x) => s + x.vencidas, 0), vez: vez ? { contratoId: vez.id, contratoFinal: vez.final, modalidade: vez.modalidade, obrigacaoId: vez.daVez!.id, natureza: vez.natureza, vencimento: vez.daVez!.vencimento, situacao: vez.daVez!.situacao, valorCentavos: vez.daVez!.valorCentavos, podePagar: !!vez.pagamento?.podePagar } : null } : null,
    };
}));
minhaContaRouter.get('/contratos', rota(async t => {
    if (!t.cliente) return { itens: [] };
    const [itens, pagos] = await Promise.all([contratosDaConta(t.conta.id, t.ids), pagamentosDaConta(t.ids)]), pago = new Map(pagos.map(p => [p.parcelaId, p]));
    return { itens: itens.map(c => ({ ...c, obrigacoes: c.obrigacoes.map(o => (o.situacao === 'PAGO' ? { ...o, valorCentavos: pago.get(o.id)?.valorCentavos ?? null, reciboId: pago.get(o.id)?.reciboId || null } : o)) })) };
}));

minhaContaRouter.get('/perfil', rota(t => lerPerfil(t)));
minhaContaRouter.put('/endereco', grava(async (t, req) => { await salvarEndereco(req, t, req.body); return lerPerfil(await titular(t.conta.id)); }));
minhaContaRouter.get('/alteracoes', rota(async (t, req) => (t.cliente ? historicoCadastral(t.cliente.id, true, Number(req.query.pagina) || 1) : { itens: [], haMais: false })));
/** Nome, telefone e e-mail: o valor atual continua valendo até a equipe conferir. O pedido vira protocolo. */
minhaContaRouter.post('/alteracoes', grava(async (t, req) => {
    const c = comCadastro(t), chave = lerChave(req.body?.chave), { campo, novo } = lerNovoValor(req.body?.campo, req.body?.valor), atual = campo === 'nome' ? c.name : campo === 'telefone' ? c.phone : t.conta.email;
    const repetido = await prisma.serviceTicket.findUnique({ where: { userId_clientRequestId: { userId: t.conta.id, clientRequestId: chave } }, select: { id: true } });
    if (repetido) return { protocolo: await detalheDoCliente(t.conta.id, repetido.id) };
    if (atual === novo) throw new ErroConta(409, 'SEM_MUDANCA', 'Este já é o dado do seu cadastro.');
    await confirmarConta(t.conta, req.body?.senha);
    const aberto = (await lerPerfil(t)).emAnalise.find(x => x.campo === campo);
    if (aberto) throw new ErroConta(409, 'JA_PEDIDO', `Já existe um pedido em análise para este dado: protocolo ${aberto.protocolo}.`);
    return { protocolo: await abrirProtocolo(req, t, { kind: 'CADASTRO', chave, subject: `Alterar ${CAMPOS[campo].toLowerCase()}`, body: `Pedido para alterar ${CAMPOS[campo].toLowerCase()} do cadastro.`, payload: { campo, novo } }) };
}));

/** Rascunho da solicitação: só da conta da sessão. Salvar não cria pedido. */
minhaContaRouter.get('/rascunho', rota(async t => ({ rascunho: await lerRascunho(t.conta.id) })));
minhaContaRouter.put('/rascunho', rota((t, req) => { if (!allowRequest(`rascunho:${t.conta.id}`, 600)) throw new ErroConta(429, 'MUITAS_TENTATIVAS', 'Aguarde um pouco e tente de novo.'); return salvarRascunho(t.conta.id, req.body); }));
minhaContaRouter.delete('/rascunho', rota((t, req) => descartarRascunho(t.conta.id, req.query.id)));

minhaContaRouter.get('/extrato', rota((t, req) => { comCadastro(t); return extrato(t.ids, req.query); }));
minhaContaRouter.get('/historico', rota(t => historico(t.conta, comCadastro(t), t.ids)));
minhaContaRouter.get('/agenda', rota(async (t, req) => { comCadastro(t); const [contratos, pagos] = await Promise.all([contratosDaConta(t.conta.id, t.ids), pagamentosDaConta(t.ids)]); return agendaDoMes(contratos, pagos, req.query.mes); }));
minhaContaRouter.get('/documentos', rota(async t => ({ itens: await documentosDaConta(t.conta.id, t.ids) })));
minhaContaRouter.get('/comprovantes', rota(async t => ({ itens: await comprovantesDaConta(t.ids) })));

minhaContaRouter.get('/acessos', rota((t, req) => listarAcessos(t.conta.id, Number(req.query.pagina) || 1)));
minhaContaRouter.post('/acessos/nao-reconheco', grava(async (t, req) => ({ protocolo: await naoReconheco(req, t, req.body) })));
minhaContaRouter.post('/aparelhos', rota(async (t, req) => ({ itens: await listarAparelhos(t.conta.id, { impressao: req.body?.impressao, credencial: req.body?.credencial }) })));
minhaContaRouter.post('/aparelhos/remocao', grava(async (t, req) => ({ protocolo: await pedirRemocao(req, t, req.body) })));

minhaContaRouter.get('/preferencias', rota(t => lerPreferencias(t.conta.id)));
minhaContaRouter.put('/preferencias', grava((t, req) => salvarPreferencia(t.conta.id, req.body)));

minhaContaRouter.get('/protocolos', rota(async t => ({ itens: await listarDoCliente(t.conta.id) })));
minhaContaRouter.post('/protocolos', grava(async (t, req) => ({ protocolo: await abrirAjuda(req, t, req.body) })));
minhaContaRouter.get('/protocolos/:id', rota(async (t, req) => ({ protocolo: await detalheDoCliente(t.conta.id, String(req.params.id)) })));
minhaContaRouter.post('/protocolos/:id/mensagens', grava(async (t, req) => ({ protocolo: await complementar(t, String(req.params.id), req.body) })));
