import React, { useState } from 'react';
import type { Rascunho, useRascunho } from '../../services/rascunhoSolicitacao';

type R = ReturnType<typeof useRascunho>;
const hora = (s?: string | null) => (s ? new Date(s).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : '');
const quando = (s: string) => new Date(s).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const botao = 'min-h-[44px] rounded-xl px-4 text-sm font-semibold', dourado = `${botao} bg-acento text-base-sobre-destaque`, neutro = `${botao} border border-z-borda bg-z-cartao text-tinta`;

/** Antes do formulário: há um rascunho nesta conta. Enquanto a pessoa não escolhe, nada é gravado por cima. */
export function OfertaDeRascunho({ r, nome, onContinuar }: { r: R; nome: string; onContinuar: (x: Rascunho) => void }) {
  const [certeza, setCerteza] = useState(false), [ocupado, setOcupado] = useState(false);
  if (!r.oferta) return null;
  return (
    <section data-tb-tour="cliente.solicitar.rascunho" aria-label="Rascunho da solicitação" className="space-y-4">
      <h2 className="text-2xl font-bold">Você tem uma solicitação começada</h2>
      <p className="text-z-tinta-300">{nome}, salva em {quando(r.oferta.salvoEm)}. Nada foi enviado ainda.</p>
      <p className="text-sm text-z-secundario">Por segurança, o aceite dos termos, a selfie, as fotos, os vídeos e a assinatura não ficam guardados. Você confere os termos e anexa de novo.</p>
      {r.mensagem && <p role="alert" className="text-sm text-sinal-red-300">{r.mensagem}</p>}
      {certeza ? <div className="space-y-3 rounded-xl border border-z-borda p-4"><p className="text-sm">Descartar apaga o que você preencheu. Não dá para desfazer.</p>
        <div className="flex flex-wrap gap-2"><button type="button" disabled={ocupado} className={`${botao} bg-sinal-red-800 text-tinta disabled:opacity-50`} onClick={async () => { setOcupado(true); await r.descartar(); setOcupado(false); }}>{ocupado ? 'Descartando' : 'Sim, descartar'}</button><button type="button" className={neutro} onClick={() => setCerteza(false)}>Voltar</button></div></div>
        : <div className="flex flex-col gap-2 sm:flex-row"><button type="button" className={dourado} onClick={() => onContinuar(r.oferta!)}>Continuar de onde parei</button><button type="button" className={neutro} onClick={() => setCerteza(true)}>Descartar rascunho</button></div>}
    </section>
  );
}

/** Situação do salvamento. "Salvo" só depois da resposta do servidor. */
export function SituacaoDoRascunho({ r, onUsarOutra }: { r: R; onUsarOutra: (x: Rascunho) => void }) {
  const texto = r.situacao === 'salvando' ? 'Salvando' : r.situacao === 'salvo' ? `Salvo às ${hora(r.salvoEm)}` : '';
  if (r.situacao === 'conflito' && r.oferta) return (
    <div role="alert" className="space-y-3 rounded-xl border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-4 text-sm text-sinal-amber-200"><p>Este rascunho mudou em outra tela ou aparelho, em {quando(r.oferta.salvoEm)}. Escolha qual versão fica.</p>
      <div className="flex flex-wrap gap-2"><button type="button" className={dourado} onClick={() => onUsarOutra(r.oferta!)}>Usar a mais nova</button><button type="button" className={neutro} onClick={r.manterEstaTela}>Manter esta tela</button></div></div>);
  if (r.situacao === 'encerrado') return (
    <div role="alert" className="space-y-3 rounded-xl border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-4 text-sm text-sinal-amber-200"><p>{r.mensagem} O que você digitar agora não está sendo salvo.</p><button type="button" className={neutro} onClick={r.recomecar}>Salvar como novo rascunho</button></div>);
  if (r.situacao === 'erro') return (
    <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-sinal-red-700/50 bg-sinal-red-950/40 px-4 py-2 text-sm text-sinal-red-200"><span>{r.mensagem || 'Não foi possível salvar. O que mudou está só nesta tela.'}</span><button type="button" className="min-h-[44px] font-semibold underline" onClick={r.tentar}>Tentar novamente</button></div>);
  return <p role="status" aria-live="polite" className="min-h-[16px] text-center text-xs text-z-secundario">{texto}</p>;
}
