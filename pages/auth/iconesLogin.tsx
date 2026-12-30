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
  digital: <><g strokeWidth="1.52"><path d="M5.2 4A10.3 10.3 0 0 1 22 11.8v2.4M2 12c.05-1.99.5-3.69 1.25-5M5.3 11.8c.05-3.75 3-6.65 6.71-6.65 3.75 0 6.71 2.9 6.71 6.65 0 3.2-.22 5.4-.77 7.1M5.3 14.9a19 19 0 0 1-.92 4.1M2.05 14.7 1.75 16M15.25 14.6c-.03 2.32-.43 4.83-1.26 6.94M8.5 11.93c0-1.86 1.52-3.48 3.5-3.48a3.4 3.4 0 0 1 3.35 3.13M8.5 12q.05 5.8-1.22 8.7M12 11.9c.05 4.34-.4 7.92-1.26 10.35"/></g></>,
};

export const Icone: React.FC<{ nome: keyof typeof TRACOS }> = ({ nome }) => (
  <svg className="tbl-icone" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TRACOS[nome]}</svg>
);
