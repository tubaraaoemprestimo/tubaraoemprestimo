import React, { useEffect, useRef, useState } from 'react';
import { Camera, Crop, Eye, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import { Button } from '../Button';
import { BotaoGoogle } from '../google/BotaoGoogle';
import { AVISO_EQUIPE, conferirArquivo } from '../../services/foto';
import type { Prova } from '../../services/googleAuth';
import { EditorDeFoto } from './EditorDeFoto';

type Obtida = { foto?: Blob | null; erro?: string };
/** Só aparece o que se aplica a quem abriu. */
export type AcoesDaFoto = {
  ver?: () => void;
  /** A imagem a recortar de novo. */
  ajustar?: () => Promise<Obtida>;
  /** Foto do Google já recebida nesta tentativa de cadastro. */
  google?: Blob | null;
  /** Conta já ligada: confirma o Google agora e busca a foto. */
  googleComProva?: { rotulo: string; buscar: (p: Prova) => Promise<Obtida> };
  /** Conta sem vínculo: leva ao fluxo de vincular. */
  vincular?: () => void;
  remover?: () => Promise<string | null>;
};
type Passo = 'menu' | 'google' | 'remover' | { editar: Blob };
const temCamera = () => !!window.matchMedia?.('(pointer: coarse)').matches; // no computador o navegador abriria os arquivos do mesmo jeito
const NAO_ABRIU = 'Não foi possível abrir a foto. Tente de novo.';
const IconeG = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" /><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84C3.96 20.53 7.69 23 12 23z" /><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.15a10.99 10.99 0 0 0 0 9.86z" /><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.69 1 3.96 3.47 2.15 7.07l3.69 2.84C6.71 7.31 9.14 5.38 12 5.38z" /></svg>
);

