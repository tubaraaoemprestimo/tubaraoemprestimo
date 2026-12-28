import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Aparencia } from '../../components/SeletorDeTema';
import { ChevronLeft, User, Shield, FileText, LogOut, Lock, Camera, Loader2, X, Gift, Copy, CheckCircle2 } from 'lucide-react';
import { Button } from '../../components/Button';
import { apiService } from '../../services/apiService';
import { ScoreGauge } from '../../components/ScoreGauge';
import { useToast } from '../../components/Toast';
import { api } from '../../services/apiClient';

export const Profile: React.FC = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  // Modal States
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [isTermsModalOpen, setIsTermsModalOpen] = useState(false);

  // Password Form State
  const [passData, setPassData] = useState({ current: '', new: '', confirm: '' });
  const [loadingPass, setLoadingPass] = useState(false);

  // Customer Data (real do banco)
  const [customerData, setCustomerData] = useState<any>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    loadUser();
  }, []);

  const loadUser = async () => {
    const u = apiService.auth.getUser();
    if (u) {
      setUser(u);

      // Buscar dados reais do cliente
      try {
        const { data: customer } = await api
          .from('customers')
          .select('*')
          .eq('email', u.email)
          .single();

        if (customer) {
          setCustomerData(customer);
        }
      } catch (err) {
        console.log('Customer data not found');
      }

      setLoading(false);
    } else {
      navigate('/login');
    }
  };

  const handleLogout = async () => {
    await apiService.auth.signOut();
    navigate('/login');
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const result = reader.result as string;
        await apiService.updateUserAvatar(result);
        setUser((prev: any) => ({ ...prev, avatarUrl: result }));
        addToast("Foto de perfil atualizada!", 'success');
      };
      reader.readAsDataURL(file);
    }
  };

  const handleChangePassword = async () => {
    if (!passData.current || !passData.new || !passData.confirm) {
      addToast("Preencha todos os campos.", 'warning');
      return;
    }
    if (passData.new !== passData.confirm) {
      addToast("As novas senhas não conferem.", 'error');
      return;
    }

    setLoadingPass(true);
    await apiService.changePassword(passData.current, passData.new);
    setLoadingPass(false);

    addToast("Senha alterada com sucesso!", 'success');
    setIsPasswordModalOpen(false);
    setPassData({ current: '', new: '', confirm: '' });
  };

  // Função para mascarar CPF (ex: 123.***.***-00)
  const maskCPF = (cpf: string): string => {
    if (!cpf) return '---';
    const cleaned = cpf.replace(/\D/g, '');
    if (cleaned.length !== 11) return cpf;
    return `${cleaned.substring(0, 3)}.***.***.${cleaned.substring(9, 11)}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-base-fundo flex items-center justify-center text-acento-ouro flex-col gap-4">
        <Loader2 size={40} className="animate-spin" />
        <span className="text-sm font-medium animate-pulse">Carregando perfil...</span>
      </div>
    );
  }

  if (!user) return null;

  const userInitials = (user.name || 'CL').substring(0, 2).toUpperCase();

  return (
    <div data-ui="profile" className="min-h-screen bg-base-fundo text-tinta p-6 pb-24">
      <div className="max-w-xl mx-auto">
        <div data-ui="page-heading" className="flex items-center gap-4 mb-8">
          <button aria-label="Voltar ao início" onClick={() => navigate('/client/dashboard')} className="p-2 hover:bg-z-cartao rounded-full text-z-secundario hover:text-tinta transition-colors">
            <ChevronLeft size={24} />
          </button>
          <h1 className="text-2xl font-bold text-acento-ouro">Meu Perfil</h1>
        </div>

        <div data-ui="profile-grid" className="space-y-6 animate-in slide-in-from-bottom-4">

          {/* User Info Card */}
          <div data-ui="personal" className="bg-z-cartao border border-z-divisoria rounded-3xl p-6 flex flex-col items-center">
            <div className="relative group cursor-pointer">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt="Profile"
                  className="w-24 h-24 rounded-full object-cover border-2 border-acento-ouro shadow-[0_0_20px_rgba(212,175,55,0.2)]"
                />
              ) : (
                <div className="w-24 h-24 rounded-full bg-base-poco border-2 border-acento-ouro flex items-center justify-center text-acento-ouro text-3xl font-bold shadow-[0_0_20px_rgba(212,175,55,0.2)]">
                  {userInitials}
                </div>
              )}

              <div className="absolute inset-0 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera size={24} className="text-white" />
              </div>

              <input
                type="file"
                accept="image/*"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                onChange={handleAvatarUpload}
              />
            </div>

            <h2 className="text-xl font-bold text-tinta mt-4">{user.name || 'Cliente'}</h2>
            <p className="text-z-apagado text-sm mb-6">{customerData?.status === 'ACTIVE' ? 'Cliente Ativo' : 'Cliente'}</p>

            <div className="w-full space-y-4">
              <InfoRow icon={User} label="CPF" value={customerData?.cpf ? maskCPF(customerData.cpf) : '---'} />

              <div data-tb-tour="cliente.perfil.pontuacao" className="bg-base-poco border border-z-divisoria rounded-xl p-4 flex flex-col items-center">
                <ScoreGauge score={customerData?.internal_score || 500} />
              </div>

              {/* Código de Indicação */}
              {customerData?.referral_code && (
                <div className="bg-gradient-to-r from-sinal-purple-900/30 to-sinal-pink-900/30 border border-sinal-purple-700/50 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Gift size={18} className="text-sinal-purple-400" />
                    <span className="text-sinal-purple-300 font-bold text-sm uppercase">Indique e Ganhe</span>
                  </div>
                  <p className="text-z-secundario text-xs mb-3">Compartilhe seu código e ganhe bônus quando seus amigos contratarem!</p>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 bg-base-poco rounded-lg p-3 text-center">
                      <span className="text-2xl font-mono font-bold text-tinta tracking-widest">{customerData.referral_code}</span>
                    </div>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(customerData.referral_code);
                        setCopiedCode(true);
                        addToast('Código copiado!', 'success');
                        setTimeout(() => setCopiedCode(false), 2000);
                      }}
                      className="p-3 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors"
                    >
                      {copiedCode ? <CheckCircle2 size={20} /> : <Copy size={20} />}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Settings Section */}
          <div data-tb-tour="cliente.perfil.conta" data-ui="profile-settings" className="space-y-4">
            <h3 className="text-z-apagado text-sm uppercase tracking-widest pl-2">Configurações</h3>

            <Aparencia />

            <button onClick={() => setIsPasswordModalOpen(true)} className="w-full bg-z-cartao border border-z-divisoria p-4 rounded-xl flex items-center gap-4 hover:border-acento-ouro/50 transition-colors group">
              <div className="p-2 bg-base-poco rounded-lg text-z-secundario group-hover:text-acento-ouro transition-colors">
                <Lock size={20} />
              </div>
              <div className="flex-1 text-left">
                <div className="text-tinta font-medium">Alterar Senha</div>
                <div className="text-xs text-z-apagado">Proteger minha conta</div>
              </div>
              <ChevronLeft size={16} className="rotate-180 text-z-sutil" />
            </button>

            <button onClick={() => setIsTermsModalOpen(true)} className="w-full bg-z-cartao border border-z-divisoria p-4 rounded-xl flex items-center gap-4 hover:border-acento-ouro/50 transition-colors group">
              <div className="p-2 bg-base-poco rounded-lg text-z-secundario group-hover:text-acento-ouro transition-colors">
                <FileText size={20} />
              </div>
              <div className="flex-1 text-left">
                <div className="text-tinta font-medium">Termos de Uso</div>
                <div className="text-xs text-z-apagado">Visualizar contratos aceitos</div>
              </div>
              <ChevronLeft size={16} className="rotate-180 text-z-sutil" />
            </button>
          </div>

          <div data-tb-tour="cliente.perfil.sair" data-ui="logout" className="pt-8">
            <Button variant="danger" onClick={handleLogout} className="w-full bg-sinal-red-900/20 text-sinal-red-500 border border-sinal-red-900/50 hover:bg-sinal-red-900/40">
              <LogOut size={18} /> Sair do App
            </Button>
          </div>

        </div>
      </div>

      {/* Change Password Modal */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-tinta">Alterar Senha</h3>
              <button onClick={() => setIsPasswordModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>
            <div className="space-y-4">
              <input
                type="password"
                placeholder="Senha Atual"
                value={passData.current}
                onChange={e => setPassData({ ...passData, current: e.target.value })}
                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
              />
              <input
                type="password"
                placeholder="Nova Senha"
                value={passData.new}
                onChange={e => setPassData({ ...passData, new: e.target.value })}
                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
              />
              <input
                type="password"
                placeholder="Confirmar Nova Senha"
                value={passData.confirm}
                onChange={e => setPassData({ ...passData, confirm: e.target.value })}
                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
              />
              <Button onClick={handleChangePassword} isLoading={loadingPass} className="w-full mt-4">
                Atualizar Senha
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Terms Modal */}
      {isTermsModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg max-h-[80vh] flex flex-col shadow-2xl">
            <div className="p-6 border-b border-z-divisoria flex justify-between items-center shrink-0">
              <h3 className="text-xl font-bold text-tinta">Termos de Uso</h3>
              <button onClick={() => setIsTermsModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>
            <div className="p-6 overflow-y-auto text-sm text-z-tinta-300 space-y-4">
              <p><strong>1. ACEITAÇÃO</strong><br />Ao utilizar a plataforma, você concorda com a coleta e processamento de seus dados para fins de análise de crédito.</p>
              <p><strong>2. VERACIDADE</strong><br />Você declara que todas as informações, documentos e biometria fornecidos são verdadeiros e autênticos.</p>
              <p><strong>3. JUROS E MULTAS</strong><br />Estou ciente das taxas de juros aplicadas e que o atraso no pagamento acarretará multas e juros moratórios conforme contrato.</p>
              <p><strong>4. PRIVACIDADE</strong><br />Seus dados estão protegidos conforme a LGPD e são utilizados exclusivamente para fins de concessão de crédito.</p>
            </div>
            <div className="p-6 border-t border-z-divisoria bg-base-rebaixo/50 rounded-b-2xl shrink-0">
              <Button onClick={() => setIsTermsModalOpen(false)} className="w-full">
                Fechar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const InfoRow = ({ icon: Icon, label, value }: any) => (
  <div className="flex items-center justify-between p-3 rounded-xl bg-base-poco border border-z-divisoria">
    <div className="flex items-center gap-3">
      <Icon size={18} className="text-z-apagado" />
      <span className="text-z-secundario text-sm">{label}</span>
    </div>
    <span className="font-mono text-sm text-tinta">{value}</span>
  </div>
);