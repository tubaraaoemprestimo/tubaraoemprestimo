# 3. Arquitetura

```
Navegador                      Servidor                               Google
   |  GET /auth/google/config     |                                      |
   |----------------------------->| ligado, piloto ou desligado          |
   |  POST /auth/google/desafio   |                                      |
   |----------------------------->| nonce de uso único (só o resumo)     |
   |  botão oficial com o nonce ---------------------------------------->|
   |<------------------------------------------- ID token (comprovante) -|
   |  POST /auth/google/entrar    |                                      |
   |----------------------------->| confere, gasta o desafio, decide     |
   |<-----------------------------| sessão do Tubarão ou próximo passo   |
```

| Resposta de `/entrar` | Quando | Próximo passo |
|---|---|---|
| `ENTROU` | Conta Google já vinculada a um cliente ativo | Sessão própria |
| `CONTA_EXISTENTE` | Há conta com o mesmo e-mail, sem vínculo | Senha dessa conta e confirmação |
| `CADASTRO` | Ninguém com esse e-mail | Nome, WhatsApp, CPF e aceite |
| `CONFERENCIA` | Dados batem com cadastro sem conta | Equipe confere; nada é ligado |

## Peças

- `backend/src/services/googleIdentidade.ts`: conferência do token, desafio, sessão e máscara.
- `backend/src/routes/googleAuth.ts`: `/api/auth/google/*`.
- `backend/src/routes/legacyClients.ts`: `POST /api/activation/google`, com a mesma conferência da ativação com senha.
- `backend/src/services/acessoDoCliente.ts`: bloco Acesso da ficha administrativa.
- `components/google/`: botão, passos depois do botão e segurança da conta no perfil.
- `services/googleAuth.ts`: carga da biblioteca do Google e chamadas.

Dependência nova: `google-auth-library` 10 no servidor. A versão 11 exige Node 22.

## Conta sem senha

`users.password` continua obrigatória. Quem nasce com Google recebe um valor aleatório que não é resumo de senha: nenhuma senha digitada confere. "Esqueci minha senha" e "Criar senha" no perfil gravam uma senha de verdade.
