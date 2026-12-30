import React, { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { useToast } from '../Toast';
import { carregarFoto, enviarFoto, lerRecusa, minhaFoto, removerMinhaFoto, useMinhaFoto } from '../../services/foto';
import { clienteGoogle, google, mensagemDe } from '../../services/googleAuth';
import { Avatar } from './Avatar';
import { JanelaDaFoto } from './JanelaDaFoto';
import { VisualizadorDeFoto } from './VisualizadorDeFoto';

/** Meu Perfil: a foto, com tudo o que a pessoa pode fazer com ela. */
export function FotoDoPerfil({ user }: { user: { id: string; name?: string; role?: string } }) {
  const { addToast } = useToast(), versao = useMinhaFoto(), fonte = minhaFoto(user.id), nome = user.name || 'Cliente';
  const [aberta, setAberta] = useState(false), [vendo, setVendo] = useState(false), [conta, setConta] = useState<'ligada' | 'sem vínculo' | null>(null);
  // Só quando as opções abrem: o Google aparece se estiver liberado, e a ação depende do vínculo de agora.
  useEffect(() => {
    if (!aberta) return; let sim = true;
    void Promise.all([google.minhaConta(), clienteGoogle()]).then(([{ data }, liberado]) => { if (sim) setConta(!data?.disponivel || !liberado ? null : data.vinculado ? 'ligada' : 'sem vínculo'); });
    return () => { sim = false; };
  }, [aberta]);
  const vincular = () => { document.querySelector('[data-ui="google-conta"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); addToast('Toque em Vincular para ligar sua conta Google. Depois, volte à foto.', 'info'); };
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} aria-label={versao ? 'Foto de perfil. Ver, ajustar, trocar ou remover' : 'Adicionar foto de perfil'} aria-haspopup="dialog" data-tb-tour="cliente.perfil.foto" className="group relative rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-acento-ouro">
        <Avatar decorativo nome={nome} versao={versao} fonte={fonte} className="h-24 w-24 border-2 border-acento-ouro bg-base-poco text-3xl font-bold text-acento-ouro shadow-[0_0_20px_rgba(212,175,55,0.2)]" />
        <span aria-hidden="true" className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full border border-z-divisoria bg-acento text-base-sobre-destaque"><Camera size={16} /></span>
      </button>
      <JanelaDaFoto aberta={aberta} onFechar={() => setAberta(false)}
        onSalvar={async recorte => { const e = await enviarFoto(recorte, user.id); if (!e) addToast('Foto de perfil salva.', 'success'); return e; }}
        acoes={{
          ver: versao ? () => setVendo(true) : undefined,
          ajustar: versao ? async () => { const r = await carregarFoto(fonte, 'g'); if (r.url) URL.revokeObjectURL(r.url); return r.blob ? { foto: r.blob } : {}; } : undefined,
          googleComProva: conta === 'ligada' ? {
            rotulo: versao ? 'Atualizar do Google' : 'Usar foto do Google',
            buscar: async p => { const { data, error } = await google.foto(p); return data instanceof Blob && data.size ? { foto: data } : { erro: mensagemDe(await lerRecusa(error), 'Não foi possível buscar a foto do Google. Tente de novo.') }; },
          } : undefined,
          vincular: conta === 'sem vínculo' ? vincular : undefined,
          remover: versao ? async () => { const e = await removerMinhaFoto(user.id); if (!e) addToast('Foto removida.', 'success'); return e; } : undefined,
        }} />
      {vendo && versao && <VisualizadorDeFoto nome={nome} fonte={fonte} versao={versao} onFechar={() => setVendo(false)} />}
    </>
  );
}