/** Opções da foto: folha na parte de baixo no celular, janela compacta no computador. A foto atual só muda depois de "Salvar foto". */
export function JanelaDaFoto({ aberta, onFechar, acoes, onSalvar }: { aberta: boolean; onFechar: () => void; acoes: AcoesDaFoto; onSalvar: (recorte: Blob, original: Blob) => Promise<string | null> }) {
  const dlg = useRef<HTMLDialogElement>(null), galeria = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), pedido = useRef(0);
  const [passo, setPasso] = useState<Passo>('menu'), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    const d = dlg.current!;
    if (aberta && !d.open) { setPasso('menu'); setErro(''); setOcupado(false); d.showModal(); }
    if (!aberta) { pedido.current++; if (d.open) d.close(); }
  }, [aberta]);
  useEffect(() => () => { pedido.current++; }, []);
  /** Resposta que chega depois de cancelar ou de escolher outra coisa é descartada. */
  const obter = async (f: () => Promise<Obtida>) => {
    const meu = ++pedido.current; setErro(''); setOcupado(true);
    const r: Obtida = await f().catch(() => ({ erro: NAO_ABRIU }));
    if (meu !== pedido.current) return;
    setOcupado(false); if (r.foto) setPasso({ editar: r.foto }); else setErro(r.erro || NAO_ABRIU);
  };
  const escolhido = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (f) void obter(async () => { const x = await conferirArquivo(f); return x ? { erro: x } : { foto: f }; });
  };
  const fechar = () => { if (!ocupado || passo === 'menu' || passo === 'google') onFechar(); }; // salvando ou removendo: espera a resposta
  const remover = async () => { setErro(''); setOcupado(true); const e = await acoes.remover!(); setOcupado(false); if (e) setErro(e); else onFechar(); };
  const editando = typeof passo === 'object', item = 'flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left font-medium text-tinta hover:bg-z-apoio disabled:opacity-50';
  const titulo = editando ? 'Ajustar foto' : passo === 'google' ? acoes.googleComProva?.rotulo : passo === 'remover' ? 'Remover a foto?' : 'Foto de perfil';

  return (
    <dialog ref={dlg} data-ui="foto-opcoes" aria-labelledby="foto-titulo" onCancel={e => { e.preventDefault(); e.stopPropagation(); fechar(); }} onClick={e => { e.stopPropagation(); if (e.target === dlg.current && !editando) fechar(); }}
      className="m-0 mt-auto max-h-[94dvh] w-full max-w-none overflow-y-auto rounded-t-3xl border border-z-divisoria bg-z-cartao p-0 text-left text-tinta backdrop:bg-black/70 sm:m-auto sm:w-[calc(100%-2rem)] sm:max-w-sm sm:rounded-2xl">
      <div className="p-5" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 id="foto-titulo" className="text-lg font-bold">{titulo}</h2>
          <button type="button" onClick={fechar} aria-label="Fechar" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-z-secundario hover:text-tinta"><X size={20} aria-hidden="true" /></button>
        </div>
        <input ref={galeria} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={escolhido} data-foto="galeria" />
        <input ref={camera} type="file" accept="image/*" capture="user" hidden onChange={escolhido} data-foto="camera" />

        {aberta && passo === 'menu' && <div>
          {acoes.ver && <button type="button" className={item} disabled={ocupado} onClick={() => { onFechar(); acoes.ver!(); }}><Eye size={20} aria-hidden="true" /> Ver foto</button>}
          {acoes.ajustar && <button type="button" className={item} disabled={ocupado} onClick={() => obter(acoes.ajustar!)}><Crop size={20} aria-hidden="true" /> Ajustar foto</button>}
          {temCamera() && <button type="button" className={item} disabled={ocupado} onClick={() => camera.current?.click()}><Camera size={20} aria-hidden="true" /> Tirar foto</button>}
          <button type="button" className={item} disabled={ocupado} onClick={() => galeria.current?.click()}><ImagePlus size={20} aria-hidden="true" /> {acoes.ajustar ? 'Escolher outra foto' : 'Escolher foto'}</button>
          {acoes.google && <button type="button" className={item} disabled={ocupado} onClick={() => setPasso({ editar: acoes.google! })}><IconeG /> Usar foto do Google</button>}
          {acoes.googleComProva && <button type="button" className={item} disabled={ocupado} onClick={() => { setErro(''); setPasso('google'); }}><IconeG /> {acoes.googleComProva.rotulo}</button>}
          {acoes.vincular && <button type="button" className={item} disabled={ocupado} onClick={() => { onFechar(); acoes.vincular!(); }}><IconeG /> Usar foto do Google</button>}
          {acoes.remover && <button type="button" className={item} disabled={ocupado} onClick={() => { setErro(''); setPasso('remover'); }}><Trash2 size={20} aria-hidden="true" /> Remover foto</button>}
          <button type="button" className={`${item} justify-center`} onClick={onFechar}>Cancelar</button>
          <p className="mt-2 text-xs text-z-secundario">{AVISO_EQUIPE}</p>
        </div>}
        {aberta && passo === 'google' && acoes.googleComProva && <div className="space-y-4">
          <p className="text-sm text-z-secundario">Confirme com a mesma conta Google ligada ao seu cadastro. Você ainda ajusta a foto antes de salvar, e nada muda na sua conta Google.</p>
          <BotaoGoogle finalidade="CONFIRMAR" texto="continue_with" onProva={p => obter(() => acoes.googleComProva!.buscar(p))} ocupado={ocupado} />
          <Button type="button" variant="secondary" className="w-full" onClick={() => { pedido.current++; setOcupado(false); setErro(''); setPasso('menu'); }}>Voltar</Button>
        </div>}
        {aberta && passo === 'remover' && <div className="space-y-4">
          <p className="text-sm text-z-secundario">As iniciais voltam a aparecer. A foto é apagada do Tubarão, e a sua conta Google não muda.</p>
          <div className="flex gap-3">
            <Button type="button" variant="secondary" className="flex-1" disabled={ocupado} onClick={() => setPasso('menu')}>Cancelar</Button>
            <Button type="button" variant="danger" className="flex-1" isLoading={ocupado} disabled={ocupado} onClick={remover}>Remover</Button>
          </div>
        </div>}
        {aberta && editando && <EditorDeFoto origem={passo.editar} onCancelar={onFechar} onOcupado={setOcupado} onSalvar={async r => { const e = await onSalvar(r, passo.editar); if (!e) onFechar(); return e; }} />}

        {!editando && ocupado && passo !== 'remover' && <p role="status" className="mt-3 flex items-center justify-center gap-2 text-sm text-z-secundario"><Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> Abrindo a foto…</p>}
        {!editando && erro && <p role="alert" className="mt-3 text-center text-sm text-sinal-red-400">{erro}</p>}
      </div>
    </dialog>
  );
}
