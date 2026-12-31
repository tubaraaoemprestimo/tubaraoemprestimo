import { idsDaConta } from './vinculo';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { prisma } from './prisma';

/**
 * Documento de pessoa (RG, selfie, renda, assinatura, contrato, comprovante) não tem endereço público.
 *
 * O banco continua guardando o endereço de sempre, que passa a ser só uma referência. Na resposta da API ele vira um link da própria API,
 * preso a uma pessoa e a um arquivo, que vence em 5 minutos. Na volta (o aplicativo devolve o link ao salvar) ele é convertido de novo.
 * Assim o aplicativo antigo continua funcionando e nenhuma linha do banco precisa mudar.
 *
 * DOCUMENTOS_PRIVADOS=true        liga a leitura pela API e fecha /uploads
 * R2_PRIVATE_BUCKET_NAME          liga a gravação no armazenamento privado (só depois da leitura estar no ar)
 */
export const VALIDADE_MS = 5 * 60 * 1000;
const PASTAS = 'solicitacoes|comprovantes|payment-receipts';
const env = (n: string) => String(process.env[n] || '').trim();
export const leituraPrivada = () => env('DOCUMENTOS_PRIVADOS') === 'true';
export const gravacaoPrivada = () => leituraPrivada() && !!env('R2_PRIVATE_BUCKET_NAME');
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const publico = () => env('R2_PUBLIC_URL').replace(/\/+$/, '');
const apiPublica = () => (env('API_PUBLIC_URL') || 'https://app-api.tubaraoemprestimo.com.br').replace(/\/+$/, '');

const CHAVE = new RegExp(`^(?:(?:${PASTAS})/[\\w-]+|uploads/\\d{4}-\\d{2}-\\d{2})/[\\w-][\\w.-]*$`);
export const chaveValida = (c: string) => CHAVE.test(c); // nenhum trecho do caminho pode começar com ponto

/** Referência guardada no banco para uma chave. */
export const referencia = (chave: string) => (chave.startsWith('uploads/') ? `/${chave}` : `${publico()}/${chave}`);

const padroes = () => ({
    assinado: /https?:\/\/[\w.:-]+\/api\/arquivos\/([\w./-]+)\?u=[\w-]+&(?:amp;)?e=\d+&(?:amp;)?s=[\w-]+/g,
    guardado: new RegExp(`${publico() ? `${esc(publico())}/((?:${PASTAS})/[\\w-]+/[\\w-][\\w.-]*)|` : '()(?!)|'}(?:https?://[\\w.:-]+)?/{1,2}(?:home/ubuntu/(?:backend/){0,2})?(uploads/\\d{4}-\\d{2}-\\d{2}/[\\w-][\\w.-]*)`, 'g'),
});

/** Link com prazo -> referência guardada. */
export const desassinar = (t: string) => (t.includes('/api/arquivos/') ? t.replace(padroes().assinado, (tudo, c) => (chaveValida(c) ? referencia(c) : tudo)) : t);

/** Chave do documento privado, ou null se o endereço for público ou de fora. */
export function chaveDe(valor: unknown): string | null {
    if (typeof valor !== 'string' || valor.length > 2000) return null;
    const m = [...desassinar(valor.trim()).matchAll(padroes().guardado)];
    const c = m.length === 1 && m[0].index === 0 && m[0][0].length === desassinar(valor.trim()).length ? m[0][1] || m[0][2] : null;
    return c && chaveValida(c) ? c : null;
}

const hmac = (chave: string, u: string, e: string) => crypto.createHmac('sha256', `documentos:${process.env.JWT_SECRET || ''}`).update(`GET\n${chave}\n${u}\n${e}`).digest('base64url');
export function assinar(chave: string, userId: string, agora = Date.now()): string {
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET ausente');
    const e = String(agora + VALIDADE_MS);
    return `${apiPublica()}/api/arquivos/${chave}?u=${encodeURIComponent(userId)}&e=${e}&s=${hmac(chave, userId, e)}`;
}
export function conferirLink(chave: string, u: string, e: string, s: string, agora = Date.now()): 'ok' | 'vencido' | 'invalido' {
    if (!process.env.JWT_SECRET || !chaveValida(chave) || !/^\d{13}$/.test(e)) return 'invalido';
    const a = Buffer.from(hmac(chave, u, e)), b = Buffer.from(String(s));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return 'invalido';
    return Number(e) < agora ? 'vencido' : 'ok';
}

