import { EmpresaPorFuncao } from '../../components/admin/EmpresaPorFuncao';
import { TesteDePush } from '../../components/admin/TesteDePush';
import React, { useState, useEffect } from 'react';
import { Save, Plus, Trash2, Edit2, X, Percent, Zap, QrCode, RotateCcw, MessageSquare, Clock, Palette, Upload, Image as ImageIcon, Building2, Settings as SettingsIcon, AlertCircle, Target, TrendingUp, DollarSign, Users } from 'lucide-react';
import { Button } from '../../components/Button';
import { Aparencia } from '../../components/SeletorDeTema';
import { apiService } from '../../services/apiService';
import { emailService } from '../../services/emailService';
import { useBrand } from '../../contexts/BrandContext';
import { themeService, ThemeColors } from '../../services/themeService';
import { LoanPackage, SystemSettings, CollectionRule, CollectionRuleType, GoalsSettings } from '../../types';
import { useToast } from '../../components/Toast';
import { PIXSettings } from './PIXSettings';
import { WhatsAppButtonsConnect } from '../../components/admin/WhatsAppButtonsConnect';
import { brl, cartao, corpo, type DaTela } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

const nomeDaRegra = (r: CollectionRule) => (r.daysOffset < 0 ? `${Math.abs(r.daysOffset)} dias antes` : r.daysOffset > 0 ? `${r.daysOffset} dias depois` : 'No vencimento');
const origemDoPacote = (p: LoanPackage): DaTela => ({
  titulo: p.name, valor: `${p.interestRate || 0}% ao mês`, definicao: 'Faixa de valor e taxa cadastradas para este pacote de empréstimo.', fonte: 'Pacotes (GET /settings/packages)', periodo: 'Posição de agora',
  aviso: 'Mudar o pacote não altera contratos que já existem.',
  campos: [['Valor mínimo', brl(p.minValue || 0)], ['Valor máximo', brl(p.maxValue || 0)], ['Mínimo de recorrências', p.minInstallments], ['Máximo de recorrências', p.maxInstallments]],
});
const origemDaRegra = (r: CollectionRule): DaTela => ({
  titulo: `Regra: ${nomeDaRegra(r)}`, valor: r.active ? 'Marcada como ativa' : 'Marcada como inativa', definicao: `Mensagem: ${r.messageTemplate}`, fonte: 'Regras desta tela (GET /settings/collection-rules)', periodo: 'Posição de agora',
  aviso: 'A régua que envia mensagens usa a configuração da tela Réguas de Cobrança. Nenhuma rotina do servidor lê as regras cadastradas aqui.',
  campos: [['Canal', r.type], ['Quando', nomeDaRegra(r)]], rota: { rotulo: 'Abrir réguas de cobrança', para: '/admin/collection-automation' },
});

const inputStyle = "w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none transition-colors";

