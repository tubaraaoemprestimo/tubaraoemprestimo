# 1. Diagnóstico inicial

Conferido em 30/12/2026, antes de alterar qualquer coisa.

| Item | Situação encontrada |
|---|---|
| Código publicado | GitHub `main`, Vercel e Oracle em `9e70a2a`. A Central WhatsApp V2 foi publicada no mesmo dia só no frontend (`e3d6ee7`) e é a base deste trabalho |
| Servidor | VM Oracle `tubarao-v2`, `150.230.226.76`, PM2 `tubarao-backend`. O endereço `136.248.115.113`, citado no pedido, é de uma VM apagada |
| Banco | PostgreSQL 15 no contêiner `tubarao_postgres`, banco `tubarao_db` |
| Sessão | JWT próprio: acesso de 7 dias e renovação de 30, guardados no navegador e enviados no cabeçalho. Não há cookie nem lista de sessões |
| Login do cliente | E-mail e senha ou biometria do aparelho; localização obrigatória; conferência de aparelho depois da entrada |
| Senha | `users.password` é obrigatória no esquema |
| Cliente | `customers.cpf` é único e obrigatório; quem se cadastra pelo aplicativo recebe um identificador provisório `REG_…` até informar o CPF |
| Cliente antigo | Pré-cadastro da equipe sem conta (`user_id` vazio) e sem e-mail; convite de uso único com validade de 7 dias; ativação pede os 4 últimos dígitos do telefone e o CPF, quando cadastrado |
| Identidade externa | Não existia |
| Outros trabalhos | `feat/periodo-unico` (`4a83a8c`) continua pronto e sem publicar; não foi misturado |

## Defeitos encontrados e corrigidos no caminho

- **Alterar senha gravava a senha atual.** A tela mandava a senha atual no lugar da nova, e o servidor trocava sem conferir. A pessoa via "Senha alterada com sucesso" e a nova não funcionava. Agora a senha atual é conferida e a nova é a que vale. A rota antiga (`PUT /auth/update-password`) responde 410 e não muda nada.
- **Política de privacidade e termos** eram citados, mas não tinham endereço próprio. Foram criados `privacidade.html` e `termos.html`.

## Observado e não alterado

- O cadastro com senha liga o usuário novo a um cadastro que tenha o mesmo e-mail, sem confirmar o e-mail. É regra anterior. O caminho do Google não faz isso.
- O login com senha não confere se o cliente está bloqueado pela equipe. O caminho do Google confere.
