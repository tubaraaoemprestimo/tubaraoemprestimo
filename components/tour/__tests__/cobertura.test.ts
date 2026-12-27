import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { ROUTE_CONTEXT } from '../context';
import { GUIDES as ACESSO } from '../catalog/acesso';
import { GUIDES as ADMIN } from '../catalog/admin';
import { GUIDES as CLIENTE } from '../catalog/cliente';
import { guiasPermitidos } from '../engine';

// Cruza o código real com o catálogo. Aba, etapa, rota ou janela nova sem guia faz este teste falhar.

const root = process.env.TOUR_ROOT!;
const ALL = [...ACESSO, ...CLIENTE, ...ADMIN];
const contexts = new Set(ALL.flatMap(g => g.contexts));

/** Rotas sem guia próprio, com o motivo e onde a orientação está. */
const ROUTES_WITHOUT_GUIDE: Record<string, string> = {
  '/site': 'página comercial pública, fora dos perfis de administrador e cliente',
  '/qualificacao': 'formulário comercial público, fora dos perfis',
  '/qualificacao/sucesso': 'formulário comercial público, fora dos perfis',
  '/demo': 'simulador comercial público, fora dos perfis',
  '/funil': 'funil comercial público, fora dos perfis',
  '/assinar/:token': 'superfície protegida (localização, assinatura e câmera). Orientação em acesso.assinar-link',
  '/documento/contrato/:id': 'uma ação só: abrir o contrato citado na mensagem. A orientação sobre documentos está em cliente.documentos-todos',
  '/admin/contract-migrations': 'redireciona para /admin/legacy-clients',
};

/** Contextos que existem no código mas nenhuma pessoa consegue abrir. */
const UNREACHABLE: Record<string, string> = {
  'admin.dados.name': 'aba com botão desabilitado', 'admin.dados.phone': 'aba com botão desabilitado',
};

