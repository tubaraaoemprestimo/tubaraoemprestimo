import http from 'http';
import net from 'net';
import { AddressInfo } from 'net';

/**
 * Ambiente isolado dos testes da Operação 360: banco local descartável, Evolution simulada em 127.0.0.1,
 * rede externa bloqueada e aplicação montada só com as rotas (sem server.ts, sem agendadores).
 */
export const URL_TESTE = process.env.OPERACAO_TESTE_DATABASE_URL || '';
export function exigirBancoDescartavel(url = URL_TESTE) {
    const u = new URL(url);
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) || !/^\/teste_[a-z0-9_]+$/.test(u.pathname)) throw new Error('Os testes só rodam em banco local com nome teste_*');
    return url;
}

/** Qualquer conexão fora de 127.0.0.1 é recusada e registrada. */
export function bloquearRede() {
    const externas: string[] = [], original = net.Socket.prototype.connect;
    net.Socket.prototype.connect = function (this: net.Socket, ...args: any[]) {
        const o = Array.isArray(args[0]) ? args[0][0] : args[0], host = typeof o === 'object' ? o.host || (o.path ? 'local' : 'localhost') : typeof args[1] === 'string' ? args[1] : 'localhost';
        if (!['127.0.0.1', 'localhost', '::1', 'local'].includes(host)) { externas.push(host); process.nextTick(() => this.destroy(new Error('rede bloqueada no teste'))); return this; }
        return (original as any).apply(this, args);
    } as any;
    return { externas, restaurar: () => { net.Socket.prototype.connect = original; } };
}

/** Evolution simulada: aceita, recusa ou aceita e derruba a conexão sem responder. */
export async function evolutionSimulada() {
    const chamadas: { rota: string; corpo: any }[] = [];
    const estado = { modo: 'ok' as 'ok' | 'recusa' | 'sem_resposta', atraso: 0, resposta: null as null | { status: number; corpo: any }, antesDeResponder: null as null | ((id: string, corpo: any) => Promise<void>) };
    const srv = http.createServer((req, res) => {
        let b = '';
        req.on('data', d => { b += d; }).on('end', () => {
            const rota = req.url || '';
            if (rota.startsWith('/instance/')) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ instance: { state: 'open' } })); return; }
            chamadas.push({ rota, corpo: b ? JSON.parse(b) : null });
            const id = `EVO-${chamadas.length}`, corpo = chamadas[chamadas.length - 1].corpo;
            const responder = async () => {
                await estado.antesDeResponder?.(id, corpo);
                if (estado.modo === 'sem_resposta') { req.socket.destroy(); return; }
                if (estado.resposta) { res.statusCode = estado.resposta.status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(estado.resposta.corpo)); return; }
                res.statusCode = estado.modo === 'recusa' ? 400 : 201;
                res.setHeader('content-type', 'application/json');
                res.end(JSON.stringify(estado.modo === 'recusa' ? { message: ['número inválido'] } : { key: { id, fromMe: true } }));
            };
            estado.atraso ? setTimeout(responder, estado.atraso) : responder();
        });
    });
    await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
    return { chamadas, estado, url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, fechar: () => new Promise(ok => { srv.closeAllConnections(); srv.close(ok); }) };
}

export function variaveisDeTeste(evolutionUrl: string) {
    Object.assign(process.env, {
        DATABASE_URL: exigirBancoDescartavel(), JWT_SECRET: 'segredo-somente-de-teste', JWT_REFRESH_SECRET: 'outro-segredo-somente-de-teste',
        EVO_PILOT_URL: evolutionUrl, EVO_PILOT_INSTANCE: 'instancia-teste', EVO_PILOT_TOKEN: 'token-de-teste', EVO_PILOT_WEBHOOK_SECRET: 'x'.repeat(40),
    });
}
export const CHAVES = ['OPERACAO_360', 'WHATSAPP_360', 'CLIENTE_360_PAINEL', 'PROMESSAS_PAGAMENTO', 'CENTRAL_DO_DIA'] as const;
export function ligar(...ks: string[]) { for (const k of CHAVES) delete process.env[k]; delete process.env.OPERACAO_360_PILOTO; delete process.env.OPERACAO_360_TODOS; for (const k of ks) process.env[k] = 'true'; if (ks.length) process.env.OPERACAO_360_TODOS = 'true'; /* os testes abrem de propósito */ }

/** Só as rotas usadas, na mesma ordem do servidor. */
export async function montarApp() {
    const express = (await import('express')).default;
    const [auth, inbox, operacao, finance, customers, legacy] = await Promise.all([import('../../../routes/auth'), import('../../../routes/inbox'), import('../../../routes/operacao'), import('../../../routes/finance'), import('../../../routes/customers'), import('../../../routes/legacyClients')]);
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use('/api/auth', auth.authRouter);
    app.use('/api/customers', customers.customersRouter);
    app.use('/api/inbox', inbox.inboxRouter);
    app.use('/api/operacao', operacao.operacaoRouter);
    app.use('/api/finance', finance.financeRouter);
    app.use('/api/legacy-clients', legacy.legacyClientsRouter);
    app.use((_req, res) => { res.status(404).json({ error: 'Rota não encontrada' }); });
    return app;
}
