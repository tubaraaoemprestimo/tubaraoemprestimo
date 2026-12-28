import React, { useEffect, useRef, useState } from 'react';
import { agirPromessa, comprovanteDe, Contrato, criarPromessa, diaBR, Erro, formulario, hojeSP, lerEquipe, momento, novaChave, Obrigacao, Promessa, reais, somarDias, valorCanonico } from '../../../services/operacao360';
import { Aviso, Botao, Campo, campo, Janela } from './Janela';

export type Origem = { origem: 'CONVERSA' | 'FICHA' | 'CENTRAL'; conversaId?: string; mensagem?: { id: string; texto: string | null; em: string } };
type Campos = { contratoId: string; parcelaId: string; valor: string; data: string; hora: string; responsavelId: string; observacao: string };

/** Chave idempotente: a mesma enquanto os dados forem os mesmos, para uma nova tentativa não duplicar. */
export function useChave() {
  const r = useRef({ corpo: '', chave: '' });
  return (corpo: object) => { const c = JSON.stringify(corpo); if (r.current.corpo !== c) r.current = { corpo: c, chave: novaChave() }; return r.current.chave; };
}
export const rotuloObrigacao = (o: Obrigacao) => `${o.tipo === 'INTEREST' ? 'Juros' : 'Recorrência'} de ${diaBR(o.vencimento)}`;

export function CamposPrazo({ data, hora, onData, onHora, base }: { data: string; hora: string; onData: (v: string) => void; onHora: (v: string) => void; base?: string }) {
  const hoje = hojeSP(), de = base ? hojeSP(new Date(base)) : hoje;
  const atalhos: [string, string][] = [['Hoje', de], ['Amanhã', somarDias(de, 1)], ['Depois de amanhã', somarDias(de, 2)]];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <Campo rotulo="Data prometida"><input type="date" required min={hoje} value={data} onChange={e => onData(e.target.value)} className={campo} /></Campo>
        <Campo rotulo="Horário (opcional)"><input type="time" value={hora} onChange={e => onHora(e.target.value)} className={campo} /></Campo>
      </div>
      <div role="group" aria-label="Datas rápidas" className="flex flex-wrap gap-2">
        {atalhos.filter(([, d]) => d >= hoje).map(([r, d]) => <button key={r} type="button" aria-pressed={data === d} onClick={() => onData(d)} className={`min-h-[36px] rounded-full border px-3 text-xs ${data === d ? 'border-acento-ouro text-acento-ouro' : 'border-z-borda text-z-tinta-300'}`}>{r}, {diaBR(d)}</button>)}
      </div>
      {base && <p className="text-xs text-z-secundario">Datas contadas a partir da mensagem, enviada em {momento(base)}. Confira com o que o cliente quis dizer.</p>}
    </div>
  );
}