/** Janela no código → orientação lida fora dela, na ajuda da tela. */
const WINDOWS: Record<string, string[]> = {
  'components/DisputeButton.tsx#open': ['cliente.contratos/conferencia'],
  'components/admin/operacao/Janela.tsx#Janela': ['admin.central-dia/promessa', 'admin.conversas-360/promessa'],
  'components/ImageViewer.tsx#ImageViewer': ['admin.painel/imagem', 'admin.solicitacoes/imagem'],
  'components/MarketingPopup.tsx#MarketingPopup': ['cliente.inicio/campanha'],
  'components/PermissionGate.tsx#IOSInstallGuide': ['acesso.entrar/bloqueio-permissao'],
  'components/PermissionGate.tsx#PermissionGate': ['acesso.entrar/bloqueio-permissao'],
  'components/PixModal.tsx#PixModal': ['cliente.contratos/pix'],
  'components/ReceiptModal.tsx#ReceiptModal': ['cliente.contratos/recibo'],
  'components/SplashScreen.tsx#SplashScreen': ['-'], // abertura do aplicativo, sem interação
  'pages/admin/AntiFraudMonitor.tsx#selectedLog': ['admin.antifraude/acesso'],
  'pages/admin/CommunicationHub.tsx#isTemplateModalOpen': ['admin.templates/modelo'],
  'pages/admin/CommunicationHub.tsx#isCampaignModalOpen': ['admin.campanhas/campanha'],
  'pages/admin/CommunicationHub.tsx#isCouponModalOpen': ['admin.campanhas/cupom'],
  'pages/admin/CommunicationHub.tsx#isStatusModalOpen': ['admin.status/agendar'],
  'pages/admin/Contracts.tsx#detailsOpen && selected': ['admin.contratos/detalhes'],
  'pages/admin/Contracts.tsx#receiptPreview': ['admin.contratos/aprovar-comprovante'],
  'pages/admin/Contracts.tsx#editOpen && selected': ['admin.contratos/editar'],
  'pages/admin/Contracts.tsx#proofPreview': ['admin.contratos/validar-comprovante'],
  'pages/admin/Contracts.tsx#partialPaymentOpen && selected': ['admin.contratos/parcial'],
  'pages/admin/Contracts.tsx#paymentOpen && selected && selectedInstallment': ['admin.contratos/pagamento'],
  'pages/admin/CursoAdmin.tsx#LessonModal': ['admin.curso/aula'],
  'pages/admin/CursoAdmin.tsx#ModuleModal': ['admin.curso/modulo'],
  'pages/admin/Customers.tsx#msgModalOpen && selectedCustomer': ['admin.clientes/mensagem'],
  'pages/admin/Customers.tsx#preApproveOpen && selectedCustomer': ['admin.clientes/pre-aprovado'],
  'pages/admin/Customers.tsx#ratesModalOpen && selectedCustomer': ['admin.clientes/taxas'],
  'pages/admin/Customers.tsx#installmentOfferOpen && selectedCustomer': ['admin.clientes/oferta'],
  'pages/admin/Customers.tsx#editModalOpen && selectedCustomer': ['admin.clientes/editar'],
  'pages/admin/Customers.tsx#createUserModalOpen && selectedCustomer': ['admin.clientes/acesso'],
  'pages/admin/Customers.tsx#onboardingModalOpen': ['admin.clientes/onboarding'],
  'pages/admin/Customers.tsx#HistoryModal': ['admin.clientes/ficha', 'admin.clientes/historico'],
  'pages/admin/Dashboard.tsx#selectedRequest': ['admin.painel/analise'],
  'pages/admin/Documents.tsx#isGenerateModalOpen': ['admin.documentos-contratos/gerar'],
  'pages/admin/Documents.tsx#isTemplateModalOpen': ['admin.documentos-modelos/editor'],
  'pages/admin/Documents.tsx#isPreviewOpen': ['admin.documentos-contratos/previa'],
  'pages/admin/Documents.tsx#isReceiptModalOpen': ['admin.documentos-recibos/gerar-recibo'],
  'pages/admin/Documents.tsx#isDeclarationModalOpen': ['admin.documentos-quitacoes/gerar-quitacao'],
  'pages/admin/FinanceHub.tsx#isPaymentModalOpen': ['admin.financeiro/registrar', 'admin.pagamentos/registrar'],
  'pages/admin/FinanceHub.tsx#selectedReceipt': ['admin.financeiro/analisar', 'admin.comprovantes/analisar'],
  'pages/admin/Investors.tsx#selected': ['admin.investidores/gestao'],
  'pages/admin/LegacyClients.tsx#Modal': ['admin.antigos-lista/convite', 'admin.antigos-lista/contestar', 'admin.antigos-lista/preferencias', 'admin.antigos-cadastro-1/planilha', 'admin.antigos-cadastro-4/convite'],
  'pages/admin/MetodoTubarao.tsx#selectedLead': ['admin.leads/lead'],
  'pages/admin/MetodoTubarao.tsx#selectedComment': ['admin.comentarios/gerenciar'],
  'pages/admin/MetodoTubarao.tsx#lessonModal && selectedModule': ['admin.cursos/aula'],
  'pages/admin/Partners.tsx#selectedPartner': ['admin.parceiros/ficha'],
  'pages/admin/QualificationLeadsAdmin.tsx#selectedLead': ['admin.qualificacao/detalhe'],
  'pages/admin/Requests.tsx#showNotifications': ['admin.solicitacoes/avisos'],
  'pages/admin/Requests.tsx#selectedRequest': ['admin.solicitacoes/analise'],
  'pages/admin/Requests.tsx#isBroadcastOpen': ['admin.solicitacoes/disparo'],
  'pages/admin/Requests.tsx#isPixModalOpen && selectedRequest': ['admin.solicitacoes/comprovante'],
  'pages/admin/Requests.tsx#isSendAccessOpen && sendAccessTarget': ['admin.solicitacoes/enviar-acesso'],
  'pages/admin/Requests.tsx#isDeleteModalOpen && selectedRequest': ['admin.solicitacoes/excluir'],
  'pages/admin/Requests.tsx#isDocRequestOpen': ['admin.solicitacoes/pedir-documento'],
  'pages/admin/Requests.tsx#isApprovalModalOpen && selectedRequest': ['admin.solicitacoes/aprovar'],
  'pages/admin/Requests.tsx#isActivationModalOpen && selectedRequest': ['admin.solicitacoes/ativar'],
  'pages/admin/SecurityHub.tsx#isBlacklistModalOpen': ['admin.blacklist/adicionar'],
  'pages/admin/SecurityHub.tsx#isUserModalOpen': ['admin.acessos/usuario'],
  'pages/admin/SecurityHub.tsx#selectedLog': ['admin.acessos/registro'],
  'pages/admin/SecurityHub.tsx#isPasswordModalOpen': ['admin.acessos/senha'],
  'pages/admin/Settings.tsx#Modal': ['admin.ajustes-financeiro/pacote', 'admin.ajustes-automacao/regra'],
  'pages/auth/Login.tsx#isScanning': ['acesso.entrar/biometria'],
  'pages/auth/Login.tsx#forgotPasswordOpen': ['acesso.entrar/recuperar-senha'],
  'pages/auth/Login.tsx#offerBio': ['acesso.entrar/biometria'],
  'pages/client/AcessoCurso.tsx#CertificateModal': ['cliente.curso/certificado'],
  'pages/client/AcessoCurso.tsx#mobileOpen': ['-'], // fundo da lista de aulas no celular, explicada no próprio guia
  'pages/client/ClientDashboard.tsx#isUploadModalOpen': ['cliente.inicio/enviar-documento'],
  'pages/client/ClientDashboard.tsx#isNivelOuroOpen': ['cliente.inicio/nivel-ouro'],
  'pages/client/ClientDashboard.tsx#isOffersModalOpen': ['cliente.inicio/ofertas'],
  'pages/client/ClientDashboard.tsx#isCouponsModalOpen': ['cliente.inicio/cupons'],
  'pages/client/ClientDashboard.tsx#isHistoryModalOpen': ['cliente.inicio/historico'],
  'pages/client/ClientDashboard.tsx#isCampaignsModalOpen': ['cliente.inicio/campanhas'],
  'pages/client/ClientDashboard.tsx#isPixReceiptOpen && pixReceiptUrl': ['cliente.inicio/comprovante-pix'],
  'pages/client/ClientWelcome.tsx#ClientWelcome': ['-'], // desenho de fundo, sem interação
  'pages/client/Contracts.tsx#isPaymentChoiceOpen && selectedLoan': ['cliente.contratos/tipo-pagamento'],
  'pages/client/Contracts.tsx#generatedPayment': ['cliente.contratos/cobranca-gerada'],
  'pages/client/MyDocuments.tsx#isSigningOpen && selectedDoc': ['cliente.documentos-todos/assinar'],
  'pages/client/MyDocuments.tsx#isPreviewOpen && selectedDoc': ['cliente.documentos-todos/visualizar'],
  'pages/client/Profile.tsx#isPasswordModalOpen': ['cliente.perfil/alterar-senha'],
  'pages/client/Profile.tsx#isTermsModalOpen': ['cliente.perfil/termos'],
};

