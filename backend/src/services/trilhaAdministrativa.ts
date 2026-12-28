import { randomUUID } from 'crypto';
import type { Request, Response } from 'express';
import { prisma } from './prisma';

/**
 * Trilha das alterações administrativas (tabela audit_logs, que já existe).
 * O autor vem sempre da sessão conferida no servidor, nunca do corpo do pedido.
 * CONFIRMADA: gravada na mesma transação da mudança. RECUSADA: pedido negado, sem efeito.
 */
const SEGREDO = /pass|senha|secret|segredo|token|api_?key|private|credential|authorization/i;
const PESSOAL = /pix(?!.*(type|tipo|name|nome))|cpf|cnpj|phone|telefone|email|account|agency|conta/i;
const LIMITE = 80;

/** Mostra que mudou sem revelar o valor. Segredo nunca aparece, nem em parte. */
export function mascarar(chave: string, valor: unknown): string | null {
    if (valor === null || valor === undefined || valor === '') return null;
    const v = typeof valor === 'object' ? JSON.stringify(valor) : String(valor);
    if (SEGREDO.test(chave)) return '[segredo]';
    if (PESSOAL.test(chave) || /^data:|^https?:/i.test(v) || v.length > LIMITE) return `[oculto, ${v.length} caracteres${/^data:|^https?:/i.test(v) || v.length <= 4 ? '' : `, final ${v.slice(-2)}`}]`;
    return v;
}

/** Só o que mudou, já mascarado. Uma troca de valor oculto aparece como mudança, mesmo com o mesmo tamanho. */
export function diferencas(antes: Record<string, unknown>, depois: Record<string, unknown>) {
    const texto = (x: unknown) => (x === null || x === undefined ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x));
    return Object.keys(depois).filter(k => depois[k] !== undefined && texto(antes[k]) !== texto(depois[k])).map(campo => ({ campo: campo.slice(0, 60), antes: mascarar(campo, antes[campo]), depois: mascarar(campo, depois[campo]) }));
}

export function correlacao(req: Request, res?: Response): string {
    const r = req as any; r.correlacao ||= randomUUID();
    if (res && !res.headersSent) res.setHeader('X-Correlacao', r.correlacao);
    return r.correlacao;
}

type Mudanca = { acao: string; entidade: string; alvo?: string | null; mudancas?: ReturnType<typeof diferencas> };

// Atendimento e avisos têm registro próprio e volume alto; ficam fora do resumo abaixo.
const COM_TRILHA_PROPRIA = /^\/api\/(inbox|operacao|notifications|push|ai|chatbot|collection-automation)\b/;

/** Resumo de toda ação administrativa que deu certo e não gravou registro detalhado: aprovar, ativar, dar baixa, excluir. Sem corpo do pedido. */
export function acompanharAcao(req: Request, res: Response) {
    const r = req as any; if (req.method === 'GET' || r.acompanhada || COM_TRILHA_PROPRIA.test(req.originalUrl || '')) return;
    r.acompanhada = true; const c = correlacao(req, res), quem = req.user!, motivo = String(req.body?.motivo ?? '').trim().slice(0, 300);
    res.on?.('finish', () => {
        if (res.statusCode >= 400 || r.trilhaDetalhada) return;
        const rota = `${req.method} ${(req.originalUrl || '').split('?')[0]}`.replace(/\d{8,}/g, '[número]').slice(0, 160);
        // A resposta já saiu: nenhuma falha daqui, nem síncrona, pode chegar ao processo.
        (async () => prisma.auditLog.create({ data: { userId: quem.id, userName: quem.name, action: 'ACAO_ADMINISTRATIVA', entity: 'ROTA', entityId: rota, ipAddress: req.ip, details: JSON.stringify({ resultado: 'CONFIRMADA', correlacao: c, motivo: motivo || 'não informado', situacao: res.statusCode }) } }))().catch(() => console.error('[Trilha] ação sem registro:', c));
    });
}

/** Grava com o cliente recebido: dentro de uma transação, ou a mudança e o registro ficam, ou nenhum dos dois. */
export function registrarMudanca(db: any, req: Request, m: Mudanca, res?: Response) {
    const motivo = String(req.body?.motivo ?? '').trim().slice(0, 300); (req as any).trilhaDetalhada = true;
    return db.auditLog.create({ data: {
        userId: req.user!.id, userName: req.user!.name, action: m.acao, entity: m.entidade, entityId: m.alvo ? String(m.alvo).slice(0, 120) : null, ipAddress: req.ip,
        details: JSON.stringify({ resultado: 'CONFIRMADA', correlacao: correlacao(req, res), motivo: motivo || 'não informado', mudancas: m.mudancas || [] }),
    } });
}

// ponytail: contagem em memória só evita repetir a mesma recusa; o bloqueio em si não depende dela.
const vistas = new Map<string, number>();
const REPETIR_MS = 60_000;

/** Tentativa negada: quem, o quê e quando. Sem corpo do pedido, para não guardar dado sensível. Nunca derruba a resposta. */
export function registrarRecusa(req: Request, motivo: string) {
    if (!req.user) return;
    const rota = `${req.method} ${(req.baseUrl || '') + (req.route?.path && typeof req.route.path === 'string' ? req.route.path : req.path)}`.slice(0, 160), chave = `${req.user.id}|${rota}`, agora = Date.now();
    if (agora - (vistas.get(chave) || 0) < REPETIR_MS) return;
    if (vistas.size > 5000) vistas.clear();
    vistas.set(chave, agora);
    try {
        Promise.resolve(prisma.auditLog.create({ data: { userId: req.user.id, userName: req.user.name, action: 'ACESSO_RECUSADO', entity: 'ROTA', entityId: rota, ipAddress: req.ip, details: JSON.stringify({ resultado: 'RECUSADA', correlacao: correlacao(req), motivo, efeito: 'nenhum' }) } })).catch(() => undefined);
    } catch { /* a negação não depende do registro */ }
}
