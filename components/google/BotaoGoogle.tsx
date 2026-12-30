import React, { useEffect, useRef, useState } from 'react';
import { Copy, ExternalLink, Loader2 } from 'lucide-react';
import { appInstalado, carregarGoogle, clienteGoogle, Finalidade, navegadorInterno, pedirDesafio, Prova } from '../../services/googleAuth';
import { useTema } from '../../tema/controlador';

type Texto = 'signin_with' | 'signup_with' | 'continue_with';
type Estado = 'consultando' | 'pronto' | 'aberto' | 'fora' | 'falhou' | 'interno';

/** Aviso para quem abriu o link dentro do WhatsApp ou de outro aplicativo. O endereço copiado mantém o convite. */
function AbrirNoNavegador() {
  const [copiado, setCopiado] = useState(false), apple = /iPhone|iPad/i.test(navigator.userAgent);
  const copiar = async () => { try { await navigator.clipboard.writeText(location.href); setCopiado(true); } catch { window.prompt('Copie o endereço:', location.href); } };
  return (
    <div className="rounded-xl border border-z-borda bg-z-cartao p-4 text-left text-sm">
      <p className="flex items-center gap-2 font-semibold text-tinta"><ExternalLink size={16} aria-hidden="true" /> Para usar o Google, abra no {apple ? 'Safari' : 'Chrome'}</p>
      <p className="mt-1 text-z-secundario">Você está no navegador de outro aplicativo, e o Google não permite entrar por ele. Toque no menu e escolha abrir no navegador, ou copie o endereço.</p>
      <button type="button" onClick={copiar} className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-z-borda px-4 font-semibold text-tinta hover:border-acento-ouro"><Copy size={16} aria-hidden="true" /> {copiado ? 'Endereço copiado' : 'Copiar endereço'}</button>
    </div>
  );
}

/**
 * Botão oficial do Google, desenhado pela biblioteca do Google. Só aparece quando o servidor confirma que a entrada está liberada.
 * Cada botão nasce com um desafio de uso único; depois de usado ou vencido, outro é pedido.
 */
export function BotaoGoogle({ finalidade, texto = 'continue_with', onProva, onDisponivel, ocupado, travado, branco }: { finalidade: Finalidade; texto?: Texto; onProva: (p: Prova) => Promise<void> | void; onDisponivel?: (sim: boolean) => void; ocupado?: boolean; /** Motivo para o botão ainda não aceitar toque. */ travado?: string; /** Apresentação branca do Google nos dois temas, com a largura acompanhando a tela. */ branco?: boolean }) {
  const [estado, setEstado] = useState<Estado>('consultando'), [vez, setVez] = useState(0), tema = useTema(), aparencia = branco || tema === 'branco' ? 'outline' : 'filled_black';
  const area = useRef<HTMLDivElement>(null), vivos = useRef({ onProva, onDisponivel }); vivos.current = { onProva, onDisponivel };

  useEffect(() => {
    let vivo = true, relogio: ReturnType<typeof setTimeout> | undefined, vence = 0, janelaAberta = false, ajustar = () => { };
    // Com a janela do Google aberta, trocar o desafio jogaria fora a resposta que está para chegar.
    const renovar = () => { if (!vivo) return; if (janelaAberta && Date.now() < vence + 60000) { relogio = setTimeout(renovar, 15000); return; } setVez(v => v + 1); }, voltou = () => { if (document.visibilityState === 'visible' && vence && Date.now() > vence) renovar(); };
    (async () => {
      const clientId = await clienteGoogle(); if (!vivo) return;
      vivos.current.onDisponivel?.(!!clientId);
      if (!clientId) { setEstado('fora'); return; }
      if (navegadorInterno()) { setEstado('interno'); return; }
      try {
        const [id, d] = await Promise.all([carregarGoogle(), pedirDesafio(finalidade)]); if (!vivo) return;
        if (!d || !area.current) { setEstado('falhou'); return; }
        id.initialize({
          client_id: clientId, nonce: d.nonce, auto_select: false, cancel_on_tap_outside: true, itp_support: true, ux_mode: 'popup', context: finalidade === 'ENTRAR' && texto === 'signup_with' ? 'signup' : 'signin',
          callback: async (r: { credential?: string }) => {
            if (!vivo || !r?.credential) return;
            janelaAberta = false; setEstado('pronto'); await vivos.current.onProva({ credential: r.credential, desafio: d.desafio, verificador: d.verificador }); renovar();
          },
        });
        const medida = () => Math.max(200, Math.min(400, Math.floor(area.current!.getBoundingClientRect().width))); let largura = 0;
        const desenhar = () => {
          area.current!.replaceChildren(); largura = medida();
          id.renderButton(area.current, { type: 'standard', theme: aparencia, size: 'large', shape: 'rectangular', text: texto, logo_alignment: branco ? 'center' : 'left', locale: 'pt-BR', width: largura, click_listener: () => { if (vivo) { janelaAberta = true; setEstado('aberto'); } } });
        };
        desenhar();
        // Girou o aparelho ou mudou a janela: o mesmo botão, na largura nova. Com a janela do Google aberta, não mexe.
        if (branco) { ajustar = () => { if (vivo && !janelaAberta && area.current && medida() !== largura) desenhar(); }; addEventListener('resize', ajustar); }
        vence = Date.now() + d.validoPorMs - 60000; relogio = setTimeout(renovar, d.validoPorMs - 60000); document.addEventListener('visibilitychange', voltou);
        setEstado(e => (e === 'aberto' ? e : 'pronto'));
      } catch { if (vivo) setEstado('falhou'); }
    })();
    return () => { vivo = false; clearTimeout(relogio); document.removeEventListener('visibilitychange', voltou); removeEventListener('resize', ajustar); };
  }, [finalidade, texto, aparencia, branco, vez]);

  if (estado === 'fora') return null;
  if (estado === 'interno') return <AbrirNoNavegador />;
  return (
    <div data-ui="google" aria-busy={estado === 'consultando' || ocupado}>
      {travado && estado !== 'falhou' && <p className="mb-2 text-sm text-z-secundario">{travado}</p>}
      <div className={ocupado || travado ? 'pointer-events-none opacity-50' : ''} {...(ocupado || travado ? { inert: '' } as object : {})}><div ref={area} className={`flex justify-center [color-scheme:light] ${estado === 'falhou' ? 'hidden' : 'min-h-[44px]'}`} /></div>
      {ocupado && <p role="status" className="mt-2 flex items-center justify-center gap-2 text-sm text-z-secundario"><Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> Conferindo com o servidor…</p>}
      {estado === 'aberto' && !ocupado && <p role="status" className="mt-2 text-center text-sm text-z-secundario">Continue na janela do Google. Se fechou ou nada abriu, libere janelas pop-up e toque de novo.{appInstalado() && /iPhone|iPad/i.test(navigator.userAgent) ? ' Se ela não voltar para o aplicativo, abra o site no Safari.' : ''}</p>}
      {estado === 'falhou' && <p role="alert" className="text-center text-sm text-z-secundario">O Google não respondeu. Use e-mail e senha ou <button type="button" onClick={() => { setEstado('consultando'); setVez(v => v + 1); }} className="min-h-[44px] font-semibold text-tinta underline underline-offset-2">tente de novo</button>.</p>}
    </div>
  );
}
