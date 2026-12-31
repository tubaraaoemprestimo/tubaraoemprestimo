import React from 'react';

/** Arquivo principal da página aberta. O nome muda a cada publicação. */
const PRINCIPAL = /\/assets\/index-[\w-]+\.js/;
const aberta = () => [...document.scripts].map(s => s.src.match(PRINCIPAL)?.[0]).find(Boolean) || null;

/** O que está publicado agora é diferente do que esta tela carregou? Sem resposta, não afirma nada. */
export async function haVersaoNova(): Promise<boolean> {
  const minha = aberta(); if (!minha) return false;
  try { const r = await fetch('/', { cache: 'no-store' }); const m = r.ok && (await r.text()).match(PRINCIPAL); return !!m && m[0] !== minha; } catch { return false; }
}

const CHAVE = 'tubarao:recarga-de-versao';
/**
 * Parte da tela que só é baixada quando abre. Depois de uma publicação, o arquivo da versão antiga deixa de existir e a tela ficaria em branco:
 * recarrega uma vez, já na versão nova. Se falhar de novo em seguida, o motivo é outro e o erro segue.
 */
export function telaSobDemanda<T extends React.ComponentType<any>>(carregar: () => Promise<{ default: T }>) {
  return React.lazy(() => carregar().catch(async e => {
    let ultima = 0; try { ultima = Number(sessionStorage.getItem(CHAVE)) || 0; } catch { /* modo privado */ }
    if (Date.now() - ultima < 60_000 || !(await haVersaoNova())) throw e;
    try { sessionStorage.setItem(CHAVE, String(Date.now())); } catch { throw e; }
    window.location.reload();
    return new Promise<never>(() => { });
  }));
}
