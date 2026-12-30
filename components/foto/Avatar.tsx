import React, { useEffect, useRef, useState } from 'react';
import { Fonte, miniatura } from '../../services/foto';
import { VisualizadorDeFoto } from './VisualizadorDeFoto';

export const iniciais = (nome?: string | null) => {
  const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?';
};

type Props = {
  nome: string; versao?: string | null; fonte: Fonte; className?: string;
  /** Com foto, vira botão próprio que abre a imagem maior por cima da tela, sem acionar a linha ou o cartão em volta. */
  ampliar?: boolean;
  /** Já existe texto ou botão em volta dizendo de quem é. */
  decorativo?: boolean;
  /** Ao abrir, a foto não existia mais. */
  onSumiu?: () => void;
};

/** Foto de perfil ou iniciais. A miniatura só é pedida quando o círculo chega perto da tela. */
export function Avatar({ nome, versao, fonte, className = '', ampliar, decorativo, onSumiu }: Props) {
  const el = useRef<HTMLSpanElement>(null), viva = useRef(fonte); viva.current = fonte;
  const [perto, setPerto] = useState(false), [foto, setFoto] = useState<{ de: string; url: string } | null>(null), [aberta, setAberta] = useState(false), [sumiu, setSumiu] = useState('');
  // Outra pessoa ou outra versão: a imagem anterior some na hora.
  const de = `${fonte.quem}|${versao}`, url = versao && foto?.de === de && sumiu !== de ? foto.url : null;

  useEffect(() => {
    if (!versao || perto || !el.current) return;
    if (!('IntersectionObserver' in window)) { setPerto(true); return; }
    const o = new IntersectionObserver(x => { if (x.some(i => i.isIntersecting)) setPerto(true); }, { rootMargin: '200px' });
    o.observe(el.current); return () => o.disconnect();
  }, [versao, perto]);
  useEffect(() => {
    if (!versao || !perto) return;
    let sim = true; void miniatura(viva.current, versao).then(u => { if (sim && u) setFoto({ de, url: u }); });
    return () => { sim = false; };
  }, [de, perto]);

  const botao = !!ampliar && !!url;
  const circulo = (
    <span ref={el} {...(decorativo || botao ? { 'aria-hidden': true } : { role: 'img', 'aria-label': url ? `Foto de ${nome}` : `${nome}, sem foto` })} className={`flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full ${className}`}>
      {url ? <img src={url} alt="" draggable={false} onError={() => setFoto(null)} className="h-full w-full object-cover" /> : iniciais(nome)}
    </span>
  );
  if (!botao) return circulo;
  return (
    <>
      <button type="button" aria-label={`Ampliar foto de ${nome}`} aria-haspopup="dialog" onClick={e => { e.stopPropagation(); setAberta(true); }} className="alvo-toque shrink-0 cursor-zoom-in rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento-ouro">{circulo}</button>
      {aberta && <VisualizadorDeFoto nome={nome} fonte={fonte} versao={versao!} onFechar={() => setAberta(false)} onSumiu={() => { setSumiu(de); onSumiu?.(); }} />}
    </>
  );
}
