import React from 'react';
import { useNavigate } from 'react-router-dom';
import { UserCheck, UserPlus, ArrowRight, Shield, Clock, Sparkles } from 'lucide-react';
import { Logo } from '../../components/Logo';
import { TourHelpButton } from '../../components/tour';

export const ClientWelcome: React.FC = () => {
    const navigate = useNavigate();

    return (
        <div className="min-h-screen bg-base-fundo text-tinta flex flex-col">
            {/* Background Gradient */}
            <div className="fixed inset-0 pointer-events-none z-0">
                <div className="absolute top-[-10%] left-[-10%] w-[500px] h-[500px] bg-acento-ouro/10 rounded-full blur-[128px]" />
                <div className="absolute bottom-[20%] right-[-10%] w-[400px] h-[400px] bg-sinal-emerald-900/10 rounded-full blur-[128px]" />
            </div>

            {/* Header */}
            <header className="relative z-10 border-b border-z-divisoria bg-base-fundo/80 backdrop-blur-md">
                <div className="container mx-auto px-6 h-20 flex items-center justify-center relative">
                    <Logo size="md" />
                    <TourHelpButton className="!absolute right-4" />
                </div>
            </header>

            {/* Content */}
            <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-12">
                <div className="max-w-2xl w-full">
                    {/* Title */}
                    <div className="text-center mb-12">
                        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-acento-ouro/10 border border-acento-ouro/20 text-acento-ouro text-sm font-bold mb-6">
                            <Sparkles size={16} />
                            Bem-vindo(a)!
                        </div>
                        <h1 className="text-3xl md:text-4xl font-bold mb-4">
                            Como podemos te ajudar?
                        </h1>
                        <p className="text-z-secundario text-lg">
                            Escolha uma opção para continuar
                        </p>
                    </div>

                    {/* Options */}
                    <div data-tb-tour="cliente.boas-vindas.opcoes" className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Já sou cliente */}
                        <button
                            onClick={() => navigate('/client/returning')}
                            className="group relative bg-gradient-to-br from-sinal-emerald-900/30 to-sinal-emerald-900/10 border-2 border-emerald-500/50 hover:border-emerald-400 rounded-3xl p-8 text-left transition-all hover:scale-[1.02] hover:shadow-2xl hover:shadow-emerald-500/10"
                        >
                            <div className="absolute top-4 right-4 bg-emerald-500/20 text-sinal-emerald-400 text-xs px-3 py-1 rounded-full font-bold">
                                RÁPIDO
                            </div>
                            <div className="w-16 h-16 bg-emerald-500/20 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                                <UserCheck size={32} className="text-sinal-emerald-400" />
                            </div>
                            <h2 className="text-2xl font-bold text-tinta mb-3">
                                Já sou cliente
                            </h2>
                            <p className="text-z-secundario mb-6">
                                Já fiz empréstimo antes e quero renovar ou solicitar um novo.
                            </p>
                            <div className="flex items-center gap-2 text-sinal-emerald-400 font-bold">
                                <Clock size={16} />
                                <span>Formulário simplificado</span>
                            </div>
                            <div className="absolute bottom-6 right-6 opacity-0 group-hover:opacity-100 transition-opacity">
                                <ArrowRight size={24} className="text-sinal-emerald-400" />
                            </div>
                        </button>

                        {/* Sou cliente novo */}
                        <button
                            onClick={() => navigate('/client/wizard')}
                            className="group relative bg-gradient-to-br from-acento-ouro/20 to-acento-ouro/5 border-2 border-acento-ouro/50 hover:border-acento-ouro rounded-3xl p-8 text-left transition-all hover:scale-[1.02] hover:shadow-2xl hover:shadow-acento/10"
                        >
                            <div className="absolute top-4 right-4 bg-acento-ouro/20 text-acento-ouro text-xs px-3 py-1 rounded-full font-bold">
                                COMPLETO
                            </div>
                            <div className="w-16 h-16 bg-acento-marca-suave/20 rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                                <UserPlus size={32} className="text-acento-marca" />
                            </div>
                            <h2 className="text-2xl font-bold text-tinta mb-3">
                                Sou cliente novo
                            </h2>
                            <p className="text-z-secundario mb-6">
                                Primeiro empréstimo aqui. Vou enviar meus documentos para análise.
                            </p>
                            <div className="flex items-center gap-2 text-acento-ouro font-bold">
                                <Shield size={16} />
                                <span>Análise completa</span>
                            </div>
                            <div className="absolute bottom-6 right-6 opacity-0 group-hover:opacity-100 transition-opacity">
                                <ArrowRight size={24} className="text-acento-marca" />
                            </div>
                        </button>
                    </div>

                    {/* Login link */}
                    <div data-tb-tour="cliente.boas-vindas.entrar" className="text-center mt-8">
                        <p className="text-z-apagado">
                            Já tem cadastro?{' '}
                            <button
                                onClick={() => navigate('/login')}
                                className="text-acento-ouro hover:underline font-bold"
                            >
                                Fazer login
                            </button>
                        </p>
                    </div>
                </div>
            </main>

            {/* Footer */}
            <footer className="relative z-10 border-t border-z-divisoria py-6">
                <div className="container mx-auto px-6 text-center text-z-apagado text-sm">
                    © 2026 Tubarão Empréstimos. Todos os direitos reservados.
                </div>
            </footer>
        </div>
    );
};