// ---------- Leitura do código ----------

const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const parse = (f: string) => ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

/** Arquivos que a aplicação realmente importa a partir de App.tsx. */
function activeFiles(): string[] {
  const seen = new Set<string>();
  const visit = (f: string) => {
    if (seen.has(f)) return;
    seen.add(f);
    const walk = (n: ts.Node) => {
      const spec = ts.isImportDeclaration(n) ? n.moduleSpecifier
        : ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword ? n.arguments[0] : null;
      if (spec && ts.isStringLiteral(spec) && spec.text.startsWith('.')) {
        const base = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec.text));
        const hit = [base, `${base}.tsx`, `${base}.ts`, `${base}/index.ts`, `${base}/index.tsx`].find(x => /\.tsx?$/.test(x) && fs.existsSync(path.join(root, x)));
        if (hit) visit(hit);
      }
      ts.forEachChild(n, walk);
    };
    walk(parse(f));
  };
  visit('App.tsx');
  return [...seen].filter(f => f.endsWith('.tsx') && !f.startsWith('components/tour/') && !/^pages\/(funil|public)\/|DemoBar/.test(f));
}
const FILES = activeFiles();

const attrsOf = (n: ts.JsxOpeningLikeElement) => n.attributes.properties.filter(ts.isJsxAttribute);
const attr = (n: ts.JsxOpeningLikeElement, name: string) => attrsOf(n).find(a => a.name.getText() === name)?.initializer;
function eachElement(f: string, fn: (n: ts.JsxOpeningLikeElement, sf: ts.SourceFile) => void) {
  const sf = parse(f);
  const walk = (n: ts.Node) => { if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) fn(n, sf); ts.forEachChild(n, walk); };
  walk(sf);
}

// O verificador de tipos expande `${activeTab}` em todos os valores possíveis da aba.
const program = ts.createProgram(FILES.map(f => path.join(root, f)), {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, target: ts.ScriptTarget.ES2022,
  allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true, strict: false, types: [], strictNullChecks: true,
});
const checker = program.getTypeChecker();

