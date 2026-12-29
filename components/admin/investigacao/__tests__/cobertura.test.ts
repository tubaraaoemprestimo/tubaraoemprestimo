import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Lê o código das rotas administrativas e exige que todo número em destaque tenha caminho para o detalhe.
// Não usa lista de cards feita à mão: card novo sem investigação falha aqui.
const root = process.env.TOUR_ROOT!;
const ler = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const app = ler('App.tsx');

/** Números em destaque que não são card de dado. Cada um com o motivo. */
const EXCECOES: Record<string, string> = JSON.parse(ler('components/admin/investigacao/__tests__/excecoes.json'));

/** Arquivos alcançados pelas rotas /admin, seguindo os imports. */
function alcancados(): string[] {
  const nomes = [...app.matchAll(/path="\/admin[^"]*" element=\{<AdminLayout><(\w+)/g)].map(m => m[1]), fila: string[] = [], vistos = new Set<string>();
  for (const n of new Set(nomes)) { const m = new RegExp(`(?:import \\{?\\s*${n}\\s*\\}? from|const ${n} = [^;]*?import\\()\\s*'([^']+)'`).exec(app) || new RegExp(`import \\{[^}]*\\b${n}\\b[^}]*\\} from '([^']+)'`).exec(app); assert.ok(m, `rota sem arquivo: ${n}`); fila.push(path.posix.normalize(m[1])); }
  while (fila.length) {
    const b = fila.pop()!, f = [`${b}.tsx`, `${b}/index.tsx`, `${b}.ts`].find(x => fs.existsSync(path.join(root, x))); if (!f || vistos.has(f)) continue; vistos.add(f);
    for (const m of ler(f).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) { const alvo = path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1])); if (/^(pages\/admin|components\/)/.test(alvo) && !/investigacao|tour\/|\/ui\//.test(alvo)) fila.push(alvo); }
  }
  return [...vistos].filter(f => f.endsWith('.tsx'));
}
const arquivos = alcancados();
const abre = (e: ts.Node, sf: ts.SourceFile) => {
  const o = ts.isJsxElement(e) ? e.openingElement : ts.isJsxSelfClosingElement(e) ? e : null; if (!o) return false;
  return o.attributes.properties.some(a => (ts.isJsxSpreadAttribute(a) ? /\b(cartao|corpo)\(/.test(a.getText(sf)) : /^(detalhe|data-investigar|data-ver-detalhes)$/.test(a.name.getText(sf))));
};
const temBotao = (e: ts.Node, sf: ts.SourceFile): boolean => /<VerDetalhes\b/.test(e.getText(sf)) || /data-ver-detalhes=/.test(e.getText(sf));

test('todo número em destaque nas telas administrativas leva ao detalhe', () => {
  const faltam: string[] = [], usadas = new Set<string>(); let achados = 0;
  for (const f of arquivos) {
    const sf = ts.createSourceFile(f, ler(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visitar = (n: ts.Node) => {
      if (ts.isJsxElement(n)) {
        const classe = /className=(?:"([^"]*)"|\{[^}]*?`([^`]*)`)/.exec(n.openingElement.getText(sf)), c = classe?.[1] ?? classe?.[2] ?? '', tag = n.openingElement.tagName.getText(sf);
        const valor = n.children.some(x => ts.isJsxExpression(x) && x.expression && !ts.isStringLiteral(x.expression) && !/<\w/.test(x.getText(sf)));
        if (/\btext-(lg|xl|2xl|3xl|4xl)\b/.test(c) && /\bfont-(bold|black|extrabold|semibold)\b/.test(c) && valor && /^(p|div|span|b|strong|dd)$/.test(tag)) {
          achados++;
          let p: ts.Node | undefined = n, ok = false, nivel = 0;
          while (p && nivel < 9) { if (abre(p, sf) || (nivel > 0 && nivel < 6 && ts.isJsxElement(p) && temBotao(p, sf))) { ok = true; break; } if (ts.isJsxElement(p)) nivel++; p = p.parent; }
          const chave = `${f}#${n.children.map(x => x.getText(sf)).join('').replace(/\s+/g, ' ').trim().slice(0, 70)}`;
          if (!ok) { if (EXCECOES[chave]) usadas.add(chave); else faltam.push(`${chave} (linha ${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1})`); }
        }
      }
      ts.forEachChild(n, visitar);
    };
    visitar(sf);
  }
  assert.ok(achados > 80, `achou só ${achados} números: o leitor quebrou`);
  assert.deepEqual(faltam, []);
  assert.deepEqual(Object.keys(EXCECOES).filter(k => !usadas.has(k)), [], 'exceção que não existe mais');
});

test('chave de indicador usada na tela existe no servidor, e a janela é uma só', () => {
  const catalogo = ler('backend/src/services/indicadores/catalogo.ts'), chaves = new Set([...catalogo.matchAll(/^ {4}(\w+): (?:dir\(|\{)/gm)].map(m => m[1])); for (const m of catalogo.matchAll(/\['(\w+)', '[^']+', '(?:capital|juros|encargos)'/g)) chaves.add(m[1]);
  const usadas = new Map<string, string>();
  for (const f of arquivos) for (const m of ler(f).matchAll(/(?:indicador: '|origem\('|q\.i\(')(\w+)'/g)) usadas.set(m[1], f);
  assert.ok(usadas.size > 30); assert.deepEqual([...usadas].filter(([k]) => !chaves.has(k)), []);
  assert.equal(app.match(/<Investigacao \/>/g)?.length, 1);
});

test('a investigação não aparece fora do painel administrativo', () => {
  const fora = [...app.matchAll(/path="\/(?!admin)[^"]*" element=\{([^\n]*)/g)].map(m => m[1]).join('\n'); assert.doesNotMatch(fora, /Investigacao/);
  for (const d of ['pages/client', 'pages/public']) if (fs.existsSync(path.join(root, d))) for (const f of fs.readdirSync(path.join(root, d))) if (f.endsWith('.tsx')) assert.doesNotMatch(ler(`${d}/${f}`), /investigacao/, f);
});

test('detalhe não muda dado: a pasta da investigação só faz GET', () => {
  for (const f of ['Investigacao.tsx', 'loja.ts', 'useIndicadores.ts', 'AtualizadoEm.tsx']) assert.doesNotMatch(ler(`components/admin/investigacao/${f}`), /api\.(post|put|patch|delete)|method:\s*'(POST|PUT|PATCH|DELETE)'|dangerouslySetInnerHTML/, f);
});

test('nenhum card tem controle dentro de um card-botão', () => {
  const ruins: string[] = [];
  for (const f of arquivos) {
    const sf = ts.createSourceFile(f, ler(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visitar = (n: ts.Node) => { if (ts.isJsxElement(n) && n.openingElement.attributes.properties.some(a => ts.isJsxSpreadAttribute(a) && /^\{\.\.\.(\([^)]*\? )?cartao\(/.test(a.getText(sf)))) { const dentro = n.children.map(c => c.getText(sf)).join(''); if (/<(button|a|input|select|textarea|Button|VerDetalhes)\b/.test(dentro)) ruins.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`); } ts.forEachChild(n, visitar); };
    visitar(sf);
  }
  assert.deepEqual(ruins, []);
});
