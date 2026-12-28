import React, { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, FileText, Loader2 } from 'lucide-react';
import { BiometricAccessGate } from '../../components/BiometricAccessGate';
import { api } from '../../services/apiClientLoader';
import { apiService } from '../../services/apiService';
import { destino } from '../../services/destino';

const botao = 'block w-full min-h-[48px] rounded-xl px-4 py-3 font-bold text-center';

/** Contrato citado numa mensagem do WhatsApp. O endereço não abre nada sozinho: pede login e confere de quem é. */
export const DocumentoPorLink: React.FC = () => {
  const { id = '' } = useParams();
  useEffect(() => { destino.guardar(`/documento/contrato/${id}`); }, [id]); // qualquer caminho para o login (sessão vencida, "entrar com senha") volta para cá
  if (!apiService.auth.getUser()) { destino.guardar(`/documento/contrato/${id}`); return <Navigate to="/login" replace />; }
  return <BiometricAccessGate><Contrato id={id} /></BiometricAccessGate>;
};

const Contrato: React.FC<{ id: string }> = ({ id }) => {
  const navigate = useNavigate();
  const user = apiService.auth.getUser() as any;
  const aqui = `/documento/contrato/${id}`;
  const [url, setUrl] = useState('');
  const [erro, setErro] = useState('');
  const [vez, setVez] = useState(0);

  useEffect(() => {
    let ativo = true;
    setErro('');
    api.get(`/arquivos/-/contrato/${encodeURIComponent(id)}`).then(({ data, error }: any) => {
      if (!ativo) return;
      if (data?.url) { destino.esquecer(); setUrl(data.url); return; }
      setErro(typeof error === 'string' ? 'Sem conexão. Tente de novo.' : 'Este contrato não está na conta em que você entrou.');
    });
    return () => { ativo = false; };
  }, [id, user?.id, vez]);

  const inicio = user?.role === 'ADMIN' ? '/admin' : '/client/dashboard';
  const outraConta = async () => { destino.guardar(aqui); await apiService.auth.signOut(); navigate('/login', { replace: true }); };

  return (
    <main className="min-h-dvh bg-base-poco text-tinta px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-sm space-y-6 text-center">
        {url ? <>
          <FileText size={56} className="mx-auto text-acento-marca" />
          <h1 className="text-xl font-bold">Seu contrato</h1>
          <a href={url} target="_blank" rel="noopener noreferrer" className={`${botao} bg-acento text-base-sobre-destaque`}>Abrir contrato</a>
        </> : erro ? <div role="alert" className="space-y-4">
          <AlertTriangle size={48} className="mx-auto text-sinal-yellow-500" />
          <p>{erro}</p>
          <button onClick={() => setVez(v => v + 1)} className={`${botao} bg-acento text-base-sobre-destaque`}>Tentar de novo</button>
          <button onClick={outraConta} className={`${botao} bg-z-apoio`}>Entrar com outra conta</button>
        </div> : <Loader2 size={32} aria-label="Carregando" className="mx-auto text-acento-marca animate-spin" />}
        <button onClick={() => { destino.esquecer(); navigate(inicio); }} className="w-full min-h-[44px] text-sm text-z-secundario hover:text-tinta">Ir para o início</button>
      </div>
    </main>
  );
};
