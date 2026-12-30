import { randomUUID } from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { prisma } from './prisma';

/**
 * Foto de perfil do cliente. Opcional, só para personalizar o cadastro: não serve para identidade, documento nem crédito.
 *
 * users.avatar_url guarda uma referência privada, `avatar:<uuid>`, ou null. Cada versão tem dois arquivos fora de qualquer pasta pública:
 * miniatura (até 128) e ampliada (até 1024). Quem entrega é a API, sempre depois de conferir a sessão. Nunca há endereço que abra sozinho.
 * Fotos antigas, em Base64 dentro da coluna, continuam sendo lidas até a pessoa trocar.
 */
export type Tamanho = 'p' | 'g';
export const LIMITE_BYTES = 8 * 1024 * 1024;
const LADOS: Record<Tamanho, number> = { p: 128, g: 1024 }, PIXELS = 40_000_000, NOVA = /^avatar:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/, ANTIGA = /^data:image\/(?:jpeg|jpg|png|webp);base64,/;
// ponytail: disco da VM, porque a produção não tem R2 privado. Com um bucket privado, só `gravar`, `ler` e `apagar` mudam.
const pasta = () => process.env.FOTOS_PERFIL_DIR || path.join(os.homedir(), 'privado', 'fotos-perfil');
const arquivo = (id: string, t: Tamanho) => path.join(pasta(), `${id}-${t}.webp`);

export class FotoErro extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

/** O que o aplicativo recebe no lugar do endereço: muda a cada troca e não abre nada sozinho. */
export const versaoDaFoto = (ref: string | null | undefined): string | null => (!ref ? null : NOVA.exec(ref)?.[1] || (ANTIGA.test(ref.slice(0, 40)) ? 'legada' : null));

sharp.concurrency(1); sharp.cache(false);
let fila: Promise<unknown> = Promise.resolve(), esperando = 0;
/** Uma imagem de cada vez: a VM é pequena e atende também o financeiro e o WhatsApp. */
function emFila<T>(f: () => Promise<T>): Promise<T> {
    if (esperando >= 12) throw new FotoErro(503, 'OCUPADO', 'Muitas fotos sendo enviadas agora. Tente de novo em instantes.');
    esperando++; const vez = fila.then(f, f); fila = vez.catch(() => { /* a próxima não depende desta */ }).finally(() => { esperando--; }); return vez;
}

/** Confere o conteúdo de verdade, endireita pela orientação da câmera, recorta em quadrado e descarta EXIF e GPS. Nunca aumenta foto pequena. */
export function processar(entrada: Buffer): Promise<Record<Tamanho, Buffer>> {
    return emFila(async () => {
        const invalida = () => new FotoErro(415, 'FORMATO', 'Não foi possível ler esta foto. Use uma imagem JPEG, PNG ou WebP.');
        if (!entrada?.length) throw invalida();
        if (entrada.length > LIMITE_BYTES) throw new FotoErro(413, 'TAMANHO', 'A foto precisa ter até 8 MB.');
        try {
            const m = await sharp(entrada, { limitInputPixels: PIXELS }).metadata();
            if (!['jpeg', 'png', 'webp'].includes(m.format || '') || (m.pages || 1) > 1 || !m.width || !m.height || Math.min(m.width, m.height) < 32) throw invalida();
            const lado = Math.min(m.width, m.height), feita = {} as Record<Tamanho, Buffer>;
            for (const t of ['g', 'p'] as Tamanho[]) {
                const l = Math.min(lado, LADOS[t]);
                feita[t] = await sharp(feita.g || entrada, { limitInputPixels: PIXELS, failOn: 'error' }).rotate().resize(l, l, { fit: 'cover', position: 'centre' }).flatten({ background: '#ffffff' }).webp({ quality: t === 'g' ? 86 : 82 }).timeout({ seconds: 15 }).toBuffer();
            }
            return feita;
        } catch (e) { throw e instanceof FotoErro ? e : invalida(); }
    });
}

