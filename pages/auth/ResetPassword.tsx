/**
 * 🔑 Página de Redefinir Senha
 * O usuário chega aqui pelo link do email de recuperação (?token=<jwt>).
 * Envia o token + nova senha pro backend (POST /auth/reset-password).
 */
import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Lock, ArrowRight, ShieldCheck, Eye, EyeOff, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';
import { TourHelpButton } from '../../components/tour';
import { SeletorDeTema } from '../../components/SeletorDeTema';

const ResetPassword: React.FC = () => {
    const navigate = useNavigate();
    const { addToast } = useToast();
    const [searchParams] = useSearchParams();
    const token = searchParams.get('token') || '';

    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState(false);
    const [error, setError] = useState('');

    const handleResetPassword = async (e: React.FormEvent) => {
        e.preventDefault();

        if (newPassword.length < 6) {
            setError('A senha deve ter pelo menos 6 caracteres.');
            return;
        }

        if (newPassword !== confirmPassword) {
            setError('As senhas não conferem.');
            return;
        }

        setLoading(true);
        setError('');

        try {
            const { error: resetError } = await api.post('/auth/reset-password', { token, newPassword });

            if (resetError) {
                setError(resetError?.error || 'Erro ao redefinir senha. Tente novamente.');
                return;
            }

            setSuccess(true);
            addToast('Senha redefinida com sucesso!', 'success');
        } catch (err: any) {
            setError('Erro ao redefinir senha. Tente solicitar um novo link.');
        } finally {
            setLoading(false);
        }
    };

    // Tela de sucesso
    if (success) {
        return (
            <div data-tb-ctx="acesso.nova-senha.concluida" data-ui="access" className="min-h-screen bg-base-fundo flex items-center justify-center p-4">
                <div className="w-full max-w-md text-center">
                    <div className="w-24 h-24 mx-auto mb-6 bg-gradient-to-br from-sinal-green-500 to-sinal-emerald-600 rounded-full flex items-center justify-center shadow-[0_0_60px_rgba(34,197,94,0.3)]">
                        <CheckCircle2 size={48} className="text-white" />
                    </div>
                    <h1 className="text-3xl font-bold text-tinta mb-3">Senha Redefinida!</h1>
                    <p className="text-z-secundario mb-8">
                        Sua senha foi alterada com sucesso. Faça login com a nova senha.
                    </p>
                    <Button
                        onClick={() => navigate('/login')}
                        className="w-full bg-acento text-base-sobre-destaque py-3 text-lg font-bold"
                    >
                        <ArrowRight size={20} className="mr-2" /> Ir para Login
                    </Button>
                    <TourHelpButton text className="mt-3" />
                    <SeletorDeTema className="tbr-canto" />
                </div>
            </div>
        );
    }

    // Sem token na URL — link inválido, nem tenta mostrar o form
    if (!token) {
        return (
            <div data-tb-ctx="acesso.nova-senha.link" data-ui="access" className="min-h-screen bg-base-fundo flex items-center justify-center p-4">
                <div className="w-full max-w-md text-center">
                    <div className="w-24 h-24 mx-auto mb-6 bg-gradient-to-br from-sinal-red-500 to-sinal-red-700 rounded-full flex items-center justify-center shadow-[0_0_60px_rgba(239,68,68,0.3)]">
                        <AlertCircle size={48} className="text-white" />
                    </div>
                    <h1 className="text-2xl font-bold text-tinta mb-3">Link Inválido</h1>
                    <p className="text-z-secundario mb-6">
                        Este link de recuperação está incompleto ou é inválido.
                        Solicite um novo link na tela de login.
                    </p>
                    <Button
                        onClick={() => navigate('/login')}
                        className="w-full bg-acento text-base-sobre-destaque py-3"
                    >
                        Voltar ao Login
                    </Button>
                    <TourHelpButton text className="mt-3" />
                    <SeletorDeTema className="tbr-canto" />
                </div>
            </div>
        );
    }

    return (
        <div data-tb-ctx="acesso.nova-senha.formulario" data-ui="access" className="min-h-screen bg-base-fundo flex items-center justify-center p-4">
            <div className="w-full max-w-md">
                {/* Header */}
                <div className="text-center mb-8">
                    <div className="w-20 h-20 mx-auto mb-4 bg-gradient-to-br from-acento to-acento-b8860b rounded-2xl flex items-center justify-center shadow-[0_0_40px_rgba(212,175,55,0.3)]">
                        <ShieldCheck size={36} className="text-base-sobre-destaque" />
                    </div>
                    <h1 className="text-2xl font-bold text-tinta mb-1">Nova Senha</h1>
                    <p className="text-z-secundario text-sm">Defina sua nova senha de acesso</p>
                    <TourHelpButton text className="mt-2" />
                    <SeletorDeTema className="tbr-canto" />
                </div>

                {/* Formulário */}
                <form onSubmit={handleResetPassword} className="space-y-4">
                    {/* Nova Senha */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Nova Senha *</label>
                        <div className="relative">
                            <Lock size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={newPassword}
                                onChange={e => { setNewPassword(e.target.value); setError(''); }}
                                placeholder="Mínimo 6 caracteres"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-12 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-z-apagado hover:text-z-tinta-300"
                            >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                    </div>

                    {/* Confirmar Senha */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Confirmar Nova Senha *</label>
                        <div className="relative">
                            <Lock size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                value={confirmPassword}
                                onChange={e => { setConfirmPassword(e.target.value); setError(''); }}
                                placeholder="Repita a nova senha"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                        </div>
                    </div>

                    {/* Erro */}
                    {error && (
                        <div className="flex items-center gap-2 text-sinal-red-500 text-sm bg-sinal-red-900/10 p-3 rounded-lg border border-sinal-red-900/50">
                            <AlertCircle size={16} /> {error}
                        </div>
                    )}

                    {/* Botão */}
                    <Button
                        type="submit"
                        isLoading={loading}
                        className="w-full bg-gradient-to-r from-acento to-acento-b8860b text-base-sobre-destaque py-3 text-lg font-bold"
                    >
                        {loading ? (
                            <><Loader2 size={20} className="animate-spin mr-2" /> Salvando...</>
                        ) : (
                            <><Lock size={20} className="mr-2" /> Redefinir Senha</>
                        )}
                    </Button>
                </form>

                <div className="mt-6 p-4 bg-z-cartao/50 border border-z-divisoria rounded-xl">
                    <p className="text-z-apagado text-xs text-center">
                        🔒 Sua nova senha será criptografada. Não compartilhe com ninguém.
                    </p>
                </div>
            </div>
        </div>
    );
};

export default ResetPassword;