export function PromessaForm({ cliente, contratos, origem, sugestao, onFechar, onSalva, onAbrirExistente }: {
  cliente: { id: string; nome: string }; contratos: Contrato[]; origem: Origem; sugestao?: { contratoId?: string; parcelaId?: string };
  onFechar: () => void; onSalva: (p: Promessa) => void; onAbrirExistente: (id: string) => void;
}) {
  const aptos = contratos.filter(c => c.vivo && (c.elegiveis.length || c.permiteSemParcela));
  // Um rascunho por ponto de partida: o que foi digitado para outra recorrência ou mensagem não reaparece aqui.
  const guardado = [origem.conversaId || origem.origem, cliente.id, sugestao?.parcelaId || sugestao?.contratoId || '', origem.mensagem?.id || ''].join(':');
  const [f, setF] = useState<Campos>(() => {
    const s = aptos.find(c => c.id === sugestao?.contratoId || c.elegiveis.some(o => o.id === sugestao?.parcelaId));
    // Com mais de um contrato, só vem marcado o que a pessoa tocou para chegar aqui.
    return formulario.ler(guardado) || { contratoId: s?.id || (aptos.length === 1 ? aptos[0].id : ''), parcelaId: sugestao?.parcelaId || '', valor: '', data: '', hora: '', responsavelId: '', observacao: '' };
  });
  const [equipe, setEquipe] = useState<{ id: string; nome: string }[]>([]);
  const [revisando, setRevisando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [acima, setAcima] = useState(false);
  const [erro, setErro] = useState<Erro | null>(null);
  const chave = useChave(), vivo = useRef(true);
  useEffect(() => { vivo.current = true; lerEquipe().then(({ data }) => { if (vivo.current && data) setEquipe(data.itens); }); return () => { vivo.current = false; }; }, []);
  const muda = (p: Partial<Campos>) => { const n = { ...f, ...p }; setF(n); formulario.guardar(guardado, n); setErro(null); setAcima(false); };

  const contrato = aptos.find(c => c.id === f.contratoId), parcela = contrato?.elegiveis.find(o => o.id === f.parcelaId) || null;
  const valor = valorCanonico(f.valor), centavos = valor ? Math.round(Number(valor) * 100) : 0;
  const aberto = parcela?.abertoCentavos ?? (contrato && !contrato.elegiveis.length ? contrato.quitacaoCentavos : null);
  const passa = contrato?.saldoConferido && aberto !== null && centavos > aberto;
  const falta = !contrato ? 'Escolha o contrato.' : contrato.elegiveis.length && !parcela ? 'Escolha a recorrência.' : !centavos ? 'Informe o valor em reais, por exemplo 150,00.' : !f.data ? 'Informe a data prometida.' : f.data < hojeSP() ? 'A data já passou.' : null;

  const salvar = async () => {
    if (salvando || falta) return;
    setSalvando(true); setErro(null);
    const corpo = {
      clienteId: cliente.id, modalidade: contrato!.modalidade, contratoId: contrato!.id, parcelaId: parcela?.id || null, valor, moeda: 'BRL', data: f.data, hora: f.hora || null,
      responsavelId: f.responsavelId || null, observacao: f.observacao || null, origem: origem.origem, conversaId: origem.conversaId, mensagemId: origem.mensagem?.id, ...(passa ? { acimaDoSaldoRevisado: true } : {}),
    };
    const r = await criarPromessa({ ...corpo, chave: chave(corpo) });
    if (r.promessa) formulario.guardar(guardado, null);
    if (!vivo.current) return; // a janela foi fechada ou a conversa trocada enquanto salvava
    setSalvando(false);
    if (r.promessa) onSalva(r.promessa); else setErro(r.erro!);
  };
  const semIdentidade = origem.conversaId && erro?.codigo === 'IDENTIDADE_NAO_CONFIRMADA' && !comprovanteDe(origem.conversaId);

  return (
    <Janela titulo={revisando ? 'Confira o combinado' : 'Registrar promessa'} onFechar={onFechar} rodape={revisando ? <>
      <Botao onClick={() => { setRevisando(false); setErro(null); }} disabled={salvando}>Corrigir</Botao>
      <Botao tom="dourado" onClick={salvar} disabled={salvando || (passa && !acima)}>{salvando ? 'Salvando…' : erro?.semResposta ? 'Tentar de novo' : 'Confirmar promessa'}</Botao>
    </> : <><Botao onClick={onFechar}>Fechar</Botao><Botao tom="dourado" onClick={() => setRevisando(true)} disabled={!!falta}>Conferir</Botao></>}>
      <p className="text-sm text-z-tinta-300">Cliente: <strong className="text-tinta">{cliente.nome}</strong></p>
      {origem.mensagem && <blockquote className="border-l-2 border-acento-ouro pl-3 text-sm text-z-tinta-300"><span className="block whitespace-pre-wrap break-words">{origem.mensagem.texto || 'Mensagem sem texto'}</span><span className="text-xs text-z-apagado">{momento(origem.mensagem.em)}</span></blockquote>}

      {!revisando ? (!aptos.length ? <Aviso>Este cliente não tem obrigação em aberto que possa receber uma promessa.</Aviso> : <>
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-semibold text-z-tinta-200">Contrato</legend>
          {aptos.map(c => (
            <label key={c.id} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm ${f.contratoId === c.id ? 'border-acento-ouro' : 'border-z-divisoria'}`}>
              <input type="radio" name="contrato" checked={f.contratoId === c.id} onChange={() => muda({ contratoId: c.id, parcelaId: '' })} className="mt-1 accent-acento" />
              <span className="min-w-0"><span className="block font-semibold">{c.produto} <span className="font-normal text-z-secundario">{c.ref}</span></span>
                <span className="block text-xs text-z-secundario">{c.parcelas.vencidas ? `${c.parcelas.vencidas} vencida(s), ${c.diasAtraso} dia(s) de atraso` : 'Em dia'}{c.proxima ? ` · próximo vencimento ${diaBR(c.proxima.vencimento)}` : ''}{c.antigo && !c.saldoConferido ? ' · saldo antigo não conferido' : ''}</span></span>
            </label>
          ))}
        </fieldset>
        {contrato && (contrato.elegiveis.length ? (
          <Campo rotulo="Recorrência" ajuda={contrato.haMais ? 'A lista mostra as 60 mais antigas em aberto.' : undefined}>
            <select value={f.parcelaId} onChange={e => muda({ parcelaId: e.target.value })} className={campo}>
              <option value="">Escolha qual o cliente prometeu pagar</option>
              {contrato.elegiveis.map(o => <option key={o.id} value={o.id}>{rotuloObrigacao(o)} · {reais(o.abertoCentavos)}{o.vencimento < hojeSP() ? ' · vencida' : ''}{o.emConferencia ? ' · em conferência' : ''}</option>)}
            </select>
          </Campo>
        ) : <Aviso>Este contrato não tem recorrência individual. A promessa fica ligada ao saldo do contrato{aberto !== null ? `, hoje em ${reais(aberto)}` : ', que ainda não foi conferido'}.</Aviso>)}
        <Campo rotulo="Valor prometido (R$)" ajuda={aberto !== null && contrato?.saldoConferido ? `Em aberto nesta obrigação: ${reais(aberto)}. Pode ser um valor parcial.` : 'Pode ser um valor parcial.'}>
          <input inputMode="decimal" autoComplete="off" value={f.valor} onChange={e => muda({ valor: e.target.value })} placeholder="150,00" className={campo} aria-invalid={!!f.valor && !centavos} />
        </Campo>
        <CamposPrazo data={f.data} hora={f.hora} onData={data => muda({ data })} onHora={hora => muda({ hora })} base={origem.mensagem?.em} />
        <Campo rotulo="Responsável pelo retorno"><select value={f.responsavelId} onChange={e => muda({ responsavelId: e.target.value })} className={campo}><option value="">Eu</option>{equipe.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></Campo>
        <Campo rotulo="Observação interna (opcional)" ajuda={`${f.observacao.length} de 500`}><textarea value={f.observacao} maxLength={500} rows={2} onChange={e => muda({ observacao: e.target.value })} className={`${campo} py-2`} /></Campo>
        {falta && (f.valor || f.data) && <p role="status" className="text-sm text-sinal-amber-200">{falta}</p>}
      </>) : <>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-z-secundario">Valor</dt><dd className="text-xl font-bold text-acento-ouro">{reais(centavos)}</dd>
          <dt className="text-z-secundario">Prometido para</dt><dd className="font-semibold">{diaBR(f.data)}{f.hora ? `, às ${f.hora}` : ', até o fim do dia'}</dd>
          <dt className="text-z-secundario">Contrato</dt><dd>{contrato!.produto} {contrato!.ref}</dd>
          <dt className="text-z-secundario">Obrigação</dt><dd>{parcela ? rotuloObrigacao(parcela) : 'Saldo do contrato'}</dd>
          <dt className="text-z-secundario">Responsável</dt><dd>{equipe.find(u => u.id === f.responsavelId)?.nome || 'Eu'}</dd>
          {f.observacao && <><dt className="text-z-secundario">Observação</dt><dd className="whitespace-pre-wrap break-words">{f.observacao}</dd></>}
        </dl>
        <Aviso>Este registro acompanha o combinado. A cobrança e o vencimento continuam como estão.</Aviso>
        {passa && <label className="flex items-start gap-2 rounded-lg border border-sinal-amber-700/50 p-3 text-sm text-sinal-amber-200"><input type="checkbox" checked={acima} onChange={e => setAcima(e.target.checked)} className="mt-1 accent-acento" /> O valor é maior que os {reais(aberto)} em aberto. Conferi com o cliente e quero registrar assim.</label>}
        {erro && <Aviso tom="erro">{erro.semResposta ? 'Não deu para confirmar se salvou. Tentar de novo não cria outra promessa.' : erro.mensagem}
          {erro.existente && <button type="button" onClick={() => onAbrirExistente(erro.existente!.id)} className="mt-2 block min-h-[44px] font-semibold underline">Abrir a promessa de {reais(erro.existente.valorCentavos)} para reagendar</button>}
          {semIdentidade && <span className="mt-1 block">Feche esta janela e identifique o cliente na ficha.</span>}</Aviso>}
      </>}
    </Janela>
  );
}

// ───────── Consulta e acompanhamento ─────────
const ACAO: Record<string, string> = { CREATE: 'Registrou', RESCHEDULE: 'Reagendou', CORRECT: 'Corrigiu', CHANGE_OWNER: 'Trocou o responsável', CANCEL: 'Cancelou', FULFILL: 'Confirmou o cumprimento', BREAK: 'Marcou como não cumprida' };
function mudou(h: NonNullable<Promessa['historico']>[number]): string {
  const m = h.mudancas || {}, prazo = (x: any) => `${diaBR(x?.data)}${x?.hora ? ` às ${x.hora}` : ''}`;
  if (m.para) return `de ${reais(m.de.valorCentavos)} em ${prazo(m.de)} para ${reais(m.para.valorCentavos)} em ${prazo(m.para)}`;
  return [Array.isArray(m.valorCentavos) && `valor de ${reais(m.valorCentavos[0])} para ${reais(m.valorCentavos[1])}`, Array.isArray(m.prazo) && `prazo de ${prazo(m.prazo[0])} para ${prazo(m.prazo[1])}`, m.observacao && 'observação alterada', !Array.isArray(m.valorCentavos) && m.data && `${reais(m.valorCentavos)} para ${prazo(m)}`].filter(Boolean).join(', ');
}
type Modo = 'ver' | 'reagendar' | 'corrigir' | 'responsavel' | 'cancelar' | 'cumprir' | 'nao-cumprida';
const TITULO: Record<Modo, string> = { ver: 'Promessa de pagamento', reagendar: 'Reagendar promessa', corrigir: 'Corrigir promessa', responsavel: 'Trocar responsável', cancelar: 'Cancelar promessa', cumprir: 'Confirmar cumprimento', 'nao-cumprida': 'Registrar não cumprimento' };
const PRONTO: Record<Modo, string> = { ver: '', reagendar: 'Promessa reagendada.', corrigir: 'Correção salva.', responsavel: 'Responsável alterado.', cancelar: 'Promessa cancelada.', cumprir: 'Cumprimento confirmado.', 'nao-cumprida': 'Não cumprimento registrado.' };

export function PromessaDetalhe({ inicial, detalhar, situacao, onFechar, atalhos }: { inicial: Promessa; detalhar: (id: string) => Promise<Promessa | null>; situacao: (p: Promessa) => string; onFechar: () => void; atalhos?: React.ReactNode }) {
  const [p, setP] = useState(inicial);
  const [modo, setModo] = useState<Modo>('ver');
  const [v, setV] = useState({ data: '', hora: '', valor: '', motivo: '', responsavelId: '', observacao: '', creditos: [] as string[], revisado: false, acima: false });
  const [equipe, setEquipe] = useState<{ id: string; nome: string }[]>([]);
  const [salvando, setSalvando] = useState(false); const [erro, setErro] = useState<Erro | null>(null); const [ok, setOk] = useState('');
  const chave = useChave(), vivo = useRef(true);
  const reler = async (id = p.id) => { const n = await detalhar(id); if (vivo.current && n) setP(n); };
  useEffect(() => { vivo.current = true; reler(); return () => { vivo.current = false; }; }, []);
  const ir = (m: Modo) => {
    setModo(m); setErro(null); setOk('');
    setV({ data: m === 'corrigir' ? p.data : '', hora: m === 'corrigir' ? p.hora || '' : '', valor: (p.valorCentavos / 100).toFixed(2).replace('.', ','), motivo: '', responsavelId: '', observacao: p.observacao || '', creditos: p.conferencia.creditos.filter(c => !c.usadoEmOutra).map(c => `${c.tipo}:${c.id}`), revisado: false, acima: false });
    if (m === 'responsavel' && !equipe.length) lerEquipe().then(({ data }) => { if (vivo.current && data) setEquipe(data.itens); });
  };
  const valor = valorCanonico(v.valor), livres = p.conferencia.creditos.filter(c => !c.usadoEmOutra), soma = livres.filter(c => v.creditos.includes(`${c.tipo}:${c.id}`)).reduce((s, c) => s + c.valorCentavos, 0);
  const pronto = { ver: false, reagendar: !!v.data && !!valor, corrigir: !!valor && !!v.data && v.motivo.trim().length >= 3, responsavel: !!v.responsavelId, cancelar: v.motivo.trim().length >= 3, cumprir: v.revisado && soma >= p.valorCentavos, 'nao-cumprida': p.estado === 'OPEN' || v.motivo.trim().length >= 3 }[modo];
  const salvar = async () => {
    if (salvando || !pronto) return;
    setSalvando(true); setErro(null);
    const acima = v.acima ? { acimaDoSaldoRevisado: true } : {}, motivo = v.motivo.trim() || undefined;
    const corpo = { versao: p.versao, motivo, ...{ ver: {}, reagendar: { data: v.data, hora: v.hora || null, valor, ...acima }, corrigir: { data: v.data, hora: v.hora || null, valor, observacao: v.observacao, ...acima }, responsavel: { responsavelId: v.responsavelId }, cancelar: {}, cumprir: { revisado: true, creditos: v.creditos.map(c => ({ tipo: c.slice(0, c.indexOf(':')), id: c.slice(c.indexOf(':') + 1) })) }, 'nao-cumprida': {} }[modo] };
    const r = await agirPromessa(p.id, modo, { ...corpo, chave: chave({ modo, ...corpo }) });
    if (!vivo.current) return;
    setSalvando(false);
    if (r.promessa) { setP(r.promessa); setOk(PRONTO[modo]); setModo('ver'); return; }
    setErro(r.erro!); if (r.erro!.codigo === 'VERSAO_ANTIGA') reler();
  };
  const aberta = p.estado === 'OPEN', passou = p.prazo === 'PRAZO_PASSADO', c = p.conferencia;
  return (
    <Janela titulo={TITULO[modo]} onFechar={() => (modo === 'ver' ? onFechar() : setModo('ver'))} rodape={modo === 'ver' ? <Botao onClick={onFechar}>Fechar</Botao> : <>
      <Botao onClick={() => setModo('ver')} disabled={salvando}>Voltar</Botao>
      <Botao tom={modo === 'cancelar' || modo === 'nao-cumprida' ? 'perigo' : 'dourado'} onClick={salvar} disabled={salvando || !pronto || (erro?.codigo === 'ACIMA_DO_SALDO' && !v.acima)}>{salvando ? 'Salvando…' : TITULO[modo]}</Botao>
    </>}>
      {ok && <Aviso tom="ok">{ok}</Aviso>}
      <div>
        <p className="text-2xl font-bold text-acento-ouro">{reais(p.valorCentavos)}</p>
        <p className="font-semibold">Para {diaBR(p.data)}{p.hora ? `, às ${p.hora}` : ', até o fim do dia'} <span className={`ml-1 rounded px-1.5 py-0.5 text-xs ${passou ? 'bg-sinal-red-900/60 text-sinal-red-200' : 'bg-z-apoio text-z-tinta-200'}`}>{situacao(p)}</span></p>
        <p className="mt-1 text-sm text-z-tinta-300">{p.cliente || 'Cliente não encontrado'} · {p.produto} {p.contratoRef}</p>
        <p className="text-sm text-z-secundario">{p.obrigacao.rotulo}{p.obrigacao.abertoCentavos !== null ? ` · em aberto hoje ${reais(p.obrigacao.abertoCentavos)}` : ''}</p>
        <p className="text-sm text-z-secundario">Responsável: {p.responsavel.nome || 'não encontrado'} · registrado por {p.autor.nome || 'não encontrado'} em {momento(p.criadaEm)}</p>
        {p.observacao && modo !== 'corrigir' && <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-z-cartao p-2 text-sm">{p.observacao}</p>}
      </div>

      {modo === 'ver' && <>
        {c.motivo && <Aviso tom={c.situacao === 'REVISAR' ? 'erro' : c.situacao === 'COMPATIVEL' || c.situacao === 'CONFIRMADA' ? 'ok' : 'atencao'}>{c.motivo}{c.creditos.length > 0 && <ul className="mt-1 text-xs">{c.creditos.map(x => <li key={x.tipo + x.id}>{reais(x.valorCentavos)} · {x.origem} · {momento(x.em)}{x.usadoEmOutra ? ' · já usado em outra promessa' : ''}</li>)}</ul>}</Aviso>}
        {(aberta || p.estado === 'FULFILLED' || p.estado === 'BROKEN') && <div className="flex flex-wrap gap-2">
          {aberta && <><Botao onClick={() => ir('reagendar')}>Reagendar</Botao><Botao onClick={() => ir('corrigir')}>Corrigir</Botao><Botao onClick={() => ir('responsavel')}>Trocar responsável</Botao></>}
          {(aberta || p.estado === 'BROKEN') && <Botao tom={c.situacao === 'COMPATIVEL' || (p.estado === 'BROKEN' && c.situacao === 'REVISAR') ? 'dourado' : 'neutro'} onClick={() => ir('cumprir')} disabled={!livres.length}>Confirmar cumprimento</Botao>}
          {((aberta && passou) || (p.estado === 'FULFILLED' && c.situacao === 'REVISAR')) && <Botao onClick={() => ir('nao-cumprida')}>Não cumprida</Botao>}
          {aberta && <Botao onClick={() => ir('cancelar')}>Cancelar promessa</Botao>}
        </div>}
        {atalhos}
        {p.historico && <section><h3 className="mb-1 text-sm font-semibold text-z-tinta-200">Linha do tempo</h3><ol className="space-y-2 border-l border-z-divisoria pl-3 text-sm">{p.historico.map((h, i) => <li key={i}><span className="font-semibold">{h.por || 'Pessoa não encontrada'}</span> · {ACAO[h.acao] || h.acao}{mudou(h) ? `: ${mudou(h)}` : ''}{h.motivo && <span className="block text-z-secundario">Motivo: {h.motivo}</span>}<span className="block text-xs text-z-apagado">{momento(h.em)}</span></li>)}</ol></section>}
      </>}

      {(modo === 'reagendar' || modo === 'corrigir') && <>
        <CamposPrazo data={v.data} hora={v.hora} onData={data => setV({ ...v, data })} onHora={hora => setV({ ...v, hora })} />
        <Campo rotulo="Valor prometido (R$)"><input inputMode="decimal" value={v.valor} onChange={e => { setV({ ...v, valor: e.target.value, acima: false }); setErro(null); }} className={campo} aria-invalid={!valor} /></Campo>
        {modo === 'corrigir' && <Campo rotulo="Observação interna"><textarea rows={2} maxLength={500} value={v.observacao} onChange={e => setV({ ...v, observacao: e.target.value })} className={`${campo} py-2`} /></Campo>}
        {modo === 'reagendar' && <p className="text-sm text-z-secundario">O combinado atual fica guardado no histórico. Só a nova data continua valendo. A cobrança e o vencimento continuam como estão.</p>}
      </>}
      {modo === 'responsavel' && <Campo rotulo="Novo responsável"><select value={v.responsavelId} onChange={e => setV({ ...v, responsavelId: e.target.value })} className={campo}><option value="">Escolha</option>{equipe.filter(u => u.id !== p.responsavel.id).map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></Campo>}
      {modo === 'cumprir' && <>
        <fieldset className="space-y-2"><legend className="mb-1 text-sm font-semibold">Pagamento confirmado pelo financeiro</legend>
          {livres.map(x => { const k = `${x.tipo}:${x.id}`; return <label key={k} className="flex items-start gap-3 rounded-lg border border-z-divisoria p-3 text-sm"><input type="checkbox" checked={v.creditos.includes(k)} onChange={e => setV({ ...v, creditos: e.target.checked ? [...v.creditos, k] : v.creditos.filter(y => y !== k) })} className="mt-1 accent-acento" /><span>{reais(x.valorCentavos)} · {x.origem}<span className="block text-xs text-z-secundario">{momento(x.em)}{x.vinculo === 'CONTRATO' ? ' · ligado ao contrato, não a uma recorrência' : ''}</span></span></label>; })}
        </fieldset>
        {soma < p.valorCentavos && <Aviso>O pagamento escolhido soma {reais(soma)} e não cobre o combinado. A promessa continua em aberto.</Aviso>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={v.revisado} onChange={e => setV({ ...v, revisado: e.target.checked })} className="mt-1 accent-acento" /> Conferi que este pagamento corresponde ao combinado.</label>
        <p className="text-sm text-z-secundario">Isto encerra só o acompanhamento. Nenhuma baixa é feita aqui.</p>
      </>}
      {modo === 'nao-cumprida' && <p className="text-sm text-z-secundario">Marca só o acompanhamento da equipe. Parcela, multa, juros e cobrança não mudam.</p>}
      {modo !== 'ver' && modo !== 'cumprir' && <Campo rotulo={modo === 'corrigir' || modo === 'cancelar' || (modo === 'nao-cumprida' && !aberta) ? 'Motivo' : 'Motivo (opcional)'}><input value={v.motivo} maxLength={300} onChange={e => setV({ ...v, motivo: e.target.value })} className={campo} /></Campo>}
      {erro && <Aviso tom="erro">{erro.semResposta ? 'Não deu para confirmar se salvou. Tentar de novo não repete a operação.' : erro.mensagem}{erro.codigo === 'ACIMA_DO_SALDO' && <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={v.acima} onChange={e => setV({ ...v, acima: e.target.checked })} className="mt-1 accent-acento" /> Em aberto: {reais(erro.abertoCentavos)}. Conferi e quero manter este valor.</label>}</Aviso>}
    </Janela>
  );
}
