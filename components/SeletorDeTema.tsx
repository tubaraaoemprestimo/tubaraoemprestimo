import React from 'react';
import { useLocation } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { escolherTema, useTema, useTemaDaTela } from '../tema/controlador';

const OPCOES = [
  { tema: 'branco', nome: 'Tema branco', rotulo: 'Branco', Icone: Sun },
  { tema: 'preto', nome: 'Tema preto', rotulo: 'Preto', Icone: Moon },
] as const;

/** Chave sol / lua. Troca só as cores: não navega, não envia formulário e não tira o foco do campo em edição. */
export const SeletorDeTema: React.FC<{ rotulos?: boolean; className?: string }> = ({ rotulos = false, className = '' }) => {
  const atual = useTema();
  return (
    <div role="group" aria-label="Aparência" className={`tbr-tema ${rotulos ? 'tbr-tema-rotulos' : ''} ${className}`}>
      {OPCOES.map(({ tema, nome, rotulo, Icone }) => (
        <button
          key={tema}
          type="button"
          aria-label={nome}
          aria-pressed={atual === tema}
          title={nome}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => escolherTema(tema)}
        >
          <Icone size={rotulos ? 18 : 16} aria-hidden="true" />
          {rotulos && <span>{rotulo}</span>}
        </button>
      ))}
    </div>
  );
};

/** "Aparência" do Perfil e das Configurações. Usa a mesma escolha da chave do topo. */
export const Aparencia: React.FC<{ className?: string }> = ({ className = '' }) => (
  <section className={`tbr-aparencia ${className}`} aria-labelledby="tbr-aparencia">
    <div>
      <h3 id="tbr-aparencia">Aparência</h3>
      <p>Vale só para você, neste aparelho.</p>
    </div>
    <SeletorDeTema rotulos />
  </section>
);

export const TemaDaTela: React.FC = () => {
  useTemaDaTela(useLocation().pathname);
  return null;
};
