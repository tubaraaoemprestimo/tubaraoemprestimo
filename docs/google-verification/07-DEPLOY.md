# 7. Publicação

30/12/2026, só frontend. Servidor, banco e PM2 não foram tocados.

| Commit | Conteúdo |
|---|---|
| `9f5e8e1` | Apresentação, política, termos, links, metadados, robots e sitemap |
| `736b616` | Arquivo do Search Console `google3ad3fdae9a73d115.html` |

A validação foi feita na prévia local e depois em produção. A prévia da Vercel não foi usada, por falta de acesso autenticado a ela neste computador.

O arquivo do Search Console responde 200, com 53 bytes iguais aos do original. Isso prova que ele está publicado. A propriedade só é confirmada quando o titular clica em Verificar, e a marca só é aprovada pelo Google. Não apagar `public/google3ad3fdae9a73d115.html`: sem ele a propriedade pode ser perdida.

Para voltar: promover a publicação anterior na Vercel ou `git revert` de `9f5e8e1`.
