#!/usr/bin/env node
/**
 * Procura senha, chave e token escritos no código. Diz arquivo, linha e categoria; nunca mostra o valor.
 *   node scripts/verificar-segredos.mjs            arquivos versionados
 *   node scripts/verificar-segredos.mjs <pasta>    qualquer pasta (site compilado, pacote de entrega)
 * Sai com 1 se achar algo fora da lista de pendências conhecidas (segredos-residuais.json).
 * Não prova que o repositório está limpo: não lê histórico do Git, imagens nem o conteúdo de pacotes compactados.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGRAS = [
  ['chave privada', /-----BEGIN (?:[A-Z]+ )*(?:PRIVATE KEY|TUNNEL TOKEN)-----\s*\r?\n?[A-Za-z0-9+/=]{20,}/g],
  ['banco com senha', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/"'`]*:([^@\s"'`]{4,})@/g],
  ['senha de banco', /\b(?:PG|POSTGRES_|DB_|MYSQL_)PASSWORD["']?\s*[=:]\s*["']?([^\s"'`\\]{5,})/g],
  ['senha de banco', /_PASSWORD:-([^}\s]{4,})\}/g],
  ['JWT', /\b(eyJ[\w-]{15,}\.eyJ[\w-]{15,}\.[\w-]{15,})/g],
  ['chave de provedor', /\b((?:sk|pk|rk)_(?:live|test)_\w{16,}|sk-[\w-]{20,}|sk_[\w-]{20,}|whsec_\w{16,}|re_\w{20,}|sbp_\w{20,}|sb_secret_\w{16,}|gh[pousr]_\w{30,}|AKIA[A-Z0-9]{16}|xox[bap]-[\w-]{20,})/g],
  ['chave ou token', /\b\w*(?:api_?key|apikey|token|secret)\w*["']?\s*[:=]\s*["'`]([A-Za-z0-9_\-]{24,})["'`]/gi],
  ['chave ou token', /^[\s-]*[A-Z_]*(?:API_KEY|TOKEN|SECRET)=([A-Za-z0-9_\-]{20,})[ \t]*$/gm],
  ['portador', /Bearer\s+([A-Za-z0-9_\-]{24,}(?:\.[\w-]+)*)/g],
  ['senha', /\b(?:password|senha|passwd)["']?\s*[:=]\s*["']([^"'\s$<{]{8,})["']/gi],
];
/** Modelo, referência a configuração ou valor de teste. */
const INOFENSIVO = /^[$<{%]|[$]\{|process\.env|import\.meta|Deno\.env|os\.environ|\b(?:sua?|your|seu)[-_ ]|SEU_|SUA_|YOUR_|TROCAR|troque|exemplo|example|placeholder|changeme|fict[ií]ci|somente-de-teste|de-teste|^x+$|^\*+$|^\.+$|^(?:string|undefined|null|required|password|current-password|new-password)$/i;
const NOME_DE_VARIAVEL = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/;
const PULAR = /(?:^|\/)(?:node_modules|\.git|\.claude)\/|package-lock\.json$/;
const COMPACTADO = /\.(?:zip|tar\.gz|tgz|7z|rar)$/i, SENSIVEL = /(?:^|\/)(?:\.env(?!\.(?:example|demo)$)[^/]*|[^/]+\.(?:key|pem|p12|pfx|dump|har|vcf|log))$/i;

export function examinar(texto) {
  const r = new Map(); texto = texto.replace(/\r\n/g, '\n');
  for (const [categoria, re] of REGRAS) for (const m of texto.matchAll(re)) {
    if (m[1] && (INOFENSIVO.test(m[1]) || NOME_DE_VARIAVEL.test(m[1]))) continue;
    const linha = texto.slice(0, m.index).split('\n').length; if (![...r.values()].some(x => x.linha === linha)) r.set(`${linha} ${categoria}`, { linha, categoria });
  }
  return [...r.values()].sort((a, b) => a.linha - b.linha);
}
export function varrer(raiz, arquivos) {
  const achados = [];
  for (const a of arquivos) {
    if (PULAR.test(a)) continue; const f = path.join(raiz, a); if (!fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    if (COMPACTADO.test(a)) { achados.push({ arquivo: a, linha: 0, categoria: 'pacote compactado: conteúdo não examinado' }); continue; }
    if (SENSIVEL.test(a)) achados.push({ arquivo: a, linha: 0, categoria: 'arquivo que não deveria ser versionado' });
    const b = fs.readFileSync(f); if (b.subarray(0, 4096).includes(0)) continue;
    for (const x of examinar(b.toString('utf8'))) achados.push({ arquivo: a, ...x });
  }
  return achados;
}
const listar = d => fs.readdirSync(d, { recursive: true }).map(x => String(x).replaceAll('\\', '/'));

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const aqui = path.dirname(fileURLToPath(import.meta.url)), pasta = process.argv[2], raiz = pasta ? path.resolve(pasta) : path.resolve(aqui, '..');
  const achados = varrer(raiz, pasta ? listar(raiz) : execFileSync('git', ['ls-files', '-z'], { cwd: raiz, encoding: 'utf8', maxBuffer: 1e8 }).split('\0').filter(Boolean));
  const conhecidos = pasta ? {} : JSON.parse(fs.readFileSync(path.join(aqui, 'segredos-residuais.json'), 'utf8')), porArquivo = {}; for (const x of achados) (porArquivo[x.arquivo] ??= []).push(x);
  const novos = Object.entries(porArquivo).filter(([a, l]) => l.length > (conhecidos[a]?.quantidade || 0)), antigos = Object.entries(porArquivo).filter(([a]) => conhecidos[a]);
  for (const [a, l] of novos) for (const x of l) console.log(`NOVO  ${a}:${x.linha}  ${x.categoria}`);
  for (const [a, l] of antigos) console.log(`pendente  ${a}  ${l.length} de ${conhecidos[a].quantidade}  ${conhecidos[a].motivo}`);
  console.log(`${novos.length} arquivo(s) com achado novo, ${antigos.length} pendência(s) conhecida(s).`); process.exit(novos.length ? 1 : 0);
}
