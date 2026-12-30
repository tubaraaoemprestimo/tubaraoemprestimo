import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, AlertCircle } from 'lucide-react';
import { Button } from './Button';
import { Icone } from '../pages/auth/iconesLogin';
import { biometricService } from '../services/biometricService';
import { apiService } from '../services/apiService';
import { antifraudService } from '../services/antifraudService';

/**
 * Desbloqueio do app com a biometria do aparelho.
 * - Entrou nesta sessão (senha ou biometria)? Passa direto.
 * - Reabriu o app com a sessão salva e a biometria está ativada aqui? Pede a digital/rosto (um toque).
 * - Sem biometria ativada neste aparelho: passa direto (o convite para ativar aparece no login).
 * Nunca prende o cliente: sempre há "Entrar com senha".
 */
const verifiedKey = (id: string) => `biometric_verified_${id}`;
const IS_DEMO = import.meta.env.VITE_DEMO_MODE === 'true';

export const BiometricAccessGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const user = useMemo(() => apiService.auth.getUser() as any, []);
  const [state, setState] = useState<'checking' | 'locked' | 'open'>('checking');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (IS_DEMO || !user || user.role !== 'CLIENT' || sessionStorage.getItem(verifiedKey(user.id))) { setState('open'); return; }
    // Só pede biometria se ela está ativada neste aparelho para esta conta.
    let local: any = null;
    try { local = JSON.parse(localStorage.getItem('biometric_credential') || 'null'); } catch { /* ok */ }
    if (!local || local.userId !== user.id) { setState('open'); return; }
    biometricService.isPlatformAuthenticatorAvailable().then(ok => setState(ok ? 'locked' : 'open'));
  }, [user]);

  const unlock = async () => {
    setBusy(true); setError(null);
    // Mesma regra da entrada: o servidor só abre a sessão do cliente com a localização.
    const local = await antifraudService.requireLocation();
    const r = await biometricService.login(local.ok === true ? local.location : null, local.ok === true ? undefined : local.reason);
    setBusy(false);
    if (r.success && r.user?.id === user.id) { sessionStorage.setItem(verifiedKey(user.id), new Date().toISOString()); setState('open'); return; }
    if (r.success) { window.location.reload(); return; } // entrou em outra conta deste aparelho
    setError(r.error || 'Não foi possível confirmar. Tente de novo ou entre com a senha.');
  };

  const usePassword = async () => { await apiService.auth.signOut(); navigate('/login'); };

  if (state === 'open') return <>{children}</>;
  if (state === 'checking') {
    return (
      <div className="min-h-screen bg-base-fundo flex items-center justify-center">
        <Loader2 size={32} className="text-acento-marca animate-spin" />
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-base-fundo flex items-center justify-center p-6">
      <div className="w-full max-w-sm text-center">
        <button onClick={unlock} disabled={busy} aria-label="Desbloquear com digital, reconhecimento facial ou PIN do aparelho"
          className="w-28 h-28 rounded-full bg-acento-ouro/10 border border-acento-ouro/40 flex items-center justify-center mx-auto mb-6 active:scale-95 transition-transform">
          {busy ? <Loader2 size={44} className="text-acento-marca animate-spin" /> : <Icone nome="biometria" tamanho={52} className="text-acento-marca" />}
        </button>
        <h2 className="text-tinta text-2xl font-bold mb-2">Olá{user?.name ? `, ${String(user.name).split(' ')[0]}` : ''}!</h2>
        <p className="text-z-secundario text-sm mb-6">Toque e confirme com a digital, o reconhecimento facial ou o PIN do aparelho.</p>
        {error && (
          <div className="flex items-center gap-2 text-sinal-red-400 text-sm bg-sinal-red-900/10 p-3 rounded-lg border border-sinal-red-900/50 mb-4 text-left">
            <AlertCircle size={16} className="flex-shrink-0" /> {error}
          </div>
        )}
        <Button className="w-full py-4 font-bold" onClick={unlock} isLoading={busy}>
          <Icone nome="biometria" tamanho={20} className="" /> Desbloquear
        </Button>
        <button onClick={usePassword} className="w-full text-z-apagado hover:text-tinta text-sm py-3 mt-2">Entrar com senha</button>
      </div>
    </div>
  );
};

export default BiometricAccessGate;
