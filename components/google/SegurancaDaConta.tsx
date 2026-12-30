import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, KeyRound, Link2, Link2Off, Lock, X } from 'lucide-react';
import { Button } from '../Button';
import { useToast } from '../Toast';
import { apiService } from '../../services/apiService';
import { clienteGoogle, google, mensagemDe, Prova } from '../../services/googleAuth';
import { BotaoGoogle } from './BotaoGoogle';

type Conta = { disponivel: boolean; vinculado: boolean; email: string | null; desde: string | null; temSenha: boolean };
type Janela = 'alterar' | 'criar' | 'vincular' | 'desvincular' | null;
const campo = 'mt-1 w-full rounded-lg border border-z-campo-700 bg-base-campo p-3 text-base text-tinta outline-none focus:border-acento-foco';
const TITULO = { alterar: 'Alterar senha', criar: 'Criar uma senha', vincular: 'Vincular conta Google', desvincular: 'Desvincular o Google' };

/** Perfil do cliente: senha e conta Google. Toda mudança pede uma confirmação feita agora. */
export function SegurancaDaConta() {
  const { addToast } = useToast();
  const [conta, setConta] = useState<Conta | null>(null), [janela, setJanela] = useState<Janela>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), [s, setS] = useState({ atual: '', nova: '', repetir: '' }), dlg = useRef<HTMLDialogElement>(null);
  const ler = async () => { const [{ data }, liberado] = await Promise.all([google.minhaConta(), clienteGoogle()]); if (data && typeof data.temSenha === 'boolean') setConta({ ...data, disponivel: data.disponivel && !!liberado }); };
  useEffect(() => { void ler(); }, []);
  useEffect(() => { const d = dlg.current; if (!d) return; if (janela && !d.open) d.showModal(); if (!janela && d.open) d.close(); }, [janela]);
  const abrir = (j: Janela) => { setS({ atual: '', nova: '', repetir: '' }); setErro(''); setJanela(j); }, fechar = () => { if (!ocupado) abrir(null); };
  const fazer = async (acao: () => Promise<{ error: any }>, feito: string) => { setErro(''); setOcupado(true); const { error } = await acao(); setOcupado(false); if (error) { setErro(mensagemDe(error)); return; } addToast(feito, 'success'); abrir(null); void ler(); };
  const novaValida = (min: number) => { if (s.nova.length < min) { setErro(`A nova senha precisa ter pelo menos ${min} caracteres.`); return false; } if (s.nova !== s.repetir) { setErro('As novas senhas não conferem.'); return false; } return true; };
  const enviar = (e: React.FormEvent) => {
    e.preventDefault();
    if (janela === 'alterar' && novaValida(6)) void fazer(() => apiService.changePassword(s.atual, s.nova), 'Senha alterada com sucesso!');
    if (janela === 'desvincular') void fazer(() => google.desvincular(s.atual), 'Conta Google desvinculada.');
  };
  const comGoogle = async (p: Prova) => { if (janela === 'vincular') await fazer(() => google.vincular(p, s.atual), 'Conta Google vinculada!'); if (janela === 'criar' && novaValida(8)) await fazer(() => google.criarSenha(p, s.nova), 'Senha criada! Agora você também entra com e-mail e senha.'); };
  const linha = 'flex w-full items-center gap-4 rounded-xl border border-z-divisoria bg-z-cartao p-4 text-left', bola = 'rounded-lg bg-base-poco p-2 text-z-secundario', semSenha = conta?.temSenha === false;
  const senhaAtual = <label className="block text-sm font-medium">Senha atual<input type="password" required autoComplete="current-password" className={campo} value={s.atual} onChange={e => setS({ ...s, atual: e.target.value })} /></label>;
  const novas = <><label className="block text-sm font-medium">Nova senha<input type="password" required autoComplete="new-password" className={campo} value={s.nova} onChange={e => setS({ ...s, nova: e.target.value })} /></label><label className="block text-sm font-medium">Repita a nova senha<input type="password" required autoComplete="new-password" className={campo} value={s.repetir} onChange={e => setS({ ...s, repetir: e.target.value })} /></label></>;

  return (
    <section aria-label="Segurança da conta" className="space-y-4">
      <button type="button" onClick={() => abrir(semSenha ? 'criar' : 'alterar')} className={`${linha} transition-colors hover:border-acento-ouro/50`}>
        <span className={bola}>{semSenha ? <KeyRound size={20} /> : <Lock size={20} />}</span><span className="flex-1"><span className="block font-medium text-tinta">{semSenha ? 'Criar senha' : 'Alterar Senha'}</span><span className="block text-xs text-z-secundario">{semSenha ? 'Hoje você entra só com o Google. Uma senha é sua segunda forma de entrar.' : 'Proteger minha conta'}</span></span>
      </button>
      {conta && (conta.vinculado || conta.disponivel) && <div data-ui="google-conta" className={`${linha} flex-wrap`}>
        <span className={bola}>{conta.vinculado ? <CheckCircle2 size={20} className="text-sinal-green-400" /> : <Link2 size={20} />}</span>
        <span className="min-w-0 flex-1 basis-40"><span className="block font-medium text-tinta">{conta.vinculado ? 'Google vinculado' : 'Google não vinculado'}</span><span className="block break-words text-xs text-z-secundario">{conta.vinculado ? `${conta.email}${conta.desde ? `, desde ${new Date(conta.desde).toLocaleDateString('pt-BR')}` : ''}` : 'Vincule para entrar sem digitar senha.'}</span></span>
        {conta.vinculado ? <Button type="button" size="sm" variant="secondary" className="min-h-[44px]" onClick={() => abrir(semSenha ? 'criar' : 'desvincular')}><Link2Off size={16} aria-hidden="true" /> Desvincular</Button> : <Button type="button" size="sm" variant="secondary" className="min-h-[44px]" onClick={() => abrir('vincular')}>Vincular</Button>}
      </div>}

      <dialog ref={dlg} onCancel={e => { e.preventDefault(); fechar(); }} aria-labelledby="seguranca-titulo" className="m-auto max-h-[94dvh] w-[calc(100%-2rem)] max-w-md rounded-2xl border border-z-divisoria bg-z-cartao p-6 text-tinta backdrop:bg-black/80">
        {janela && <form onSubmit={enviar} className="space-y-4">
          <div className="flex items-center justify-between"><h3 id="seguranca-titulo" className="text-xl font-bold">{TITULO[janela]}</h3><button type="button" onClick={fechar} aria-label="Fechar" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-z-secundario hover:text-tinta"><X /></button></div>
          {janela === 'alterar' && <>{senhaAtual}{novas}</>}
          {janela === 'criar' && <><p className="text-sm text-z-secundario">{conta?.vinculado ? 'Antes de desvincular o Google, é preciso ter outra forma de entrar. ' : ''}Escolha uma senha com pelo menos 8 caracteres e confirme com a sua conta Google.</p>{novas}</>}
          {janela === 'vincular' && <><p className="text-sm text-z-secundario">Digite sua senha atual e escolha a conta Google. Seus contratos e pagamentos continuam iguais.</p>{senhaAtual}</>}
          {janela === 'desvincular' && <><p className="text-sm text-z-secundario">Você continua entrando com e-mail e senha. Nenhum contrato ou pagamento muda.</p>{senhaAtual}</>}
          {erro && <p role="alert" className="text-sm text-sinal-red-400">{erro}</p>}
          {(janela === 'alterar' || janela === 'desvincular') && <Button type="submit" variant={janela === 'alterar' ? 'gold' : 'danger'} isLoading={ocupado} disabled={ocupado} className="w-full">{ocupado ? 'Salvando…' : janela === 'alterar' ? 'Atualizar senha' : 'Desvincular'}</Button>}
          {janela === 'vincular' && (s.atual ? <BotaoGoogle finalidade="VINCULAR" onProva={comGoogle} ocupado={ocupado} /> : <p className="text-center text-sm text-z-secundario">O botão do Google aparece depois da senha.</p>)}
          {janela === 'criar' && !conta?.disponivel && <p className="text-sm text-z-secundario">A confirmação com o Google está indisponível agora. Saia e use "Esqueceu sua senha?" na tela de entrada: o link para criar a senha chega no seu e-mail.</p>}
          {janela === 'criar' && conta?.disponivel && (s.nova.length >= 8 && s.nova === s.repetir ? <BotaoGoogle finalidade="CONFIRMAR" onProva={comGoogle} ocupado={ocupado} /> : <p className="text-center text-sm text-z-secundario">O botão do Google aparece quando as duas senhas forem iguais.</p>)}
        </form>}
      </dialog>
    </section>
  );
}
