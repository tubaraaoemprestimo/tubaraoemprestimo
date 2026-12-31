// Decisão do topo do início (H01 a H08), sozinha: sem banco, sem relógio do sistema.
import { describe, expect, it } from 'vitest';
import type { ContratoConta, Obrigacao } from '../contratos';
import { decidirInicio, Entrada, Pedido, Protocolo, Recusado } from '../inicio';
import { validateRequestByProfile } from '../../../routes/loanRequests';
import { faltasDoCadastro, faltasDoPedido, lerNovoValor, mudancasProtegidas } from '../cadastro';
import { aparelhoDoNavegador, situacaoDoAcesso } from '../acessos';
import { situacaoDaAtivacao } from '../indicadores';
import { indicios } from '../../operacao360/duplicidades';
import { agendaDoMes } from '../agenda';

const HOJE = '2027-03-10', dia = (s: string) => new Date(`${s}T15:00:00Z`);
const ob = (id: string, vencimento: string, situacao: Obrigacao['situacao'] = vencimento < HOJE ? 'VENCIDO' : 'PREVISTO', extra: Partial<Obrigacao> = {}): Obrigacao => ({ id, contratoId: '', vencimento, situacao, valorCentavos: 30000, daVez: false, pagoEm: null, ...extra });
function contrato(id: string, obrigacoes: Obrigacao[], extra: Partial<ContratoConta> = {}): ContratoConta {
    const abertas = obrigacoes.filter(o => o.situacao !== 'PAGO').sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1)); if (abertas[0]) abertas[0].daVez = true;
    const vencidas = abertas.filter(o => o.vencimento < HOJE);
    return {
        id, modalidade: 'LOAN', final: id.slice(-4), produto: 'Empréstimo CLT', situacao: 'ATIVO', criadoEm: dia('2027-01-01'), concluidoEm: null, antigo: false, saldoConferido: true, saldoCentavos: 100000, vencidoCentavos: 0, vencidas: vencidas.length, natureza: 'PARCELA',
        obrigacoes, daVez: abertas[0] || null, proxima: abertas.find(o => o.vencimento >= HOJE) || null, conferencia: null, pagamento: { podePagar: true, valorCentavos: 30000, quitacaoCentavos: 130000, motivo: null }, pagas: 0, transferenciaUrl: null, ...extra,
    };
}
const quitado = (id: string) => contrato(id, [ob(`${id}-p`, '2027-01-10', 'PAGO')], { situacao: 'QUITADO', concluidoEm: dia('2027-02-01'), pagamento: null });
const pedido = (extra: Partial<Pedido> = {}): Pedido => ({ id: 'ped', status: 'PENDING', valorCentavos: 100000, criadoEm: dia('2027-03-01'), aceitou: false, complementar: null, ...extra });
const ok = <T>(dados: T) => ({ ok: true as const, dados }), fora = { ok: false as const };
const conta = (e: Partial<{ faltas: any[]; vinculado: boolean; contratos: ContratoConta[]; pedidos: Pedido[]; recusados: Recusado[]; protocolos: Protocolo[] }> = {}): Entrada => ({ hoje: HOJE, cadastro: ok({ vinculado: e.vinculado ?? true, antigo: false, faltas: e.faltas || [] }), contratos: ok(e.contratos || []), pedidos: ok(e.pedidos || []), recusados: ok(e.recusados || []), protocolos: ok(e.protocolos || []) });
const recusa = (extra: Partial<Recusado> = {}): Recusado => ({ id: 'rec', contratoId: 'aaaa-A', contratoFinal: 'aa-A', obrigacaoId: 'a1', vencimento: '2027-03-01', motivo: 'Imagem ilegível', em: dia('2027-03-09'), podeReenviar: true, ...extra });

