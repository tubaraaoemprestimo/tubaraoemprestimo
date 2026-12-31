import { Router, Request, Response, NextFunction } from 'express';
import { authenticate, requireAdmin } from '../middleware/auth';
import { prisma } from '../services/prisma';
import { algumaLigada, Capacidades, capacidadesDe, chaves, noPiloto } from '../services/operacao360/capacidades';
import { indicadores, criar, reagendar, corrigir, trocarResponsavel, cancelar, cumprir, naoCumprida, detalhar, listarDoCliente } from '../services/operacao360/promessas';
import { lerFiltro, lista, resumo } from '../services/operacao360/central';
import { decidirVinculo, desfazerVinculo, lerVinculos } from '../services/operacao360/vinculos';
import { ErroOperacao } from '../services/operacao360/erro';
import { montarFicha } from '../services/operacao360/ficha';
import { buscarCandidatos, clienteDaConversa, conferirCpf, conversaAutorizada } from '../services/operacao360/identidade';
import { dataValida, diasEntre } from '../services/operacao360/tempo';
import { historicoCadastral } from '../services/conta/cadastro';
import { agirNoProtocolo, detalheDaEquipe, ehAcao, protocolosDoCadastro } from '../services/conta/protocolos';
import { analisarDuplicidade, listarDuplicidades } from '../services/operacao360/duplicidades';
import { linhaDoTempo } from '../services/operacao360/linha';
import { criarNota, editarNota, listarNotas } from '../services/operacao360/notas';
import { resumoDoAtendimento } from '../services/operacao360/resumo';
import { agirRetorno, criarRetorno, listarRetornos } from '../services/operacao360/retornos';
import { enviarImagem, lerFoto, refDoCliente, responderErro, tamanhoDe } from '../services/fotoPerfil';

/**
 * Operação 360 (admin): Cliente 360, promessas de pagamento e Central do dia. Contratos em docs/operacao-360/README.md.
 * Tudo é POST, com os filtros no corpo: o service worker do app guarda em cache todo GET, e busca e ficha não podem ficar
 * no aparelho nem em endereço. Consulta continua sem gravar nada.
 * Com as chaves desligadas o roteador sai da frente e a resposta é o 404 padrão do servidor, como antes desta entrega.
 */
export const operacaoRouter = Router();
operacaoRouter.use((_req, _res, next) => (algumaLigada(chaves()) ? next() : next('router')));
operacaoRouter.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
operacaoRouter.use(authenticate, requireAdmin);

const caps = (req: Request) => capacidadesDe(req.user);
/** Libera se qualquer uma das capacidades estiver ligada para esta pessoa. */
const exige = (...ks: (keyof Capacidades)[]) => (req: Request, res: Response, next: NextFunction) => {
    const c = caps(req);
    if (ks.some(k => c[k])) return next();
    res.status(403).json({ error: 'Recurso não liberado para este acesso.', codigo: 'RECURSO_DESLIGADO' });
};
const rota = (f: (req: Request) => Promise<unknown>) => async (req: Request, res: Response) => {
    try { res.json(await f(req)); }
    catch (e: any) {
        if (e instanceof ErroOperacao) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
        console.error('[Operacao360]', req.method, req.route?.path, e?.code || e?.name); // sem corpo, valores ou dados de cliente
        res.status(503).json({ error: 'Esta parte está indisponível agora. O restante do painel continua funcionando.', codigo: 'INDISPONIVEL' });
    }
};
const ator = (req: Request) => ({ id: req.user!.id, name: req.user!.name });
const p = (req: Request, k: string) => String(req.params[k]);
const chave = (req: Request) => req.body?.chave; // no corpo: o CORS do servidor não libera cabeçalhos novos
const corpo = (req: Request) => { const { chave: _chave, ...c } = req.body && typeof req.body === 'object' ? req.body : {} as any; return c; };

