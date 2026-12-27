import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

// Armazenamento de mentira na própria máquina: lista, lê, grava e apaga.
const caixas: Record<string, Map<string, { b: Buffer; sha?: string }>> = { antigo: new Map(), privado: new Map() }, apagados: string[] = []; let srv: http.Server, X: any, quebrar = '';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acervo-')), man = path.join(dir, 'm.jsonl'), etag = (b: Buffer) => `"${crypto.createHash('md5').update(b).digest('hex')}"`, antes = { ...process.env };
const db: any = Object.fromEntries(['campaign', 'coupon', 'brandSettings', 'phoneProduct', 'course'].map(t => [t, { count: async ({ where }: any) => (t === 'brandSettings' && where.logoUrl.contains === 'solicitacoes/adm/logo.png' ? 1 : 0) }]));
const por = (k: string, t: string) => caixas.antigo.set(k, { b: Buffer.from(t) }), linhas = () => fs.readFileSync(man, 'utf8').trim().split('\n').filter(Boolean);
beforeAll(async () => {
    srv = http.createServer((req, res) => {
        const u = new URL(req.url!, 'http://x'), [, cx, ...r] = decodeURIComponent(u.pathname).split('/'), k = r.join('/'), c = caixas[cx], p: Buffer[] = [];
        req.on('data', d => p.push(d)).on('end', () => {
            if (quebrar && k === quebrar) { res.statusCode = 403; res.end('<Error><Code>AccessDenied</Code></Error>'); return; }
            if (req.method === 'GET' && !k) { const t = [...c.keys()].filter(x => x.startsWith(u.searchParams.get('prefix')!)).sort(), i = Number(u.searchParams.get('continuation-token') || 0), f = t.slice(i, i + 2); res.setHeader('content-type', 'application/xml'); res.end(`<ListBucketResult><IsTruncated>${i + 2 < t.length}</IsTruncated><NextContinuationToken>${i + 2}</NextContinuationToken>${f.map(x => `<Contents><Key>${x}</Key><Size>${c.get(x)!.b.length}</Size><ETag>${etag(c.get(x)!.b)}</ETag></Contents>`).join('')}</ListBucketResult>`); return; }
            if (req.method === 'PUT') { c.set(k, { b: Buffer.concat(p), sha: String(req.headers['x-amz-meta-sha256']) }); res.end(); return; }
            if (req.method === 'DELETE') { apagados.push(`${cx}/${k}`); c.delete(k); res.statusCode = 204; res.end(); return; }
            const o = c.get(k); if (!o) { res.statusCode = 404; res.end(); return; } res.setHeader('etag', etag(o.b)); if (o.sha) res.setHeader('x-amz-meta-sha256', o.sha); res.setHeader('content-length', o.b.length); res.end(req.method === 'HEAD' ? undefined : o.b);
        });
    });
    await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
    Object.assign(process.env, { R2_ENDPOINT: `http://127.0.0.1:${(srv.address() as any).port}`, R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', R2_BUCKET_NAME: 'antigo', R2_PRIVATE_BUCKET_NAME: 'privado' }); vi.resetModules(); X = await import('../../scripts/acervoPrivado');
    por('solicitacoes/a/1.jpg', 'um'); por('solicitacoes/a/2.jpg', 'dois'); por('solicitacoes/b/3.pdf', 'tres'); por('solicitacoes/adm/logo.png', 'logo'); por('comprovantes/c/4.jpg', 'quatro'); por('payment-receipts/c/5.jpg', 'cinco'); por('videos/aula.mp4', 'aula'); por('status/s.jpg', 's'); por('publico/p.jpg', 'p'); por('solicitacoes/a/b/estranho.jpg', 'x');
});
afterAll(() => { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]; Object.assign(process.env, antes); });

it('inventário só conta: documentos de um lado, vídeo e divulgação de fora', async () => { const t = await X.executar('inventariar'); expect([t.vistos, t.fora, caixas.privado.size]).toEqual([6, 1, 0]); });
it('cópia interrompida continua de onde parou, e repetir não copia de novo', async () => {
    quebrar = 'solicitacoes/b/3.pdf'; let t = await X.executar('copiar', { manifesto: man }); expect([t.feitos, t.falhas]).toEqual([5, 1]); quebrar = '';
    fs.appendFileSync(man, '{"k":"solicitacoes/b/3.pdf","et'); // queda no meio da gravação
    t = await X.executar('copiar', { manifesto: man }); expect([t.feitos, t.pulados, t.falhas]).toEqual([1, 5, 0]); t = await X.executar('copiar', { manifesto: man }); expect([t.feitos, t.pulados]).toEqual([0, 6]);
    expect(caixas.privado.get('solicitacoes/b/3.pdf')?.b.toString()).toBe('tres'); expect(caixas.antigo.size).toBe(10);
});
it('passagem de diferenças leva o que é novo ou mudou', async () => { por('solicitacoes/a/6.jpg', 'seis'); por('solicitacoes/a/2.jpg', 'dois de novo'); const t = await X.executar('copiar', { manifesto: man }); expect([t.feitos, t.pulados]).toEqual([2, 5]); expect(caixas.privado.get('solicitacoes/a/2.jpg')?.b.toString()).toBe('dois de novo'); });
it('sem conferência nada sai; conferência acusa cópia adulterada', async () => {
    await expect(X.executar('retirar', { manifesto: man, confirmo: 7, db })).rejects.toThrow('0 objeto'); caixas.privado.get('comprovantes/c/4.jpg')!.b = Buffer.from('outro');
    const t = await X.executar('conferir', { manifesto: man }); expect([t.vistos, t.feitos, t.falhas]).toEqual([7, 6, 1]); expect(apagados).toEqual([]);
});
it('retirada exige a quantidade exata, apaga só o conferido e mantém o que está publicado ou mudou depois', async () => {
    await expect(X.executar('retirar', { manifesto: man, db })).rejects.toThrow('--confirmo=5'); expect(apagados).toEqual([]); por('solicitacoes/a/6.jpg', 'mudou');
    const t = await X.executar('retirar', { manifesto: man, confirmo: 5, db }); expect([t.feitos, t.publicos, t.falhas, t.pulados]).toEqual([4, 1, 1, 1]);
    expect([...caixas.antigo.keys()].sort()).toEqual(['comprovantes/c/4.jpg', 'publico/p.jpg', 'solicitacoes/a/6.jpg', 'solicitacoes/a/b/estranho.jpg', 'solicitacoes/adm/logo.png', 'status/s.jpg', 'videos/aula.mp4']); expect(apagados.every(x => x.startsWith('antigo/'))).toBe(true); expect(caixas.privado.size).toBe(7);
});
it('recusa privado ausente ou igual ao antigo', async () => { process.env.R2_PRIVATE_BUCKET_NAME = 'antigo'; await expect(X.executar('inventariar')).rejects.toThrow(); process.env.R2_PRIVATE_BUCKET_NAME = ''; await expect(X.executar('inventariar')).rejects.toThrow(); process.env.R2_PRIVATE_BUCKET_NAME = 'privado'; expect(linhas().length).toBeGreaterThan(0); });