/** Troca toda referência de um texto JSON por link com prazo. Vale também para JSON dentro de texto. */
export const assinarTexto = (json: string, userId: string) => desassinar(json).replace(padroes().guardado, (tudo, a, b) => (chaveValida(a || b) ? assinar(a || b, userId) : tudo));

function percorrer(v: any): any {
    if (typeof v === 'string') return v.includes('/api/arquivos/') ? desassinar(v) : v;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = percorrer(v[i]); return v; }
    if (v && typeof v === 'object') for (const k of Object.keys(v)) v[k] = percorrer(v[k]);
    return v;
}

/** Entrada: link vira referência. Saída, só para quem está logado: referência vira link com prazo. */
export function documentosNaApi(req: any, res: any, next: any) {
    if (!leituraPrivada()) { next(); return; }
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) percorrer(req.body);
    const json = res.json.bind(res);
    res.json = (corpo: any) => {
        // O atendimento pelo WhatsApp chama o painel por dentro: lá não entra link, só a referência.
        if (!req.user?.id || req.headers['x-wa-admin'] || corpo === undefined) return json(corpo);
        const antes = JSON.stringify(corpo), depois = antes === undefined ? antes : assinarTexto(antes, req.user.id);
        if (antes === depois) return json(corpo);
        res.type('application/json'); return res.send(depois);
    };
    next();
}

/** Imagem que a administração já usa em material público (cupom, campanha, marca, vitrine). */
export async function emUsoPublico(chave: string, db: any = prisma): Promise<boolean> {
    if (!chaveValida(chave)) return false;
    const c = { contains: chave };
    const n = await Promise.all([
        db.campaign.count({ where: { imageUrl: c } }), db.coupon.count({ where: { OR: [{ imageUrl: c }, { partnerLogo: c }] } }), db.brandSettings.count({ where: { logoUrl: c } }),
        db.phoneProduct.count({ where: { imageUrl: c } }), db.course.count({ where: { coverUrl: c } }),
    ]);
    return n.some(x => x > 0);
}

/** /uploads sem login: só o que já é material público. */
export async function uploadsSoPublicos(req: any, res: any, next: any) {
    if (!leituraPrivada()) { next(); return; }
    const chave = chaveDe(`/uploads${req.path}`);
    if (chave && await emUsoPublico(chave).catch(() => false)) { next(); return; }
    res.status(404).json({ error: 'File not found' });
}

/**
 * Quem pode abrir. Administração: todos. Cliente: a própria pasta de envio; o comprovante da própria ficha; e o que a empresa registrou
 * para ele (Pix enviado, contrato, recibo). Citar no próprio pedido o arquivo de outra pessoa não dá acesso.
 */