// ───────── Identidade e Cliente 360 ─────────
operacaoRouter.post('/clientes/busca', exige('cliente', 'promessas'), rota(async req => {
    const q = String(req.body?.q || '').slice(0, 80);
    if (q.trim().length < 3) throw new ErroOperacao(400, 'BUSCA_CURTA', 'Digite pelo menos três letras, o telefone ou o CPF.');
    return { itens: await buscarCandidatos(q) };
}));
operacaoRouter.post('/conversas/:id/conferir', exige('cliente', 'promessas'), rota(async req => {
    const conversa = await conversaAutorizada(p(req, 'id'));
    if (conversa.customerId) throw new ErroOperacao(409, 'JA_VINCULADA', 'Esta conversa já tem cliente vinculado.');
    return { comprovante: await conferirCpf({ conversaId: conversa.id, clienteId: String(req.body?.clienteId || ''), operadorId: req.user!.id, final: String(req.body?.cpfFinal || '') }) };
}));
/** Ficha pela conversa: só com cliente confirmado. Sem confirmação não devolve nome, saldo nem contrato. */
operacaoRouter.post('/conversas/:id/ficha', exige('cliente', 'promessas'), rota(async req => {
    const conversa = await conversaAutorizada(p(req, 'id'));
    const dono = clienteDaConversa(conversa, req.user!.id, req.body?.comprovante);
    return dono ? { identidade: dono.via, ficha: await montarFicha(dono.id, caps(req)) } : { identidade: 'PENDENTE', ficha: null };
}));
operacaoRouter.post('/clientes/:id/ficha', exige('cliente', 'promessas'), rota(async req => ({ identidade: 'CADASTRO', ficha: await montarFicha(p(req, 'id'), caps(req)) })));

/** Foto de perfil na ficha: mesma identidade confirmada e só para quem vê os dados do cliente. Permissão de promessas não basta. */
const foto = (dono: (req: Request) => Promise<string | null>) => async (req: Request, res: Response) => {
    try { const id = await dono(req); enviarImagem(res, id ? await lerFoto(await refDoCliente(id), tamanhoDe(req.body?.t)) : null); }
    catch (e: any) { if (e instanceof ErroOperacao) res.status(e.status).json({ error: e.message, codigo: e.codigo }); else responderErro(res, e); }
};
operacaoRouter.post('/conversas/:id/foto', exige('cliente'), foto(async req => clienteDaConversa(await conversaAutorizada(p(req, 'id')), req.user!.id, req.body?.comprovante)?.id || null));
operacaoRouter.post('/clientes/:id/foto', exige('cliente'), foto(async req => p(req, 'id')));