/** Quantidade de etapas por modalidade, lida de getStepsForProfile. */
function wizardSteps(): string[] {
  const text = read('pages/client/Wizard.tsx');
  const fn = text.slice(text.indexOf('const getStepsForProfile'), text.indexOf('export const Wizard'));
  const lists = [...fn.matchAll(/(?:profile === '(\w+)'\) \{)?\s*return \[([\s\S]*?)\];/g)].map(m => [m[1], (m[2].match(/id: \d+/g) || []).length] as const);
  const out = ['servico'];
  for (const [profile, count] of lists) for (const p of profile ? [profile] : ['CLT', 'AUTONOMO']) for (let i = 2; i <= count; i++) out.push(`${p}.${i}`);
  return out;
}

function expand(e: ts.Expression, f: string, sf: ts.SourceFile): string[] {
  if (ts.isParenthesizedExpression(e)) return expand(e.expression, f, sf);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text];
  if (ts.isConditionalExpression(e)) return [...expand(e.whenTrue, f, sf), ...expand(e.whenFalse, f, sf)];
  if (ts.isTemplateExpression(e)) {
    let out = [e.head.text];
    for (const span of e.templateSpans) {
      const values = expand(span.expression, f, sf);
      out = out.flatMap(o => values.map(v => o + v + span.literal.text));
    }
    return out;
  }
  const type = checker.getTypeAtLocation(e);
  const parts = type.isUnion() ? type.types : [type];
  const literals = parts.filter(t => t.isStringLiteral() || t.isNumberLiteral()).map(t => String((t as ts.LiteralType).value));
  if (literals.length === parts.length && literals.length) return literals;
  const name = e.getText(sf), text = sf.text;
  // Etapa numérica: os valores são os comparados no próprio arquivo.
  if (type.flags & ts.TypeFlags.Number) return [...new Set([...text.matchAll(new RegExp(`\\b${name} === (\\d+)`, 'g'))].map(m => m[1]))];
  const list = text.match(/const TABS = \[([\s\S]*?)\]/)?.[1];
  if (list) return [...list.matchAll(/id: '([\w-]+)'/g)].map(m => m[1]);
  throw new Error(`Contexto não enumerável em ${f}: ${name}`);
}

function sourceContexts(): Map<string, string> {
  const found = new Map<string, string>();
  for (const f of FILES) {
    if (!read(f).includes('data-tb-ctx')) continue;
    if (f === 'pages/client/Wizard.tsx') { wizardSteps().forEach(s => found.set(`cliente.solicitar.${s}`, f)); continue; }
    const sf = program.getSourceFile(path.join(root, f))!;
    const walk = (n: ts.Node) => {
      if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'data-tb-ctx') {
        const init = n.initializer!;
        const e = ts.isJsxExpression(init) ? init.expression! : (init as ts.StringLiteral);
        for (const c of expand(e, f, sf)) found.set(c, f);
      }
      ts.forEachChild(n, walk);
    };
    walk(sf);
  }
  return found;
}

// ---------- Verificações ----------

test('ids únicos, sequência curta e textos completos em português', () => {
  const ids = ALL.map(g => g.id);
  assert.equal(new Set(ids).size, ids.length, 'id de guia repetido');
  for (const g of ALL) {
    assert.ok(g.id.startsWith(`${g.area}.`) || g.area !== 'admin', g.id);
    assert.match(g.id, /^[a-z0-9][a-z0-9.-]{0,79}$/, g.id);
    assert.ok(Number.isInteger(g.version) && g.version > 0);
    assert.ok(g.steps.length >= 1 && g.steps.length <= 6, `${g.id}: ${g.steps.length} passos`);
    assert.equal(new Set(g.steps.map(s => s.id)).size, g.steps.length, `passo repetido em ${g.id}`);
    assert.equal(new Set((g.windows ?? []).map(w => w.id)).size, (g.windows ?? []).length, `janela repetida em ${g.id}`);
    assert.ok(g.name && g.module && g.path, g.id);
    for (const s of [...g.steps, ...(g.windows ?? [])]) {
      assert.match(s.id, /^[a-z0-9-]+$/, `${g.id}/${s.id}`);
      assert.ok(s.title.length >= 3 && s.title.length <= 48, `título em ${g.id}/${s.id}`);
      assert.ok(s.text.length >= 40 && s.text.length <= 240, `texto com ${s.text.length} em ${g.id}/${s.id}`);
      assert.match(s.text, /[.!?]$/, `pontuação em ${g.id}/${s.id}`);
      assert.doesNotMatch(`${s.title} ${s.text}`, /\b(nao|voce|solicitacao|informacao|usuario|numero|codigo|historico|pagina|possivel)\b/i, `acento em ${g.id}/${s.id}`);
      assert.doesNotMatch(s.text, /\bgarantimos\b|aprovação garantida|dinheiro na hora|sem consulta/i, `promessa em ${g.id}/${s.id}`);
    }
  }
});

