import React, { useEffect, useRef, useState } from 'react';
import { Bell, FileText, History, KeyRound, ListChecks, MapPin, Pencil, Smartphone } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Acesso, Alteracao, Aparelho, enviarConta, ErroConta, mascaraCep, mascaraTelefone, novaChave, Perfil, Preferencias, Protocolo, quando, telefoneVisivel, useConsulta } from '../../services/conta';
import { antifraudService } from '../../services/antifraudService';
import { biometricService } from '../../services/biometricService';
import { webPushService } from '../../services/webPushService';
import { Aviso, Botao, campo, Campo, Janela } from '../admin/operacao/Janela';
import { useToast } from '../Toast';
import { acaoTexto, Estado, Falha, Linha, Selo } from './ui';

type Aberta = null | 'nome' | 'telefone' | 'email' | 'endereco' | 'aparelhos' | 'acessos' | 'avisos' | 'alteracoes';
const EDITAVEL = ['nome', 'telefone', 'email', 'endereco'];

/** Dados do titular. O que muda o contato espera a conferência da equipe; enquanto isso vale o dado atual. */
export function MeusDados({ perfil, recarregar }: { perfil: Perfil; recarregar: () => Promise<void> }) {
  const [params, setParams] = useSearchParams(), pedido = params.get('editar'), [aberta, setAberta] = useState<Aberta>(null), fechar = () => setAberta(null);
  useEffect(() => { if (pedido && EDITAVEL.includes(pedido) && perfil.vinculado) { setAberta(pedido as Aberta); setParams({}, { replace: true }); } }, [pedido]);
  const e = perfil.endereco, analise = (c: string) => perfil.emAnalise.find(x => x.campo === c), semDado = <span className="text-z-secundario">Não informado</span>;
  const linha = (nome: string, valor: React.ReactNode, qual: Aberta) => {
    const x = qual && analise(qual);
    return (
      <div className="rounded-xl border border-z-divisoria bg-base-poco p-3 text-sm">
        <div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-xs text-z-secundario">{nome}</p><p className="break-words text-tinta">{valor}</p></div>
          {qual && perfil.vinculado && !x && <button type="button" onClick={() => setAberta(qual)} aria-label={`Alterar ${nome.toLowerCase()}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-acento-ouro hover:bg-z-apoio"><Pencil size={16} aria-hidden="true" /></button>}</div>
        {x && <p className="mt-2 text-xs text-sinal-amber-200">Alteração aguardando a equipe, protocolo {x.protocolo}. Até lá vale o dado atual. <Link to={`/client/help?protocolo=${x.protocoloId}`} className="font-semibold underline">Acompanhar</Link></p>}
      </div>
    );
  };
  return (
    <>
      <div data-tb-tour="cliente.perfil.dados" className="space-y-3">
        {linha('Nome', perfil.nome, 'nome')}
        {linha('CPF', perfil.cpf || semDado, null)}
        {linha('E-mail', perfil.email, 'email')}
        {linha('Telefone', perfil.telefone ? telefoneVisivel(perfil.telefone) : semDado, 'telefone')}
        {linha('Endereço', e?.rua ? <>{e.rua}{e.bairro && `, ${e.bairro}`}<br />{[e.cidade, e.uf].filter(Boolean).join(', ')}{e.cep && ` ${mascaraCep(e.cep)}`}{!e.confirmadoEm && <span className="mt-1 block text-xs text-z-secundario">Ainda não conferido por você.</span>}</> : semDado, 'endereco')}
      </div>
      {(aberta === 'nome' || aberta === 'telefone' || aberta === 'email') && <PedirAlteracao campoAlvo={aberta} perfil={perfil} onFechar={fechar} onFeito={recarregar} />}
      {aberta === 'endereco' && <EditarEndereco perfil={perfil} onFechar={fechar} onFeito={recarregar} />}
    </>
  );
}

export function OpcoesDaConta({ semSessaoDeCadastro }: { semSessaoDeCadastro: boolean }) {
  const [aberta, setAberta] = useState<Aberta>(null), navigate = useNavigate(), fechar = () => setAberta(null);
  return (
    <div className="space-y-4">
      <Linha icone={Smartphone} titulo="Meus dispositivos" texto="Aparelhos com acesso e pedido de remoção" onClick={() => setAberta('aparelhos')} />
      <Linha icone={History} titulo="Histórico de acessos" texto="Quando e como sua conta foi usada" onClick={() => setAberta('acessos')} />
      <Linha icone={Bell} titulo="Preferências de avisos" texto="Escolha os avisos opcionais por canal" onClick={() => setAberta('avisos')} />
      {!semSessaoDeCadastro && <Linha icone={ListChecks} titulo="Alterações do cadastro" texto="O que mudou nos seus dados" onClick={() => setAberta('alteracoes')} />}
      <Linha icone={FileText} titulo="Contratos aceitos" texto="Ver em Meus Documentos" onClick={() => navigate('/client/documents?aba=contratos')} />
      {aberta === 'aparelhos' && <Aparelhos onFechar={fechar} />}{aberta === 'acessos' && <Acessos onFechar={fechar} />}{aberta === 'avisos' && <Avisos onFechar={fechar} />}{aberta === 'alteracoes' && <Alteracoes onFechar={fechar} />}
    </div>
  );
}

const TITULO = { nome: 'Corrigir nome', telefone: 'Mudar telefone', email: 'Mudar e-mail' };
function PedirAlteracao({ campoAlvo, perfil, onFechar, onFeito }: { campoAlvo: 'nome' | 'telefone' | 'email'; perfil: Perfil; onFechar: () => void; onFeito: () => Promise<void> }) {
  const [valor, setValor] = useState(''), [senha, setSenha] = useState(''), [erro, setErro] = useState<ErroConta | null>(null), [ocupado, setOcupado] = useState(false), [feito, setFeito] = useState<Protocolo | null>(null), chave = useRef(novaChave()), navigate = useNavigate();
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault(); if (ocupado) return; setOcupado(true); setErro(null);
    const r = await enviarConta<{ protocolo: Protocolo }>('/alteracoes', { campo: campoAlvo, valor, senha, chave: chave.current }); setOcupado(false); setSenha('');
    if (r.dados) { setFeito(r.dados.protocolo); void onFeito(); } else setErro(r.erro!);
  };
  if (feito) return <Janela titulo="Pedido enviado" onFechar={onFechar} rodape={<><Botao onClick={() => navigate(`/client/help?protocolo=${feito.id}`)}>Acompanhar</Botao><Botao tom="dourado" onClick={onFechar}>Entendi</Botao></>}><Aviso tom="ok">Protocolo <strong>{feito.protocolo}</strong>. O dado atual continua valendo até a equipe conferir.</Aviso></Janela>;
  return (
    <Janela titulo={TITULO[campoAlvo]} onFechar={onFechar}>
      <form onSubmit={enviar} className="space-y-4">
        <p className="text-sm text-z-secundario">{campoAlvo === 'email' ? 'O e-mail é usado para entrar e receber avisos. ' : campoAlvo === 'telefone' ? 'O telefone é usado no atendimento e nos avisos do seu contrato. ' : ''}A equipe confere antes de mudar.</p>
        <Campo rotulo={campoAlvo === 'nome' ? 'Nome completo' : campoAlvo === 'telefone' ? 'Novo telefone, com DDD' : 'Novo e-mail'}>
          <input required autoFocus value={valor} onChange={e => setValor(campoAlvo === 'telefone' ? mascaraTelefone(e.target.value) : e.target.value)} type={campoAlvo === 'email' ? 'email' : campoAlvo === 'telefone' ? 'tel' : 'text'} inputMode={campoAlvo === 'telefone' ? 'numeric' : undefined} autoComplete={campoAlvo === 'nome' ? 'name' : campoAlvo === 'telefone' ? 'tel-national' : 'email'} maxLength={160} className={campo} />
        </Campo>
        {perfil.temSenha ? <Campo rotulo="Sua senha" ajuda="Para confirmar que é você."><input required type="password" value={senha} onChange={e => setSenha(e.target.value)} autoComplete="current-password" className={campo} /></Campo>
          : <Aviso>Sua conta entra com o Google. Se a entrada não for recente, vamos pedir para sair e entrar de novo.</Aviso>}
        {erro && <Aviso tom="erro">{erro.mensagem}</Aviso>}
        <div className="flex justify-end gap-2"><Botao onClick={onFechar}>Cancelar</Botao><Botao type="submit" tom="dourado" disabled={ocupado || !valor.trim()}>{ocupado ? 'Enviando…' : 'Enviar para conferência'}</Botao></div>
      </form>
    </Janela>
  );
}

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
function EditarEndereco({ perfil, onFechar, onFeito }: { perfil: Perfil; onFechar: () => void; onFeito: () => Promise<void> }) {
  const e = perfil.endereco, { addToast } = useToast(), [f, setF] = useState({ rua: e?.rua || '', bairro: e?.bairro || '', cidade: e?.cidade || '', uf: e?.uf || '', cep: mascaraCep(e?.cep || '') }), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  const m = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: k === 'cep' ? mascaraCep(x.target.value) : x.target.value });
  const enviar = async (x: React.FormEvent) => { x.preventDefault(); if (ocupado) return; setOcupado(true); setErro(''); const r = await enviarConta('/endereco', f, 'put'); setOcupado(false); if (r.erro) { setErro(r.erro.mensagem); return; } addToast('Endereço atualizado.', 'success'); void onFeito(); onFechar(); };
  return (
    <Janela titulo="Corrigir endereço" onFechar={onFechar}><form onSubmit={enviar} className="space-y-4">
      <p className="text-sm text-z-secundario">Vale para contato. O endereço escrito em contratos e pedidos já assinados não muda.</p>
      <Campo rotulo="CEP"><input required inputMode="numeric" autoComplete="postal-code" value={f.cep} onChange={m('cep')} className={campo} /></Campo>
      <Campo rotulo="Rua e número"><input required autoComplete="address-line1" maxLength={160} value={f.rua} onChange={m('rua')} className={campo} /></Campo>
      <Campo rotulo="Bairro"><input autoComplete="address-level3" maxLength={80} value={f.bairro} onChange={m('bairro')} className={campo} /></Campo>
      <div className="grid grid-cols-[1fr_96px] gap-3"><Campo rotulo="Cidade"><input required autoComplete="address-level2" maxLength={80} value={f.cidade} onChange={m('cidade')} className={campo} /></Campo><Campo rotulo="Estado"><select required value={f.uf} onChange={m('uf')} className={campo}><option value="">UF</option>{UFS.map(u => <option key={u}>{u}</option>)}</select></Campo></div>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex justify-end gap-2"><Botao onClick={onFechar}>Cancelar</Botao><Botao type="submit" tom="dourado" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar endereço'}</Botao></div>
    </form></Janela>
  );
}

function Aparelhos({ onFechar }: { onFechar: () => void }) {
  const [itens, setItens] = useState<Aparelho[] | null>(null), [erro, setErro] = useState(''), [confirmar, setConfirmar] = useState<Aparelho | null>(null), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave()), vivo = useRef(true);
  const ler = async () => {
    setErro(''); const impressao = await antifraudService.marcaDoAparelho().catch(() => undefined), r = await enviarConta<{ itens: Aparelho[] }>('/aparelhos', { impressao, credencial: biometricService.credencialDesteAparelho() });
    if (!vivo.current) return; if (r.dados) setItens(r.dados.itens); else setErro(r.erro!.mensagem);
  };
  useEffect(() => { vivo.current = true; void ler(); return () => { vivo.current = false; }; }, []);
  const pedir = async () => { if (!confirmar || ocupado) return; setOcupado(true); setErro(''); const r = await enviarConta('/aparelhos/remocao', { aparelhoId: confirmar.id, chave: chave.current }); setOcupado(false); if (r.erro) { setErro(r.erro.mensagem); return; } chave.current = novaChave(); setConfirmar(null); void ler(); };
  return (
    <Janela titulo="Meus dispositivos" onFechar={onFechar}>
      {confirmar ? <div className="space-y-4 text-sm"><p>Pedir a remoção de <strong>{confirmar.nome}</strong>?{confirmar.este && ' É o aparelho que você está usando agora.'}</p><p className="text-z-secundario">A equipe confere o pedido e remove. Quem estiver com a sessão aberta nele pode continuar até ela terminar. Se desconfia de acesso indevido, troque também sua senha.</p>
        {erro && <Aviso tom="erro">{erro}</Aviso>}<div className="flex justify-end gap-2"><Botao onClick={() => { setConfirmar(null); setErro(''); }}>Voltar</Botao><Botao tom="perigo" onClick={pedir} disabled={ocupado}>{ocupado ? 'Enviando…' : 'Solicitar remoção'}</Botao></div></div>
        : <>
          <p className="text-sm text-z-secundario">Aparelhos ligados à sua conta. Estar nesta lista não quer dizer que a conta está aberta neles agora.</p>
          {erro && <Falha texto={erro} onTentar={ler} />}{!itens && !erro && <p role="status" className="text-sm text-z-secundario">Carregando…</p>}
          {itens && (itens.length ? <ul className="space-y-3">{itens.map(a => <li key={a.id} className="rounded-xl border border-z-divisoria p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><strong className="min-w-0 break-words">{a.nome}</strong>{a.este && <Selo tom="ok">Este aparelho</Selo>}</div>
            <p className="mt-1 text-xs text-z-secundario">{a.origem === 'ACESSO_RAPIDO' ? 'Acesso rápido' : a.plataforma || 'Aparelho confirmado'}, desde {quando(a.desde, false)}. {a.ultimoUso ? `Último uso em ${quando(a.ultimoUso)}.` : 'Último uso não registrado.'}</p>
            {a.pedido ? <p className="mt-2 text-xs text-sinal-amber-200">Remoção pedida, protocolo {a.pedido.protocolo}. <Link to={`/client/help?protocolo=${a.pedido.id}`} className="font-semibold underline">Acompanhar</Link></p> : <button type="button" onClick={() => setConfirmar(a)} className={acaoTexto}>Solicitar remoção</button>}
          </li>)}</ul> : <p className="text-sm text-z-secundario">Nenhum aparelho cadastrado. Quando você ativar o acesso rápido, ele aparece aqui.</p>)}
          <Link to="/client/help?aba=protocolos" className={acaoTexto}>Ver pedidos anteriores</Link>
        </>}
    </Janela>
  );
}

function Acessos({ onFechar }: { onFechar: () => void }) {
  const [pagina, setPagina] = useState(1), c = useConsulta<{ inicioDoRegistro: string; haMais: boolean; itens: Acesso[] }>(`/acessos?pagina=${pagina}`), [aviso, setAviso] = useState<{ ok?: Protocolo; erro?: string } | null>(null), [alvo, setAlvo] = useState<Acesso | null>(null), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave());
  const informar = async () => { if (!alvo || ocupado) return; setOcupado(true); const r = await enviarConta<{ protocolo: Protocolo }>('/acessos/nao-reconheco', { acessoId: alvo.id, chave: chave.current }); setOcupado(false); setAviso(r.dados ? { ok: r.dados.protocolo } : { erro: r.erro!.mensagem }); chave.current = novaChave(); setAlvo(null); };
  return (
    <Janela titulo="Histórico de acessos" onFechar={onFechar}>
      {aviso?.ok && <Aviso tom="ok">Atendimento de segurança aberto, protocolo <strong>{aviso.ok.protocolo}</strong>. Troque sua senha agora em Meu Perfil. <Link to={`/client/help?protocolo=${aviso.ok.id}`} className="font-semibold underline">Acompanhar</Link></Aviso>}{aviso?.erro && <Aviso tom="erro">{aviso.erro}</Aviso>}
      {alvo ? <div className="space-y-4 text-sm"><p>Você não reconhece o acesso de <strong>{quando(alvo.em)}</strong>{alvo.aparelho && `, ${alvo.aparelho}`}?</p><p className="text-z-secundario">Vamos abrir um atendimento de segurança. Nada é bloqueado automaticamente.</p><div className="flex justify-end gap-2"><Botao onClick={() => setAlvo(null)}>Voltar</Botao><Botao tom="perigo" onClick={informar} disabled={ocupado}>{ocupado ? 'Enviando…' : 'Não reconheço'}</Botao></div></div>
        : <Estado c={c}>{d => <>
          <p className="text-sm text-z-secundario">Entradas concluídas desde {d.inicioDoRegistro.split('-').reverse().join('/')}, quando este registro começou. Reabrir o aplicativo sem sair não conta.</p>
          {d.itens.length ? <ul className="mt-3 divide-y divide-z-divisoria">{d.itens.map(a => <li key={a.id} className="py-3 text-sm"><p className="font-semibold">{quando(a.em)}</p><p className="text-xs text-z-secundario">{a.metodo}{a.aparelho ? `, ${a.aparelho}` : ''}</p><button type="button" onClick={() => { setAviso(null); setAlvo(a); }} className={`${acaoTexto} text-xs`}>Não reconheço este acesso</button></li>)}</ul> : <p className="mt-3 text-sm">Nenhuma entrada registrada desde então.</p>}
          <div className="flex justify-between">{pagina > 1 ? <Botao onClick={() => setPagina(p => p - 1)}>Mais recentes</Botao> : <span />}{d.haMais && <Botao onClick={() => setPagina(p => p + 1)}>Mais antigos</Botao>}</div>
        </>}</Estado>}
    </Janela>
  );
}

const CANAL = { APP: 'Aplicativo', PUSH: 'Notificação do aparelho', WHATSAPP: 'WhatsApp', EMAIL: 'E-mail' };
function Avisos({ onFechar }: { onFechar: () => void }) {
  const c = useConsulta<Preferencias>('/preferencias'), [local, setLocal] = useState<Preferencias | null>(null), [erro, setErro] = useState(''), [salvando, setSalvando] = useState(''), d = local || c.dados;
  const permissao = () => (typeof Notification === 'undefined' || !('PushManager' in window) ? 'sem suporte' : Notification.permission), [perm, setPerm] = useState<string>(permissao);
  const mudar = async (o: Preferencias['opcoes'][0], ligado: boolean) => { setErro(''); setSalvando(o.canal + o.categoria); const r = await enviarConta<Preferencias>('/preferencias', { canal: o.canal, categoria: o.categoria, ligado }, 'put'); setSalvando(''); if (r.dados) setLocal(r.dados); else setErro(r.erro!.mensagem); };
  const permitir = async () => { setPerm(await Notification.requestPermission()); if (Notification.permission === 'granted') { await webPushService.subscribe(); void c.recarregar(); setLocal(null); } };
  const grupo = (categoria: 'OFERTAS' | 'ATENDIMENTO', titulo: string, texto: string) => d && (
    <fieldset className="rounded-xl border border-z-divisoria p-4"><legend className="px-1 text-sm font-bold">{titulo}</legend><p className="mb-2 text-xs text-z-secundario">{texto}</p>
      {d.opcoes.filter(o => o.categoria === categoria).map(o => { const push = o.canal === 'PUSH', fora = push && !d.pushDisponivel; return (
        <label key={o.canal} className="flex min-h-[48px] items-center justify-between gap-3 text-sm"><span>{CANAL[o.canal]}<span className="block text-xs text-z-secundario">{o.bloqueado ? (d.semCadastro ? 'Sem cadastro ligado a esta conta.' : 'Desligado a seu pedido. Fale com a equipe para religar.') : fora ? 'Indisponível no momento.' : push && perm !== 'granted' ? 'Precisa da permissão do aparelho, abaixo.' : ''}</span></span>
          <input type="checkbox" role="switch" checked={o.ligado} disabled={o.bloqueado || fora || !!salvando} onChange={e => mudar(o, e.target.checked)} className="h-6 w-6 shrink-0 accent-[#D4AF37] disabled:opacity-50" /></label>); })}
    </fieldset>
  );
  return (
    <Janela titulo="Preferências de avisos" onFechar={onFechar}>
      {!d && c.erro && <Falha texto={c.erro.mensagem} onTentar={c.recarregar} />}{!d && c.carregando && <p role="status" className="text-sm text-z-secundario">Carregando…</p>}
      {d && <>
        {erro && <Aviso tom="erro">{erro}</Aviso>}
        {grupo('OFERTAS', 'Ofertas e campanhas', 'Cupons, promoções e novidades. Você pode desligar.')}{grupo('ATENDIMENTO', 'Respostas do atendimento', 'O aviso dentro do aplicativo continua sempre. Aqui você escolhe se ele também chega no aparelho.')}
        {d.pushDisponivel && <div className="rounded-xl border border-z-divisoria p-4 text-sm"><p className="font-bold">Permissão deste aparelho</p><p className="mt-1 text-xs text-z-secundario">{perm === 'granted' ? 'Notificações permitidas neste aparelho.' : perm === 'denied' ? 'Bloqueadas nas configurações do navegador ou do celular. Só dá para liberar por lá.' : perm === 'sem suporte' ? 'Este navegador não recebe notificações.' : 'Ainda não permitida. A escolha acima só funciona com a permissão.'}</p>{perm === 'default' && <Botao className="mt-3" onClick={permitir}>Permitir notificações</Botao>}</div>}
        <div className="rounded-xl bg-z-apoio p-4 text-xs text-z-secundario"><p className="mb-1 flex items-center gap-2 text-sm font-bold text-tinta"><KeyRound size={14} aria-hidden="true" /> Avisos que não mudam aqui</p>Vencimento e cobrança do contrato, documentos, propostas, confirmação de pagamento e segurança da conta. Eles fazem parte do serviço contratado.</div>
      </>}
    </Janela>
  );
}

function Alteracoes({ onFechar }: { onFechar: () => void }) {
  const [pagina, setPagina] = useState(1), c = useConsulta<{ itens: Alteracao[]; haMais: boolean }>(`/alteracoes?pagina=${pagina}`);
  return (
    <Janela titulo="Alterações do cadastro" onFechar={onFechar}>
      <Estado c={c} vazio={d => !d.itens.length} textoVazio="Nenhuma alteração registrada. Mudanças anteriores a este registro não aparecem.">{d => <>
        <ul className="divide-y divide-z-divisoria">{d.itens.map(a => <li key={a.id} className="py-3 text-sm"><p className="font-semibold">{a.acao}</p><p className="text-xs text-z-secundario">{quando(a.em)}. {a.origem}.{a.protocolo && ` Protocolo ${a.protocolo}.`}</p>{a.mudancas.map(m => <p key={m.campo} className="mt-1 flex items-start gap-1.5 text-xs"><MapPin size={12} className="mt-0.5 hidden" aria-hidden="true" />{m.campo}: {m.antes || 'vazio'} para {m.depois || 'vazio'}</p>)}</li>)}</ul>
        <div className="flex justify-between">{pagina > 1 ? <Botao onClick={() => setPagina(p => p - 1)}>Mais recentes</Botao> : <span />}{d.haMais && <Botao onClick={() => setPagina(p => p + 1)}>Mais antigas</Botao>}</div>
      </>}</Estado>
    </Janela>
  );
}
