# Sete pendências: como operar

Entrega de 31/12/2026, sobre `b5b7fb1`. Migração aditiva: `20261231120000_sete_pendencias` (seis tabelas novas, nenhuma antiga alterada).

| Item | Onde fica | Regra |
|---|---|---|
| Comprovantes em aberto | Central Financeira, Conciliação, Parcelas em aberto | Só leitura. A baixa sai apenas por "Conferir na InfinitePay", com pagamento confirmado no valor exato. "Registrar conferência" é anotação da equipe. |
| Conta com dois cadastros | Clientes, ficha do cliente, Cliente 360, Vínculo da conta | `services/vinculo.ts` é a única regra. Cadastro sem prova fica fora da conta até a equipe decidir. A decisão pode ser desfeita e não muda `customers.user_id`. |
| Pix manual | Configurações, Financeiro e Pagamentos | `services/recebedorPix.ts` é a única fonte. Com a cobrança online ligada nenhuma chave é entregue. Sem chave, tipo e recebedor válidos, a instrução não é gerada e o painel recebe um aviso. |
| Empresa dos documentos | Configurações, Identidade Visual, Empresa por função | `services/identidadeEmpresa.ts`. Sem credor válido nenhum documento novo é emitido. Documento já emitido não é relido. |
| Campanhas e cupons | Central de Comunicação, Campanhas | Prévia, confirmação e um lote por toque (`campaign_runs`, `campaign_deliveries`). `ACEITO` é aceite do provedor, não entrega. `INDETERMINADO` nunca é reenviado. |
| Rascunho da solicitação | Aplicativo do cliente, Solicitar Crédito | `services/conta/rascunho.ts`. Um por conta, 30 dias, lista fechada de campos. O id do rascunho também identifica o envio final. |
| Teste de notificação | Configurações, Integrações, Testar neste dispositivo | Uma notificação neutra para o aparelho da própria sessão, uma a cada 10 minutos, sem nova tentativa. |

## Testes

`campanhas.integration.test.ts` e `pendencias.integration.test.ts` rodam as rotas reais em banco local `teste_*`, com WhatsApp, e-mail, push e InfinitePay simulados.

## Voltar

1. Frente: publicar de novo a versão anterior na Vercel.
2. Servidor: `voltar.sh` da pasta `~/releases/antes-<nome>-<data>` na VM. Só o processo `tubarao-backend`.
3. Banco: não restaurar. As tabelas novas podem ficar; a versão anterior não as lê. Um lote interrompido continua parado e não é reenviado.