test('visão geral existe uma vez por perfil e o restante tem contexto ou motivo', () => {
  for (const [name, list] of [['cliente', CLIENTE], ['admin', ADMIN]] as const) assert.equal(list.filter(g => g.overview).length, 1, name);
  assert.deepEqual(ALL.filter(g => !g.contexts.length && !g.overview).map(g => g.id), ['acesso.assinar-link']);
});

test('cada contexto pertence a uma rota conhecida do mesmo perfil', () => {
  const bases = Object.values(ROUTE_CONTEXT);
  for (const g of ALL) for (const c of g.contexts) {
    assert.ok(bases.some(b => b.area === g.area && (c === b.base || c.startsWith(`${b.base}.`))), `${g.id}: ${c}`);
  }
});

test('todas as rotas têm guia ou justificativa', () => {
  const routes = [...read('App.tsx').matchAll(/<Route path="([^"]+)"/g)].map(m => m[1]);
  assert.ok(routes.length >= 50);
  for (const r of routes) assert.ok(ROUTE_CONTEXT[r] || ROUTES_WITHOUT_GUIDE[r], `rota sem guia nem motivo: ${r}`);
  for (const r of [...Object.keys(ROUTE_CONTEXT), ...Object.keys(ROUTES_WITHOUT_GUIDE)]) assert.ok(routes.includes(r), `rota que não existe mais: ${r}`);
});

test('todas as abas, etapas e estados marcados no código têm guia', t => {
  const found = sourceContexts();
  const missing = [...found].filter(([c]) => !contexts.has(c) && !UNREACHABLE[c]);
  assert.deepEqual(missing, []);
  const bases = Object.values(ROUTE_CONTEXT).map(r => r.base);
  for (const b of new Set(bases)) {
    const own = [...found.keys()].some(c => c.startsWith(`${b}.`));
    assert.ok(own || contexts.has(b), `tela sem guia: ${b}`);
  }
  const known = new Set([...found.keys(), ...bases]);
  assert.deepEqual([...contexts].filter(c => !known.has(c)), [], 'guia aponta para contexto que o código não produz');
  t.diagnostic(`contextos no código: ${found.size}; bases de rota: ${new Set(bases).size}; contextos com guia: ${contexts.size}`);
});

test('toda região citada existe no código e toda região marcada é usada', () => {
  const marked = new Set<string>();
  for (const f of [...FILES, 'components/tour/TourHelpButton.tsx']) eachElement(f, n => {
    const v = attr(n, 'data-tb-tour');
    if (v) { assert.ok(ts.isStringLiteral(v), `região dinâmica em ${f}`); marked.add((v as ts.StringLiteral).text); }
  });
  const used = new Set(ALL.flatMap(g => g.steps.map(s => s.target).filter(Boolean) as string[]));
  assert.deepEqual([...used].filter(t => !marked.has(t)), [], 'região citada sem marcação');
  assert.deepEqual([...marked].filter(t => !used.has(t)), [], 'região marcada sem uso');
  for (const m of marked) assert.match(m, /^[a-z0-9.-]+$/, `região com dado variável: ${m}`);
});

