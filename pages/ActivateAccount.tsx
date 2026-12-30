import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../services/apiClient';
import { apiService } from '../services/apiService';
import { antifraudService } from '../services/antifraudService';
import { mensagemDe, Prova } from '../services/googleAuth';
import { BotaoGoogle } from '../components/google/BotaoGoogle';
import { Termos } from '../components/google/EntradaGoogle';
import { RodapePublico } from '../components/SobreOTubarao';
import { TourHelpButton } from '../components/tour';

// Ativação de conta de cliente antigo pelo link do convite (/#/ativar?c=TOKEN).
// Confere identidade (4 últimos dígitos do telefone + CPF quando cadastrado) antes de criar a conta, com Google ou com senha.
export function ActivateAccount() {
  const [params] = useSearchParams();
  const token = params.get('c') || '';
  const [state, setState] = useState<'loading' | 'invalid' | 'form' | 'done'>('loading');
  const [info, setInfo] = useState<{ firstName: string; needsCpf: boolean } | null>(null);
  const [f, setF] = useState({ phoneLast4: '', cpf: '', newCpf: '', name: '', email: '', password: '', acceptTerms: false });
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [comGoogle, setComGoogle] = useState(false), [temGoogle, setTemGoogle] = useState(false), navigate = useNavigate();

  useEffect(() => {
    if (!token) { setState('invalid'); return; }
    api.post<any>('/activation/check', { token }).then(({ data }) => {
      if (data) { setInfo(data); setState('form'); } else setState('invalid');
    });
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSending(true);
    const { error: err } = await api.post<any>('/activation/complete', { token, ...f });
    setSending(false);
    if (err) {
      setError(typeof err === 'string' ? err : err.error || 'Não foi possível ativar.');
      if (err?.attemptsLeft === 0) setState('invalid');
      return;
    }
    setState('done');
  };

  const identificado = f.phoneLast4.length === 4 && f.acceptTerms && (!info?.needsCpf || f.cpf.replace(/\D/g, '').length === 11);
  /** O Google só substitui a senha: telefone, CPF e convite continuam sendo conferidos pelo servidor. */
  const ativarComGoogle = async (prova: Prova) => {
    setError(''); setSending(true);
    const l = await antifraudService.requireLocation();
    const { data, error: err } = await api.post<any>('/activation/google', { token, phoneLast4: f.phoneLast4, cpf: f.cpf, newCpf: f.newCpf, name: f.name, acceptTerms: f.acceptTerms, ...prova, ...(l.ok ? l.location : {}) });
    if (err) { setSending(false); setError(mensagemDe(err, 'Não foi possível ativar.')); if (err?.attemptsLeft === 0) setState('invalid'); return; }
    if (data?.accessToken) {
      apiService.auth.abrirSessao(data);
      await antifraudService.logRiskEvent('LOGIN_SUCCESS', data.user.id, { role: data.user.role, method: 'GOOGLE_ATIVACAO', locationCaptured: l.ok ? l.location : null }).catch(() => { });
      const aparelho = await antifraudService.checkDevice();
      if (aparelho.allowed) { navigate('/client/contracts'); return; }
      await apiService.auth.signOut();
    }
    setSending(false); setComGoogle(true); setState('done');
  };

  const input = 'w-full bg-z-cartao border border-z-campo-700 rounded-lg px-3 py-3 text-tinta text-base focus:border-acento-foco outline-none';
  return (
    <main data-tb-ctx={`acesso.ativacao.${state}`} className="min-h-screen bg-base-fundo text-tinta flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-z-poco-suave border border-z-divisoria rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-2"><h1 className="text-2xl font-bold text-acento-ouro">Tubarão Empréstimos</h1><TourHelpButton /></div>
        {state === 'loading' && <p className="text-z-secundario">Verificando convite…</p>}
        {state === 'invalid' && (
          <div className="space-y-3">
            <p>Este convite não é válido, expirou ou já foi usado.</p>
            <p className="text-z-secundario text-sm">Peça um novo link ao nosso atendimento. Se você já ativou, é só entrar.</p>
            <Link to="/login" className="block text-center rounded-lg bg-acento text-base-sobre-destaque font-semibold py-3">Entrar</Link>
          </div>
        )}
        {state === 'done' && (
          <div className="space-y-3">
            <p>Pronto! Sua conta foi ativada.</p>
            <p className="text-z-secundario text-sm">{comGoogle ? 'Na tela de entrada, use o botão do Google com a mesma conta para ver seus contratos e pagamentos.' : 'Entre com o e-mail e a senha que você acabou de criar para ver seus contratos e pagamentos.'}</p>
            <Link to="/login" className="block text-center rounded-lg bg-acento text-base-sobre-destaque font-semibold py-3">Entrar</Link>
          </div>
        )}
        {state === 'form' && info && (
          <form onSubmit={submit} className="space-y-4">
            <p>Olá, {info.firstName}! Para sua segurança, confirme alguns dados e escolha como quer entrar. Seus contratos e pagamentos continuam como estão.</p>
            <label className="block text-sm">4 últimos dígitos do seu telefone
              <input required inputMode="numeric" maxLength={4} pattern="\d{4}" className={input} value={f.phoneLast4} onChange={e => setF({ ...f, phoneLast4: e.target.value.replace(/\D/g, '') })} /></label>
            {info.needsCpf
              ? <label className="block text-sm">Seu CPF<input required inputMode="numeric" className={input} value={f.cpf} onChange={e => setF({ ...f, cpf: e.target.value })} /></label>
              : <label className="block text-sm">Seu CPF (opcional)<input inputMode="numeric" className={input} value={f.newCpf} onChange={e => setF({ ...f, newCpf: e.target.value })} /></label>}
            <label className="block text-sm">Nome completo<input autoComplete="name" className={input} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" required className="mt-1 w-5 h-5" checked={f.acceptTerms} onChange={e => setF({ ...f, acceptTerms: e.target.checked })} />
              <span><Termos /></span></label>
            <div className="space-y-2">
              {temGoogle && <h2 className="text-base font-semibold">Entrar com o Google</h2>}
              <BotaoGoogle finalidade="ATIVAR" onProva={ativarComGoogle} onDisponivel={setTemGoogle} ocupado={sending} travado={identificado ? undefined : `Preencha o telefone${info.needsCpf ? ', o CPF' : ''} e aceite os termos para liberar o botão.`} />
            </div>
            {temGoogle && <h2 className="border-t border-z-divisoria pt-4 text-base font-semibold">Ou criar uma senha</h2>}
            <label className="block text-sm">E-mail<input required type="email" autoComplete="email" className={input} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
            <label className="block text-sm">Crie uma senha (mínimo 8 caracteres)<input required type="password" minLength={8} autoComplete="new-password" className={input} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} /></label>
            {error && <p role="alert" className="text-sinal-red-400 text-sm">{error}</p>}
            <button disabled={sending} className="w-full rounded-lg bg-acento text-base-sobre-destaque font-semibold py-3 disabled:opacity-50">{sending ? 'Ativando…' : 'Ativar minha conta'}</button>
          </form>
        )}
      </div>
      <RodapePublico />
    </main>
  );
}