async function gravar(id: string, f: Record<Tamanho, Buffer>) {
    await fs.mkdir(pasta(), { recursive: true, mode: 0o700 });
    await Promise.all((['p', 'g'] as Tamanho[]).map(t => fs.writeFile(arquivo(id, t), f[t], { mode: 0o600, flag: 'wx' })));
}
/** Só apaga arquivo criado aqui, pelo identificador. Foto antiga em Base64 sai junto com a coluna. */
export async function apagarArquivos(ref: string | null | undefined) {
    const id = NOVA.exec(ref || '')?.[1]; if (!id) return;
    await Promise.all((['p', 'g'] as Tamanho[]).map(t => fs.rm(arquivo(id, t), { force: true }).catch((e: any) => console.error('[Foto] sobra no disco:', e?.code))));
}
/** Troca a referência e devolve a anterior no mesmo comando: dois envios ao mesmo tempo não perdem arquivo. */
async function trocar(userId: string, nova: string | null): Promise<string | null | undefined> {
    const r: { antes: string | null }[] = await prisma.$queryRaw`UPDATE users u SET avatar_url = ${nova} FROM (SELECT id, avatar_url FROM users WHERE id = ${userId} FOR UPDATE) a WHERE u.id = a.id RETURNING a.avatar_url AS antes`;
    return r.length ? r[0].antes : undefined;
}

/** Grava a versão nova primeiro. Se algo falhar, some só o arquivo novo e a foto de antes continua valendo. */
export async function salvarFoto(userId: string, entrada: Buffer): Promise<string> {
    const feita = await processar(entrada), id = randomUUID(), ref = `avatar:${id}`;
    try {
        await gravar(id, feita);
        const antes = await trocar(userId, ref); if (antes === undefined) throw new FotoErro(404, 'CONTA', 'Conta não encontrada.');
        await apagarArquivos(antes);
    } catch (e) { await apagarArquivos(ref); throw e; }
    return id;
}
export async function removerFoto(userId: string) { await apagarArquivos(await trocar(userId, null)); }

/** Aplicativo antigo, que ainda manda a imagem em Base64 no campo `avatarUrl`. Endereço ou texto qualquer não vira foto. */
export async function fotoDoAplicativoAntigo(userId: string, valor: unknown): Promise<string | null> {
    if (valor === null || valor === '') { await removerFoto(userId); return null; }
    if (typeof valor !== 'string' || !ANTIGA.test(valor.slice(0, 40))) throw new FotoErro(400, 'FORMATO', 'Envie a foto pelo aplicativo.');
    return salvarFoto(userId, Buffer.from(valor.slice(valor.indexOf(',') + 1), 'base64'));
}

export async function lerFoto(ref: string | null | undefined, t: Tamanho): Promise<Buffer | null> {
    const id = NOVA.exec(ref || '')?.[1];
    if (id) return fs.readFile(arquivo(id, t)).catch((e: any) => { if (e?.code === 'ENOENT') return null; throw e; });
    if (!ref || !ANTIGA.test(ref.slice(0, 40))) return null;
    const dados = Buffer.from(ref.slice(ref.indexOf(',') + 1), 'base64');
    return processar(dados).then(f => f[t], (e: any) => { if (e?.code === 'FORMATO' || e?.code === 'TAMANHO') return null; throw e; }); // antiga que não abre: ficam as iniciais
}

