import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, ScanFace, AlertCircle, Mail, Loader2, CheckCircle2, X, Fingerprint, MapPin } from 'lucide-react';
import { Button } from '../../components/Button';
import { apiService } from '../../services/apiService';
import { memoria } from '../../services/conexao';
import { destino } from '../../services/destino';
import { InstallPwaButton } from '../../components/InstallPwaButton';
import { biometricService } from '../../services/biometricService';
import { antifraudService } from '../../services/antifraudService';
import { locationTrackingService } from '../../services/locationTrackingService';
import { TourHelpButton } from '../../components/tour';
import { escolherTema, useTema } from '../../tema/controlador';
import { EntradaGoogle } from '../../components/google/EntradaGoogle';
import { RodapePublico } from '../../components/RodapePublico';
import { Icone } from './iconesLogin';
import './login.css';

const fotografia = new URL('../../assets/login/tubarao-rubi.png', import.meta.url).href;
const marca = new URL('../../assets/login/logo-original.png', import.meta.url).href;

export const Login: React.FC = () => {
  const navigate = useNavigate();
  const IS_DEMO = import.meta.env.VITE_DEMO_MODE === 'true';
  const [formData, setFormData] = useState({ identifier: '', password: '' });
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const claro = useTema() === 'branco';
  const [loading, setLoading] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricHasCredential, setBiometricHasCredential] = useState(false);
  // Depois do login com senha: oferecer ativar a biometria do aparelho (um toque).
  const [offerBio, setOfferBio] = useState<null | { user: any; go: string }>(null);
  const [bioActivating, setBioActivating] = useState(false);
  const [bioActivateError, setBioActivateError] = useState<string | null>(null);
  // 📍 Localização obrigatória para clientes entrarem
  const [locationBlocked, setLocationBlocked] = useState<null | 'unsupported' | 'denied' | 'unavailable' | 'timeout' | 'server'>(null);

  const LOCATION_MESSAGES: Record<string, string> = {
    denied: 'Você bloqueou a localização. Libere a permissão de localização e toque em Entrar de novo.',
    unavailable: 'Não conseguimos pegar sua localização. Ligue o GPS (Localização) do celular e toque em Entrar de novo.',
    timeout: 'A localização demorou para responder. Ligue o GPS, vá para perto de uma janela e toque em Entrar de novo.',
    unsupported: 'Este navegador não informa localização. Use o Chrome (Android) ou o Safari (iPhone).',
    server: 'Para entrar, ligue a Localização (GPS) do celular e permita a localização para o app.',
  };

  const getRequiredLocation = async (): Promise<{ location: { latitude: number; longitude: number; accuracy: number } | null; reason?: string }> => {
    if (IS_DEMO) return { location: null };
    const r = await antifraudService.requireLocation();
    if (r.ok === true) { setLocationBlocked(null); return { location: r.location }; }
    return { location: null, reason: r.reason };
  };

  const showLocationBlock = (reason?: string) => {
    const key = (reason as any) || 'server';
    setLocationBlocked(key);
    setError(LOCATION_MESSAGES[key] || LOCATION_MESSAGES.server);
  };

  // Modal Esqueceu Senha
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [emailConfirmed, setEmailConfirmed] = useState(false);

  useEffect(() => {
    // Detectar se veio da confirmação de email
    const hash = window.location.hash;
    if (hash.includes('confirmed=true')) {
      setEmailConfirmed(true);
      // Limpar URL
      window.history.replaceState(null, '', window.location.pathname + '#/login');
    }

    // Verificar suporte a biometria
    const checkBiometric = async () => {
      biometricService.purgeLegacyPasswords();
      const supported = await biometricService.isPlatformAuthenticatorAvailable();
      setBiometricAvailable(supported);
      if (supported) {
        const hasLocal = biometricService.hasLocalCredential();
        setBiometricHasCredential(hasLocal);
      }
    };
    checkBiometric();

    // Limpar sessão para fresh login (skip em DEMO)
    if (!IS_DEMO) {
      apiService.auth.signOut();
      // Saiu de uma conta: imagens e telas dela ainda estão na memória desta página. A próxima pessoa começa com a página limpa.
      if (memoria.usada) window.location.reload();
    }
  }, [IS_DEMO]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.identifier || !formData.password) {
      setError("Preencha todos os campos.");
      return;
    }
    await performLogin(formData);
  };

  /** Depois que o servidor abriu a sessão, por senha ou por Google: registro, conferência do aparelho, convite da biometria e destino. */
  const concluirEntrada = async (user: any, method: string, locationData: unknown) => {
    // Antifraud Log com localização capturada (skip em DEMO)
    if (!IS_DEMO) {
      await antifraudService.logRiskEvent('LOGIN_SUCCESS', user.id, {
        role: user.role,
        method: method,
        locationCaptured: locationData
      });
    }

    // Verificação de dispositivo (limite 2 por usuário) (skip em DEMO)
    if (!IS_DEMO && user.role !== 'ADMIN') {
      const deviceCheck = await antifraudService.checkDevice();
      if (!deviceCheck.allowed) {
        setError(deviceCheck.message || 'Acesso bloqueado por segurança do dispositivo.');
        apiService.auth.signOut();
        setLoading(false);
        return;
      }
    }

    // 🔐 Biometria do aparelho: oferecer ativar (cliente, celular com digital/rosto, ainda não ativada aqui)
    if (!IS_DEMO && biometricAvailable && user.role !== 'ADMIN') {
      const active = await biometricService.isActiveHere(user.id).catch(() => false);
      let skipped = false;
      try { skipped = localStorage.getItem(`bio_offer_skip_${user.id}`) === '1'; } catch { /* ok */ }
      if (!active && !skipped) {
        if (!IS_DEMO) locationTrackingService.captureAndSave().catch(() => { });
        setOfferBio({ user: user, go: destino.tomar('CLIENT') || '/client/dashboard' });
        return;
      }
      if (active) sessionStorage.setItem(`biometric_verified_${user.id}`, new Date().toISOString());
    }

    if (user.role === 'ADMIN') {
      navigate(destino.tomar('ADMIN') || '/admin');
    } else {
      // Salvar localização do cliente após login (background) (skip em DEMO)
      if (!IS_DEMO) {
        locationTrackingService.captureAndSave().catch(() => { });
      }
      navigate(destino.tomar('CLIENT') || '/client/dashboard');
    }
  };

  const performLogin = async (creds: any) => {
    setLoading(true);
    setError(null);

    // Captura localização ANTES do login: o servidor barra cliente sem GPS (admin passa).
    const { location: locationData, reason: locationReason } = await getRequiredLocation();

    try {
      const result = await apiService.auth.signIn({ ...creds, location: locationData, locationError: locationReason }) as any;
      if (!result.user && (result.error as any)?.code === 'LOCATION_REQUIRED') {
        showLocationBlock(locationReason);
        return;
      }
      if (result.user) {
        await concluirEntrada(result.user, creds.identifier === 'admin' ? 'PASSWORD_ADMIN' : 'PASSWORD_CLIENT', locationData);
      } else {
        // Tratar erros específicos
        const errMsg = result.error?.message || '';
        const errCode = result.error?.code || '';

        if (errCode === 'DEVICE_BLOCKED') {
          setError(errMsg);
        } else {
          // Antifraud Log - Failed Attempt (skip em DEMO)
          if (!IS_DEMO) {
            await antifraudService.logRiskEvent('LOGIN_FAILED', undefined, {
              identifier: creds.identifier,
              reason: errMsg || 'Invalid Credentials',
              locationCaptured: locationData
            });
          }
          setError('Credenciais inválidas.');
        }
      }
    } catch (error) {
      console.error(error);
      setError('Erro ao fazer login. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };


  // Entrar com a biometria do aparelho: o servidor confere a assinatura e devolve a sessão.
  const handleFaceIDLogin = async () => {
    if (!biometricAvailable) {
      setError('Este aparelho não tem digital ou rosto configurado. Ative nos ajustes do celular ou entre com a senha.');
      return;
    }
    setIsScanning(true);
    setError(null);
    const { location: bioLocation, reason: bioLocationReason } = await getRequiredLocation();
    const result = await biometricService.login(bioLocation, bioLocationReason);
    if (!result.success && result.locationRequired) {
      setIsScanning(false);
      showLocationBlock(bioLocationReason);
      return;
    }
    if (!result.success || !result.user) {
      setIsScanning(false);
      if (!IS_DEMO) antifraudService.logRiskEvent('BIOMETRIC_FAILED', undefined, { flow: 'LOGIN_BIOMETRIC_BUTTON', reason: result.error || 'auth_failed' }).catch(() => { });
      setBiometricHasCredential(biometricService.hasLocalCredential());
      setError(result.needsPassword
        ? 'Biometria ainda não ativada neste aparelho. Entre com email e senha uma vez — depois é só a digital ou o rosto.'
        : result.error || 'Não foi possível entrar com a biometria. Use a senha.');
      return;
    }
    const user = result.user;
    if (!IS_DEMO) {
      antifraudService.logRiskEvent('LOGIN_SUCCESS', user.id, { role: user.role, method: 'BIOMETRIC' }).catch(() => { });
      if (user.role !== 'ADMIN') {
        const deviceCheck = await antifraudService.checkDevice();
        if (!deviceCheck.allowed) {
          setIsScanning(false);
          setError(deviceCheck.message || 'Acesso bloqueado por segurança do dispositivo.');
          apiService.auth.signOut();
          return;
        }
        locationTrackingService.captureAndSave().catch(() => { });
      }
    }
    sessionStorage.setItem(`biometric_verified_${user.id}`, new Date().toISOString());
    setIsScanning(false);
    navigate(destino.tomar(user.role) || (user.role === 'ADMIN' ? '/admin' : '/client/dashboard'));
  };

  const finishBioOffer = (activated: boolean) => {
    if (!offerBio) return;
    const { user, go } = offerBio;
    if (activated) sessionStorage.setItem(`biometric_verified_${user.id}`, new Date().toISOString());
    else { try { localStorage.setItem(`bio_offer_skip_${user.id}`, '1'); } catch { /* ok */ } }
    setOfferBio(null);
    navigate(go);
  };

  const activateBio = async () => {
    if (!offerBio) return;
    setBioActivating(true);
    setBioActivateError(null);
    const r = await biometricService.activate(offerBio.user);
    setBioActivating(false);
    if (r.success) {
      setBiometricHasCredential(true);
      if (!IS_DEMO) antifraudService.logRiskEvent('BIOMETRIC_REGISTER_SUCCESS', offerBio.user.id, { flow: 'LOGIN_OFFER' }).catch(() => { });
      finishBioOffer(true);
    } else {
      setBioActivateError(r.error || 'Não foi possível ativar agora.');
    }
  };

  const handleForgotPassword = async () => {
    if (!resetEmail) {
      setResetError('Digite seu email.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail.trim())) {
      setResetError('Digite um email válido.');
      return;
    }

    setResetLoading(true);
    setResetError(null);

    const result = await apiService.resetPassword(resetEmail);

    setResetLoading(false);

    // apiService devolve { data, error } (não { success })
    if (!result.error) {
      setResetSuccess(true);
    } else {
      setResetError(result.error?.error || 'Não foi possível enviar agora. Tente de novo em instantes.');
    }
  };

  const closeForgotPasswordModal = () => {
    setForgotPasswordOpen(false);
    setResetEmail('');
    setResetSuccess(false);
    setResetError(null);
  };

  return (
    <div data-ui="access" className={claro ? 'tbl tbl-claro' : 'tbl'}>
      {isScanning && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center animate-in fade-in">
          <div className="relative w-64 h-64 border-2 border-z-divisoria rounded-full flex items-center justify-center overflow-hidden mb-8">
            {/* Scanning Laser */}
            <div className="absolute top-0 left-0 w-full h-1 bg-acento shadow-[0_0_15px_#D4AF37] animate-[scan_2s_ease-in-out_infinite]"></div>

            {/* Grid Overlay */}
            <div className="absolute inset-0 bg-[linear-gradient(rgba(212,175,55,0.1)_1px,transparent_1px),linear-gradient(90deg,rgba(212,175,55,0.1)_1px,transparent_1px)] bg-[size:20px_20px]"></div>

            <Fingerprint size={120} className="text-[#D4AF37]/50 animate-pulse" />

            {/* Face Corners */}
            <div className="absolute top-8 left-8 w-8 h-8 border-t-2 border-l-2 border-acento-ouro rounded-tl-xl"></div>
            <div className="absolute top-8 right-8 w-8 h-8 border-t-2 border-r-2 border-acento-ouro rounded-tr-xl"></div>
            <div className="absolute bottom-8 left-8 w-8 h-8 border-b-2 border-l-2 border-acento-ouro rounded-bl-xl"></div>
            <div className="absolute bottom-8 right-8 w-8 h-8 border-b-2 border-r-2 border-acento-ouro rounded-br-xl"></div>
          </div>
          <h2 className="text-xl font-bold text-[#D4AF37] tracking-widest animate-pulse">VERIFICANDO BIOMETRIA...</h2>
          <p className="text-zinc-500 text-sm mt-3">Use Face ID ou impressão digital</p>
          <button
            onClick={() => setIsScanning(false)}
            className="mt-6 text-zinc-500 hover:text-white text-sm"
          >
            Cancelar
          </button>
        </div>
      )}

      <div className="tbl-tela">
        <div className="tbl-mar" aria-hidden="true"><img src={fotografia} alt="" width={1942} height={809} draggable={false} /></div>
        <header className="tbl-topo">
          <svg className="tbl-marca" viewBox="43 79 550 269" role="img" aria-label="Tubarão Empréstimo"><image href={marca} width="632" height="395" /></svg>
          <nav className="tbl-atalhos" aria-label="Atalhos">
            <div data-tb-tour="acesso.entrar.instalar">
              <InstallPwaButton className="tbl-b tbl-instalar"><Icone nome="baixar" /><span>Instalar<span className="tbl-app"> app</span></span></InstallPwaButton>
            </div>
            <TourHelpButton className="tbl-b tbl-utilidade tbl-ajuda"><Icone nome="ajuda" /><span>Ajuda</span></TourHelpButton>
            <span className="tbl-risco" />
            <button type="button" className="tbl-b tbl-utilidade tbl-tema" title={claro ? 'Usar tema escuro' : 'Usar tema claro'} aria-label={claro ? 'Usar tema escuro' : 'Usar tema claro'} onMouseDown={e => e.preventDefault()} onClick={() => escolherTema(claro ? 'preto' : 'branco')}>
              <Icone nome={claro ? 'lua' : 'sol'} />
            </button>
          </nav>
        </header>

        <main className="tbl-centro">
          <section data-ui="access-card" className="tbl-cartao" aria-labelledby="entrada-titulo">
            <div className="tbl-abertura">
              <h1 id="entrada-titulo" className="tbl-titulo">Acesse sua conta</h1>
              <p>Consulte seus contratos, parcelas e pagamentos.</p>
            </div>

            {(emailConfirmed || error || locationBlocked) && <div className="tbl-aviso">
              {emailConfirmed && (
                <div className="flex items-center gap-3 p-4 bg-sinal-green-900/20 border border-green-500/30 rounded-xl animate-in fade-in">
                  <CheckCircle2 size={20} className="text-sinal-green-400 flex-shrink-0" />
                  <p className="text-sinal-green-300 text-sm font-medium">Email confirmado com sucesso! Agora faça login para acessar os serviços.</p>
                </div>
              )}
              {locationBlocked ? (
                <div className="p-4 rounded-xl border border-blue-500/40 bg-sinal-blue-900/15 space-y-2">
                  <p className="text-sinal-blue-300 font-bold text-sm flex items-center gap-2">
                    <MapPin size={16} /> Localização obrigatória para entrar
                  </p>
                  <p className="text-z-tinta-300 text-sm">{LOCATION_MESSAGES[locationBlocked]}</p>
                  <div className="text-z-secundario text-xs space-y-1">
                    <p><strong className="text-z-tinta-300">Android:</strong> ligue a Localização no painel de cima do celular. No Chrome, toque no cadeado 🔒 ao lado do endereço → Permissões → Localização.</p>
                    <p><strong className="text-z-tinta-300">iPhone:</strong> Ajustes → Privacidade e Segurança → Serviços de Localização → ligado. No Safari, toque em "aA" → Ajustes do Site → Localização → Permitir.</p>
                  </div>
                </div>
              ) : error && (
                <div role="alert" className="flex items-center gap-2 text-sinal-red-500 text-sm bg-sinal-red-900/10 p-3 rounded-lg border border-sinal-red-900/50">
                  <AlertCircle size={16} className="flex-shrink-0" /> {error}
                </div>
              )}
            </div>}

            <form onSubmit={handleSubmit} className="tbl-campos">
              <div className="tbl-grupo">
                <label className="tbl-rotulo" htmlFor="entrada-email">E-mail</label>
                <div className="tbl-caixa">
                  <Icone nome="envelope" />
                  <input id="entrada-email" className="tbl-campo" type="email" autoComplete="username" placeholder="seu@email.com" value={formData.identifier} onChange={(e) => setFormData({ ...formData, identifier: e.target.value })} />
                </div>
              </div>
              <div className="tbl-grupo">
                <div className="tbl-linha">
                  <label className="tbl-rotulo" htmlFor="entrada-senha">Senha</label>
                  <button type="button" data-tb-tour="acesso.entrar.senha" onClick={() => setForgotPasswordOpen(true)} className="tbl-b tbl-link tbl-esqueci">Esqueci minha senha</button>
                </div>
                <div className="tbl-caixa">
                  <Icone nome="cadeado" />
                  <input id="entrada-senha" className="tbl-campo" type={mostrarSenha ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="Digite sua senha" value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} />
                  <button type="button" className="tbl-b tbl-olho" title={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'} aria-label={mostrarSenha ? 'Ocultar senha' : 'Mostrar senha'} onMouseDown={e => e.preventDefault()} onClick={() => setMostrarSenha(v => !v)}>
                    <Icone nome={mostrarSenha ? 'olhoFechado' : 'olho'} />
                  </button>
                </div>
              </div>
              <div className="tbl-acoes">
                <button type="submit" className="tbl-b tbl-entrar" disabled={loading} aria-busy={loading}>
                  {loading ? <><Loader2 size={20} className="animate-spin" aria-hidden="true" /><span className="sr-only">Entrando</span></> : 'Entrar'}
                </button>
                {/* Um toque para quem já ativou a biometria neste aparelho; para os outros, explica como ativar. */}
                {biometricAvailable && (
                  <button type="button" onClick={handleFaceIDLogin} className="tbl-b tbl-digital" title="Entrar com biometria" aria-label="Entrar com biometria"><Icone nome="digital" /></button>
                )}
              </div>
            </form>

            {!IS_DEMO && <div data-tb-tour="acesso.entrar.google" className="tbl-google"><EntradaGoogle texto="continue_with" branco divisorClasse="tbl-divisor" onErro={m => { setLocationBlocked(null); setError(m); }} onEsqueci={email => { setResetEmail(email); setForgotPasswordOpen(true); }} onEntrou={(user, local) => concluirEntrada(user, 'GOOGLE', local)} /></div>}

            <p data-tb-tour="acesso.entrar.cadastro" className="tbl-cadastro">
              Ainda não tem conta? <button type="button" onClick={() => navigate('/register')} className="tbl-b tbl-link">Cadastre-se</button>
            </p>
          </section>
        </main>
        <RodapePublico />
      </div>

      <style>{`
        @keyframes scan {
            0% { top: 0%; opacity: 0.5; }
            50% { top: 100%; opacity: 1; }
            100% { top: 0%; opacity: 0.5; }
        }
      `}</style>

      {/* Modal Esqueceu Senha */}
      {forgotPasswordOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-tinta flex items-center gap-2">
                <Mail className="text-acento-marca" size={24} /> Recuperar Senha
              </h2>
              <button onClick={closeForgotPasswordModal} className="text-z-apagado hover:text-tinta">
                <X size={24} />
              </button>
            </div>

            {resetSuccess ? (
              <div className="text-center py-8">
                <div className="w-16 h-16 rounded-full bg-sinal-green-900/20 border border-sinal-green-700 flex items-center justify-center mx-auto mb-4">
                  <CheckCircle2 size={32} className="text-sinal-green-500" />
                </div>
                <h3 className="text-lg font-bold text-tinta mb-2">Email Enviado!</h3>
                <p className="text-z-secundario text-sm mb-6">
                  Se o email estiver cadastrado, o link chega em instantes. Veja também a caixa de Spam e Promoções. O link vale 1 hora e funciona uma vez.
                </p>
                <Button onClick={closeForgotPasswordModal} className="w-full">
                  Voltar ao Login
                </Button>
              </div>
            ) : (
              <>
                <p className="text-z-secundario text-sm mb-6">
                  Digite seu email para receber um link de recuperação de senha.
                </p>

                <div className="space-y-4">
                  <div className="relative">
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-z-apagado">
                      <Mail size={20} />
                    </div>
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="Seu email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-xl py-4 pl-12 pr-4 text-tinta placeholder:text-z-sutil focus:outline-none focus:border-acento-foco focus:ring-1 focus:ring-acento-foco transition-all"
                    />
                  </div>

                  {resetError && (
                    <div className="flex items-center gap-2 text-sinal-red-500 text-sm bg-sinal-red-900/10 p-3 rounded-lg border border-sinal-red-900/50">
                      <AlertCircle size={16} /> {resetError}
                    </div>
                  )}

                  <Button
                    onClick={handleForgotPassword}
                    isLoading={resetLoading}
                    className="w-full py-4"
                  >
                    {resetLoading ? (
                      <>
                        <Loader2 className="animate-spin mr-2" size={20} /> Enviando...
                      </>
                    ) : (
                      'Enviar Email de Recuperação'
                    )}
                  </Button>

                  <button
                    onClick={closeForgotPasswordModal}
                    className="w-full text-z-apagado hover:text-tinta text-sm py-2 transition-colors"
                  >
                    Voltar ao Login
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Convite: ativar a biometria do aparelho (aparece uma vez, logo depois do login com senha) */}
      {offerBio && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-end sm:items-center justify-center z-50 p-4 animate-in fade-in">
          <div className="bg-z-cartao border border-z-divisoria rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in slide-in-from-bottom-4 duration-300">
            <div className="text-center">
              <div className="w-20 h-20 rounded-full bg-acento-ouro/10 border border-acento-ouro/30 flex items-center justify-center mx-auto mb-4">
                {/iPhone|iPad|Mac/i.test(navigator.userAgent) ? <ScanFace size={40} className="text-acento-marca" /> : <Fingerprint size={40} className="text-acento-marca" />}
              </div>
              <h2 className="text-xl font-bold text-tinta mb-2">Entrar só com a biometria?</h2>
              <p className="text-z-secundario text-sm mb-6">
                Use a mesma digital ou o rosto que você já usa para desbloquear o celular.
                Nas próximas vezes é só tocar no ícone — sem digitar senha.
              </p>
            </div>
            {bioActivateError && (
              <div className="flex items-center gap-2 text-sinal-red-400 text-sm bg-sinal-red-900/10 p-3 rounded-lg border border-sinal-red-900/50 mb-4">
                <AlertCircle size={16} className="flex-shrink-0" /> {bioActivateError}
              </div>
            )}
            <Button onClick={activateBio} isLoading={bioActivating} className="w-full py-4 bg-acento hover:bg-acento-fff176 text-base-sobre-destaque font-bold">
              {bioActivating ? <><Loader2 className="animate-spin mr-2" size={20} /> Aguardando o celular...</> : <><ShieldCheck size={20} className="mr-2" /> Ativar biometria</>}
            </Button>
            <button onClick={() => finishBioOffer(false)} className="w-full text-z-apagado hover:text-tinta text-sm py-3 mt-1 transition-colors">
              Agora não
            </button>
          </div>
        </div>
      )}
    </div>
  );
};