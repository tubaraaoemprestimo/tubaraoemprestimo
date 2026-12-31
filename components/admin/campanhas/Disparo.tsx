import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { lerErro, momento, novaChave } from '../../../services/operacao360';
import { Aviso, Botao, Janela } from '../operacao/Janela';

type Canal = 'WHATSAPP' | 'EMAIL' | 'PUSH';
type Contagem = { pessoas: number; destinos: number; aceitos: number; falhas: number; indeterminados: number; pendentes: number; ignorados: number; motivos: { codigo: string; texto: string; n: number }[] };
type Previa = { titulo: string; publico: string; direcionado: boolean; impedimento: { codigo: string; texto: string } | null; mensagem: string; pessoas: number; base: number; canais: Record<Canal, Contagem>; ultimo: { status: string; createdAt: string } | null };
type Envio = { id: string; tipo: 'campaign' | 'coupon'; itemId: string; titulo: string; publico: string; status: string; codigo: string | null; pessoas: number; criadoEm: string; terminouEm: string | null; canais: Record<Canal, Contagem> };
export type AlvoDisparo = { tipo: 'campaign' | 'coupon'; id: string; titulo: string; direcionado?: boolean };
const NOME: Record<Canal, string> = { WHATSAPP: 'WhatsApp', EMAIL: 'E-mail', PUSH: 'Notificação do aplicativo' }, CANAIS = Object.keys(NOME) as Canal[];
const STATUS: Record<string, string> = { ACEITO: 'Envio iniciado', PROCESSANDO: 'Enviando', CONCLUIDO: 'Concluído', PARCIAL: 'Concluído em parte', SEM_PUBLICO: 'Ninguém elegível', FALHOU: 'Falhou', PARADO: 'Parado pela equipe' };
const PUBLICO: Record<string, string> = { AUTORIZADOS: 'Quem autorizou ofertas', CLIENTES: 'Clientes ativos', DIRECIONADO: 'Cliente do cupom' };
const aberto = (e: Envio) => e.status === 'ACEITO' || e.status === 'PROCESSANDO', tom = (e: Envio): 'ok' | 'erro' | 'atencao' => (e.status === 'CONCLUIDO' ? 'ok' : e.status === 'FALHOU' ? 'erro' : 'atencao');

function Canais({ canais, previa }: { canais: Record<Canal, Contagem>; previa?: boolean }) {
  return <ul className="space-y-2">{CANAIS.map(k => { const c = canais[k]; return (
    <li key={k} className="rounded-lg bg-base-poco p-3 text-sm"><p className="font-semibold text-tinta">{NOME[k]}</p>
      <p className="text-z-tinta-200">{previa ? `${c.pessoas} pessoa(s), ${c.destinos} destino(s)` : `${c.aceitos} aceito(s) pelo provedor, ${c.falhas} falha(s), ${c.indeterminados} sem confirmação${c.pendentes ? `, ${c.pendentes} na fila` : ''}`}</p>
      {!previa && <p className="text-z-secundario">{c.pessoas} pessoa(s) em {c.destinos} destino(s). {c.ignorados} fora do envio.</p>}
      {c.motivos.length > 0 && <details><summary className="min-h-[36px] cursor-pointer py-1.5 text-z-secundario">Motivos ({c.motivos.reduce((s, m) => s + m.n, 0)})</summary><ul className="list-disc pl-5 text-z-tinta-300">{c.motivos.map(m => <li key={m.codigo}>{m.texto}: {m.n}</li>)}</ul></details>}
    </li>); })}</ul>;
}

function Resultado({ e, onParar }: { e: Envio; onParar: () => void }) {
  return <div className="space-y-3"><Aviso tom={tom(e)}>{STATUS[e.status] || e.status}. {aberto(e) ? 'Pode fechar esta janela: o envio continua no servidor e aparece em Envios.' : e.status === 'SEM_PUBLICO' ? 'Nenhuma mensagem saiu.' : 'Aceito quer dizer que o provedor recebeu o pedido. Não confirma entrega nem leitura.'}{CANAIS.some(k => e.canais[k].indeterminados) ? ' Os sem confirmação não são reenviados, para ninguém receber duas vezes.' : ''}{e.codigo === 'ITEM_INVALIDO' ? ' O item deixou de valer durante o envio.' : ''}</Aviso>
    <p className="text-sm text-z-secundario">{PUBLICO[e.publico] || e.publico}. {e.pessoas} pessoa(s) na confirmação. Iniciado em {momento(e.criadoEm)}{e.terminouEm ? `, encerrado em ${momento(e.terminouEm)}` : ''}.</p><Canais canais={e.canais} />
    {aberto(e) && <Botao tom="perigo" onClick={onParar}>Parar o que falta</Botao>}</div>;
}

