import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/apiClient';
import { lerErro, momento, novaChave } from '../../services/operacao360';
import { webPushService } from '../../services/webPushService';
import { Aviso, Botao, Janela } from './operacao/Janela';

type Teste = { id: string; aparelho: string | null; status: 'ENVIANDO' | 'ACEITO' | 'FALHOU' | 'INDETERMINADO'; codigo: string | null; pedidoEm: string; aceitoEm: string | null; recebidoEm: string | null; exibidoEm: string | null; abertoEm: string | null };
type Dados = { disponivel: boolean; itens: Teste[]; liberaEm: string | null };
const MOTIVO: Record<string, string> = { SEM_SUPORTE: 'Este navegador não recebe notificações do aplicativo. No iPhone, instale o aplicativo na tela de início primeiro.', NEGADO: 'As notificações estão bloqueadas neste navegador. Libere nas permissões do site e volte aqui.', SEM_CONFIGURACAO: 'As notificações não estão configuradas no servidor.', FALHOU: 'Não foi possível inscrever este aparelho agora. Nada foi enviado.' };
const etapas = (t: Teste): [string, string | null][] => [['Aceito pelo provedor', t.aceitoEm], ['Recebido pelo aplicativo', t.recebidoEm], ['Exibido no aparelho', t.exibidoEm], ['Aberto pelo toque', t.abertoEm]];

/** Uma notificação neutra, só para o aparelho em que o botão foi tocado. Sem lista de destinos e sem nova tentativa automática. */
export function TesteDePush() {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(''), [abrir, setAbrir] = useState(false), [confirmo, setConfirmo] = useState(false), [ocupado, setOcupado] = useState(false), chave = useRef(''), vivo = useRef(true), secao = useRef<HTMLElement>(null);
  // Aberto pelo toque na notificação de teste: mostra o resultado, que fica no fim da página.
  useEffect(() => { if (/[?&]teste-push=1/.test(window.location.hash)) { const t = window.setTimeout(() => secao.current?.scrollIntoView({ block: 'center' }), 600); return () => clearTimeout(t); } }, []);
  const ler = useCallback(async () => { const { data, error } = await api.get<Dados>('/push/teste'); if (!vivo.current) return; if (data) setD(data); else setErro(lerErro(error).mensagem); }, []);
  useEffect(() => { vivo.current = true; ler(); return () => { vivo.current = false; }; }, [ler]);
  // Enquanto o último teste é recente, acompanha as etapas que o aparelho confirma.
  const ultimo = d?.itens[0], acompanhar = !!ultimo && ultimo.status === 'ACEITO' && !ultimo.abertoEm && Date.now() - +new Date(ultimo.pedidoEm) < 5 * 60_000;
  useEffect(() => { if (!acompanhar) return; const t = window.setInterval(ler, 4000); return () => clearInterval(t); }, [acompanhar, ler]);
  const enviar = async () => {
    if (ocupado) return; setOcupado(true); setErro('');
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
    const i = await webPushService.inscrever();
    if (i.ok === false) { setErro(MOTIVO[i.motivo]); setOcupado(false); setAbrir(false); return; }
    const { data, error } = await api.post<any>('/push/teste', { endpoint: i.endpoint, confirmo: true, chave: chave.current });
    if (!vivo.current) return; setOcupado(false); setAbrir(false); if (!data) setErro(lerErro(error).mensagem); ler();
  };
  const espera = d?.liberaEm && +new Date(d.liberaEm) > Date.now() ? d.liberaEm : null;
  return (
    <section ref={secao} data-tb-tour="admin.ajustes.teste-push" aria-label="Teste de notificação" className="space-y-3 rounded-2xl border border-z-divisoria bg-z-cartao p-6 text-sm">
      <h2 className="text-xl font-bold">Teste de notificação</h2>
      <p className="text-z-secundario">Envia uma notificação de teste só para este aparelho. Nenhum cliente e nenhum outro aparelho da equipe recebe.</p>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {d && !d.disponivel && <Aviso>As notificações não estão configuradas no servidor.</Aviso>}
      <Botao tom="dourado" disabled={!d?.disponivel || !!espera || ocupado} onClick={() => { chave.current = novaChave(); setConfirmo(false); setAbrir(true); }}>Testar neste dispositivo</Botao>
      {espera && <p className="text-z-secundario">Um novo teste fica disponível em {momento(espera)}.</p>}
      {ultimo && <div className="rounded-lg bg-base-poco p-3"><p className="font-semibold text-tinta">Último teste, {ultimo.aparelho || 'aparelho não identificado'}, {momento(ultimo.pedidoEm)}</p>
        {ultimo.status === 'FALHOU' && <p className="text-sinal-red-300">O provedor recusou o envio{ultimo.codigo ? ` (${ultimo.codigo})` : ''}. Nada chegou ao aparelho.</p>}{ultimo.status === 'INDETERMINADO' && <p className="text-sinal-amber-200">O provedor não respondeu. Pode ter saído. Não foi enviado de novo.</p>}
        <ul className="mt-2 space-y-1">{etapas(ultimo).map(([t, em]) => <li key={t} className="flex flex-wrap justify-between gap-2"><span>{t}</span><span className={em ? 'text-sinal-green-300' : 'text-z-secundario'}>{em ? momento(em) : 'Sem confirmação'}</span></li>)}</ul></div>}
      {abrir && <Janela titulo="Testar neste dispositivo" onFechar={() => setAbrir(false)} rodape={<><Botao onClick={() => setAbrir(false)}>Cancelar</Botao><Botao tom="dourado" disabled={!confirmo || ocupado} onClick={enviar}>{ocupado ? 'Enviando' : 'Enviar uma notificação'}</Botao></>}>
        <p className="text-sm">Vai sair uma única notificação, com o texto “Tubarão • Teste de notificação”. Depois do envio, deixe o aplicativo em segundo plano, espere ela aparecer e toque nela.</p>
        <label className="flex min-h-[44px] items-start gap-3 text-sm"><input type="checkbox" checked={confirmo} onChange={e => setConfirmo(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-acento" />Este é o aparelho de teste da equipe e está comigo.</label>
      </Janela>}
    </section>
  );
}
