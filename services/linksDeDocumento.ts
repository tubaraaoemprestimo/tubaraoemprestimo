import { api } from './apiClientLoader';

/**
 * O link de um documento vale 5 minutos. Com a tela aberta há mais tempo, o toque ou a imagem pede outro ao servidor,
 * que confere o acesso de novo. Vale para todas as telas, sem mudar nenhuma delas.
 */
const nosso = (u?: string | null) => !!u && /\/api\/arquivos\/[^?]+\?/.test(u);
export const vencido = (u: string, agora = Date.now()) => !(Number(/[?&]e=(\d+)/.exec(u)?.[1]) > agora + 15000);
const renovar = async (url: string): Promise<string | null> => { const { data } = await api.post('/arquivos/-/renovar', { url }); return nosso((data as any)?.url) ? (data as any).url : null; };

if (typeof document !== 'undefined') {
    document.addEventListener('click', e => {
        const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
        if (!a || !nosso(a.href) || !vencido(a.href)) return;
        e.preventDefault();
        const aba = a.target === '_blank' ? window.open('', '_blank') : null; // aberta no toque: depois da resposta o navegador bloquearia
        if (aba) aba.opener = null;
        renovar(a.href).then(url => {
            if (!url) { aba?.close(); alert('Não foi possível abrir o documento. Atualize a tela e tente de novo.'); return; }
            a.href = url;
            if (aba) aba.location.replace(url); else window.location.assign(url);
        });
    }, true);

    const tentados = new WeakMap<Element, string>();
    document.addEventListener('error', e => {
        const m = e.target as HTMLImageElement | HTMLVideoElement | null;
        if (!m || !['IMG', 'VIDEO'].includes(m.tagName) || !nosso(m.src) || !vencido(m.src) || tentados.get(m) === m.src) return;
        const velho = m.src; tentados.set(m, velho);
        e.stopImmediatePropagation(); // a tela só fica sabendo da falha se a renovação também falhar
        renovar(velho).then(url => { if (m.src !== velho) return; if (url) m.src = url; else m.dispatchEvent(new Event('error')); });
    }, true);
}
