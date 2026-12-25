import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { accentStyle } from './accent';

const FOCUSABLE = 'button:not([disabled]),input:not([disabled]),summary,[href],[tabindex="0"]';
// Eventos que nascem na ajuda morrem nela: nenhum ouvinte de `document` da aplicação é acionado.
const CONTAINED = ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'dblclick',
  'touchstart', 'touchend', 'focusin', 'focusout', 'input', 'change', 'contextmenu'];

interface LayerProps {
  children: React.ReactNode;
  /** Camada só de proteção: absorve toques depois de fechar, sem prender foco. */
  passive?: boolean;
  onEscape?: () => void;
}

/** Camada única, fora da árvore das páginas. Prende o foco, torna o fundo inerte e limpa tudo ao sair. */
export const TourLayer: React.FC<LayerProps> = ({ children, passive = false, onEscape }) => {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const escape = useRef(onEscape);
  escape.current = onEscape;

  useLayoutEffect(() => {
    const el = document.createElement('div');
    el.setAttribute('data-tb-layer', '');
    Object.entries(accentStyle()).forEach(([name, value]) => el.style.setProperty(name, value));
    const stop = (e: Event) => e.stopPropagation();
    CONTAINED.forEach(type => el.addEventListener(type, stop));
    document.body.appendChild(el);
    setHost(el);
    return () => { el.remove(); setHost(null); };
  }, []);

  useLayoutEffect(() => {
    if (!host || passive) return;
    const root = document.getElementById('root');
    const wasInert = root?.inert ?? false;
    if (root) root.inert = true;

    const items = () => [...host.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(n => n.offsetParent !== null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); escape.current?.(); return; }
      const inside = host.contains(e.target as Node);
      if (e.key === 'Tab') {
        const list = items();
        if (!list.length) { e.preventDefault(); return; }
        const first = list[0], last = list[list.length - 1], now = document.activeElement as HTMLElement;
        let jump: HTMLElement | null = null;
        if (!inside || !list.includes(now)) jump = e.shiftKey ? last : first;
        else if (e.shiftKey && now === first) jump = last;
        else if (!e.shiftKey && now === last) jump = first;
        if (jump) { e.preventDefault(); jump.focus(); }
        return;
      }
      // Teclado fora da ajuda não chega ao fundo. Atalhos do navegador continuam valendo.
      if (!inside && !e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.key)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    // Roda e arrasto sobre o fundo não deslocam a página; dentro do cartão a rolagem é normal.
    const onDrag = (e: Event) => { if (!(e.target as Element).closest?.('[data-tb-scroll]')) e.preventDefault(); };
    window.addEventListener('keydown', onKey, true);
    host.addEventListener('wheel', onDrag, { passive: false });
    host.addEventListener('touchmove', onDrag, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (root) root.inert = wasInert;
    };
  }, [host, passive]);

  return host ? createPortal(children, host) : null;
};
