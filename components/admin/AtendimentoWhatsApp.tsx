import React, { useEffect, useState } from 'react';
import { api } from '../../services/apiClient';

/** Atendimento com quatro assuntos: ficha na conversa e indicadores nas configurações da Central. Só leitura. */

const MOTIVO: Record<string, string> = {
  PEDIDO_DIRETO: 'Pediu uma pessoa', NAO_ENTENDEU: 'O bot não entendeu', FALHA_TECNICA: 'Falha técnica',
  PAGAMENTO_EM_CONFERENCIA: 'Pagamento em conferência', PRECO_EM_CONFERENCIA: 'Preço em conferência', ESCOLHEU_NA_LISTA: 'Escolheu na lista',
};
const ASSUNTOS: [string, string][] = [['CREDITO', 'Solicitar crédito'], ['PEDIDO', 'Consultar pedido'], ['PAGAMENTO', 'Parcelas e pagamentos'], ['COMPROVANTE', 'Pagamento já feito'], ['OUTROS', 'Outros assuntos'], ['INDEFINIDO', 'Não identificado']];
const hora = (d: string) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
export const duracao = (ms: number | null) => { if (ms == null) return 'sem dados'; const m = Math.round(ms / 60000); return m < 1 ? 'menos de 1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export const porcento = (v: number | null) => (v == null ? 'sem dados' : `${v.toLocaleString('pt-BR')}%`);

export interface Ficha { assunto: string | null; demanda: string | null; etapa: string; identificacao: string; referencias: string[]; motivo: string | null; naFilaDesde: string | null; responsavel: string | null; assumidaEm: string | null; semEntender: number; falhas: number; ultimas: { em: string; o: string }[] }

/** `versao` muda quando a equipe assume, devolve ou encerra; `marca`, quando chega mensagem. */
export function FichaAtendimento({ conversaId, versao, marca }: { conversaId: string; versao: number; marca?: string | null }) {
  const [f, setF] = useState<Ficha | null>(null), [erro, setErro] = useState(false);
  useEffect(() => {
    let vivo = true;
    api.get<{ ficha: Ficha | null }>(`/inbox/conversations/${conversaId}/atendimento`).then(({ data, error }) => { if (!vivo) return; setErro(!!error); if (!error) setF(data?.ficha || null); });
    return () => { vivo = false; };
  }, [conversaId, versao, marca]);
  if (erro && f) return <p role="status" className="rounded-xl border border-z-divisoria p-3 text-xs text-z-secundario">A ficha do atendimento não atualizou. O histórico da conversa continua completo.</p>;
  if (!f) return null;
  const linhas: [string, React.ReactNode][] = [
    ['Assunto', f.assunto || 'Não informado'], ['Etapa', f.etapa], ['Identificação', f.identificacao],
    ...(f.motivo ? [['Motivo', MOTIVO[f.motivo] || f.motivo] as [string, string]] : []),
    ...(f.naFilaDesde ? [['Na fila desde', hora(f.naFilaDesde)] as [string, string]] : []),
    ...(f.responsavel ? [['Responsável', `${f.responsavel}${f.assumidaEm ? `, desde ${hora(f.assumidaEm)}` : ''}`] as [string, string]] : []),
    ...(f.referencias.length ? [['Referência', f.referencias.join(', ')] as [string, string]] : []),
    ...(f.semEntender || f.falhas ? [['Dificuldades', [f.semEntender && `${f.semEntender} sem entender`, f.falhas && `${f.falhas} com falha técnica`].filter(Boolean).join(', ')] as [string, string]] : []),
  ];
  return (
    <section aria-label="Ficha do atendimento" className="space-y-2 rounded-xl border border-z-divisoria p-3">
      <h3 className="font-semibold">Ficha do atendimento</h3>
      {f.demanda && <p data-tb-blur="" className="break-words border-l-2 border-acento pl-2">{f.demanda}</p>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">{linhas.map(([k, v]) => <React.Fragment key={k}><dt className="text-z-secundario">{k}</dt><dd className="min-w-0 break-words text-right">{v}</dd></React.Fragment>)}</dl>
      {f.ultimas.length > 0 && <details className="text-xs"><summary className="flex min-h-[44px] cursor-pointer items-center text-z-secundario">Últimos passos no WhatsApp</summary><ul className="space-y-1">{f.ultimas.map((u, i) => <li key={i}>{hora(u.em)}: {u.o}</li>)}</ul></details>}
    </section>
  );
}

const hoje = (menos = 0) => new Date(Date.now() - menos * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

export function IndicadoresAtendimento() {
  const [p, setP] = useState({ de: hoje(6), ate: hoje(), assunto: '', motivo: '', recontatoHoras: 72 });
  const [r, setR] = useState<any>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  const campo = 'mt-1 block min-h-[44px] w-full rounded bg-base-campo px-2 text-base';
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(async () => {
      setOcupado(true);
      const q = new URLSearchParams({ de: p.de, ate: p.ate, recontatoHoras: String(p.recontatoHoras), ...(p.assunto && { assunto: p.assunto }), ...(p.motivo && { motivo: p.motivo }) });
      const { data, error } = await api.get<any>(`/inbox/indicadores?${q}`);
      if (!vivo) return;
      setOcupado(false);
      if (error) { setErro('Não foi possível calcular agora. Confira o período e tente de novo.'); setR(null); } else { setErro(''); setR(data); }
    }, 250);
    return () => { vivo = false; clearTimeout(t); };
  }, [p]);
  const t = r?.total;
  const grupos: [string, [string, React.ReactNode, string?][]][] = t ? [
    ['Resultado', [['Demandas iniciadas', t.iniciadas], ['Resolvidas pelo bot', t.resolvidasBot, 'sem passar pela equipe'], ['Taxa de resolução do bot', porcento(t.taxaResolucaoBot), 'resolvidas pelo bot ÷ iniciadas'], ['Em aberto com o bot', t.abertas]]],
    ['Equipe', [['Foram para a fila', t.transferidas], ['Taxa de transferência', porcento(t.taxaTransferencia), 'entraram na fila ÷ iniciadas'], ['Aguardando agora', t.aguardando], ['Em atendimento', t.emAtendimento], ['Resolvidas pela equipe', t.resolvidasEquipe], ['Devolvidas e em aberto', t.devolvidasAbertas], ['Encerradas sem atendimento', t.encerradasSemAtendimento], ['Espera mediana até a equipe assumir', duracao(t.medianaPrimeiraRespostaMs)]]],
    ['Dificuldades', [['Pediram uma pessoa direto', t.pedidosDiretos], ['Com mensagem não entendida', t.naoCompreendidas], ['Com falha técnica', `${t.comFalhaTecnica} (${porcento(t.taxaFalhaTecnica)})`], ['Voltaram ao mesmo assunto', `${t.recontatos} (${porcento(t.taxaRecontato)})`, `até ${r.recontatoHoras} h depois do desfecho`]]],
  ] : [];
  return (
    <section aria-label="Indicadores do atendimento" className="space-y-3 rounded-xl border border-z-divisoria bg-z-cartao p-4">
      <h3 className="font-bold">Indicadores do atendimento no WhatsApp</h3>
      <p className="text-z-secundario">Cada demanda conta uma vez, no dia em que começou, com o resultado conhecido hoje. Pagamento só conta como resolvido com a confirmação da InfinitePay.</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label>De<input type="date" value={p.de} max={p.ate} onChange={e => e.target.value && setP({ ...p, de: e.target.value })} className={campo} /></label>
        <label>Até<input type="date" value={p.ate} min={p.de} onChange={e => e.target.value && setP({ ...p, ate: e.target.value })} className={campo} /></label>
        <label>Assunto<select value={p.assunto} onChange={e => setP({ ...p, assunto: e.target.value })} className={campo}><option value="">Todos</option>{ASSUNTOS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Motivo do encaminhamento<select value={p.motivo} onChange={e => setP({ ...p, motivo: e.target.value })} className={campo}><option value="">Todos</option>{Object.entries(MOTIVO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Janela de recontato<select value={p.recontatoHoras} onChange={e => setP({ ...p, recontatoHoras: Number(e.target.value) })} className={campo}>{[24, 48, 72, 168].map(h => <option key={h} value={h}>{h} horas</option>)}</select></label>
      </div>
      {erro && <p role="alert" className="text-sinal-red-300">{erro}</p>}
      {!r && !erro && <p className="text-z-secundario">Calculando…</p>}
      {r && <div aria-busy={ocupado} className={`space-y-4 ${ocupado ? 'opacity-60' : ''}`}>
        {t.iniciadas === 0 && <p role="status">Nenhuma demanda começou neste período. As taxas aparecem como sem dados.</p>}
        <div className="grid gap-x-8 gap-y-4 lg:grid-cols-3">{grupos.map(([g, itens]) => (
          <div key={g}><h4 className="border-b border-z-divisoria pb-1 font-semibold">{g}</h4>
            <dl>{itens.map(([k, v, nota]) => <div key={k} className="flex items-baseline justify-between gap-3 border-b border-z-linha py-2 last:border-0"><dt>{k}{nota && <span className="block text-xs text-z-secundario">{nota}</span>}</dt><dd className="shrink-0 text-right font-bold tabular-nums">{v}</dd></div>)}</dl></div>))}</div>
        {r.porAssunto.length > 0 && <div className="overflow-x-auto"><table className="w-full min-w-[34rem] text-left tabular-nums"><caption className="pb-1 text-left font-semibold">Por assunto</caption>
          <thead className="text-xs text-z-secundario"><tr>{['Assunto', 'Iniciadas', 'Bot resolveu', 'Taxa', 'Foram para a fila', 'Em aberto'].map((h, i) => <th key={h} scope="col" className={`py-2 font-semibold ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{r.porAssunto.map((a: any) => <tr key={a.assunto} className="border-t border-z-linha"><th scope="row" className="py-2 font-normal">{a.nome}</th>{[a.iniciadas, a.resolvidasBot, porcento(a.taxaResolucaoBot), a.transferidas, a.abertas].map((v, i) => <td key={i} className="py-2 text-right">{v}</td>)}</tr>)}</tbody></table></div>}
        {r.porMotivo.length > 0 && <p><span className="font-semibold">Motivos de encaminhamento: </span>{r.porMotivo.map((m: any) => `${MOTIVO[m.motivo] || m.motivo} (${m.quantidade})`).join(', ')}.</p>}
        <p className="text-xs text-z-secundario">Não há regra de abandono definida: demanda sem desfecho fica em aberto.{r.limite ? ' O período passou do limite de leitura; escolha um intervalo menor.' : ''}</p>
      </div>}
    </section>
  );
}