export const Settings: React.FC = () => {
  const { addToast } = useToast();
  const { settings: brandSettings, updateSettings: updateBrand, resetSettings: resetBrand } = useBrand();

  const [activeTab, setActiveTab] = useState<'FINANCIAL' | 'AUTOMATION' | 'INTEGRATION' | 'BRANDING' | 'GOALS' | 'TEMA' | 'PAYMENTS' | 'GEOFENCING'>(() => (/[?&]teste-push=1/.test(window.location.hash) ? 'INTEGRATION' : 'FINANCIAL'));

  // Geofencing State
  const [geofence, setGeofence] = useState<{
    enabled: boolean;
    allowedStates: string[];
    allowedCities: string[];
    blockMessage: string;
  }>({
    enabled: false,
    allowedStates: [],
    allowedCities: [],
    blockMessage: 'Infelizmente ainda não atendemos sua região. Em breve, expandiremos nossa cobertura!'
  });
  const [loadingGeofence, setLoadingGeofence] = useState(false);
  const [newStateInput, setNewStateInput] = useState('');
  const [newCityInput, setNewCityInput] = useState('');

  // Financial State
  const [settings, setSettings] = useState<SystemSettings>({ monthlyInterestRate: 0, lateFeeRate: 0 });
  const [packages, setPackages] = useState<LoanPackage[]>([]);
  const [loadingFinancial, setLoadingFinancial] = useState(false);
  const [loadingPkg, setLoadingPkg] = useState(false);
  const [isPkgModalOpen, setIsPkgModalOpen] = useState(false);
  const [currentPkg, setCurrentPkg] = useState<Partial<LoanPackage>>({});

  // Automation State
  const [rules, setRules] = useState<CollectionRule[]>([]);
  const [loadingAutomation, setLoadingAutomation] = useState(false);
  const [isRuleModalOpen, setIsRuleModalOpen] = useState(false);
  const [currentRule, setCurrentRule] = useState<Partial<CollectionRule>>({});

  // Email Test State
  const [testEmail, setTestEmail] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  // Branding State (Local state to edit before save)
  const [localBrand, setLocalBrand] = useState(brandSettings);

  // Goals State
  const [goals, setGoals] = useState<GoalsSettings | null>(null);
  const [loadingGoals, setLoadingGoals] = useState(false);

  // Theme State
  const [themeColors, setThemeColors] = useState<ThemeColors>(themeService.getDefaultTheme());
  const [loadingTheme, setLoadingTheme] = useState(false);

  useEffect(() => {
    loadData();
    loadTheme();
  }, []);

  // Sync local brand state when context changes
  useEffect(() => {
    setLocalBrand(brandSettings);
  }, [brandSettings]);

  const loadData = async () => {
    const [settingsData, packagesData, rulesData, goalsData] = await Promise.all([
      apiService.getSettings(),
      apiService.getPackages(),
      apiService.getCollectionRules(),
      apiService.getGoalsSettings()
    ]);
    setSettings(settingsData);
    setPackages(packagesData);
    setRules(rulesData);
    setGoals(goalsData);

    // Load geofence settings
    try {
      const geo = await apiService.get('/installments/geofence-settings');
      if (geo) {
        setGeofence({
          enabled: geo.enabled ?? false,
          allowedStates: geo.allowedStates ?? geo.allowed_states ?? [],
          allowedCities: geo.allowedCities ?? geo.allowed_cities ?? [],
          blockMessage: geo.blockMessage ?? geo.block_message ?? 'Infelizmente ainda não atendemos sua região.',
        });
      }
    } catch { /* ignore */ }

  };

  const loadTheme = async () => {
    const theme = await themeService.getTheme();
    setThemeColors(theme);
  };

  const handleSaveTheme = async () => {
    setLoadingTheme(true);
    const success = await themeService.saveTheme(themeColors);
    setLoadingTheme(false);
    if (success) {
      addToast('Cores salvas com sucesso! Aplicadas em tempo real.', 'success');
    } else {
      addToast('Erro ao salvar cores.', 'error');
    }
  };

  const handleResetTheme = async () => {
    const defaultTheme = themeService.getDefaultTheme();
    setThemeColors(defaultTheme);
    await themeService.saveTheme(defaultTheme);
    addToast('Cores restauradas para o padrão.', 'info');
  };

  // --- Geofencing Handlers ---
  const handleSaveGeofence = async () => {
    setLoadingGeofence(true);
    try {
      await apiService.put('/installments/geofence-settings', {
        enabled: geofence.enabled,
        allowedStates: geofence.allowedStates,
        allowedCities: geofence.allowedCities,
        blockMessage: geofence.blockMessage,
      });
      addToast('Configurações de geofencing salvas!', 'success');
    } catch (e) {
      addToast('Erro ao salvar configurações de região.', 'error');
    }
    setLoadingGeofence(false);
  };

  const addState = () => {
    const val = newStateInput.trim().toUpperCase();
    if (!val || geofence.allowedStates.includes(val)) return;
    setGeofence(prev => ({ ...prev, allowedStates: [...prev.allowedStates, val] }));
    setNewStateInput('');
  };

  const removeState = (state: string) => {
    setGeofence(prev => ({ ...prev, allowedStates: prev.allowedStates.filter(s => s !== state) }));
  };

  const addCity = () => {
    const val = newCityInput.trim();
    if (!val || geofence.allowedCities.includes(val)) return;
    setGeofence(prev => ({ ...prev, allowedCities: [...prev.allowedCities, val] }));
    setNewCityInput('');
  };

  const removeCity = (city: string) => {
    setGeofence(prev => ({ ...prev, allowedCities: prev.allowedCities.filter(c => c !== city) }));
  };

  // --- Financial Handlers ---
  const handleSaveSettings = async () => {
    setLoadingFinancial(true);
    await apiService.updateSettings(settings);
    setLoadingFinancial(false);
    addToast('Taxas atualizadas!', 'success');
  };

  const handleSavePackage = async () => {
    if (!currentPkg.name || !currentPkg.minValue || !currentPkg.maxValue) return;
    setLoadingPkg(true);
    const pkgToSave = {
      ...currentPkg,
      id: currentPkg.id || '',
      interestRate: currentPkg.interestRate || 0,
      minInstallments: currentPkg.minInstallments || 1,
      maxInstallments: currentPkg.maxInstallments || 12,
    } as LoanPackage;

    await apiService.savePackage(pkgToSave);
    setLoadingPkg(false);
    setIsPkgModalOpen(false);
    loadData();
  };

  const handleDeletePackage = async (id: string) => {
    if (confirm('Excluir este pacote?')) {
      await apiService.deletePackage(id);
      loadData();
    }
  };

  // --- Automation Handlers ---
  const handleSaveRule = async () => {
    if (!currentRule.messageTemplate) return;
    setLoadingAutomation(true);
    const ruleToSave = {
      ...currentRule,
      id: currentRule.id || '',
      daysOffset: currentRule.daysOffset || 0,
      type: currentRule.type || 'WHATSAPP',
      active: currentRule.active ?? true
    } as CollectionRule;

    await apiService.saveCollectionRule(ruleToSave);
    setLoadingAutomation(false);
    setIsRuleModalOpen(false);
    loadData();
  };

  const handleDeleteRule = async (id: string) => {
    if (confirm('Excluir esta regra de automação?')) {
      await apiService.deleteCollectionRule(id);
      loadData();
    }
  };

  const handleTestEmail = async () => {
    if (!testEmail) {
      addToast('Digite um email para teste', 'warning');
      return;
    }
    setTestingEmail(true);
    const success = await emailService.sendCustomEmail(
      testEmail,
      'Teste de Configuração - Tubarão',
      '<h1>Configuração Validada! ?</h1><p>Se você recebeu este email, o sistema de envio está funcionando perfeitamente via Resend para tubaraoemprestimo.com.br.</p>'
    );

    setTestingEmail(false);

    if (success) {
      addToast('Email enviado com sucesso!', 'success');
    } else {
      addToast('Falha ao enviar. Verifique Logs e Variáveis no Supabase.', 'error');
    }
  };

  // --- Branding Handlers ---
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setLocalBrand(prev => ({ ...prev, logoUrl: reader.result as string }));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveBrand = async () => {
    await updateBrand(localBrand);
    addToast("Identidade visual e dados da empresa atualizados!", 'success');
  };

  const handleRestoreBrand = async () => {
    if (confirm("Restaurar para o padrão (Logo.png original)?")) {
      await resetBrand();
      addToast("Marca restaurada para o padrão.", 'info');
    }
  };

  // --- Goals Handlers ---
  const handleSaveGoals = async () => {
    if (!goals) return;
    setLoadingGoals(true);
    await apiService.saveGoalsSettings(goals);
    setLoadingGoals(false);
    addToast('Metas e projeções atualizadas!', 'success');
  };

  const updateProjection = (index: number, target: number) => {
    if (!goals) return;
    const newProjections = [...goals.projections];
    newProjections[index] = { ...newProjections[index], target };
    setGoals({ ...goals, projections: newProjections });
  };

  // --- Render Helpers ---

  const renderFinancialTab = () => (
    <div className="grid lg:grid-cols-3 gap-8 animate-in fade-in slide-in-from-bottom-2">
      <div className="lg:col-span-1 space-y-6">
        <div data-tb-tour="admin.ajustes.taxas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
            <Percent size={20} className="text-acento-marca" /> Taxas Globais
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-z-secundario mb-2">Juros Mensal do Empréstimo (%)</label>
              <input type="number" step="0.1" value={settings.monthlyInterestRate} onChange={(e) => setSettings({ ...settings, monthlyInterestRate: Number(e.target.value) })} className={inputStyle} />
              <p className="text-xs text-z-sutil mt-1">Taxa aplicada no cálculo das recorrências</p>
            </div>
          </div>
        </div>

        {/* Juros de Atraso */}
        <div data-tb-tour="admin.ajustes.atraso" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h2 className="text-xl font-bold mb-4 flex items-center gap-2">
            <AlertCircle size={20} className="text-sinal-red-500" /> Juros de Atraso
          </h2>
          <p className="text-z-apagado text-sm mb-6">Aplicados quando o cliente atrasa o pagamento da recorrência.</p>

          <div className="space-y-6">
            {/* Multa Fixa */}
            <div>
              <label className="block text-sm font-bold text-z-tinta-300 mb-2">Multa por Atraso</label>
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  step="0.01"
                  value={settings.lateFixedFee || 0}
                  onChange={(e) => setSettings({ ...settings, lateFixedFee: Number(e.target.value) })}
                  className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-lg font-bold focus:border-acento-foco outline-none transition-colors"
                  placeholder="0.00"
                />
                <select
                  value={settings.lateFixedFeeType || 'FIXED'}
                  onChange={(e) => setSettings({ ...settings, lateFixedFeeType: e.target.value as any })}
                  className="w-16 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-center font-bold focus:border-acento-foco outline-none"
                >
                  <option value="FIXED">R$</option>
                  <option value="PERCENT">%</option>
                </select>
              </div>
              <p className="text-xs text-z-sutil mt-2">
                {settings.lateFixedFeeType === 'PERCENT'
                  ? '% do valor da recorrência'
                  : 'Valor fixo aplicado uma vez ao atrasar'}
              </p>
            </div>

            {/* Juros/Dia */}
            <div>
              <label className="block text-sm font-bold text-z-tinta-300 mb-2">Juros por Dia de Atraso</label>
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  step="0.01"
                  value={settings.lateInterestDaily || 0}
                  onChange={(e) => setSettings({ ...settings, lateInterestDaily: Number(e.target.value) })}
                  className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-lg font-bold focus:border-acento-foco outline-none transition-colors"
                  placeholder="0.033"
                />
                <select
                  value={settings.lateInterestDailyType || 'PERCENT'}
                  onChange={(e) => setSettings({ ...settings, lateInterestDailyType: e.target.value as any })}
                  className="w-16 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-center font-bold focus:border-acento-foco outline-none"
                >
                  <option value="PERCENT">%</option>
                  <option value="FIXED">R$</option>
                </select>
              </div>
              <p className="text-xs text-z-sutil mt-2">Aplicado a cada dia de atraso</p>
            </div>

            {/* Juros/Mês */}
            <div>
              <label className="block text-sm font-bold text-z-tinta-300 mb-2">Juros por Mês de Atraso</label>
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  step="0.1"
                  value={settings.lateInterestMonthly || 0}
                  onChange={(e) => setSettings({ ...settings, lateInterestMonthly: Number(e.target.value) })}
                  className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-lg font-bold focus:border-acento-foco outline-none transition-colors"
                  placeholder="1.0"
                />
                <select
                  value={settings.lateInterestMonthlyType || 'PERCENT'}
                  onChange={(e) => setSettings({ ...settings, lateInterestMonthlyType: e.target.value as any })}
                  className="w-16 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-center font-bold focus:border-acento-foco outline-none"
                >
                  <option value="PERCENT">%</option>
                  <option value="FIXED">R$</option>
                </select>
              </div>
              <p className="text-xs text-z-sutil mt-2">Juros moratórios mensais</p>
            </div>

            {/* Juros/Ano */}
            <div>
              <label className="block text-sm font-bold text-z-tinta-300 mb-2">Juros por Ano de Atraso</label>
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  step="0.5"
                  value={settings.lateInterestYearly || 0}
                  onChange={(e) => setSettings({ ...settings, lateInterestYearly: Number(e.target.value) })}
                  className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-lg font-bold focus:border-acento-foco outline-none transition-colors"
                  placeholder="12.0"
                />
                <select
                  value={settings.lateInterestYearlyType || 'PERCENT'}
                  onChange={(e) => setSettings({ ...settings, lateInterestYearlyType: e.target.value as any })}
                  className="w-16 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-center font-bold focus:border-acento-foco outline-none"
                >
                  <option value="PERCENT">%</option>
                  <option value="FIXED">R$</option>
                </select>
              </div>
              <p className="text-xs text-z-sutil mt-2">Taxa anual de referência</p>
            </div>

            {/* Exemplo de cálculo */}
            <div {...cartao('admin.ajustes.exemplo_atraso', () => {
              const multa = settings.lateFixedFeeType === 'PERCENT' ? 500 * Number(settings.lateFixedFee || 0) / 100 : Number(settings.lateFixedFee || 0);
              const juros = settings.lateInterestDailyType === 'FIXED' ? Number(settings.lateInterestDaily || 0) * 10 : 500 * (Number(settings.lateInterestDaily || 0) / 100) * 10;
              return {
                titulo: 'Exemplo de cálculo do atraso', valor: brl(500 + multa + juros), definicao: 'Simulação com uma recorrência de R$ 500,00 e 10 dias de atraso. Não é cobrança de nenhum cliente.', fonte: 'Taxas digitadas nesta tela (GET /settings)', periodo: 'Digitado agora, mesmo sem salvar',
                exclui: ['Juros por mês e por ano, que a tela permite cadastrar logo acima.'], aviso: 'Se a consulta das taxas falhar, os campos aparecem vazios e o exemplo usa zero.',
                campos: [['Recorrência do exemplo', brl(500)], ['Dias de atraso do exemplo', 10], ['Multa', brl(multa)], ['Juros de 10 dias', brl(juros)]],
              };
            })} className="bg-base-rebaixo/50 p-4 rounded-xl border border-z-divisoria">
              <p className="text-xs text-z-apagado mb-2">Exemplo de cálculo (recorrência de R$ 500, 10 dias de atraso):</p>
              <div className="text-sm text-z-tinta-300 space-y-1">
                <p>• Multa: {settings.lateFixedFeeType === 'PERCENT' ? `${settings.lateFixedFee || 0}% = R$ ${(500 * Number(settings.lateFixedFee || 0) / 100).toFixed(2)}` : `R$ ${Number(settings.lateFixedFee || 0).toFixed(2)}`}</p>
                <p>• Juros 10 dias: {settings.lateInterestDailyType === 'FIXED' ? `R$ ${(Number(settings.lateInterestDaily || 0) * 10).toFixed(2)}` : `${settings.lateInterestDaily || 0}% x 10 = R$ ${(500 * (Number(settings.lateInterestDaily || 0) / 100) * 10).toFixed(2)}`}</p>
                <p className="text-acento-ouro font-bold pt-2 border-t border-z-divisoria">
                  Total: R$ {Number(
                    500 +
                    (settings.lateFixedFeeType === 'PERCENT' ? (500 * Number(settings.lateFixedFee || 0) / 100) : Number(settings.lateFixedFee || 0)) +
                    (settings.lateInterestDailyType === 'FIXED' ? (Number(settings.lateInterestDaily || 0) * 10) : (500 * (Number(settings.lateInterestDaily || 0) / 100) * 10))
                  ).toFixed(2)}
                </p>
              </div>
            </div>
          </div>
        </div>


        {/* PIX Configuration */}
        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h2 className="text-xl font-bold mb-6 flex items-center gap-2">
            <QrCode size={20} className="text-sinal-green-500" /> Chave PIX
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-z-secundario mb-2">Tipo da Chave</label>
              <select
                value={settings.pixKeyType || 'ALEATORIA'}
                onChange={(e) => setSettings({ ...settings, pixKeyType: e.target.value as any })}
                className={inputStyle}
              >
                <option value="CPF">CPF</option>
                <option value="CNPJ">CNPJ</option>
                <option value="EMAIL">E-mail</option>
                <option value="TELEFONE">Telefone</option>
                <option value="ALEATORIA">Chave Aleatória</option>
              </select>
            </div>
            <div>
              <label className="block text-sm text-z-secundario mb-2">Chave PIX</label>
              <input
                type="text"
                value={settings.pixKey || ''}
                onChange={(e) => setSettings({ ...settings, pixKey: e.target.value })}
                className={inputStyle}
                placeholder="Digite sua chave PIX"
              />
            </div>
            <div>
              <label className="block text-sm text-z-secundario mb-2">Nome do Recebedor</label>
              <input
                type="text"
                value={settings.pixReceiverName || ''}
                onChange={(e) => setSettings({ ...settings, pixReceiverName: e.target.value })}
                className={inputStyle}
                placeholder="Nome que aparece no PIX"
              />
              <p className="text-xs text-z-sutil mt-1">Este nome aparecerá no QR Code do cliente</p>
            </div>
            <div className="pt-4">
              <Button onClick={handleSaveSettings} isLoading={loadingFinancial} className="w-full"><Save size={18} /> Salvar Configurações</Button>
            </div>
          </div>
        </div>
      </div>

      <div className="lg:col-span-2">
        <div data-tb-tour="admin.ajustes.pacotes" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-xl font-bold">Pacotes de Empréstimo</h2>
            <Button onClick={() => { setCurrentPkg({}); setIsPkgModalOpen(true); }} size="sm"><Plus size={18} /> Novo</Button>
          </div>
          <div className="grid gap-4">
            {packages.map((pkg) => (
              <div key={pkg.id} {...corpo('admin.ajustes.pacote', () => origemDoPacote(pkg))} className="bg-base-poco border border-z-divisoria rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-acento-ouro/50 transition-colors">
                <div>
                  <h3 className="font-bold text-lg text-tinta">{pkg.name}</h3>
                  <div className="text-sm text-z-secundario flex flex-wrap gap-4 mt-1">
                    <span>R$ {(pkg.minValue || 0).toLocaleString()} - {(pkg.maxValue || 0).toLocaleString()}</span>
                    <span className="text-acento-ouro">{pkg.interestRate || 0}% a.m.</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <VerDetalhes chave="admin.ajustes.pacote" origem={() => origemDoPacote(pkg)} rotulo={`pacote ${pkg.name}`} />
                  <Button variant="secondary" onClick={() => { setCurrentPkg(pkg); setIsPkgModalOpen(true); }} className="px-3"><Edit2 size={16} /></Button>
                  <Button variant="danger" onClick={() => handleDeletePackage(pkg.id)} className="px-3"><Trash2 size={16} /></Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div >
  );

  const renderAutomationTab = () => (
    <div data-tb-tour="admin.ajustes.regua" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 animate-in fade-in slide-in-from-bottom-2">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Zap size={20} className="text-acento-marca" /> Régua de Cobrança
          </h2>
          <p className="text-z-secundario text-sm mt-1">Configure mensagens automáticas via WhatsApp/Email.</p>
        </div>
        <Button onClick={() => { setCurrentRule({ active: true, type: 'WHATSAPP' }); setIsRuleModalOpen(true); }} size="sm">
          <Plus size={18} /> Nova Regra
        </Button>
      </div>

      <div className="space-y-4">
        {rules.map((rule) => {
          const isBefore = rule.daysOffset < 0;
          const isAfter = rule.daysOffset > 0;
          const label = isBefore ? `${Math.abs(rule.daysOffset)} dias Antes` : isAfter ? `${rule.daysOffset} dias Depois` : 'No Vencimento';
          const color = isBefore ? 'text-sinal-blue-400' : isAfter ? 'text-sinal-red-400' : 'text-sinal-yellow-400';

          return (
            <div key={rule.id} {...corpo('admin.ajustes.regra', () => origemDaRegra(rule))} className="relative group bg-base-poco border border-z-divisoria rounded-xl p-6 flex flex-col md:flex-row gap-6 hover:border-acento-ouro/50 transition-colors">
              <div className="flex items-start gap-4 flex-1">
                <div className="bg-z-cartao p-3 rounded-lg border border-z-divisoria">
                  {rule.type === 'WHATSAPP' ? <MessageSquare size={24} className="text-sinal-green-500" /> : <Clock size={24} className="text-sinal-blue-500" />}
                </div>
                <div>
                  <div className={`text-sm font-bold uppercase tracking-wider mb-1 ${color}`}>{label}</div>
                  <p className="text-z-tinta-300 italic">"{rule.messageTemplate}"</p>
                  <div className="mt-2 text-xs text-z-apagado font-mono bg-z-cartao px-2 py-1 rounded w-fit">
                    Canal: {rule.type}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4 border-l border-z-divisoria pl-6">
                <div className="flex flex-wrap items-center gap-2">
                  <VerDetalhes chave="admin.ajustes.regra" origem={() => origemDaRegra(rule)} rotulo={`regra ${nomeDaRegra(rule)}`} />
                  <Button variant="secondary" onClick={() => { setCurrentRule(rule); setIsRuleModalOpen(true); }} className="px-3"><Edit2 size={16} /></Button>
                  <Button variant="danger" onClick={() => handleDeleteRule(rule.id)} className="px-3"><Trash2 size={16} /></Button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  );

  const renderIntegrationTab = () => (
    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 animate-in fade-in slide-in-from-bottom-2">
      <WhatsAppButtonsConnect />

      {/* Seção de Email */}
      <div data-tb-tour="admin.ajustes.email" className="mt-8 border-t border-z-divisoria pt-8">
        <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
          <MessageSquare size={20} className="text-sinal-blue-500" /> Email Transacional (Resend)
        </h2>
        <p className="text-z-secundario text-sm mb-6">Teste o envio de emails do domínio tubaraoemprestimo.com.br.</p>

        <div className="bg-base-poco p-6 rounded-xl border border-z-divisoria">
          <div className="flex flex-col md:flex-row gap-4 items-end">
            <div className="flex-1 w-full">
              <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Email de Destino para Teste</label>
              <input
                type="email"
                placeholder="seu.email@exemplo.com"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                className={inputStyle}
              />
            </div>
            <Button
              onClick={handleTestEmail}
              isLoading={testingEmail}
              className="w-full md:w-auto min-w-[150px]"
            >
              Testar Envio
            </Button>
          </div>
          <p className="text-xs text-z-sutil mt-4">
            API Key configurada via código (Modo Dev). Remova antes de ir para produção real.
          </p>
        </div>
      </div>
    </div>
  );


  const renderBrandingTab = () => (
    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 animate-in fade-in slide-in-from-bottom-2 space-y-8">
      <div>
        <h2 className="text-xl font-bold flex items-center gap-2 mb-2">
          <Palette size={20} className="text-acento-marca" /> Identidade Visual & Empresa
        </h2>
        <p className="text-z-secundario text-sm">Personalize o nome, cores, logo e dados legais da sua empresa.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        {/* Visual Settings */}
        <div className="space-y-6">
          <h3 className="text-acento-ouro font-bold uppercase text-xs tracking-wider">Visual</h3>
          <div>
            <label className="block text-sm text-z-secundario mb-2">Nome do Sistema</label>
            <input
              value={localBrand.systemName}
              onChange={(e) => setLocalBrand({ ...localBrand, systemName: e.target.value })}
              className={inputStyle}
              placeholder="Ex: Minha Fintech"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm text-z-secundario mb-2">Cor Primária</label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={localBrand.primaryColor}
                  onChange={(e) => setLocalBrand({ ...localBrand, primaryColor: e.target.value })}
                  className="h-10 w-12 bg-transparent border-0 cursor-pointer"
                />
                <input
                  value={localBrand.primaryColor}
                  onChange={(e) => setLocalBrand({ ...localBrand, primaryColor: e.target.value })}
                  className={inputStyle}
                />
              </div>
            </div>
            <div>
              <label className="block text-sm text-z-secundario mb-2">Cor Secundária</label>
              <div className="flex gap-2">
                <input
                  type="color"
                  value={localBrand.secondaryColor}
                  onChange={(e) => setLocalBrand({ ...localBrand, secondaryColor: e.target.value })}
                  className="h-10 w-12 bg-transparent border-0 cursor-pointer"
                />
                <input
                  value={localBrand.secondaryColor}
                  onChange={(e) => setLocalBrand({ ...localBrand, secondaryColor: e.target.value })}
                  className={inputStyle}
                />
              </div>
            </div>
          </div>

          <div className="bg-base-poco p-6 rounded-xl border border-z-divisoria flex flex-col items-center justify-center">
            <label className="block text-sm text-z-secundario mb-4 text-center">Logotipo</label>

            <div className="relative group w-48 h-24 flex items-center justify-center border-2 border-dashed border-z-borda rounded-lg overflow-hidden bg-z-cartao/50 mb-4">
              <img
                src={localBrand.logoUrl || "/Logo.png"}
                alt="Logo Preview"
                className="w-full h-full object-contain p-2"
                onError={(e) => {
                  const target = e.currentTarget;
                  if (!target.src.endsWith('/Logo.png')) {
                    target.src = "/Logo.png";
                  }
                }}
              />
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                <Upload size={24} className="text-white" />
              </div>
              <input type="file" accept="image/*" onChange={handleLogoUpload} className="absolute inset-0 opacity-0 cursor-pointer" />
            </div>

            <div className="flex gap-2">
              {localBrand.logoUrl && (
                <Button size="sm" variant="secondary" onClick={() => setLocalBrand({ ...localBrand, logoUrl: null })}>
                  Remover Customização
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Company Info Settings */}
        <div data-tb-tour="admin.ajustes.empresa" className="space-y-6">
          <h3 className="text-acento-ouro font-bold uppercase text-xs tracking-wider flex items-center gap-2">
            <Building2 size={16} /> Dados da marca
          </h3>

          <div>
            <label className="block text-sm text-z-secundario mb-2">Razão Social</label>
            <input
              value={localBrand.companyName}
              onChange={(e) => setLocalBrand({ ...localBrand, companyName: e.target.value })}
              className={inputStyle}
              placeholder="Ex: Minha Empresa Ltda."
            />
          </div>

          <div>
            <label className="block text-sm text-z-secundario mb-2">CNPJ</label>
            <input
              value={localBrand.cnpj}
              onChange={(e) => setLocalBrand({ ...localBrand, cnpj: e.target.value })}
              className={inputStyle}
              placeholder="00.000.000/0001-00"
            />
          </div>

          <div>
            <label className="block text-sm text-z-secundario mb-2">Endereço Completo</label>
            <input
              value={localBrand.address}
              onChange={(e) => setLocalBrand({ ...localBrand, address: e.target.value })}
              className={inputStyle}
              placeholder="Rua Exemplo, 123 - Cidade/UF"
            />
          </div>

          <div>
            <label className="block text-sm text-z-secundario mb-2">Telefone de Contato</label>
            <input
              value={localBrand.phone}
              onChange={(e) => setLocalBrand({ ...localBrand, phone: e.target.value })}
              className={inputStyle}
              placeholder="(11) 99999-9999"
            />
          </div>
        </div>
      </div>

      <div className="pt-6 border-t border-z-divisoria flex justify-end gap-4">
        <Button variant="secondary" onClick={handleRestoreBrand}>
          Restaurar Padrão
        </Button>
        <Button onClick={handleSaveBrand}>
          <Save size={18} className="mr-2" /> Salvar Identidade
        </Button>
      </div>
    </div>
  );

  const renderGoalsTab = () => {
    if (!goals) return <div className="text-z-apagado p-8 text-center">Carregando metas...</div>;

    // Ensure projections array exists with defaults
    const safeGoals = {
      ...goals,
      projections: goals.projections || [
        { month: 'Jan', target: 0 }, { month: 'Fev', target: 0 },
        { month: 'Mar', target: 0 }, { month: 'Abr', target: 0 },
        { month: 'Mai', target: 0 }, { month: 'Jun', target: 0 },
        { month: 'Jul', target: 0 }, { month: 'Ago', target: 0 },
        { month: 'Set', target: 0 }, { month: 'Out', target: 0 },
        { month: 'Nov', target: 0 }, { month: 'Dez', target: 0 },
      ],
      monthlyLoanGoal: goals.monthlyLoanGoal || 0,
      monthlyClientGoal: goals.monthlyClientGoal || 0,
      monthlyApprovalRateGoal: goals.monthlyApprovalRateGoal || 0,
      expectedGrowthRate: goals.expectedGrowthRate || 0,
      goalPeriod: goals.goalPeriod || new Date().toLocaleDateString('pt-BR', { month: '2-digit', year: 'numeric' }),
    };

    /** Meta é campo digitado: o detalhe explica o que ela é e avisa que não é resultado. */
    const origemDaMeta = (titulo: string, valor: string, definicao: string): (() => DaTela) => () => ({
      titulo, valor, definicao, fonte: 'Metas (GET /settings/goals)', periodo: `Período informado: ${safeGoals.goalPeriod}`,
      aviso: 'É uma meta digitada, não um resultado. O período é texto livre e não troca de mês sozinho. Se a consulta falhar, a tela mostra metas padrão sem avisar.',
    });
    const metaVolume = origemDaMeta('Meta Volume Emprestado', brl(safeGoals.monthlyLoanGoal), 'Quanto a empresa quer emprestar no mês.');
    const metaClientes = origemDaMeta('Meta Novos Clientes', String(safeGoals.monthlyClientGoal), 'Quantos clientes novos a empresa quer no mês.');
    const metaAprovacao = origemDaMeta('Meta Taxa de Aprovação', `${safeGoals.monthlyApprovalRateGoal}%`, 'Percentual de aprovação que a empresa quer alcançar.');
    const metaCrescimento = origemDaMeta('Crescimento Esperado', `${safeGoals.expectedGrowthRate}% ao mês`, 'Crescimento mensal esperado pela empresa.');
    const metaPeriodo = origemDaMeta('Período da Meta', safeGoals.goalPeriod, 'Mês e ano a que as metas se referem.');
    const origemDoMes = (proj: { month: string; target: number }) => (): DaTela => ({
      titulo: `Projeção de ${proj.month}`, valor: brl(proj.target), definicao: 'Receita projetada para o mês, digitada nesta tela.', fonte: 'Metas (GET /settings/goals)', periodo: 'O ano não é gravado na projeção',
      aviso: 'É uma projeção digitada, não é receita real nem calculada. Se a consulta falhar, a tela mostra valores padrão sem avisar.',
    });
    const totalProjetado = safeGoals.projections.reduce((acc, p) => acc + p.target, 0);

    return (
      <div className="space-y-8 animate-in fade-in slide-in-from-bottom-2">
        {/* Monthly Goals */}
        <div data-tb-tour="admin.ajustes.metas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-acento-marca-suave/20 rounded-xl">
              <Target size={24} className="text-acento-marca" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-tinta">Metas do Mês</h2>
              <p className="text-z-secundario text-sm">Defina suas metas mensais que aparecerão no Dashboard</p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <div {...corpo('admin.ajustes.meta_volume', metaVolume)} className="bg-base-poco border border-z-divisoria rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-acento-marca-suave/20 rounded-lg">
                  <DollarSign size={20} className="text-acento-marca" />
                </div>
                <label className="text-sm text-z-secundario">Meta Volume Emprestado</label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-z-apagado">R$</span>
                <input
                  type="number"
                  value={safeGoals.monthlyLoanGoal}
                  onChange={(e) => setGoals({ ...safeGoals, monthlyLoanGoal: Number(e.target.value) })}
                  className={inputStyle}
                  step="10000"
                />
              </div>
              <p className="text-xs text-z-sutil mt-2">Valor total a emprestar no mês</p>
              <VerDetalhes chave="admin.ajustes.meta_volume" origem={metaVolume} rotulo="meta de volume emprestado" className="-ml-2" />
            </div>

            <div {...corpo('admin.ajustes.meta_clientes', metaClientes)} className="bg-base-poco border border-z-divisoria rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-blue-500/20 rounded-lg">
                  <Users size={20} className="text-sinal-blue-400" />
                </div>
                <label className="text-sm text-z-secundario">Meta Novos Clientes</label>
              </div>
              <input
                type="number"
                value={safeGoals.monthlyClientGoal}
                onChange={(e) => setGoals({ ...safeGoals, monthlyClientGoal: Number(e.target.value) })}
                className={inputStyle}
              />
              <p className="text-xs text-z-sutil mt-2">Quantidade de novos clientes</p>
              <VerDetalhes chave="admin.ajustes.meta_clientes" origem={metaClientes} rotulo="meta de novos clientes" className="-ml-2" />
            </div>

            <div {...corpo('admin.ajustes.meta_aprovacao', metaAprovacao)} className="bg-base-poco border border-z-divisoria rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-green-500/20 rounded-lg">
                  <Percent size={20} className="text-sinal-green-400" />
                </div>
                <label className="text-sm text-z-secundario">Meta Taxa de Aprovação</label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={safeGoals.monthlyApprovalRateGoal}
                  onChange={(e) => setGoals({ ...safeGoals, monthlyApprovalRateGoal: Number(e.target.value) })}
                  className={inputStyle}
                  min="0"
                  max="100"
                />
                <span className="text-z-apagado">%</span>
              </div>
              <p className="text-xs text-z-sutil mt-2">Percentual de aprovações</p>
              <VerDetalhes chave="admin.ajustes.meta_aprovacao" origem={metaAprovacao} rotulo="meta de taxa de aprovação" className="-ml-2" />
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6 mt-6">
            <div {...corpo('admin.ajustes.meta_crescimento', metaCrescimento)} className="bg-base-poco border border-z-divisoria rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-purple-500/20 rounded-lg">
                  <TrendingUp size={20} className="text-sinal-purple-400" />
                </div>
                <label className="text-sm text-z-secundario">Crescimento Esperado (%)</label>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={safeGoals.expectedGrowthRate}
                  onChange={(e) => setGoals({ ...safeGoals, expectedGrowthRate: Number(e.target.value) })}
                  className={inputStyle}
                  step="0.5"
                />
                <span className="text-z-apagado">% ao mês</span>
              </div>
              <VerDetalhes chave="admin.ajustes.meta_crescimento" origem={metaCrescimento} rotulo="crescimento esperado" className="-ml-2" />
            </div>

            <div {...corpo('admin.ajustes.meta_periodo', metaPeriodo)} className="bg-base-poco border border-z-divisoria rounded-xl p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="p-2 bg-orange-500/20 rounded-lg">
                  <Target size={20} className="text-sinal-orange-400" />
                </div>
                <label className="text-sm text-z-secundario">Período da Meta</label>
              </div>
              <input
                type="text"
                value={safeGoals.goalPeriod}
                onChange={(e) => setGoals({ ...safeGoals, goalPeriod: e.target.value })}
                className={inputStyle}
                placeholder="12/2024"
              />
              <p className="text-xs text-z-sutil mt-2">Mês/Ano de referência</p>
              <VerDetalhes chave="admin.ajustes.meta_periodo" origem={metaPeriodo} rotulo="período da meta" className="-ml-2" />
            </div>
          </div>
        </div>

        {/* Annual Projections */}
        <div data-tb-tour="admin.ajustes.projecoes" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 bg-purple-500/20 rounded-xl">
              <TrendingUp size={24} className="text-sinal-purple-400" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-tinta">Projeções Anuais</h2>
              <p className="text-z-secundario text-sm">Configure a projeção de receita para cada mês do ano</p>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {safeGoals.projections.map((proj, index) => (
              <div key={proj.month} {...corpo('admin.ajustes.projecao_mes', origemDoMes(proj))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                <label className="block text-xs text-z-apagado mb-2 font-bold uppercase">{proj.month}</label>
                <div className="flex items-center gap-1">
                  <span className="text-z-sutil text-xs">R$</span>
                  <input
                    type="number"
                    value={proj.target}
                    onChange={(e) => updateProjection(index, Number(e.target.value))}
                    className="w-full bg-z-cartao border border-z-campo-700 rounded-lg p-2 text-tinta text-sm focus:border-acento-foco outline-none"
                    step="5000"
                  />
                </div>
                <VerDetalhes chave="admin.ajustes.projecao_mes" origem={origemDoMes(proj)} rotulo={`projeção de ${proj.month}`} className="-ml-2" />
              </div>
            ))}
          </div>

          <div {...cartao('admin.ajustes.projecao_total', () => ({
            titulo: 'Total Projeção Anual', valor: brl(totalProjetado), definicao: 'Soma dos 12 valores digitados acima.', fonte: 'Metas (GET /settings/goals)', periodo: 'O ano não é gravado na projeção',
            aviso: 'É uma projeção digitada, não é receita real nem calculada. Inclui mudanças ainda não salvas. Se a consulta falhar, a tela mostra valores padrão sem avisar.',
            total: totalProjetado, formatar: brl, registros: safeGoals.projections.map(p => ({ id: p.month, titulo: p.month, valor: brl(p.target), soma: p.target })),
          }))} className="mt-4 p-4 bg-base-rebaixo/50 rounded-xl border border-z-divisoria">
            <div className="flex justify-between items-center">
              <span className="text-z-secundario text-sm">Total Projeção Anual:</span>
              <span className="text-acento-ouro font-bold text-lg">
                R$ {totalProjetado.toLocaleString()}
              </span>
            </div>
          </div>
        </div>

        {/* Save Button */}
        <div className="flex justify-end">
          <Button onClick={handleSaveGoals} isLoading={loadingGoals} className="px-8">
            <Save size={18} className="mr-2" /> Salvar Metas e Projeções
          </Button>
        </div>
      </div>
    );
  };

  // Render Theme Tab (Cores em Tempo Real)
  const renderThemeTab = () => {
    const colorFields = [
      { key: 'primaryColor', label: 'Cor Primária (Dourado)', description: 'Cor principal do sistema' },
      { key: 'secondaryColor', label: 'Cor Secundária', description: 'Cor de fundo secundária' },
      { key: 'accentColor', label: 'Cor de Destaque (Verde)', description: 'Botões de ação, sucesso' },
      { key: 'dangerColor', label: 'Cor de Perigo (Vermelho)', description: 'Alertas, erros, exclusão' },
      { key: 'warningColor', label: 'Cor de Aviso (Amarelo)', description: 'Avisos, pendências' },
      { key: 'successColor', label: 'Cor de Sucesso', description: 'Confirmações, aprovações' },
      { key: 'backgroundColor', label: 'Cor de Fundo', description: 'Background geral' },
      { key: 'cardColor', label: 'Cor dos Cards', description: 'Fundo de painéis e cards' },
      { key: 'textColor', label: 'Cor do Texto', description: 'Texto principal' }
    ];

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-gradient-to-r from-sinal-purple-900/30 to-sinal-pink-900/30 border border-sinal-purple-700/30 rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-4">
            <Palette className="text-sinal-purple-400" size={28} />
            <div>
              <h2 className="text-2xl font-bold text-tinta">Paleta de Cores</h2>
              <p className="text-z-secundario text-sm">Personalize as cores do sistema em tempo real</p>
            </div>
          </div>
          <p className="text-z-tinta-300 text-sm">
            As alterações são aplicadas <strong className="text-sinal-purple-400">instantaneamente</strong> em todo o sistema,
            tanto para administradores quanto para clientes.
          </p>
        </div>

        {/* Color Pickers Grid */}
        <div data-tb-tour="admin.ajustes.paleta" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {colorFields.map((field) => (
            <div key={field.key} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
              <label className="block text-sm font-bold text-tinta mb-1">{field.label}</label>
              <p className="text-xs text-z-apagado mb-3">{field.description}</p>
              <div className="flex items-center gap-3">
                <input
                  type="color"
                  value={(themeColors as any)[field.key]}
                  onChange={(e) => setThemeColors(prev => ({ ...prev, [field.key]: e.target.value }))}
                  className="w-12 h-12 rounded-lg border-2 border-z-campo-700 cursor-pointer"
                />
                <input
                  type="text"
                  value={(themeColors as any)[field.key]}
                  onChange={(e) => setThemeColors(prev => ({ ...prev, [field.key]: e.target.value }))}
                  className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-2 text-tinta text-sm font-mono uppercase"
                  placeholder="#FFFFFF"
                />
                <div
                  className="w-10 h-10 rounded-lg border border-z-borda-forte"
                  style={{ backgroundColor: (themeColors as any)[field.key] }}
                />
              </div>
            </div>
          ))}
        </div>

        {/* Preview */}
        <div data-tb-tour="admin.ajustes.previa" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
            ??? Preview em Tempo Real
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl" style={{ backgroundColor: themeColors.cardColor }}>
              <div className="w-full h-3 rounded" style={{ backgroundColor: themeColors.primaryColor }} />
              <p className="text-xs mt-2" style={{ color: themeColors.textColor }}>Primária</p>
            </div>
            <div className="p-4 rounded-xl" style={{ backgroundColor: themeColors.cardColor }}>
              <div className="w-full h-3 rounded" style={{ backgroundColor: themeColors.accentColor }} />
              <p className="text-xs mt-2" style={{ color: themeColors.textColor }}>Destaque</p>
            </div>
            <div className="p-4 rounded-xl" style={{ backgroundColor: themeColors.cardColor }}>
              <div className="w-full h-3 rounded" style={{ backgroundColor: themeColors.dangerColor }} />
              <p className="text-xs mt-2" style={{ color: themeColors.textColor }}>Perigo</p>
            </div>
            <div className="p-4 rounded-xl" style={{ backgroundColor: themeColors.cardColor }}>
              <div className="w-full h-3 rounded" style={{ backgroundColor: themeColors.successColor }} />
              <p className="text-xs mt-2" style={{ color: themeColors.textColor }}>Sucesso</p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-4 justify-end">
          <Button variant="secondary" onClick={handleResetTheme}>
            <RotateCcw size={18} className="mr-2" /> Restaurar Padrão
          </Button>
          <Button onClick={handleSaveTheme} isLoading={loadingTheme} className="bg-sinal-purple-500 hover:bg-purple-600">
            <Save size={18} className="mr-2" /> Salvar Cores
          </Button>
        </div>
      </div>
    );
  };

  const renderGeofencingTab = () => {
    return (
      <div className="space-y-6">
        {/* Enable/Disable Toggle */}
        <div data-tb-tour="admin.ajustes.regiao" className="flex items-center justify-between p-4 bg-z-cartao rounded-xl border border-z-divisoria">
          <div>
            <h3 className="text-lg font-bold text-tinta">Geolocalização Ativa</h3>
            <p className="text-sm text-z-secundario">Ativar/desativar restrição por região</p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={geofence.enabled}
              onChange={(e) => setGeofence({...geofence, enabled: e.target.checked})}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-z-trilho peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-acento"></div>
          </label>
        </div>

        {/* Allowed States */}
        <div data-tb-tour="admin.ajustes.estados" className="p-4 bg-z-cartao rounded-xl border border-z-divisoria">
          <h3 className="text-lg font-bold text-tinta mb-2">Estados Permitidos (UF)</h3>
          <p className="text-sm text-z-secundario mb-4">Lista de estados onde o empréstimo pode ser contratado</p>

          <div className="flex gap-2 mb-4">
            <input
              type="text"
              placeholder="Ex: SP"
              value={newStateInput}
              onChange={(e) => setNewStateInput(e.target.value.toUpperCase())}
              className="flex-1 bg-z-apoio border border-z-campo-700 rounded-lg px-3 py-2 text-tinta uppercase"
              maxLength={2}
            />
            <button
              onClick={() => {
                if (newStateInput && newStateInput.length === 2 && !geofence.allowedStates.includes(newStateInput)) {
                  setGeofence({...geofence, allowedStates: [...geofence.allowedStates, newStateInput]});
                  setNewStateInput('');
                }
              }}
              className="bg-acento text-base-sobre-destaque px-4 py-2 rounded-lg font-bold hover:bg-acento-b8963a"
            >
              Adicionar
            </button>
          </div>

          {geofence.allowedStates.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {geofence.allowedStates.map((state) => (
                <span key={state} className="bg-z-apoio border border-z-borda px-3 py-1 rounded-full text-sm text-tinta flex items-center gap-2">
                  {state}
                  <button
                    onClick={() => setGeofence({...geofence, allowedStates: geofence.allowedStates.filter(s => s !== state)})}
                    className="text-sinal-red-400 hover:text-sinal-red-300"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-z-apagado italic">Nenhum estado configurado (todos permitidos se geolocalização ativa)</p>
          )}
        </div>

        {/* Allowed Cities */}
        <div className="p-4 bg-z-cartao rounded-xl border border-z-divisoria">
          <h3 className="text-lg font-bold text-tinta mb-2">Cidades Permitidas</h3>
          <p className="text-sm text-z-secundario mb-4">Lista de cidades específicas (opcional — se vazia, todos os municípios dos estados permitidos são aceitos)</p>

          <div className="flex gap-2 mb-4">
            <input
              type="text"
              placeholder="Ex: São Paulo"
              value={newCityInput}
              onChange={(e) => setNewCityInput(e.target.value)}
              className="flex-1 bg-z-apoio border border-z-campo-700 rounded-lg px-3 py-2 text-tinta"
            />
            <button
              onClick={() => {
                if (newCityInput && !geofence.allowedCities.includes(newCityInput)) {
                  setGeofence({...geofence, allowedCities: [...geofence.allowedCities, newCityInput]});
                  setNewCityInput('');
                }
              }}
              className="bg-acento text-base-sobre-destaque px-4 py-2 rounded-lg font-bold hover:bg-acento-b8963a"
            >
              Adicionar
            </button>
          </div>

          {geofence.allowedCities.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {geofence.allowedCities.map((city) => (
                <span key={city} className="bg-z-apoio border border-z-borda px-3 py-1 rounded-full text-sm text-tinta flex items-center gap-2">
                  {city}
                  <button
                    onClick={() => setGeofence({...geofence, allowedCities: geofence.allowedCities.filter(c => c !== city)})}
                    className="text-sinal-red-400 hover:text-sinal-red-300"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-z-apagado italic">Nenhuma cidade configurada</p>
          )}
        </div>

        {/* Block Message */}
        <div data-tb-tour="admin.ajustes.bloqueio" className="p-4 bg-z-cartao rounded-xl border border-z-divisoria">
          <h3 className="text-lg font-bold text-tinta mb-2">Mensagem de Bloqueio</h3>
          <p className="text-sm text-z-secundario mb-4">Mensagem exibida quando o cliente está fora da área de atendimento</p>

          <textarea
            value={geofence.blockMessage}
            onChange={(e) => setGeofence({...geofence, blockMessage: e.target.value})}
            rows={3}
            className="w-full bg-z-apoio border border-z-campo-700 rounded-lg px-3 py-2 text-tinta"
          />
        </div>

        {/* Save Button */}
        <div className="flex justify-end">
          <button
            onClick={handleSaveGeofence}
            disabled={loadingGeofence}
            className="bg-acento text-base-sobre-destaque px-6 py-3 rounded-lg font-bold hover:bg-acento-b8963a disabled:opacity-50"
          >
            {loadingGeofence ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
      </div>
    );
  };


  return (
    <div data-tb-ctx={`admin.ajustes.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
      <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
          <SettingsIcon size={32} /> Configurações do Sistema
        </h1>
      </div>

      <Aparencia className="mb-6 max-w-xl" />

      <div data-tb-tour="admin.ajustes.abas" data-ui="tabs" className="flex flex-wrap gap-2 mb-8 bg-z-cartao/50 p-1 rounded-xl w-fit border border-z-divisoria">
        {['FINANCIAL', 'GOALS', 'AUTOMATION', 'INTEGRATION', 'BRANDING', 'TEMA', 'PAYMENTS', 'GEOFENCING'].map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab as any)}
            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === tab
              ? 'bg-acento text-base-sobre-destaque shadow-lg'
              : 'text-z-secundario hover:text-tinta hover:bg-z-apoio'
              }`}
          >
            {tab === 'FINANCIAL' ? 'Financeiro' :
              tab === 'GOALS' ? 'Metas' :
                tab === 'AUTOMATION' ? 'Automação' :
                  tab === 'INTEGRATION' ? 'Integrações' :
                    tab === 'BRANDING' ? 'Identidade Visual' :
                      tab === 'TEMA' ? 'Cores' :
                        tab === 'PAYMENTS' ? 'Pagamentos' :
                          tab === 'GEOFENCING' ? '📍 Região' : tab}
          </button>
        ))}
      </div>

      {activeTab === 'FINANCIAL' && renderFinancialTab()}
      {activeTab === 'GOALS' && renderGoalsTab()}
      {activeTab === 'AUTOMATION' && renderAutomationTab()}
      {activeTab === 'INTEGRATION' && <>{renderIntegrationTab()}<div className="mt-6"><TesteDePush /></div></>}
      {activeTab === 'BRANDING' && <>{renderBrandingTab()}<EmpresaPorFuncao /></>}
      {activeTab === 'TEMA' && renderThemeTab()}
      {activeTab === 'PAYMENTS' && <PIXSettings settings={settings} onUpdate={loadData} />}
      {activeTab === 'GEOFENCING' && renderGeofencingTab()}

      {/* Modals */}
      {isPkgModalOpen && (
        <Modal title={currentPkg.id ? 'Editar Pacote' : 'Novo Pacote'} onClose={() => setIsPkgModalOpen(false)}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-z-secundario mb-1">Nome do Pacote</label>
              <input value={currentPkg.name || ''} onChange={e => setCurrentPkg({ ...currentPkg, name: e.target.value })} className={inputStyle} placeholder="Ex: Ouro" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-z-secundario mb-1">Min (R$)</label>
                <input type="number" value={currentPkg.minValue || ''} onChange={e => setCurrentPkg({ ...currentPkg, minValue: Number(e.target.value) })} className={inputStyle} />
              </div>
              <div>
                <label className="block text-sm text-z-secundario mb-1">Máx (R$)</label>
                <input type="number" value={currentPkg.maxValue || ''} onChange={e => setCurrentPkg({ ...currentPkg, maxValue: Number(e.target.value) })} className={inputStyle} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-z-secundario mb-1">Juros (%)</label>
                <input type="number" step="0.1" value={currentPkg.interestRate || ''} onChange={e => setCurrentPkg({ ...currentPkg, interestRate: Number(e.target.value) })} className={inputStyle} />
              </div>
              <div>
                <label className="block text-sm text-z-secundario mb-1">Recorrências (Max)</label>
                <input type="number" value={currentPkg.maxInstallments || ''} onChange={e => setCurrentPkg({ ...currentPkg, maxInstallments: Number(e.target.value) })} className={inputStyle} />
              </div>
            </div>
            <Button onClick={handleSavePackage} isLoading={loadingPkg} className="w-full mt-2">Salvar Pacote</Button>
          </div>
        </Modal>
      )}

      {isRuleModalOpen && (
        <Modal title={currentRule.id ? 'Editar Regra' : 'Nova Regra'} onClose={() => setIsRuleModalOpen(false)}>
          <div className="space-y-4">
            <div>
              <label className="block text-sm text-z-secundario mb-1">Quando enviar?</label>
              <div className="flex gap-2">
                <select
                  value={currentRule.daysOffset}
                  onChange={e => setCurrentRule({ ...currentRule, daysOffset: Number(e.target.value) })}
                  className={inputStyle}
                >
                  <option value={-3}>3 dias antes</option>
                  <option value={-1}>1 dia antes</option>
                  <option value={0}>No dia do vencimento</option>
                  <option value={1}>1 dia de atraso</option>
                  <option value={3}>3 dias de atraso</option>
                  <option value={5}>5 dias de atraso</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm text-z-secundario mb-1">Canal de Envio</label>
              <select
                value={currentRule.type}
                onChange={e => setCurrentRule({ ...currentRule, type: e.target.value as CollectionRuleType })}
                className={inputStyle}
              >
                <option value="WHATSAPP">WhatsApp</option>
                <option value="EMAIL">Email</option>
                <option value="SMS">SMS</option>
              </select>
            </div>

            <div>
              <label className="block text-sm text-z-secundario mb-1">Mensagem</label>
              <textarea
                value={currentRule.messageTemplate || ''}
                onChange={e => setCurrentRule({ ...currentRule, messageTemplate: e.target.value })}
                className={`${inputStyle} h-24 resize-none`}
                placeholder="Olá {nome}, sua fatura vence hoje..."
              />
              <p className="text-xs text-z-apagado mt-1">Variáveis: {'{nome}'}, {'{valor}'}, {'{vencimento}'}, {'{link_pagamento}'}</p>
            </div>

            <Button onClick={handleSaveRule} isLoading={loadingAutomation} className="w-full mt-2">Salvar Regra</Button>
          </div>
        </Modal>
      )}
    </div>
  );
};

const Modal = ({ title, onClose, children }: any) => (
  <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg p-6 shadow-2xl animate-in zoom-in duration-200">
      <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
        <h3 className="text-xl font-bold text-acento-ouro">{title}</h3>
        <button onClick={onClose} className="text-z-apagado hover:text-tinta"><X /></button>
      </div>
      {children}
    </div>
  </div>
);