test('toda janela tem orientação fora dela', () => {
  const found = new Set<string>();
  for (const f of FILES) eachElement(f, (n, sf) => {
    const cls = attr(n, 'className')?.getText(sf) ?? '', role = attr(n, 'role')?.getText(sf) ?? '';
    if (!/\bfixed inset-0\b/.test(cls) && !/dialog/.test(role)) return;
    let key = '', owner = '';
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
      if (!key && ts.isBinaryExpression(p) && p.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) key = p.left.getText(sf);
      if (!key && ts.isConditionalExpression(p)) key = p.condition.getText(sf);
      if (ts.isVariableDeclaration(p) || ts.isFunctionDeclaration(p)) { owner = p.name?.getText(sf) ?? ''; break; }
    }
    if (f === 'App.tsx') return; // menu do celular, explicado na visão geral
    found.add(`${f}#${(key || owner).replace(/\s+/g, ' ')}`);
  });
  assert.deepEqual([...found].filter(k => !WINDOWS[k]), [], 'janela sem orientação');
  assert.deepEqual(Object.keys(WINDOWS).filter(k => !found.has(k)), [], 'orientação para janela que não existe');
  for (const [k, refs] of Object.entries(WINDOWS)) for (const r of refs) {
    if (r === '-') continue;
    const [g, w] = r.split('/');
    assert.ok(ALL.find(x => x.id === g)?.windows?.some(x => x.id === w), `${k} → ${r}`);
  }
});

test('campo que salva ao perder o foco está protegido', () => {
  for (const f of FILES) eachElement(f, n => { if (attr(n, 'onBlur')) assert.ok(attrsOf(n).some(a => a.name.getText() === 'data-tb-blur'), `onBlur sem proteção em ${f}`); });
});

test('a ajuda não aciona nada da aplicação', () => {
  const dir = path.join(root, 'components/tour');
  const files = fs.readdirSync(dir, { recursive: true }).map(String).filter(f => /\.tsx?$/.test(f) && !f.includes('__tests__'));
  for (const f of files) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(s, /\.click\(|submit\(|requestSubmit|dispatchEvent|useNavigate|navigate\(|pushState|replaceState|window\.location|location\.hash|localStorage\.clear|fetch\(|axios|WebSocket|sendBeacon|\.innerText|\.textContent|setInterval/, f);
    for (const m of s.matchAll(/<button\b([\s\S]*?)>/g)) assert.match(m[1], /type="button"/, `botão sem type em ${f}`);
  }
});

test('catálogo do administrador não chega ao pacote do cliente', () => {
  const s = ['TourRoot', 'TourHelp', 'TourVisit', 'TourHelpButton', 'store'].map(f => fs.readFileSync(path.join(root, 'components/tour', `${f}.ts${f === 'store' ? '' : 'x'}`), 'utf8')).join('\n');
  assert.doesNotMatch(s, /from '\.\/catalog/);
  assert.match(s, /import\('\.\/catalog\/admin'\)/);
});

test('quem não tem a Operação 360 não vê guia, passo nem janela dela, nem pelo texto', () => {
  const texto = (g: unknown) => JSON.stringify(g);
  const nada = guiasPermitidos(ALL, () => false);
  assert.ok(!nada.some(g => ['admin.central-dia', 'admin.conversas-360'].includes(g.id)));
  assert.doesNotMatch(texto(nada), /Cliente 360|Central do dia|Registrar (e acompanhar|uma) promessa/);
  assert.equal(nada.length, ALL.length - 2);
  assert.ok(nada.every(g => g.steps.length), 'nenhum guia fica sem passo');
  assert.deepEqual(guiasPermitidos(ALL, () => true), ALL);
});

test('cada parte libera só o que é dela', () => {
  const de = (k: string) => guiasPermitidos(ADMIN, r => r === k), passos = (gs: typeof ADMIN, id: string) => gs.find(g => g.id === id)?.steps.map(s => s.id);
  assert.deepEqual(passos(de('promessas'), 'admin.conversas-360'), ['identidade', 'promessa']);
  assert.deepEqual(passos(de('cliente'), 'admin.conversas-360'), ['ficha', 'identidade']);
  assert.deepEqual(passos(de('central'), 'admin.central-dia'), ['filtros', 'cartoes', 'lista']);
  assert.equal(passos(de('central'), 'admin.conversas-360'), undefined);
  const nome = (tem: string[]) => guiasPermitidos(ADMIN, r => tem.includes(r)).find(g => g.id === 'admin.conversas-360')?.name;
  assert.equal(nome(['promessas']), 'Promessas na conversa'); assert.equal(nome(['cliente']), 'Cliente 360 na conversa'); assert.equal(nome(['cliente', 'promessas']), 'Cliente 360 e promessas na conversa');
  assert.doesNotMatch(JSON.stringify(de('promessas').find(g => g.id === 'admin.conversas-360')?.steps) + nome(['promessas']), /Cliente 360/);
  assert.equal(passos(de('whatsapp'), 'admin.central-dia'), undefined);
});
