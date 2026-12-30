import React from 'react';

// Traços do desenho aprovado da entrada, em caixa de 24.
const TRACOS = {
  baixar: <><path d="M12 3v11m-4.7-4.7L12 14l4.7-4.7m-13.2 5v3.2A2.5 2.5 0 0 0 6 20h12a2.5 2.5 0 0 0 2.5-2.5v-3.2"/></>,
  ajuda: <><circle cx="12" cy="12" r="9.4"/><path d="M9.25 9.1a2.75 2.75 0 1 1 4.56 2.05c-1.36 1.12-1.81 1.26-1.81 2.45M12 17h.01" strokeWidth="1.9"/></>,
  sol: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m7.07-17.07-1.42 1.42M6.35 17.65l-1.42 1.42M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42"/></>,
  lua: <><path d="M20.7 14.5A9.2 9.2 0 0 1 9.5 3.3 9.4 9.4 0 1 0 20.7 14.5Z"/></>,
  envelope: <><rect x="2.2" y="4.3" width="19.6" height="15.4" rx="3.4"/><path d="m3.2 6 7.25 5.65a2.5 2.5 0 0 0 3.1 0L20.8 6"/></>,
  cadeado: <><rect x="4.4" y="10" width="15.2" height="11.7" rx="3.2"/><path d="M7.3 10V6.9a4.7 4.7 0 0 1 9.4 0V10M12 14.7v2.2"/></>,
  olho: <><path d="M1.8 12s3.7-7 10.2-7 10.2 7 10.2 7-3.7 7-10.2 7S1.8 12 1.8 12Z"/><circle cx="12" cy="12" r="3"/></>,
  olhoFechado: <><path d="M3 3l18 18M9.7 5.2a12.1 12.1 0 0 1 12.5 6.8A16.8 16.8 0 0 1 19 16M6.1 6.9A18.4 18.4 0 0 0 1.8 12s3.7 7 10.2 7c1.5 0 3-.4 4.2-1M10 10a3 3 0 1 0 4 4"/></>,
  biometria: (
    <>
      <path d="M2.5 8V5.5a3 3 0 0 1 3-3H8m8 0h2.5a3 3 0 0 1 3 3V8m0 8v2.5a3 3 0 0 1-3 3H16m-8 0H5.5a3 3 0 0 1-3-3V16" />
      <circle cx="12" cy="9" r="3" />
      <path d="M6.8 17.8c.5-2.3 2.4-3.6 5.2-3.6s4.7 1.3 5.2 3.6" />
    </>
  ),
};

export const Icone: React.FC<{ nome: keyof typeof TRACOS; tamanho?: number; className?: string }> = ({
  nome, tamanho = 24, className = 'tbl-icone',
}) => (
  <svg className={className} width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TRACOS[nome]}</svg>
);
