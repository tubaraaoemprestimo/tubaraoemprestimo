# 3. Política de Privacidade

`https://www.tubaraoemprestimo.com.br/privacidade.html`, arquivo `public/privacidade.html`. Doze seções. **Ainda não revisada por advogado.**

| Afirmação | Conferida em |
|---|---|
| Dados coletados | Esquema do banco, cadastro, pedido, financiamento de celular |
| Localização ao entrar e durante o uso | `App.tsx`, `loginLocation.ts`; exigida em produção |
| Dados do Google e prazo de 30 dias | `googleIdentidade.ts`, `googleAuth.ts` |
| Documentos só para titular e equipe | `documentosPrivados.ts`; ligado em produção |
| Registro de ações administrativas | `trilhaAdministrativa.ts` |
| Cópias de segurança | Rotina diária às 3h no servidor |
| Fornecedores, por categoria | Vercel, Oracle, Cloudflare, InfinitePay, Stripe, Evolution/WhatsApp, Resend, Gemini, TrackFlow, ReceitaWS, ViaCEP, OpenStreetMap, ipify, Google |

## Para o responsável confirmar

1. Endereço do controlador. Razão social e CNPJ foram confirmados pelo proprietário.
2. Encarregado pelo tratamento de dados e um e-mail que receba mensagens.
3. Prazos de guarda por tipo de documento.
4. Bases legais por finalidade, em especial biometria do rosto e localização.
5. Contratos com fornecedores e transferência para fora do Brasil.