export async function podeLer(user: { id: string; role: string }, chave: string, db: any = prisma): Promise<boolean> {
    if (!chaveValida(chave)) return false;
    if (user.role === 'ADMIN') return true;
    const [pasta, dono] = chave.split('/'), contem = { contains: chave }, ids = await idsDaConta(user.id, db), meu = { customerId: { in: ids } };
    if (pasta === 'solicitacoes' && dono === user.id) return true;
    if (pasta === 'comprovantes' || pasta === 'payment-receipts') return ids.includes(dono);
    const venda = { sale: { application: { userId: user.id } } }, investimentos = await db.investmentRecord.findMany({ where: meu, select: { id: true, contractUrl: true } });
    if (investimentos.some((i: any) => i.contractUrl?.includes(chave))) return true;
    const daEmpresa = await Promise.all([
        db.loan.count({ where: { ...meu, OR: [{ pixReceiptUrl: contem }, { legacyDocumentUrl: contem }] } }),
        db.phoneContract.count({ where: { ...venda, pdfUrl: contem } }), db.phoneDeliveryReceipt.count({ where: { ...venda, receiptUrl: contem } }), db.phoneSalePayment.count({ where: { ...venda, receiptUrl: contem } }),
        investimentos.length ? db.investmentPayout.count({ where: { investmentId: { in: investimentos.map((i: any) => i.id) }, receiptUrl: contem } }) : 0,
    ]);
    if (daEmpresa.some(n => n > 0)) return true;
    // Contrato que a administração enviou: fica na pasta dela e é citado no pedido da pessoa.
    if (pasta === 'solicitacoes' && (await db.loanRequest.count({ where: { contractPdfUrl: contem, OR: [{ userId: user.id }, meu] } })) > 0 && (await db.user.count({ where: { id: dono, role: 'ADMIN' } })) > 0) return true;
    if (await emUsoPublico(chave, db)) return true;
    if (pasta !== 'uploads') return false;
    // Arquivo antigo, sem dono no nome: precisa estar em registro da pessoa e em nenhum de outra.
    const campos = ['selfieUrl', 'idCardUrl', 'idCardBackUrl', 'proofOfAddressUrl', 'proofIncomeUrl', 'vehicleUrl', 'videoSelfieUrl', 'videoHouseUrl', 'videoVehicleUrl', 'signatureUrl', 'workCardUrl', 'supplementalDescription', 'supplementalDocUrl', 'contractPdfUrl'].map(c => ({ [c]: contem }));
    const [pedidos, parcelas, recibos] = await Promise.all([
        db.loanRequest.findMany({ where: { OR: campos }, select: { userId: true, customerId: true } }),
        db.installment.findMany({ where: { proofUrl: contem }, select: { loan: { select: { customerId: true } } } }),
        db.paymentReceipt.findMany({ where: { receiptUrl: contem }, select: { customerId: true } }),
    ]);
    const meus = [...pedidos.map((p: any) => (p.userId ? p.userId === user.id : ids.includes(p.customerId))), ...parcelas.map((p: any) => ids.includes(p.loan?.customerId)), ...recibos.map((r: any) => ids.includes(r.customerId))];
    return meus.length > 0 && meus.every(Boolean);
}

// ───────── Armazenamento ─────────
let clientes: { a: S3Client; b: S3Client } | null = null;
function s3() {
    if (clientes) return clientes;
    const novo = (id: string, segredo: string) => new S3Client({ region: 'auto', endpoint: env('R2_ENDPOINT') || `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`, forcePathStyle: !!env('R2_ENDPOINT'), credentials: { accessKeyId: id, secretAccessKey: segredo } });
    clientes = { a: novo(env('R2_ACCESS_KEY_ID'), env('R2_SECRET_ACCESS_KEY')), b: novo(env('R2_PRIVATE_ACCESS_KEY_ID') || env('R2_ACCESS_KEY_ID'), env('R2_PRIVATE_SECRET_ACCESS_KEY') || env('R2_SECRET_ACCESS_KEY')) };
    return clientes;
}
/** Para a mudança do acervo. */
export const armazenamentos = () => ({ antigo: { s3: s3().a, Bucket: env('R2_BUCKET_NAME') || 'videos' }, privado: { s3: s3().b, Bucket: env('R2_PRIVATE_BUCKET_NAME') } });
export type Arquivo = { corpo: Readable; tipo: string; tamanho?: number; faixa?: string };
const ausente = (e: any) => e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404;

