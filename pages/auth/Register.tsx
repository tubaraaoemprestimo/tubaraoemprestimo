/**
 * 📝 Página de Registro
 * O cliente precisa criar uma conta antes de solicitar qualquer serviço.
 * Após o registro, um email de confirmação é enviado.
 */
import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { User, Mail, Lock, ArrowRight, ShieldCheck, Eye, EyeOff, Loader2, Phone } from 'lucide-react';
import { Button } from '../../components/Button';
import { Logo } from '../../components/Logo';
import { apiService } from '../../services/apiService';
import { antifraudService } from '../../services/antifraudService';
import { useToast } from '../../components/Toast';
import { UserRole } from '../../types';
import { TourHelpButton } from '../../components/tour';
import { SeletorDeTema } from '../../components/SeletorDeTema';
import { EntradaGoogle } from '../../components/google/EntradaGoogle';
import { RodapePublico } from '../../components/RodapePublico';
import { FotoEscolhida, FotoNoCadastro } from '../../components/foto/FotoNoCadastro';
import { enviarFoto, FOTO_NAO_SALVA } from '../../services/foto';

const Register: React.FC = () => {
    const navigate = useNavigate();
    const { addToast } = useToast();

    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [referralCode, setReferralCode] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [foto, setFoto] = useState<FotoEscolhida>(null); // só na memória até a conta existir e a sessão abrir

    const formatPhone = (value: string) => {
        const digits = value.replace(/\D/g, '');
        if (digits.length <= 2) return `(${digits}`;
        if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
        return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
    };

    const handleRegister = async (e: React.FormEvent) => {
        e.preventDefault();

        if (!name.trim()) {
            addToast('Informe seu nome completo.', 'warning');
            return;
        }

        if (!email.trim() || !email.includes('@')) {
            addToast('Informe um email válido.', 'warning');
            return;
        }

        if (!phone || phone.replace(/\D/g, '').length < 10) {
            addToast('Informe seu WhatsApp.', 'warning');
            return;
        }

        if (password.length < 6) {
            addToast('A senha deve ter pelo menos 6 caracteres.', 'warning');
            return;
        }

        if (password !== confirmPassword) {
            addToast('As senhas não conferem.', 'warning');
            return;
        }

        setLoading(true);
        try {
            const cleanPhone = phone.replace(/\D/g, '');
            const { data, error } = await apiService.auth.signUp({
                email,
                password,
                name,
                phone: cleanPhone,
                referralCode
            });

            if (error) {
                const errObj = error as any;
                const errMsg = errObj?.error || errObj?.message || '';

                if (errMsg.includes('already') || errMsg.includes('exists') || errMsg.includes('cadastrado')) {
                    addToast('Este email já está cadastrado. Faça login.', 'error');
                } else {
                    addToast(errMsg ? `Erro ao cadastrar: ${errMsg}` : 'Erro ao cadastrar. Tente novamente.', 'error');
                }
                return;
            }

            // Login automatico apos cadastro - redireciona direto para o app
            addToast('Cadastro realizado com sucesso!', 'success');

            try {
                const loc = await antifraudService.requireLocation();
                const loginResult = await apiService.auth.signIn({
                    identifier: email,
                    password,
                    location: loc.ok === true ? loc.location : null,
                    locationError: loc.ok === true ? undefined : loc.reason,
                }) as any;
                if (loginResult.user) {
                    if (foto && await enviarFoto(foto.recorte, loginResult.user.id)) addToast(FOTO_NAO_SALVA, 'warning');
                    navigate('/client/dashboard');
                    return;
                }
            } catch {
                // Se auto-login falhar, vai para tela de login
            }

            // Fallback: redireciona para login
            if (foto) addToast('Entre na sua conta e adicione a foto em Meu Perfil.', 'info');
            navigate('/login');
        } catch (error: any) {
            addToast('Erro ao criar conta. Tente novamente.', 'error');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div data-ui="access" className="min-h-screen bg-base-fundo flex flex-col items-center justify-center p-4">
            <div data-ui="access-card" className="w-full max-w-md">
                {/* Logo */}
                <div className="text-center mb-8">
                    <div className="w-20 h-20 mx-auto mb-4 bg-gradient-to-br from-acento to-acento-b8860b rounded-2xl flex items-center justify-center shadow-[0_0_40px_rgba(212,175,55,0.3)]">
                        <ShieldCheck size={36} className="text-base-sobre-destaque" />
                    </div>
                    <h1 className="text-2xl font-bold text-tinta mb-1">Criar Conta</h1>
                    <p className="text-z-secundario text-sm">Cadastre-se para solicitar empréstimos e serviços</p>
                    <TourHelpButton text className="mt-2" />
                    <SeletorDeTema className="tbr-canto" />
                </div>

                {/* Google: o caminho mais curto vem primeiro */}
                {import.meta.env.VITE_DEMO_MODE !== 'true' && <div data-tb-tour="acesso.cadastro.google"><EntradaGoogle texto="signup_with" divisor="depois" onErro={m => m && addToast(m, 'error')} onEntrou={async (user, local, novo) => {
                    await antifraudService.logRiskEvent('LOGIN_SUCCESS', user.id, { role: user.role, method: 'GOOGLE', locationCaptured: local }).catch(() => { });
                    const aparelho = await antifraudService.checkDevice();
                    if (!aparelho.allowed) { addToast(aparelho.message || 'Acesso bloqueado por segurança do dispositivo.', 'error'); await apiService.auth.signOut(); return; }
                    addToast(novo ? 'Cadastro realizado com sucesso!' : 'Você já tinha cadastro. Bem-vindo de volta!', 'success');
                    navigate('/client/dashboard');
                }} /></div>}

                {/* Formulário */}
                <form onSubmit={handleRegister} className="space-y-4">
                    <div data-tb-tour="acesso.cadastro.foto"><FotoNoCadastro nome={name} foto={foto} onMudar={setFoto} /></div>

                    {/* Nome */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Nome Completo *</label>
                        <div className="relative">
                            <User size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                autoComplete="name"
                                value={name}
                                onChange={e => setName(e.target.value)}
                                placeholder="Seu nome completo"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                        </div>
                    </div>

                    {/* Email */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Email *</label>
                        <div className="relative">
                            <Mail size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="email"
                                autoComplete="email"
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                                placeholder="seuemail@exemplo.com"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                        </div>
                    </div>

                    {/* WhatsApp */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">WhatsApp *</label>
                        <div className="relative">
                            <Phone size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="tel"
                                autoComplete="tel"
                                value={phone}
                                onChange={e => setPhone(formatPhone(e.target.value))}
                                placeholder="(00) 00000-0000"
                                maxLength={15}
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                        </div>
                    </div>

                    {/* Senha */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Senha *</label>
                        <div className="relative">
                            <Lock size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                placeholder="Mínimo 6 caracteres"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-12 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                            <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                aria-label={showPassword ? 'Esconder senha' : 'Mostrar senha'}
                                className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-z-apagado hover:text-z-tinta-300"
                            >
                                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                            </button>
                        </div>
                        {password.length > 0 && password.length < 6 && (
                            <p className="text-sinal-red-400 text-xs mt-1">Mínimo 6 caracteres</p>
                        )}
                    </div>

                    {/* Confirmar Senha */}
                    <div>
                        <label className="block text-sm font-bold text-z-secundario mb-1">Confirmar Senha *</label>
                        <div className="relative">
                            <Lock size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                value={confirmPassword}
                                onChange={e => setConfirmPassword(e.target.value)}
                                placeholder="Repita a senha"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all"
                            />
                        </div>
                        {confirmPassword.length > 0 && password !== confirmPassword && (
                            <p className="text-sinal-red-400 text-xs mt-1">As senhas não conferem</p>
                        )}
                    </div>

                    {/* Código de Indicação (Opcional) */}
                    <div data-tb-tour="acesso.cadastro.indicacao">
                        <label className="block text-sm font-bold text-z-secundario mb-1">Código de Indicação (Opcional)</label>
                        <div className="relative">
                            <ShieldCheck size={18} className="text-z-apagado absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                                type="text"
                                autoComplete="off"
                                value={referralCode}
                                onChange={e => setReferralCode(e.target.value.toUpperCase())}
                                placeholder="Código do amigo que te indicou"
                                className="w-full bg-z-cartao border border-z-campo-800 rounded-xl py-3 pl-10 pr-4 text-tinta placeholder:text-z-sutil focus:border-acento-foco outline-none transition-all uppercase"
                            />
                        </div>
                        <p className="text-z-sutil text-xs mt-1">Insira o código para ganhar benefícios exclusivos.</p>
                    </div>

                    {/* Botão Registrar */}
                    <Button
                        type="submit"
                        isLoading={loading}
                        className="w-full bg-gradient-to-r from-acento to-acento-b8860b text-base-sobre-destaque py-3 text-lg font-bold"
                    >
                        {loading ? (
                            <><Loader2 size={20} className="animate-spin mr-2" /> Criando conta...</>
                        ) : (
                            <><ArrowRight size={20} className="mr-2" /> Criar Minha Conta</>
                        )}
                    </Button>
                </form>

                {/* Link para Login */}
                <div className="mt-6 text-center">
                    <p className="text-z-apagado text-sm">
                        Já tem conta?{' '}
                        <Link to="/login" className="text-acento-ouro font-bold hover:underline">
                            Fazer Login
                        </Link>
                    </p>
                </div>

                {/* Info de segurança */}
                <div data-tb-tour="acesso.cadastro.privacidade" className="mt-6 p-4 bg-z-cartao/50 border border-z-divisoria rounded-xl">
                    <p className="text-z-apagado text-xs text-center">
                        🔒 Seus dados são protegidos com criptografia. Ao criar sua conta, você concorda com os <a href="/termos.html" className="underline underline-offset-2">termos de uso</a> e a <a href="/privacidade.html" className="underline underline-offset-2">política de privacidade</a>.
                    </p>
                </div>
            </div>
            <RodapePublico />
        </div>
    );
};

export default Register;