export const refDoUsuario = async (userId: string): Promise<string | null> => (await prisma.user.findUnique({ where: { id: userId }, select: { avatarUrl: true } }))?.avatarUrl || null;
/** Só pelo vínculo do cadastro com a conta. Nome, telefone, e-mail ou CPF iguais nunca associam foto. */
export async function refDoCliente(customerId: string): Promise<string | null> {
    const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { userId: true } });
    return c?.userId ? refDoUsuario(c.userId) : null;
}
/** Uma consulta para a lista inteira, sem trazer imagem nenhuma. */
export async function versoesPorCliente(customerId?: string): Promise<Record<string, string>> {
    const linhas: { id: string; v: string }[] = await prisma.$queryRaw`
        SELECT c.id, CASE WHEN left(u.avatar_url, 7) = 'avatar:' THEN substr(u.avatar_url, 8, 36) ELSE 'legada' END AS v
        FROM customers c JOIN users u ON u.id = c.user_id
        WHERE left(u.avatar_url, 11) LIKE ANY (ARRAY['avatar:%', 'data:image/%']) AND (${customerId ?? null}::text IS NULL OR c.id = ${customerId ?? null})`;
    return Object.fromEntries(linhas.map(l => [l.id, l.v]));
}

export function enviarImagem(res: any, dados: Buffer | null) {
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' });
    if (!dados) { res.status(404).json({ error: 'Sem foto.', code: 'SEM_FOTO' }); return; }
    res.type('image/webp').send(dados);
}
export function responderErro(res: any, e: any) {
    if (e instanceof FotoErro) { res.status(e.status).json({ error: e.message, code: e.code }); return; }
    console.error('[Foto]', e?.code || e?.name || 'erro'); // sem dado da pessoa
    res.status(503).json({ error: 'A foto está indisponível agora. Tente de novo.', code: 'INDISPONIVEL' });
}
export const tamanhoDe = (v: unknown): Tamanho => (v === 'g' ? 'g' : 'p');

// ───────── Foto da conta Google ─────────
const HOST_GOOGLE = /^lh[3-6]\.googleusercontent\.com$/;
/** Só imagem servida pelo próprio Google. O endereço vem do comprovante conferido, nunca do navegador. */
export function enderecoGoogle(v: unknown): string | null {
    if (typeof v !== 'string' || v.length > 1000) return null;
    try { const u = new URL(v); if (u.protocol !== 'https:' || !HOST_GOOGLE.test(u.hostname) || u.port || u.username || u.password) return null; u.pathname = u.pathname.replace(/=s\d+(-c)?$/, '=s1024-c'); return u.href; } catch { return null; }
}
/** Trocável nos testes. Sem cookies, sem redirecionamento, com prazo e limite de tamanho. */
export const buscador = { buscar: (url: string) => fetch(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(6000), headers: { accept: 'image/webp,image/png,image/jpeg' } }) };
export async function fotoDoGoogle(url: string | null): Promise<Buffer> {
    const semFoto = () => new FotoErro(404, 'SEM_FOTO', 'Sua conta Google não enviou uma foto agora. Escolha uma do aparelho.'), endereco = enderecoGoogle(url);
    if (!endereco) throw semFoto();
    const partes: Uint8Array[] = []; let n = 0;
    try {
        const r = await buscador.buscar(endereco); if (!r.ok || !r.body || !/^image\/(jpeg|png|webp)/.test(r.headers.get('content-type') || '')) throw semFoto();
        for await (const x of r.body as any) { n += x.length; if (n > LIMITE_BYTES) throw semFoto(); partes.push(x); }
    } catch { throw semFoto(); }
    return (await processar(Buffer.concat(partes))).g;
}
/** Sugestão do cadastro: o endereço fica só na memória, por 15 minutos, preso à conta Google que acabou de ser conferida. */
const sugestoes = new Map<string, { url: string; ate: number }>();
export const sugestaoGoogle = {
    guardar(sub: string, url: string | null, agora = Date.now()) { for (const [k, v] of sugestoes) if (v.ate < agora || sugestoes.size > 2000) sugestoes.delete(k); if (url) sugestoes.set(sub, { url, ate: agora + 15 * 60_000 }); else sugestoes.delete(sub); },
    ler(sub: string, agora = Date.now()) { const s = sugestoes.get(sub); return s && s.ate > agora ? s.url : null; },
    esquecer(sub: string) { sugestoes.delete(sub); },
};
