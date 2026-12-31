import React, { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, Copy, FileText, Gift, LogOut, Shield } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { MeusDados, OpcoesDaConta } from '../../components/conta/MeusDados';
import { Cabecalho, Falha } from '../../components/conta/ui';
import { FotoDoPerfil } from '../../components/foto/FotoDoPerfil';
import { SegurancaDaConta } from '../../components/google/SegurancaDaConta';
import { Aparencia } from '../../components/SeletorDeTema';
import { Skeleton } from '../../components/Skeleton';
import { useToast } from '../../components/Toast';
import { api } from '../../services/apiClient';
import { apiService } from '../../services/apiService';
import { Perfil, useConsulta } from '../../services/conta';
import { sincronizarFoto } from '../../services/foto';

const SITUACAO = { ATIVO: 'Cliente ativo', BLOQUEADO: 'Cadastro em conferência. Fale com a equipe.', OUTRA: 'Cliente' };

export const Profile: React.FC = () => {
  const navigate = useNavigate(), { addToast } = useToast(), user = apiService.auth.getUser(), c = useConsulta<Perfil>(user ? '/perfil' : null), p = c.dados, [copiado, setCopiado] = useState(false);
  useEffect(() => {
    if (!user) { navigate('/login'); return; }
    void api.get<any>('/auth/me').then(({ data }) => sincronizarFoto(data?.user)); // a foto pode ter mudado em outro aparelho
  }, []);
  if (!user) return null;
  const sair = async () => { await apiService.auth.signOut(); navigate('/login'); };
  const copiar = async () => { try { await navigator.clipboard.writeText(p!.codigoIndicacao!); setCopiado(true); addToast('Código copiado!', 'success'); setTimeout(() => setCopiado(false), 2000); } catch { addToast('Não foi possível copiar. Selecione o código e copie.', 'error'); } };
  const documento = (icone: React.ReactNode, titulo: string, texto: string, href: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="flex w-full items-center gap-4 rounded-xl border border-z-divisoria bg-z-cartao p-4 text-left transition-colors hover:border-acento-ouro/50">
      <span className="rounded-lg bg-base-poco p-2 text-z-secundario">{icone}</span><span className="flex-1"><span className="block font-medium text-tinta">{titulo}</span><span className="block text-xs text-z-secundario">{texto}</span></span><ChevronRight size={16} className="text-z-sutil" aria-hidden="true" />
    </a>
  );
  return (
    <div data-ui="profile" className="min-h-screen bg-base-fundo p-6 pb-24 text-tinta">
      <div className="mx-auto max-w-xl">
        <Cabecalho titulo="Meu Perfil" />
        <div data-ui="profile-grid" className="space-y-6">
          <div data-ui="personal" className="flex flex-col items-center rounded-3xl border border-z-divisoria bg-z-cartao p-6">
            <FotoDoPerfil user={user} />
            <h2 className="mt-4 break-words text-xl font-bold text-tinta">{p?.nome || user.name || 'Cliente'}</h2>
            <p className="mb-6 text-sm text-z-secundario">{!p ? (c.erro ? 'Dados indisponíveis agora' : 'Carregando…') : p.situacao ? SITUACAO[p.situacao] : 'Conta ainda não ligada a um cadastro'}</p>
            <div className="w-full space-y-4">
              {!p && c.carregando && <div role="status" aria-label="Carregando seus dados" className="space-y-3"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>}
              {c.erro && <Falha texto={c.erro.mensagem} onTentar={c.recarregar} />}
              {p && <>
                {p.faltas.length > 0 && <p role="status" className="rounded-xl border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-3 text-sm text-sinal-amber-200">Falta informar: {p.faltas.map(f => f.rotulo).join(', ')}.</p>}
                <MeusDados perfil={p} recarregar={c.recarregar} />
                {!p.vinculado && <p className="text-sm text-z-secundario">Se você já era cliente, peça à equipe o link de ativação para ver seus contratos aqui.</p>}
                {p.codigoIndicacao && (
                  <div className="rounded-xl border border-sinal-purple-700/50 bg-gradient-to-r from-sinal-purple-900/30 to-sinal-pink-900/30 p-4">
                    <div className="mb-2 flex items-center gap-2"><Gift size={18} className="text-sinal-purple-400" aria-hidden="true" /><span className="text-sm font-bold uppercase text-sinal-purple-300">Código de indicação</span></div>
                    <div className="flex items-center gap-2"><div className="flex-1 rounded-lg bg-base-poco p-3 text-center"><span className="font-mono text-2xl font-bold tracking-widest text-tinta">{p.codigoIndicacao}</span></div>
                      <button type="button" onClick={copiar} aria-label="Copiar código de indicação" className="rounded-lg bg-purple-600 p-3 text-white transition-colors hover:bg-purple-700">{copiado ? <CheckCircle2 size={20} /> : <Copy size={20} />}</button></div>
                  </div>)}
              </>}
            </div>
          </div>

          <div data-tb-tour="cliente.perfil.conta" data-ui="profile-settings" className="space-y-4">
            <h3 className="pl-2 text-sm uppercase tracking-widest text-z-apagado">Configurações</h3>
            <Aparencia />
            <SegurancaDaConta />
            <OpcoesDaConta semSessaoDeCadastro={!p?.vinculado} />
            {documento(<FileText size={20} />, 'Termos de Uso', 'Regras de uso do aplicativo', '/termos.html')}
            {documento(<Shield size={20} />, 'Política de Privacidade', 'Como seus dados são tratados', '/privacidade.html')}
          </div>

          <div data-tb-tour="cliente.perfil.sair" data-ui="logout" className="pt-8">
            <Button variant="danger" onClick={sair} className="w-full border border-sinal-red-900/50 bg-sinal-red-900/20 text-sinal-red-500 hover:bg-sinal-red-900/40"><LogOut size={18} /> Sair do App</Button>
          </div>
        </div>
      </div>
    </div>
  );
};