/** Acompanha pelo servidor até haver resultado registrado. Falha de rede não encerra: tenta de novo. */
function useEnvio(inicial: Envio | null) {
  const [e, setE] = useState<Envio | null>(inicial), [falha, setFalha] = useState(''), id = inicial?.id || null;
  useEffect(() => {
    setE(inicial); if (!id) return; let vivo = true, t = 0;
    const ler = async () => { const { data, error } = await api.get<{ envio: Envio }>(`/campaigns/envios/${id}`); if (!vivo) return; if (data) { setE(data.envio); setFalha(''); } else setFalha(lerErro(error).mensagem); if (!data || aberto(data.envio)) t = window.setTimeout(ler, 3000); };
    ler(); return () => { vivo = false; clearTimeout(t); };
  }, [id]);
  const parar = async () => { const { data, error } = await api.post<{ envio: Envio }>(`/campaigns/envios/${id}/parar`, {}); if (data) setE(data.envio); else setFalha(lerErro(error).mensagem); };
  return { e, falha, parar };
}

export function DisparoCampanha({ alvo, onFechar, onMudou }: { alvo: AlvoDisparo; onFechar: () => void; onMudou: () => void }) {
  const [publico, setPublico] = useState(alvo.direcionado ? 'DIRECIONADO' : 'AUTORIZADOS'), [p, setP] = useState<Previa | null>(null), [erro, setErro] = useState(''), [declaro, setDeclaro] = useState(false), [confirmo, setConfirmo] = useState(false), [ocupado, setOcupado] = useState(false), [inicial, setInicial] = useState<Envio | null>(null);
  // Uma chave por janela: toque duplo ou nova tentativa depois de falha de rede não cria outro envio.
  const chave = useRef(novaChave()), pedido = useRef(0), { e, falha, parar } = useEnvio(inicial);
  const consultar = useCallback(async () => {
    const n = ++pedido.current; setErro(''); setP(null); setConfirmo(false);
    const { data, error } = await api.post<Previa>('/campaigns/previa', { type: alvo.tipo, id: alvo.id, publico });
    if (n !== pedido.current) return; if (data) setP(data); else setErro(lerErro(error).mensagem);
  }, [alvo.tipo, alvo.id, publico]);
  useEffect(() => { consultar(); return () => { pedido.current++; }; }, [consultar]);
  const enviar = async () => {
    if (ocupado) return; setOcupado(true); setErro('');
    const { data, error } = await api.post<{ envio: Envio }>('/campaigns/send', { type: alvo.tipo, id: alvo.id, publico, chave: chave.current, confirmo: true, declaro });
    setOcupado(false); if (data) { setInicial(data.envio); onMudou(); return; }
    const x: any = lerErro(error); if (x.codigo === 'JA_EM_ANDAMENTO' && x.envioId) { const { data: d } = await api.get<{ envio: Envio }>(`/campaigns/envios/${x.envioId}`); if (d) { setInicial(d.envio); return; } }
    setErro(x.semResposta ? 'Sem resposta do servidor. Toque de novo: se o envio já começou, você verá o mesmo envio, sem repetir.' : x.mensagem);
  };
  const pronto = !!p && !p.impedimento && p.pessoas > 0 && confirmo && (publico !== 'CLIENTES' || declaro);
  return (
    <Janela titulo={alvo.titulo} onFechar={onFechar} rodape={inicial ? <Botao onClick={onFechar}>Fechar</Botao> : <><Botao onClick={onFechar}>Cancelar</Botao><Botao tom="dourado" disabled={!pronto || ocupado} onClick={enviar}>{ocupado ? 'Iniciando' : p ? `Enviar para ${p.pessoas} pessoa(s)` : 'Enviar'}</Botao></>}>
      {inicial ? <>{falha && <Aviso tom="erro">{falha} Tentando de novo.</Aviso>}{e ? <Resultado e={e} onParar={async () => { await parar(); onMudou(); }} /> : <p role="status" className="text-sm">Carregando o envio</p>}</> : <>
        {alvo.direcionado ? <Aviso>Cupom individual: só vai para o cliente definido no cupom.</Aviso> : <fieldset className="space-y-2 text-sm"><legend className="mb-1 font-semibold text-z-tinta-200">Quem recebe</legend>
          {[['AUTORIZADOS', 'Só quem autorizou ofertas', 'Pessoas que escolheram receber em Preferências, canal por canal.'], ['CLIENTES', 'Clientes ativos que não recusaram', 'Exige que a empresa possa enviar ofertas a clientes. Quem recusou ou está suspenso fica de fora.']].map(([k, t, a]) => (
            <label key={k} className="flex min-h-[44px] items-start gap-3 rounded-lg border border-z-divisoria p-3"><input type="radio" name="publico" checked={publico === k} onChange={() => { setPublico(k); setDeclaro(false); }} className="mt-0.5 h-5 w-5 shrink-0 accent-acento" /><span><span className="block font-semibold text-tinta">{t}</span><span className="text-z-secundario">{a}</span></span></label>))}</fieldset>}
        {erro && <Aviso tom="erro">{erro} <button type="button" onClick={consultar} className="min-h-[36px] font-semibold underline">Conferir de novo</button></Aviso>}
        {!p && !erro && <p role="status" className="text-sm text-z-secundario">Conferindo o público</p>}
        {p && <>
          {p.impedimento && <Aviso tom="erro">{p.impedimento.texto} O envio não pode começar.</Aviso>}
          {p.ultimo && <Aviso>Este item já teve um envio em {momento(p.ultimo.createdAt)}. Quem já recebeu fica de fora.</Aviso>}
          <div><p className="mb-2 text-sm font-semibold text-z-tinta-200">{p.pessoas ? `${p.pessoas} pessoa(s) receberiam agora` : 'Ninguém receberia agora'}</p><Canais canais={p.canais} previa /></div>
          <details className="text-sm"><summary className="min-h-[40px] cursor-pointer py-2 font-semibold text-z-tinta-200">Ver a mensagem</summary><p className="whitespace-pre-wrap break-words rounded-lg bg-base-poco p-3">{p.mensagem}</p></details>
          {p.pessoas > 0 && !p.impedimento && <div className="space-y-2 text-sm">
            {publico === 'CLIENTES' && <label className="flex min-h-[44px] items-start gap-3"><input type="checkbox" checked={declaro} onChange={x => setDeclaro(x.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-acento" />Declaro que a empresa pode enviar ofertas a estes clientes.</label>}
            <label className="flex min-h-[44px] items-start gap-3"><input type="checkbox" checked={confirmo} onChange={x => setConfirmo(x.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-acento" />Conferi o público, os canais e a mensagem.</label></div>}
        </>}</>}
    </Janela>
  );
}

function VerEnvio({ inicial, onFechar }: { inicial: Envio; onFechar: () => void }) {
  const { e, falha, parar } = useEnvio(inicial);
  return <Janela titulo={inicial.titulo} onFechar={onFechar} rodape={<Botao onClick={onFechar}>Fechar</Botao>}>{falha && <Aviso tom="erro">{falha} Tentando de novo.</Aviso>}{e && <Resultado e={e} onParar={parar} />}</Janela>;
}

/** O que já foi enviado, com o resultado gravado. Continua atualizando enquanto houver envio aberto. */
export function EnviosDeCampanha({ versao }: { versao: number }) {
  const [itens, setItens] = useState<Envio[] | null>(null), [erro, setErro] = useState(''), [ver, setVer] = useState<Envio | null>(null), [n, setN] = useState(0);
  useEffect(() => {
    let vivo = true, t = 0;
    const ler = async () => { const { data, error } = await api.get<{ itens: Envio[] }>('/campaigns/envios'); if (!vivo) return; if (data) { setItens(data.itens); setErro(''); } else setErro(lerErro(error).mensagem); if (data?.itens.some(aberto)) t = window.setTimeout(ler, 5000); };
    ler(); return () => { vivo = false; clearTimeout(t); };
  }, [versao, n]);
  return (
    <section data-tb-tour="admin.comunicacao.envios" aria-label="Envios" className="rounded-xl border border-z-divisoria bg-z-cartao p-6">
      <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-bold text-tinta">Envios</h3><button type="button" onClick={() => setN(x => x + 1)} aria-label="Atualizar envios" className="flex h-11 w-11 items-center justify-center rounded-lg bg-z-apoio text-z-tinta-200"><RefreshCw size={16} /></button></div>
      {erro && <Aviso tom="erro">Não foi possível ler os envios. {erro}</Aviso>}
      {!itens && !erro && <p role="status" className="text-sm text-z-secundario">Carregando envios</p>}
      {itens && !itens.length && <p className="text-sm text-z-secundario">Nenhum envio feito.</p>}
      {itens && itens.length > 0 && <ul className="divide-y divide-z-linha">{itens.map(x => <li key={x.id}><button type="button" onClick={() => setVer(x)} className="flex min-h-[52px] w-full flex-wrap items-center justify-between gap-x-3 py-2 text-left text-sm hover:bg-z-apoio">
        <span className="min-w-0"><span className="block break-words font-semibold text-tinta">{x.titulo}</span><span className="text-z-secundario">{momento(x.criadoEm)}. {PUBLICO[x.publico]}</span></span><span className={x.status === 'FALHOU' ? 'text-sinal-red-300' : x.status === 'CONCLUIDO' ? 'text-sinal-green-300' : 'text-sinal-amber-200'}>{STATUS[x.status] || x.status}</span></button></li>)}</ul>}
      {ver && <VerEnvio key={ver.id} inicial={ver} onFechar={() => { setVer(null); setN(x => x + 1); }} />}
    </section>
  );
}
