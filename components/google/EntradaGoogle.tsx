import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, X } from 'lucide-react';
import { Button } from '../Button';
import { BotaoGoogle } from './BotaoGoogle';
import { apiService } from '../../services/apiService';
import { antifraudService } from '../../services/antifraudService';
import { enviarFoto, FOTO_NAO_SALVA } from '../../services/foto';
import { FotoEscolhida, FotoNoCadastro } from '../foto/FotoNoCadastro';
import { useToast } from '../Toast';
import { exigeLocal, google, Local, mensagemDe, Prova } from '../../services/googleAuth';

type Etapa = { tipo: 'cadastro'; pendente: string; email: string } | { tipo: 'conta'; pendente: string; email: string } | { tipo: 'conferencia'; mensagem: string; voltar?: Etapa } | { tipo: 'local'; prova: Prova };
const campo = 'w-full rounded-lg border border-z-campo-700 bg-base-campo px-3 py-3 text-base text-tinta outline-none focus:border-acento-foco';
export const mostrarTelefone = (v: string) => { const d = v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11); return d.length <= 2 ? d : d.length <= 6 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`; };
const mostrarCpf = (v: string) => v.replace(/\D/g, '').slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');
export const Termos = () => <>Li e aceito os <a href="/termos.html" target="_blank" rel="noopener" className="underline underline-offset-2">termos de uso</a> e a <a href="/privacidade.html" target="_blank" rel="noopener" className="underline underline-offset-2">política de privacidade</a>.</>;

/**
 * Botão do Google e o que vem depois dele: entrar, ligar a uma conta que já existe ou terminar o cadastro.
 * Usado na entrada e no cadastro. `onEntrou` recebe a pessoa já com a sessão aberta.
 */
export function EntradaGoogle({ texto, divisor = 'antes', divisorClasse, branco, onEntrou, onErro, onEsqueci }: { texto: 'signin_with' | 'signup_with' | 'continue_with'; divisor?: 'antes' | 'depois'; /** Desenho próprio da linha "ou". */ divisorClasse?: string; branco?: boolean; onEntrou: (user: any, local: Local, novo: boolean) => void | Promise<void>; onErro: (m: string | null) => void; onEsqueci?: (email: string) => void }) {
  const [disponivel, setDisponivel] = useState(false), [ocupado, setOcupado] = useState(false), [etapa, setEtapa] = useState<Etapa | null>(null), [erro, setErro] = useState('');
  const [f, setF] = useState({ name: '', phone: '', cpf: '', referralCode: '', acceptTerms: false }), [senha, setSenha] = useState(''), janela = useRef<HTMLDialogElement>(null), salvo = useRef(''), { addToast } = useToast();
  // Foto só desta tentativa: outra conta Google ou outra entrada começa sem nada. `decidiu`: a pessoa já escolheu, e a sugestão atrasada não muda isso.
  const [foto, setFoto] = useState<FotoEscolhida>(null), [doGoogle, setDoGoogle] = useState<Blob | null>(null), [buscandoFoto, setBuscandoFoto] = useState(false), tentativa = useRef(''), decidiu = useRef(false);
  const escolher = (f: FotoEscolhida) => { decidiu.current = true; setFoto(f); };
  const sugerirFoto = async (pendente: string, tem: boolean) => {
    tentativa.current = pendente; decidiu.current = false; setFoto(null); setDoGoogle(null); setBuscandoFoto(tem); if (!tem) return;
    const { data } = await google.fotoDoCadastro(pendente); if (tentativa.current !== pendente) return;
    setBuscandoFoto(false); if (!(data instanceof Blob) || !data.size) return;
    setDoGoogle(data); if (!decidiu.current) setFoto({ recorte: data, original: data });
  };
  useEffect(() => { const d = janela.current; if (!d) return; if (etapa && !d.open) d.showModal(); if (!etapa && d.open) d.close(); }, [etapa]);

  /** Mesma regra do login com senha: cliente informa a localização antes de entrar. */
  const localizar = async (): Promise<Local> => { const r = await antifraudService.requireLocation(); return r.ok ? r.location : null; };
  const tratar = async (r: { data: any; error: any }, local: Local, comFoto: FotoEscolhida = null): Promise<boolean> => {
    if (r.error) {
      const m = mensagemDe(r.error); if (r.error?.code === 'CONFERENCIA') { setEtapa({ tipo: 'conferencia', mensagem: m, voltar: r.error.podeCorrigir && etapa ? etapa : undefined }); return false; }
      if (r.error?.code === 'PENDENTE_INVALIDO') { fechar(); onErro(m); return false; }
      if (etapa && etapa.tipo !== 'local') setErro(m); else { fechar(); onErro(m); } return false;
    }
    const d = r.data;
    if (d.situacao === 'ENTROU') {
      apiService.auth.abrirSessao(d);
      // A conta já existe: a foto é enviada com a sessão dela e nunca impede a entrada.
      if (d.novo && comFoto && await enviarFoto(comFoto.recorte, d.user.id)) addToast(FOTO_NAO_SALVA, 'warning');
      fechar(); await onEntrou(d.user, local, !!d.novo); return true;
    }
    setErro(''); setSenha('');
    if (d.situacao === 'CADASTRO') { setF(x => ({ ...x, name: d.nome || '', phone: mostrarTelefone(d.telefone || '') })); setEtapa({ tipo: 'cadastro', pendente: d.pendente, email: d.email }); void sugerirFoto(d.pendente, !!d.temFoto); }
    else if (d.situacao === 'CONTA_EXISTENTE') setEtapa({ tipo: 'conta', pendente: d.pendente, email: d.email });
    else if (d.situacao === 'CONFERENCIA') setEtapa({ tipo: 'conferencia', mensagem: d.mensagem });
    return false;
  };
  const receber = async (prova: Prova) => { onErro(null); setOcupado(true); const local = await localizar(); if (!local && await exigeLocal()) { setOcupado(false); setEtapa({ tipo: 'local', prova }); return; } await tratar(await google.entrar(prova, local), local); setOcupado(false); };
  const fechar = () => { setEtapa(null); setErro(''); setSenha(''); tentativa.current = ''; setFoto(null); setDoGoogle(null); setBuscandoFoto(false); };
  const comLocal = async (enviar: (l: Local) => Promise<{ data: any; error: any }>, comFoto: FotoEscolhida = null) => {
    if (ocupado) return; setErro(''); setOcupado(true); const local = await localizar();
    if (!local && await exigeLocal()) { setErro('Para entrar, ligue a Localização (GPS) do aparelho e permita a localização para este site.'); setOcupado(false); return; }
    await tratar(await enviar(local), local, comFoto); setOcupado(false);
  };
  const concluir = (e: React.FormEvent) => { e.preventDefault(); if (etapa?.tipo !== 'cadastro') return;
    decidiu.current = true; // vale o que está na tela agora; a sugestão que chegar depois não entra
    void comLocal(l => google.concluir(etapa.pendente, f, l), foto);
  };
  const ligar = (e: React.FormEvent) => { e.preventDefault(); if (etapa?.tipo === 'conta') void comLocal(l => google.vincularExistente(etapa.pendente, senha, l)); };
  /** Guarda nome e telefone para continuar outro dia. CPF não é guardado antes de concluir. */
  const salvar = () => { const k = `${f.name}|${f.phone}`; if (etapa?.tipo === 'cadastro' && k !== salvo.current) { salvo.current = k; void google.salvar(etapa.pendente, f); } };
  const sair = () => { salvar(); fechar(); };

  const linha = disponivel && (divisorClasse ? <div className={divisorClasse} aria-hidden="true">ou</div> : <div className="my-5 flex items-center gap-3 text-sm text-z-secundario" aria-hidden="true"><span className="h-px flex-1 bg-z-trilho" />{divisor === 'antes' ? 'ou' : 'ou preencha os dados'}<span className="h-px flex-1 bg-z-trilho" /></div>);

  return (
    <>
      {divisor === 'antes' && linha}
      <BotaoGoogle finalidade="ENTRAR" texto={texto} onProva={receber} onDisponivel={setDisponivel} ocupado={ocupado && !etapa} branco={branco} />
      {divisor === 'depois' && linha}
      <dialog ref={janela} onCancel={e => { e.preventDefault(); if (!ocupado) sair(); }} aria-labelledby="google-titulo" data-ui="google-janela" className="m-0 h-[100dvh] max-h-none w-full max-w-none bg-transparent p-0 text-tinta backdrop:bg-black/80 sm:m-auto sm:h-fit sm:max-h-[94dvh] sm:max-w-md">
        {etapa && <div className="flex min-h-full flex-col bg-z-cartao p-5 text-left sm:rounded-2xl sm:border sm:border-z-divisoria sm:p-6" style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top))', paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
          <div className="mb-3 flex items-start justify-between gap-3">
            <h2 id="google-titulo" className="text-xl font-bold">{{ cadastro: 'Complete seu cadastro', conta: 'Você já tem uma conta', conferencia: 'Vamos conferir seus dados', local: 'Falta a localização' }[etapa.tipo]}</h2>
            <button type="button" onClick={sair} disabled={ocupado} aria-label="Fechar" className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-z-secundario hover:text-tinta"><X size={22} /></button>
          </div>
          {etapa.tipo === 'cadastro' && <form onSubmit={concluir} className="space-y-4">
            <p className="text-sm text-z-secundario">Sua conta Google (<span className="break-all text-tinta">{etapa.email}</span>) já foi confirmada. Faltam estes dados. O cadastro não pede crédito nem cria contrato.</p>
            <FotoNoCadastro nome={f.name} foto={foto} onMudar={escolher} google={doGoogle} carregando={buscandoFoto && !foto} />
            <label className="block text-sm font-medium">Nome completo<input required autoComplete="name" className={`${campo} mt-1`} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} onBlur={salvar} data-tb-blur="" /></label>
            <label className="block text-sm font-medium">WhatsApp com DDD<input required type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(00) 00000-0000" className={`${campo} mt-1`} value={f.phone} onChange={e => setF({ ...f, phone: mostrarTelefone(e.target.value) })} onBlur={salvar} data-tb-blur="" /></label>
            <label className="block text-sm font-medium">CPF<input required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" className={`${campo} mt-1`} value={f.cpf} onChange={e => setF({ ...f, cpf: mostrarCpf(e.target.value) })} /></label>
            <label className="block text-sm font-medium">Código de indicação (opcional)<input autoComplete="off" className={`${campo} mt-1 uppercase`} value={f.referralCode} onChange={e => setF({ ...f, referralCode: e.target.value.toUpperCase() })} /></label>
            <label className="flex min-h-[44px] items-start gap-3 text-sm"><input type="checkbox" required checked={f.acceptTerms} onChange={e => setF({ ...f, acceptTerms: e.target.checked })} className="mt-0.5 h-5 w-5 shrink-0 accent-acento-ouro" /><span><Termos /></span></label>
            {erro && <p role="alert" className="text-sm text-sinal-red-400">{erro}</p>}
            <Button type="submit" variant="gold" isLoading={ocupado} disabled={ocupado} className="w-full">{ocupado ? 'Criando conta…' : 'Criar minha conta'}</Button>
            <button type="button" onClick={sair} disabled={ocupado} className="min-h-[44px] w-full text-sm text-z-secundario hover:text-tinta">Continuar depois</button>
          </form>}
          {etapa.tipo === 'conta' && <form onSubmit={ligar} className="space-y-4">
            <p className="text-sm text-z-secundario">Já existe um cadastro com <span className="break-all text-tinta">{etapa.email}</span>. Para proteger seus contratos, digite a senha desse cadastro e confirme a ligação com o Google. Isso é feito uma vez só.</p>
            <input type="email" autoComplete="username" value={etapa.email} readOnly hidden />
            <label className="block text-sm font-medium">Senha do cadastro<input required type="password" autoComplete="current-password" autoFocus className={`${campo} mt-1`} value={senha} onChange={e => setSenha(e.target.value)} /></label>
            {erro && <p role="alert" className="text-sm text-sinal-red-400">{erro}</p>}
            <Button type="submit" variant="gold" isLoading={ocupado} disabled={ocupado || !senha} className="w-full">{ocupado ? 'Conferindo…' : 'Ligar ao Google e entrar'}</Button>
            {onEsqueci && <button type="button" onClick={() => { const e = etapa.email; fechar(); onEsqueci(e); }} className="min-h-[44px] w-full text-sm text-z-secundario hover:text-tinta">Esqueci minha senha</button>}
          </form>}
          {etapa.tipo === 'conferencia' && <div className="space-y-4"><p className="text-sm">{etapa.mensagem}</p><p className="text-sm text-z-secundario">Nenhum cadastro foi alterado. Esqueceu com qual e-mail se cadastrou? O atendimento ajuda.</p>{etapa.voltar && <Button type="button" variant="gold" onClick={() => setEtapa(etapa.voltar!)} className="w-full">Corrigir meus dados</Button>}<Button type="button" variant="secondary" onClick={fechar} className="w-full">Entendi</Button></div>}
          {etapa.tipo === 'local' && <div className="space-y-4">
            <p className="flex gap-2 text-sm"><MapPin size={18} className="mt-0.5 shrink-0 text-acento-ouro" aria-hidden="true" /> Sua conta Google foi confirmada, mas o aplicativo precisa da localização para abrir sua conta, como na entrada com senha.</p>
            <p className="text-sm text-z-secundario">Ligue a Localização (GPS) e permita para este site. No Android, toque no cadeado ao lado do endereço. No iPhone, em "aA", Ajustes do Site.</p>
            <Button type="button" variant="gold" disabled={ocupado} onClick={() => receber(etapa.prova)} className="w-full">{ocupado ? <Loader2 size={18} className="animate-spin" /> : null} Já permiti, continuar</Button>
          </div>}
        </div>}
      </dialog>
    </>
  );
}
