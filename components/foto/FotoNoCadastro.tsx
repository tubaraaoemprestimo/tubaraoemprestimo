import React, { useEffect, useState } from 'react';
import { Camera, User } from 'lucide-react';
import { iniciais } from './Avatar';
import { JanelaDaFoto } from './JanelaDaFoto';

/** Foto escolhida antes de a conta existir. Fica só na memória da página até haver sessão. */
export type FotoEscolhida = { recorte: Blob; original: Blob } | null;

export function FotoNoCadastro({ nome, foto, onMudar, google, carregando }: { nome: string; foto: FotoEscolhida; onMudar: (f: FotoEscolhida) => void; /** Foto recebida do Google nesta tentativa. */ google?: Blob | null; carregando?: boolean }) {
  const [aberta, setAberta] = useState(false), [url, setUrl] = useState(''), doGoogle = !!foto && foto.original === google;
  useEffect(() => { if (!foto) { setUrl(''); return; } const u = URL.createObjectURL(foto.recorte); setUrl(u); return () => URL.revokeObjectURL(u); }, [foto]);
  return (
    <div className="flex flex-col items-center text-center" data-ui="foto-cadastro">
      <button type="button" onClick={() => setAberta(true)} aria-label={foto ? 'Foto de perfil escolhida. Trocar ou ajustar' : 'Escolher foto de perfil, opcional'} aria-haspopup="dialog" className="relative h-[84px] w-[84px] rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento-ouro">
        <span aria-hidden="true" className={`flex h-full w-full items-center justify-center overflow-hidden rounded-full border border-z-borda bg-z-apoio text-2xl font-bold text-acento-ouro ${carregando ? 'animate-pulse motion-reduce:animate-none' : ''}`}>{url ? <img src={url} alt="" className="h-full w-full object-cover" /> : nome.trim() ? iniciais(nome) : <User size={34} className="text-z-secundario" />}</span>
        <span aria-hidden="true" className="absolute bottom-0 right-0 flex h-7 w-7 items-center justify-center rounded-full border border-z-divisoria bg-acento text-base-sobre-destaque"><Camera size={14} /></span>
      </button>
      <p className="mt-2 text-sm text-z-secundario">Foto de perfil (opcional)</p>
      {doGoogle && <p className="mt-1 max-w-xs text-xs text-z-secundario">Vamos usar esta foto no seu perfil. Você pode trocar ou remover quando quiser.</p>}
      {foto && <>
        <p className="mt-1 max-w-xs text-xs text-z-secundario">Nossa equipe autorizada pode ver e ampliar a foto no atendimento.</p>
        <button type="button" onClick={() => onMudar(null)} className="min-h-[44px] px-3 text-sm font-semibold text-tinta underline underline-offset-4">Seguir sem foto</button>
      </>}
      <JanelaDaFoto aberta={aberta} onFechar={() => setAberta(false)} onSalvar={async (recorte, original) => { onMudar({ recorte, original }); return null; }}
        acoes={{ ajustar: foto ? async () => ({ foto: foto.original }) : undefined, google: doGoogle ? null : google, remover: foto ? async () => { onMudar(null); return null; } : undefined }} />
    </div>
  );
}