describe('estados do início, um por vez', () => {
    it('H01: dado que falta e já foi pedido à equipe não volta como tarefa', () => {
        const p = { id: 'p1', protocolo: 'TB1', tipo: 'CADASTRO', assunto: 'Alterar telefone', status: 'ABERTO', em: '2027-03-01' }, e = conta({ faltas: [{ campo: 'telefone', rotulo: 'telefone' }] });
        const com = (status: string) => decidirInicio({ ...e, protocolos: { ok: true, dados: [{ ...p, status }] } }).pendencias.map(x => x.tipo);
        expect(com('ABERTO')).toEqual(['CADASTRO']); expect(com('RESOLVIDO')).toEqual(['H01']);
    });
    it('H01: falta telefone, abre o campo que falta; conta sem vínculo não cria outro cadastro', () => {
        const a = decidirInicio(conta({ faltas: faltasDoCadastro({ name: 'Marina', phone: '' }) })).destaque;
        expect([a.tipo, a.titulo, a.acao!.destino]).toEqual(['H01', 'Complete seu cadastro', '/client/profile?editar=telefone']);
        const b = decidirInicio(conta({ vinculado: false })).destaque; expect(b.tipo).toBe('H01'); expect(b.texto).toContain('link de ativação'); expect(b.acao!.destino).toContain('/client/help');
    });
    it('H02: análise sem prometer prazo nem liberação', () => { const d = decidirInicio(conta({ pedidos: [pedido()] })); expect([d.destaque.tipo, d.destaque.titulo, d.destaque.grupo]).toEqual(['H02', 'Acompanhe sua análise', 'EQUIPE']); expect(d.destaque.texto).not.toMatch(/hora|dia|liberad|garant/i); });
    it('H03: recusa traz o motivo público e abre o reenvio; pedido novo não é chamado de recusa', () => {
        const x = { pedido: 'Holerite', revisao: 'REJECTED', motivo: 'Foto cortada', pedidoEm: dia('2027-03-02'), enviadoEm: null };
        const r = decidirInicio(conta({ pedidos: [pedido({ status: 'WAITING_DOCS', complementar: x })] })).destaque; expect([r.tipo, r.titulo, r.motivo, r.acao!.destino]).toEqual(['H03', 'Corrija seu documento', 'Foto cortada', '/client/dashboard?abrir=documento']);
        expect(decidirInicio(conta({ pedidos: [pedido({ status: 'WAITING_DOCS', complementar: { ...x, revisao: null } })] })).destaque).toMatchObject({ titulo: 'Envie o documento solicitado', motivo: null });
    });
    it('H04: proposta aprovada abre a conferência; depois do aceite vira acompanhamento', () => {
        expect(decidirInicio(conta({ pedidos: [pedido({ status: 'PENDING_ACCEPTANCE' })] })).destaque).toMatchObject({ tipo: 'H04', titulo: 'Confira e assine seu contrato', acao: { destino: '/client/dashboard?ver=proposta' } });
        expect(decidirInicio(conta({ pedidos: [pedido({ status: 'PENDING_ACCEPTANCE', aceitou: true })] })).destaque).toMatchObject({ tipo: 'H02', titulo: 'Aceite recebido' });
    });
    it('H05: próxima e atrasada, com contrato, parcela, data e valor do servidor', () => {
        const p = decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-15')])] })).destaque; expect(p).toMatchObject({ tipo: 'H05', titulo: 'Consulte o vencimento', prazo: '2027-03-15', valorCentavos: 30000, acao: { rotulo: 'Ver e pagar', destino: '/client/contracts?contrato=aaaa-A&parcela=a1' } });
        const a = decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-08'), ob('a2', '2027-04-08')])] })).destaque; expect(a).toMatchObject({ titulo: 'Parcela em atraso', atrasada: true, prazo: '2027-03-08' }); expect(a.texto).toContain('há 2 dias');
        expect(decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', HOJE)])] })).destaque).toMatchObject({ titulo: 'Consulte o vencimento', atrasada: false });
        expect(decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-08', 'VENCIDO', { valorCentavos: null })])] })).destaque.consultarValor).toBe(true);
    });
    it('H06: em conferência não convida a pagar o mesmo item', () => {
        const c = contrato('aaaa-A', [ob('a1', '2027-03-08', 'CONFERENCIA')], { conferencia: { tipo: 'COMPROVANTE', desde: dia('2027-03-09'), divergente: false, comprovanteId: 'rec', obrigacaoId: 'a1' }, pagamento: { podePagar: false, valorCentavos: 30000, quitacaoCentavos: null, motivo: null } });
        const d = decidirInicio(conta({ contratos: [c] })); expect(d.destaque).toMatchObject({ tipo: 'H06', titulo: 'Acompanhe a confirmação' }); expect(d.destaque.acao!.destino).toContain('item=rec'); expect([d.destaque, ...d.outras].some(t => t.tipo === 'H05')).toBe(false);
    });
    it('H07: só com contratos concluídos e nada aberto', () => { const d = decidirInicio(conta({ contratos: [quitado('aaaa-Q')] })); expect(d).toMatchObject({ tudoEmDia: true, quantidade: 0 }); expect(d.destaque).toMatchObject({ tipo: 'H07', titulo: 'Tudo em dia!' }); });
    it('H08: cadastro completo sem contrato nem pedido', () => expect(decidirInicio(conta()).destaque).toMatchObject({ tipo: 'H08', titulo: 'Conheça os serviços disponíveis', acao: { destino: '/client/wizard' } }));
});

describe('combinações', () => {
    it('atraso em A e comprovante em conferência em B: A no topo, B continua acessível', () => {
        const b = contrato('bbbb-B', [ob('b1', '2027-03-05', 'CONFERENCIA')], { conferencia: { tipo: 'COMPROVANTE', desde: dia('2027-03-09'), divergente: false, comprovanteId: 'rb', obrigacaoId: 'b1' } }), d = decidirInicio(conta({ contratos: [b, contrato('aaaa-A', [ob('a1', '2027-03-08')])] }));
        expect(d.destaque.id).toBe('obrigacao:a1'); expect(d.outras.map(t => t.id)).toContain('conferencia:bbbb-B'); expect(d.quantidade).toBe(2);
    });
    it('contrato mais novo não passa na frente: a prioridade é do vencimento mais antigo', () => {
        const d = decidirInicio(conta({ contratos: [contrato('bbbb-B', [ob('b1', '2027-03-14')], { criadoEm: dia('2027-03-01') }), contrato('aaaa-A', [ob('a1', '2027-03-12')])] })); expect(d.destaque.id).toBe('obrigacao:a1'); expect(d.outras[0].id).toBe('obrigacao:b1');
    });
    it('quitado em A e ativo em B: identifica o quitado sem dizer "Tudo em dia"', () => {
        const d = decidirInicio(conta({ contratos: [quitado('aaaa-Q'), contrato('bbbb-B', [ob('b1', '2027-04-20')])] })); expect(d.tudoEmDia).toBe(false); expect(d.destaque.id).toBe('obrigacao:b1');
        expect(d.outras.find(t => t.id === 'quitado:aaaa-Q')!.titulo).toBe('Contrato final aa-Q quitado'); expect(JSON.stringify(d)).not.toContain('Tudo em dia');
    });
    it('recusa de documento vence parcela distante e nunca fica atrás de serviço ou quitação', () => {
        const d = decidirInicio(conta({ contratos: [contrato('bbbb-B', [ob('b1', '2027-04-20')]), quitado('aaaa-Q')], pedidos: [pedido({ status: 'WAITING_DOCS', complementar: { pedido: 'RG', revisao: 'REJECTED', motivo: 'Vencido', pedidoEm: null, enviadoEm: null } })] })); expect(d.destaque.tipo).toBe('H03'); expect(d.outras.map(t => t.id)).toEqual(['obrigacao:b1', 'quitado:aaaa-Q']);
    });
    it('comprovante recusado some quando a parcela foi paga ou voltou para conferência', () => {
        const com = (s: Obrigacao['situacao']) => decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-01', s), ob('a2', '2027-04-01')])], recusados: [recusa()] }));
        expect(com('VENCIDO').pendencias.some(t => t.tipo === 'COMPROVANTE_RECUSADO')).toBe(true); for (const s of ['PAGO', 'CONFERENCIA'] as const) expect(com(s).pendencias.some(t => t.tipo === 'COMPROVANTE_RECUSADO')).toBe(false);
    });
    it('sem pagamento manual, a recusa não promete reenvio', () => { const t = decidirInicio(conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-01')])], recusados: [recusa({ podeReenviar: false })] })).pendencias.find(x => x.tipo === 'COMPROVANTE_RECUSADO')!; expect(t.acao!.rotulo).toBe('Ver parcela'); });
    it('protocolo que espera o cliente é ação; os outros são da equipe; resolvido sai', () => {
        const p = (id: string, status: string): Protocolo => ({ id, protocolo: id, tipo: 'AJUDA', assunto: 'Dúvida', status, em: dia('2027-03-05') }), d = decidirInicio(conta({ protocolos: [p('p1', 'EM_ATENDIMENTO'), p('p2', 'AGUARDANDO_CLIENTE'), p('p3', 'RESOLVIDO')] }));
        expect(d.destaque).toMatchObject({ id: 'protocolo:p2', grupo: 'AGIR' }); expect(d.pendencias.map(t => [t.id, t.grupo])).toEqual([['protocolo:p2', 'AGIR'], ['protocolo:p1', 'EQUIPE']]);
    });
    it('pagamento em conferência no provedor: outra parcela do mesmo contrato só se consulta', () => {
        const c = contrato('aaaa-A', [ob('a1', '2027-03-01', 'CONFERENCIA'), ob('a2', '2027-03-08')], { conferencia: { tipo: 'PAGAMENTO', desde: dia('2027-03-09'), divergente: true, comprovanteId: null, obrigacaoId: 'a1' } }), d = decidirInicio(conta({ contratos: [c] }));
        expect(d.pendencias.find(t => t.id === 'obrigacao:a2')!.acao!.rotulo).toBe('Ver parcela'); expect(d.pendencias.find(t => t.tipo === 'H06')!.texto).toContain('valor diferente');
    });
    it('a ordem das fontes não muda o resultado', () => {
        const cs = [contrato('bbbb-B', [ob('b1', '2027-03-08')]), contrato('aaaa-A', [ob('a1', '2027-03-08')]), quitado('cccc-Q')], ids = (x: ContratoConta[]) => { const d = decidirInicio(conta({ contratos: x })); return [d.destaque, ...d.outras].map(t => t.id); };
        expect(ids(cs)).toEqual(ids([...cs].reverse()));
    });
});

describe('falha não é ausência', () => {
    it('contratos fora do ar nunca viram "Tudo em dia" nem convite a contratar', () => {
        const d = decidirInicio({ ...conta(), contratos: fora }); expect(d.destaque.tipo).toBe('INDISPONIVEL'); expect(d.falhas).toEqual(['contratos']); expect(d.tudoEmDia).toBe(false); expect(JSON.stringify(d)).not.toMatch(/Tudo em dia|Conheça os serviços|quitad/);
    });
    it.each(['pedidos', 'recusados', 'protocolos'] as const)('%s fora do ar com contrato quitado: não afirma que está tudo em dia', k => { const d = decidirInicio({ ...conta({ contratos: [quitado('aaaa-Q')] }), [k]: fora }); expect(d.tudoEmDia).toBe(false); expect(d.destaque.tipo).toBe('INDISPONIVEL'); });
    it('ação confirmada continua no topo e a falha é informada', () => { const d = decidirInicio({ ...conta({ contratos: [contrato('aaaa-A', [ob('a1', '2027-03-08')])] }), protocolos: fora }); expect(d.destaque.id).toBe('obrigacao:a1'); expect(d.falhas).toEqual(['protocolos']); });
    it('contrato com situação desconhecida conta como aberto', () => { const d = decidirInicio(conta({ contratos: [quitado('aaaa-Q'), contrato('xxxx-X', [], { situacao: 'OUTRO', pagamento: null })] })); expect(d.tudoEmDia).toBe(false); expect(JSON.stringify(d)).not.toContain('Tudo em dia'); });
});

describe('regras de apoio', () => {
    it('faltas do pedido são os mesmos documentos que o envio exige', () => {
        const extras = { reference1Name: 'a', reference1Phone: '1', reference2Name: 'b', reference2Phone: '2', cpf: '99900011122', collateralItems: [{ tipo: 'x', fotos: ['f'], descricao: 'd' }] };
        const campos = ['selfieUrl', 'idCardUrl', 'idCardBackUrl', 'proofOfAddressUrl', 'signatureUrl', 'videoSelfieUrl', 'videoHouseUrl', 'workCardUrl'], completo = Object.fromEntries(campos.map(c => [c, '/uploads/x.png']));
        for (const profileType of ['CLT', 'AUTONOMO', 'GARANTIA', 'MOTO', 'LIMPA_NOME']) {
            expect(faltasDoPedido({ ...extras, ...completo, profileType }), profileType).toEqual([]);
            for (const c of campos) { const p = { ...extras, ...completo, profileType, [c]: '' }, antes = validateRequestByProfile({ ...extras, ...completo, profileType }); expect(!!faltasDoPedido(p).length, `${profileType} ${c}`).toBe(validateRequestByProfile(p) !== antes); }
        }
    });
    it('foto de perfil não é exigência e CPF provisório conta como falta só quando a modalidade pede', () => { expect(faltasDoCadastro({ name: 'Ana', phone: '11955550001' })).toEqual([]); expect(faltasDoPedido({ profileType: 'INVESTIDOR', cpf: '' })).toEqual([]); expect(faltasDoPedido({ profileType: 'LIMPA_NOME', cpf: 'REG_1', signatureUrl: 'x' })).toEqual([{ campo: 'cpf', rotulo: 'CPF' }]); });
    it('novos valores: normaliza telefone e e-mail, recusa CPF e lixo', () => {
        expect(lerNovoValor('telefone', '(11) 95555-0001').novo).toBe('5511955550001'); expect(lerNovoValor('email', ' Nova@Exemplo.invalid ').novo).toBe('nova@exemplo.invalid'); expect(lerNovoValor('nome', 'Marina  Fictícia').novo).toBe('Marina Fictícia');
        for (const [c, v] of [['cpf', '99900011122'], ['telefone', '123'], ['email', 'x'], ['nome', 'Ana'], ['nome', 'Ana 123'], ['status', 'ACTIVE']]) expect(() => lerNovoValor(c, v)).toThrow();
    });
    it('trilha não guarda telefone inteiro, e-mail, CPF nem endereço', () => { const m = JSON.stringify(mudancasProtegidas({ phone: '5511955550001', email: 'marina@exemplo.invalid', address: 'Rua A, 1', cpf: 'REG_1' }, { phone: '5511955550002', email: 'nova@exemplo.invalid', address: 'Rua Secreta, 99', cpf: '99900011122' })); for (const s of ['55119', 'marina@', 'nova@', 'Rua', '99900011122', 'REG_1']) expect(m).not.toContain(s); expect(m).toContain('final 0002'); });
    it('aparelho sem versão nem modelo', () => { expect(aparelhoDoNavegador('Mozilla/5.0 (Linux; Android 14; SM-G991B) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36')).toBe('Chrome no Android'); expect(aparelhoDoNavegador('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605 Version/17.0 Mobile Safari/604.1')).toBe('Safari no iPhone'); expect(aparelhoDoNavegador('')).toBeNull(); });
    it('último acesso: nunca, sem histórico e sem conta são coisas diferentes', () => { const novo = { createdAt: new Date('2027-01-01T00:00:00Z') }, antigo = { createdAt: new Date('2026-05-01T00:00:00Z') }; expect([situacaoDoAcesso(novo, null), situacaoDoAcesso(antigo, null), situacaoDoAcesso(null, null), situacaoDoAcesso(antigo, dia(HOJE))].map(x => x.situacao)).toEqual(['NUNCA', 'SEM_HISTORICO', 'SEM_CONTA', 'ACESSOU']); });
    it('ativação: gerado não é enviado', () => { const agora = dia(HOJE), i = (status: string, sentAt: Date | null = null, expiresAt = dia('2027-04-01')) => situacaoDaAtivacao(false, { status, sentAt, expiresAt }, agora); expect([i('PENDING'), i('PENDING', agora), i('PENDING', agora, dia('2027-03-01')), i('EXPIRED'), i('REVOKED'), situacaoDaAtivacao(false, null), situacaoDaAtivacao(true, null)]).toEqual(['CONVITE_GERADO', 'CONVITE_ENVIADO', 'CONVITE_EXPIRADO', 'CONVITE_EXPIRADO', 'CONVITE_REVOGADO', 'SEM_CONTA', 'CONTA_ATIVA']); });
    it('duplicidade: telefone de casa ou nome igual, sozinhos, não bastam', () => {
        const c = (x: any) => ({ id: x.id || 'a', name: 'Ana Souza', cpf: 'REG_1', email: 'a@exemplo.invalid', phone: '11955550001', birthDate: null, userId: null, isLegacy: false, cpfPedido: [], ...x });
        expect(indicios(c({}), c({ id: 'b', name: 'Beto Lima', email: 'b@exemplo.invalid' }))).toEqual([]); expect(indicios(c({}), c({ id: 'b', phone: '21955550009', email: 'b@exemplo.invalid' }))).toEqual([]);
        expect(indicios(c({}), c({ id: 'b', email: 'b@exemplo.invalid', name: 'ANA  SOUZÁ', phone: '(11) 5555-0001' }))).toEqual(['Mesmo telefone', 'Mesmo nome completo']); expect(indicios(c({ cpfPedido: ['999.000.111-22'] }), c({ id: 'b', name: 'X Y', phone: '', email: '', cpf: '99900011122' }))).toEqual(['Mesmo CPF no cadastro ou em solicitação']);
    });
    it('calendário mantém o dia do vencimento e separa os meses', () => { const a = agendaDoMes([contrato('aaaa-A', [ob('a1', '2027-03-31'), ob('a2', '2027-04-01'), ob('a0', '2027-03-01', 'PAGO')])], [{ parcelaId: 'a0', dia: '2027-02-27', valorCentavos: 12345 } as any], '2027-03'); expect(a.itens.map(i => [i.dia, i.situacao, i.valorCentavos, i.pagoEm])).toEqual([['2027-03-01', 'PAGO', 12345, '2027-02-27'], ['2027-03-31', 'PREVISTO', 30000, null]]); expect(() => agendaDoMes([], [], '2027-13')).toThrow(); });
});
