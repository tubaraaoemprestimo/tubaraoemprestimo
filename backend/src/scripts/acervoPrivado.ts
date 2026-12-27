import crypto from 'crypto';
import fs from 'fs';
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { armazenamentos, chaveValida, emUsoPublico } from '../services/documentosPrivados';

/**
 * Leva os documentos do armazenamento antigo para o privado. Cada passo é um comando; nenhum chama o seguinte.
 *
 *   node dist/scripts/acervoPrivado.js inventariar                      só conta
 *   node dist/scripts/acervoPrivado.js copiar   --manifesto=<arquivo>   copia o que falta; pode parar e repetir. Repetir = passagem de diferenças
 *   node dist/scripts/acervoPrivado.js conferir --manifesto=<arquivo>   lê os dois lados de novo e compara o conteúdo
 *   node dist/scripts/acervoPrivado.js retirar  --manifesto=<arquivo> --confirmo=<quantidade>   apaga do antigo, um a um, só o que foi conferido
 *
 * O manifesto tem nome de arquivo de cliente: fica fora do repositório, legível só pelo dono. A tela mostra apenas totais.
 */
const PASTAS = ['solicitacoes/', 'comprovantes/', 'payment-receipts/'];
type Linha = { k: string; etag: string; bytes: number; sha: string; estado: 'copiado' | 'conferido' | 'retirado' };
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');

export function manifesto(arquivo: string) {
    const m = new Map<string, Linha>();
    if (fs.existsSync(arquivo)) for (const l of fs.readFileSync(arquivo, 'utf8').split('\n')) { if (!l) continue; try { const x = JSON.parse(l); m.set(x.k, x); } catch { /* linha cortada por interrupção: o objeto é refeito */ } }
    else fs.writeFileSync(arquivo, '', { mode: 0o600, flag: 'wx' });
    const texto = fs.readFileSync(arquivo, 'utf8'); if (texto && !texto.endsWith('\n')) fs.appendFileSync(arquivo, '\n');
    return { m, gravar(x: Linha) { m.set(x.k, x); fs.appendFileSync(arquivo, `${JSON.stringify(x)}\n`); } };
}

export async function executar(comando: string, op: { manifesto?: string; confirmo?: number; lote?: number; db?: any } = {}) {
    const { antigo, privado } = armazenamentos();
    if (!privado.Bucket || privado.Bucket === antigo.Bucket) throw new Error('Armazenamento privado ausente ou igual ao antigo');
    const ler = async (de: typeof antigo, Key: string) => { const r = await de.s3.send(new GetObjectCommand({ Bucket: de.Bucket, Key })); return { b: Buffer.from(await r.Body!.transformToByteArray()), tipo: r.ContentType, etag: r.ETag || '' }; };
    const t = { vistos: 0, bytes: 0, fora: 0, feitos: 0, pulados: 0, publicos: 0, falhas: 0 };
    async function* listar() {
        for (const Prefix of PASTAS) { let ContinuationToken: string | undefined; do {
            const r = await antigo.s3.send(new ListObjectsV2Command({ Bucket: antigo.Bucket, Prefix, ContinuationToken }));
            for (const o of r.Contents || []) { if (!chaveValida(o.Key!)) { t.fora++; continue; } t.vistos++; t.bytes += o.Size || 0; yield { k: o.Key!, etag: o.ETag || '', bytes: o.Size || 0 }; }
            ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined;
        } while (ContinuationToken); }
    }
    const lote = async <T>(itens: T[], f: (x: T) => Promise<void>) => { for (let i = 0; i < itens.length; i += op.lote || 4) await Promise.all(itens.slice(i, i + (op.lote || 4)).map(x => f(x).catch(() => { t.falhas++; }))); };

    if (comando === 'inventariar') { for await (const _ of listar()); return t; }
    if (!op.manifesto) throw new Error('Informe --manifesto');
    const man = manifesto(op.manifesto);
    if (comando === 'copiar') {
        const falta: { k: string; etag: string; bytes: number }[] = [];
        for await (const o of listar()) { const x = man.m.get(o.k); if (x && x.etag === o.etag && x.bytes === o.bytes) t.pulados++; else falta.push(o); }
        await lote(falta, async o => {
            const { b, tipo, etag } = await ler(antigo, o.k), h = sha(b);
            await privado.s3.send(new PutObjectCommand({ Bucket: privado.Bucket, Key: o.k, Body: b, ContentType: tipo, CacheControl: 'private, no-store', Metadata: { sha256: h } }));
            man.gravar({ k: o.k, etag, bytes: b.length, sha: h, estado: 'copiado' }); t.feitos++;
        });
        return t;
    }
    if (comando === 'conferir') {
        await lote([...man.m.values()].filter(x => x.estado !== 'retirado'), async x => {
            t.vistos++; const a = await ler(antigo, x.k), p = await ler(privado, x.k);
            if (sha(a.b) !== x.sha || sha(p.b) !== x.sha) { t.falhas++; return; }
            t.bytes += x.bytes; if (x.estado !== 'conferido') man.gravar({ ...x, etag: a.etag, estado: 'conferido' }); t.feitos++;
        });
        return t;
    }
    if (comando === 'retirar') {
        const prontos: Linha[] = [];
        for (const x of man.m.values()) { if (x.estado !== 'conferido') { if (x.estado !== 'retirado') t.pulados++; continue; } if (await emUsoPublico(x.k, op.db)) { t.publicos++; continue; } prontos.push(x); } // logo, cupom e campanha continuam no ar
        if (op.confirmo !== prontos.length) throw new Error(`Nada foi apagado. Para apagar ${prontos.length} objeto(s) já conferido(s), repita com --confirmo=${prontos.length}`);
        await lote(prontos, async x => {
            const h = await antigo.s3.send(new HeadObjectCommand({ Bucket: antigo.Bucket, Key: x.k })), p = await privado.s3.send(new HeadObjectCommand({ Bucket: privado.Bucket, Key: x.k }));
            if (h.ETag !== x.etag || p.Metadata?.sha256 !== x.sha || p.ContentLength !== x.bytes) { t.falhas++; return; } // mudou depois da conferência: não apaga
            await antigo.s3.send(new DeleteObjectCommand({ Bucket: antigo.Bucket, Key: x.k })); man.gravar({ ...x, estado: 'retirado' }); t.feitos++;
        });
        return t;
    }
    throw new Error('Comando desconhecido');
}

if (require.main === module) {
    require('dotenv/config');
    const arg = (n: string) => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3), c = arg('confirmo');
    executar(process.argv[2], { manifesto: arg('manifesto'), confirmo: c ? Number(c) : undefined })
        .then(t => { console.log(JSON.stringify(t)); process.exit(t.falhas ? 1 : 0); })
        .catch(e => { console.error(e?.name === 'Error' ? e.message : e?.name || 'erro'); process.exit(1); });
}
