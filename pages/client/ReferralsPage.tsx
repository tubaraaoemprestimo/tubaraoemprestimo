import React, { useState, useEffect } from 'react';
import { Gift, Trophy, Star, CheckCircle, Clock, TrendingUp, Users, Coins, Share2, Copy } from 'lucide-react';
import { referralService, MyReferralsData } from '../../services/referralService';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/Button';

export const ReferralsPage: React.FC = () => {
  const { addToast } = useToast();
  const [data, setData] = useState<MyReferralsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const result = await referralService.getMyReferrals();
      setData(result);
    } catch (e) {
      console.error('Error loading referrals data:', e);
    } finally {
      setLoading(false);
    }
  };

  const copyCode = () => {
    if (data?.referralCode) {
      navigator.clipboard.writeText(data.referralCode);
      addToast('Codigo copiado!', 'success');
    }
  };

  const shareCode = async () => {
    if (!data?.referralCode) return;
    const shared = await referralService.shareCode(data.referralCode);
    if (shared) addToast('Compartilhado com sucesso!', 'success');
  };

  const rules = referralService.getRewardRules();
  const approvedCount = data?.referrals.filter(r => r.status === 'APPROVED').length || 0;
  const pendingCount = data?.referrals.filter(r => r.status === 'PENDING').length || 0;

  if (loading) {
    return (
      <div className="min-h-screen bg-base-fundo flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-acento"></div>
      </div>
    );
  }

  return (
    <div data-ui="referrals" className="min-h-screen bg-base-fundo text-tinta font-sans pb-20">
      {/* Header */}
      <div data-tb-tour="cliente.indicacoes.topo" className="bg-gradient-to-br from-sinal-emerald-900/50 to-base-fundo border-b border-sinal-emerald-900/30 p-6">
        <h1 className="text-2xl font-bold mb-2">Indicacao & Recompensas</h1>
        <p className="text-z-secundario text-sm">Indique amigos e ganhe pontos e dinheiro!</p>
      </div>

      <div className="max-w-xl mx-auto px-4 py-6 space-y-6">

        {/* Meu Codigo */}
        <div className="bg-gradient-to-r from-sinal-emerald-900/30 to-z-cartao border border-sinal-emerald-700/50 rounded-2xl p-6 text-center">
          <Trophy className="mx-auto text-sinal-emerald-400 mb-3" size={48} />
          <h2 className="font-bold text-lg mb-2">Seu Codigo de Indicacao</h2>
          {data?.referralCode ? (
            <>
              <div className="bg-base-poco rounded-xl p-4 mb-4 border border-sinal-emerald-800">
                <span className="text-3xl font-mono font-bold text-sinal-emerald-400 tracking-wider">{data.referralCode}</span>
              </div>
              <div className="flex gap-3">
                <Button onClick={copyCode} variant="secondary" className="flex-1">
                  <Copy size={16} className="mr-2" /> Copiar
                </Button>
                <Button onClick={shareCode} className="flex-1 bg-sinal-emerald-600 hover:bg-sinal-emerald-700">
                  <Share2 size={16} className="mr-2" /> Compartilhar
                </Button>
              </div>
            </>
          ) : (
            <p className="text-z-secundario">Seu codigo sera gerado automaticamente.</p>
          )}

          <div className="mt-4 text-xs text-z-apagado space-y-1">
            <p>Quando alguem usar seu codigo e a solicitacao for aprovada, voce ganha pontos!</p>
            <p>Pontos podem ser trocados por descontos ou dinheiro.</p>
          </div>
        </div>

        {/* Pontuacao */}
        <div data-tb-tour="cliente.indicacoes.pontos" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
            <Coins className="text-acento-marca" />
            Seus Pontos
          </h3>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-base-rebaixo/50 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-acento-ouro">{data?.points || 0}</div>
              <div className="text-xs text-z-apagado">Total</div>
            </div>
            <div className="bg-base-rebaixo/50 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-sinal-emerald-400">R$ {(data?.totalBonus || 0).toFixed(0)}</div>
              <div className="text-xs text-z-apagado">Bonus</div>
            </div>
            <div className="bg-base-rebaixo/50 rounded-xl p-4 text-center">
              <div className="text-2xl font-bold text-sinal-blue-400">{data?.referrals.length || 0}</div>
              <div className="text-xs text-z-apagado">Indicados</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-sinal-emerald-900/20 border border-sinal-emerald-700/30 rounded-xl p-4">
              <Users className="text-sinal-emerald-400 mb-2" size={24} />
              <div className="text-2xl font-bold">{approvedCount}</div>
              <div className="text-xs text-z-secundario">Aprovados</div>
            </div>
            <div className="bg-sinal-yellow-900/20 border border-sinal-yellow-700/30 rounded-xl p-4">
              <Clock className="text-sinal-yellow-400 mb-2" size={24} />
              <div className="text-2xl font-bold">{pendingCount}</div>
              <div className="text-xs text-z-secundario">Pendentes</div>
            </div>
          </div>
        </div>

        {/* Historico de Indicacoes */}
        <div data-tb-tour="cliente.indicacoes.historico" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
          <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
            <TrendingUp className="text-z-secundario" />
            Historico de Indicacoes
          </h3>
          {(data?.referrals.length || 0) > 0 ? (
            <div className="space-y-3">
              {data!.referrals.map((ref) => (
                <div key={ref.id} className="bg-base-rebaixo/50 rounded-xl p-4 border border-z-divisoria">
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <p className="font-bold">{ref.referred_name}</p>
                      <p className="text-xs text-z-apagado">{new Date(ref.created_at).toLocaleDateString('pt-BR')}</p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${ref.status === 'APPROVED' ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                        ref.status === 'PENDING' ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                          'bg-sinal-red-900/50 text-sinal-red-400'
                      }`}>
                      {ref.status === 'APPROVED' ? 'Aprovado' :
                        ref.status === 'PENDING' ? 'Pendente' : 'Rejeitado'}
                    </span>
                  </div>
                  {ref.status === 'APPROVED' && (
                    <div className="flex gap-4 text-sm">
                      <span className="text-sinal-emerald-400 font-bold">+{ref.points_awarded} pts</span>
                      {ref.bonus_amount > 0 && (
                        <span className="text-acento-ouro font-bold">+R$ {ref.bonus_amount.toFixed(2)}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-z-apagado">
              <Users className="mx-auto mb-3 opacity-50" size={48} />
              <p>Voce ainda nao tem indicacoes.</p>
              <p className="text-sm">Compartilhe seu codigo e comece a ganhar!</p>
            </div>
          )}
        </div>

        {/* Regras Detalhadas */}
        <div data-tb-tour="cliente.indicacoes.regras" className="bg-gradient-to-br from-z-cartao to-base-fundo border border-z-divisoria rounded-2xl p-6">
          <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
            <Gift className="text-acento-marca" />
            Como Funciona
          </h3>
          <div className="space-y-4 text-sm">
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full bg-sinal-emerald-900/50 flex items-center justify-center shrink-0 text-sinal-emerald-400 font-bold">1</div>
              <div>
                <p className="font-bold text-tinta">Compartilhe seu código</p>
                <p className="text-z-secundario">Envie para amigos, família ou redes sociais.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full bg-sinal-emerald-900/50 flex items-center justify-center shrink-0 text-sinal-emerald-400 font-bold">2</div>
              <div>
                <p className="font-bold text-tinta">Eles se cadastram com seu código</p>
                <p className="text-z-secundario">Na hora do cadastro, basta informar seu código.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="w-8 h-8 rounded-full bg-sinal-emerald-900/50 flex items-center justify-center shrink-0 text-sinal-emerald-400 font-bold">3</div>
              <div>
                <p className="font-bold text-tinta">Receba recompensas</p>
                <p className="text-z-secundario">Pontos e bônus quando o empréstimo for aprovado.</p>
              </div>
            </div>
          </div>

          {/* Card de Regras Detalhadas */}
          <div className="mt-6 space-y-3">
            <div className="p-4 bg-sinal-emerald-900/20 border border-sinal-emerald-700/30 rounded-xl space-y-2">
              <p className="text-sm font-bold text-sinal-emerald-300">🎯 Pontuação:</p>
              <ul className="text-sm text-z-tinta-300 space-y-1.5 list-none">
                <li className="flex items-center gap-2">
                  <CheckCircle size={14} className="text-sinal-emerald-500 shrink-0" />
                  Indicação aprovada: <strong className="text-sinal-emerald-400">100 pontos</strong>
                </li>
                <li className="flex items-center gap-2">
                  <Star size={14} className="text-acento-marca shrink-0" />
                  Contrato acima de R$ 5.000: <strong className="text-acento-ouro">+ R$ 50</strong> (em pontos)
                </li>
                <li className="flex items-center gap-2">
                  <Trophy size={14} className="text-sinal-yellow-400 shrink-0" />
                  Contrato acima de R$ 10.000: <strong className="text-sinal-yellow-400">+ R$ 100</strong> (em pontos)
                </li>
              </ul>
            </div>

            <div className="p-4 bg-acento-ouro/10 border border-acento-ouro/30 rounded-xl space-y-2">
              <p className="text-sm font-bold text-acento-ouro">💰 Conversão:</p>
              <ul className="text-sm text-z-tinta-300 space-y-1.5 list-none">
                <li className="flex items-center gap-2">
                  <Coins size={14} className="text-acento-marca shrink-0" />
                  100 pontos = <strong className="text-tinta">R$ 20,00</strong>
                </li>
                <li className="flex items-center gap-2">
                  <TrendingUp size={14} className="text-acento-marca shrink-0" />
                  Saque mínimo: <strong className="text-tinta">500 pontos (R$ 100)</strong>
                </li>
              </ul>
            </div>

            <div className="p-3 bg-sinal-red-900/20 border border-sinal-red-700/30 rounded-xl">
              <p className="text-xs text-sinal-red-300">
                <strong>⚠️ Atenção:</strong> A recompensa só é validada após o pagamento do <strong>1º pagamento</strong> do indicado. Indicações reprovadas ou inadimplentes não geram pontos.
              </p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
};
