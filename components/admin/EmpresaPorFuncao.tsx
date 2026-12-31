import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/apiClient';
import type { Empresa } from '../../services/empresa';
import { lerErro } from '../../services/operacao360';
import { Aviso, Botao, campo, Campo, Janela } from './operacao/Janela';

type Item = { papel: string; modalidade: string; propria: boolean; empresa: Empresa | null };
type Dados = { itens: Item[]; pix: { automatico: boolean; valido: boolean; motivo: string | null } };
const PAPEL: Record<string, [string, string]> = { credor: ['Credor', 'Assina contratos, recibos e quitações novos.'], operadora: ['Operadora da plataforma', 'Aparece nos termos de uso.'], controladora: ['Controladora dos dados', 'Aparece na política de privacidade.'], beneficiario: ['Beneficiário do Pix manual', 'Empresa titular da conta que recebe.'] };
const MODALIDADE: Record<string, string> = { padrao: 'Todas as modalidades', CLT: 'CLT', AUTONOMO: 'Autônomo e comércio', MOTO: 'Moto', GARANTIA: 'Com garantia', LIMPA_NOME: 'Limpa Nome', INVESTIDOR: 'Investidor' };
const PIX: Record<string, string> = { AUSENTE: 'falta chave, tipo ou recebedor', INVALIDA: 'a chave não combina com o tipo', DIVERGENTE: 'há duas chaves diferentes gravadas', INDISPONIVEL: 'a configuração não respondeu' };

/** Papéis diferentes podem ser empresas diferentes. Mudar aqui vale só para documento emitido depois. */
export function EmpresaPorFuncao() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(''), [abrir, setAbrir] = useState<{ papel: string; modalidade: string; razaoSocial: string; cnpj: string; endereco: string; motivo: string } | null>(null), [falha, setFalha] = useState(''), [ocupado, setOcupado] = useState(false);
  const ler = useCallback(async () => { const { data, error } = await api.get<Dados>('/settings/empresa/funcoes'); if (data) { setD(data); setErro(''); } else setErro(lerErro(error).mensagem); }, []);
  useEffect(() => { ler(); }, [ler]);
  const editar = (i: Pick<Item, 'papel' | 'modalidade' | 'empresa'>) => { setFalha(''); setAbrir({ papel: i.papel, modalidade: i.modalidade, razaoSocial: i.empresa?.razaoSocial || '', cnpj: i.empresa?.cnpj || '', endereco: i.empresa?.endereco || '', motivo: '' }); };
  const salvar = async (e: React.FormEvent) => { e.preventDefault(); if (ocupado) return; setOcupado(true); setFalha(''); const { data, error } = await api.put<any>('/settings/empresa/funcoes', abrir); setOcupado(false); if (data) { setAbrir(null); ler(); } else setFalha(lerErro(error).mensagem); };
  const f = (k: string) => (e: { target: { value: string } }) => setAbrir(a => (a ? { ...a, [k]: e.target.value } : a));
  return (
    <section data-tb-tour="admin.ajustes.funcoes" aria-label="Empresa por função" className="mt-6 space-y-3 rounded-2xl border border-z-divisoria bg-z-cartao p-6 text-sm">
      <h2 className="text-xl font-bold">Empresa por função</h2>
      <p className="text-z-secundario">Quem aparece em documento novo. A marca e a empresa de cada função podem ser diferentes. Documentos já emitidos ou assinados não mudam.</p>
      {erro && <Aviso tom="erro">{erro} <button type="button" onClick={ler} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso>}
      {!d && !erro && <p role="status" className="text-z-secundario">Carregando</p>}
      {d && <ul className="space-y-2">{d.itens.map(i => (
        <li key={i.papel + i.modalidade} className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-base-poco p-3">
          <div className="min-w-0 flex-1"><p className="font-semibold text-tinta">{PAPEL[i.papel]?.[0]}{i.papel === 'credor' ? `, ${MODALIDADE[i.modalidade]?.toLowerCase()}` : ''}</p><p className="text-z-secundario">{PAPEL[i.papel]?.[1]}</p>
            {i.empresa ? <p className="mt-1 break-words text-z-tinta-100">{i.empresa.razaoSocial}, CNPJ {i.empresa.cnpj}{i.empresa.endereco ? `, ${i.empresa.endereco}` : ''}</p> : <p className="mt-1 text-sinal-amber-200">Sem identificação confirmada.{i.papel === 'credor' ? ' Nenhum documento novo é emitido até preencher.' : ''}</p>}</div>
          {i.papel !== 'operadora' && i.papel !== 'controladora' && <Botao onClick={() => editar(i)}>{i.empresa ? 'Alterar' : 'Preencher'}</Botao>}
        </li>))}</ul>}
      {d && <Botao onClick={() => editar({ papel: 'credor', modalidade: 'CLT', empresa: null })}>Credor diferente em uma modalidade</Botao>}
      {d && <Aviso tom={d.pix.valido ? 'ok' : 'atencao'}>Pix manual: {d.pix.valido ? 'configuração completa' : `configuração incompleta, ${PIX[d.pix.motivo || ''] || 'confira'}`}. {d.pix.automatico ? 'A cobrança online está ligada, por isso nenhuma chave é entregue ao cliente.' : d.pix.valido ? 'A chave é entregue nas cobranças manuais.' : 'Nenhuma chave é entregue até corrigir em Financeiro.'}</Aviso>}
      {abrir && <Janela titulo={PAPEL[abrir.papel]?.[0] || 'Empresa'} onFechar={() => setAbrir(null)}>
        <form onSubmit={salvar} className="space-y-4">
          <p className="text-z-tinta-200">Copie do Comprovante de Inscrição e de Situação Cadastral da Receita Federal. Dúvida sobre quem é a parte contratante vai para a revisão jurídica antes de salvar.</p>
          {abrir.papel === 'credor' && <Campo rotulo="Modalidade"><select value={abrir.modalidade} onChange={f('modalidade')} className={campo}>{Object.entries(MODALIDADE).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>}
          <Campo rotulo="Razão social completa"><input required minLength={5} maxLength={200} value={abrir.razaoSocial} onChange={f('razaoSocial')} className={campo} /></Campo>
          <Campo rotulo="CNPJ"><input required inputMode="numeric" value={abrir.cnpj} onChange={f('cnpj')} className={campo} /></Campo>
          <Campo rotulo="Endereço da sede" ajuda="Opcional. Sem endereço confirmado, o contrato sai sem essa parte."><input maxLength={300} value={abrir.endereco} onChange={f('endereco')} className={campo} /></Campo>
          <Campo rotulo="Motivo e documento conferido"><textarea required minLength={10} maxLength={500} value={abrir.motivo} onChange={f('motivo')} className={`${campo} min-h-[88px] py-2`} /></Campo>
          {falha && <Aviso tom="erro">{falha}</Aviso>}
          <div className="flex flex-wrap justify-end gap-2"><Botao onClick={() => setAbrir(null)}>Cancelar</Botao><button type="submit" disabled={ocupado || abrir.motivo.trim().length < 10} className="min-h-[44px] rounded-lg bg-acento px-4 font-semibold text-base-sobre-destaque disabled:opacity-50">{ocupado ? 'Salvando' : 'Salvar para documentos novos'}</button></div>
        </form></Janela>}
    </section>
  );
}