// ───────── Atendimento do cadastro: linha do tempo, notas, retornos, protocolos, alterações, resumo e duplicidades ─────────
const soCliente = exige('cliente'), alvo = (req: Request) => p(req, 'id');
operacaoRouter.post('/clientes/:id/linha', soCliente, rota(req => linhaDoTempo(alvo(req), caps(req), req.body)));
operacaoRouter.post('/clientes/:id/resumo', soCliente, rota(req => resumoDoAtendimento(alvo(req))));
operacaoRouter.post('/clientes/:id/alteracoes', soCliente, rota(req => historicoCadastral(alvo(req), false, Number(req.body?.pagina) || 1)));
operacaoRouter.post('/clientes/:id/protocolos', soCliente, rota(async req => ({ itens: await protocolosDoCadastro(alvo(req)) })));
operacaoRouter.post('/clientes/:id/notas', soCliente, rota(async req => ({ itens: await listarNotas(alvo(req)) })));
operacaoRouter.post('/clientes/:id/notas/nova', soCliente, rota(req => criarNota(ator(req), alvo(req), corpo(req), chave(req))));
operacaoRouter.post('/notas/:id/editar', soCliente, rota(req => editarNota(ator(req), alvo(req), corpo(req))));
operacaoRouter.post('/clientes/:id/retornos', soCliente, rota(async req => ({ itens: await listarRetornos(alvo(req)) })));
operacaoRouter.post('/clientes/:id/retornos/novo', soCliente, rota(req => criarRetorno(ator(req), alvo(req), corpo(req), chave(req))));
operacaoRouter.post('/retornos/:id/:acao', soCliente, rota(req => agirRetorno(ator(req), alvo(req), p(req, 'acao'), corpo(req))));
operacaoRouter.post('/protocolos/:id', soCliente, rota(async req => ({ protocolo: await detalheDaEquipe(alvo(req)) })));
operacaoRouter.post('/protocolos/:id/:acao', soCliente, rota(async req => { const acao = p(req, 'acao'); if (!ehAcao(acao)) throw new ErroOperacao(404, 'ACAO_INVALIDA', 'Ação não encontrada.'); return { protocolo: await agirNoProtocolo(req, alvo(req), acao, req.body) }; }));
operacaoRouter.post('/clientes/:id/vinculo', soCliente, rota(req => lerVinculos(alvo(req))));
operacaoRouter.post('/clientes/:id/vinculo/decidir', soCliente, rota(req => decidirVinculo(ator(req), alvo(req), corpo(req), chave(req))));
operacaoRouter.post('/clientes/:id/vinculo/desfazer', soCliente, rota(req => desfazerVinculo(ator(req), alvo(req), corpo(req))));
operacaoRouter.post('/duplicidades', soCliente, rota(req => listarDuplicidades(req.body?.clienteId ? String(req.body.clienteId) : undefined)));
operacaoRouter.post('/duplicidades/analise', soCliente, rota(req => analisarDuplicidade(req, req.body)));

// ───────── Equipe ─────────
operacaoRouter.post('/equipe', exige('cliente', 'promessas', 'central'), rota(async () => ({
    itens: (await prisma.user.findMany({ where: { role: 'ADMIN' }, select: { id: true, name: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }] })).filter((u: any) => noPiloto(u.id)).map((u: any) => ({ id: u.id, nome: u.name })),
})));

// ───────── Promessas ─────────
const soPromessas = exige('promessas');
operacaoRouter.post('/promessas/indicadores', soPromessas, rota(async req => {
    const de = String(req.body?.de || ''), ate = String(req.body?.ate || '');
    if (!dataValida(de) || !dataValida(ate) || ate < de || diasEntre(de, ate) > 366) throw new ErroOperacao(400, 'PERIODO_INVALIDO', 'Informe um período de até um ano.');
    const f = lerFiltro({ escopo: req.body?.escopo, responsavel: req.body?.responsavel });
    return indicadores(de, ate, f.escopo === 'minha' ? req.user!.id : f.responsavel || undefined);
}));
operacaoRouter.post('/clientes/:id/promessas', soPromessas, rota(req => listarDoCliente(p(req, 'id'), Number(req.body?.pagina) || 1)));
operacaoRouter.post('/promessas/:id', soPromessas, rota(async req => ({ promessa: await detalhar(p(req, 'id')) })));
operacaoRouter.post('/promessas', soPromessas, rota(req => criar(ator(req), corpo(req), chave(req))));
const acoes = { reagendar, corrigir, responsavel: trocarResponsavel, cancelar, cumprir, 'nao-cumprida': naoCumprida };
for (const [nome, acao] of Object.entries(acoes)) operacaoRouter.post(`/promessas/:id/${nome}`, soPromessas, rota(req => acao(ator(req), p(req, 'id'), corpo(req), chave(req))));

// ───────── Central do dia ─────────
operacaoRouter.post('/central', exige('central'), rota(req => resumo(lerFiltro(req.body || {}), req.user!.id, caps(req))));
operacaoRouter.post('/central/:fila', exige('central'), rota(req => lista(p(req, 'fila'), lerFiltro(req.body || {}), req.user!.id, caps(req), Number(req.body?.pagina) || 1)));