const RAIZES = () => [env('UPLOADS_LEGADO_DIR'), path.join(process.cwd(), 'uploads'), path.join(__dirname, '../../uploads')].filter(Boolean);
const TIPO: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', '3gp': 'video/3gpp', pdf: 'application/pdf' };
function doDisco(chave: string, faixa?: string): Arquivo | null {
    const f = RAIZES().map(r => path.join(r, chave.slice('uploads/'.length))).find(x => fs.existsSync(x) && fs.statSync(x).isFile()); if (!f) return null;
    const total = fs.statSync(f).size, m = /^bytes=(\d+)-(\d*)$/.exec(faixa || ''), ini = m ? Number(m[1]) : 0, fim = m && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1, tipo = TIPO[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream';
    if (m && ini < total && ini <= fim) return { corpo: fs.createReadStream(f, { start: ini, end: fim }), tipo, tamanho: fim - ini + 1, faixa: `bytes ${ini}-${fim}/${total}` };
    return { corpo: fs.createReadStream(f), tipo, tamanho: total };
}
/** Procura no privado e, enquanto a mudança do acervo não termina, no antigo. */
export async function lerArquivo(chave: string, faixa?: string): Promise<Arquivo | null> {
    if (!chaveValida(chave)) return null;
    if (chave.startsWith('uploads/')) return doDisco(chave, faixa);
    const Range = /^bytes=\d*-\d*$/.test(faixa || '') ? faixa : undefined, c = s3();
    for (const [cliente, Bucket] of [[c.b, env('R2_PRIVATE_BUCKET_NAME')], [c.a, env('R2_BUCKET_NAME') || 'videos']] as [S3Client, string][]) {
        if (!Bucket) continue;
        try { const r = await cliente.send(new GetObjectCommand({ Bucket, Key: chave, Range })); return { corpo: r.Body as Readable, tipo: String(r.ContentType || '').split(';')[0], tamanho: r.ContentLength, faixa: r.ContentRange }; }
        catch (e) { if (!ausente(e)) throw e; }
    }
    return null;
}
/** O arquivo ainda está guardado? null: o armazenamento não respondeu ou não está configurado, e não se afirma que sumiu. */
export async function existeArquivo(chave: string): Promise<boolean | null> {
    if (!chaveValida(chave)) return false;
    if (chave.startsWith('uploads/')) { const a = doDisco(chave); a?.corpo.destroy(); return !!a; }
    if (!env('R2_ACCOUNT_ID') && !env('R2_ENDPOINT')) return null;
    try {
        const c = s3();
        for (const [cliente, Bucket] of [[c.b, env('R2_PRIVATE_BUCKET_NAME')], [c.a, env('R2_BUCKET_NAME') || 'videos']] as [S3Client, string][]) {
            if (!Bucket) continue;
            try { await cliente.send(new HeadObjectCommand({ Bucket, Key: chave })); return true; } catch (e: any) { if (!ausente(e) && e?.name !== 'NotFound') throw e; }
        }
        return false;
    } catch { return null; }
}
export async function bytesDe(chave: string, limite = 20 * 1024 * 1024): Promise<{ dados: Buffer; tipo: string } | null> {
    const a = await lerArquivo(chave); if (!a) return null;
    const p: Buffer[] = []; let n = 0;
    for await (const x of a.corpo) { n += x.length; if (n > limite) { a.corpo.destroy(); throw new Error('Arquivo acima do limite'); } p.push(Buffer.from(x)); }
    return { dados: Buffer.concat(p), tipo: a.tipo };
}
export const gravarPrivado = (chave: string, corpo: Buffer, tipo: string) => s3().b.send(new PutObjectCommand({ Bucket: env('R2_PRIVATE_BUCKET_NAME'), Key: chave, Body: corpo, ContentType: tipo, CacheControl: 'private, no-store' }));

/** Imagem de campanha, cupom, status ou produto: a administração escolheu publicar, então vira uma cópia pública. O original segue privado. */
export async function publicar<T>(valor: T): Promise<T | string> {
    const chave = leituraPrivada() && (env('R2_ACCOUNT_ID') || env('R2_ENDPOINT')) ? chaveDe(valor) : null; if (!chave) return valor;
    const a = await bytesDe(chave, 100 * 1024 * 1024); if (!a) throw new Error('Arquivo não encontrado');
    if (!/^(image|video)\//.test(a.tipo)) throw new Error('Só imagem ou vídeo pode ser publicado');
    const Key = `publico/${crypto.randomUUID()}${path.extname(chave).toLowerCase()}`;
    await s3().a.send(new PutObjectCommand({ Bucket: env('R2_BUCKET_NAME') || 'videos', Key, Body: a.dados, ContentType: a.tipo, CacheControl: 'public, max-age=31536000' }));
    return `${publico()}/${Key}`;
}
export const aplicativo = () => (env('APP_PUBLIC_URL') || 'https://www.tubaraoemprestimo.com.br').replace(/\/+$/, '');
/** Endereço que pode ir numa mensagem: pede login no aplicativo e só abre para quem tem acesso. */
export const linkDoContrato = (pedidoId: string) => `${aplicativo()}/#/documento/contrato/${pedidoId}`;
