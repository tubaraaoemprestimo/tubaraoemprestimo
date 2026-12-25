import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';

/**
 * O servidor web não muda a estrutura do banco. Havia uma rota aberta que executava migração por HTTP; ela foi retirada.
 * Mudança de estrutura entra só por arquivo em prisma/migrations, revisado e aplicado fora do servidor.
 */
const SRC = path.resolve(__dirname, '../..');
const arquivos = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(x =>
    x.isDirectory() ? (x.name === '__tests__' ? [] : arquivos(path.join(d, x.name))) : x.name.endsWith('.ts') ? [path.join(d, x.name)] : []);
const DDL = /\b(?:CREATE|ALTER|DROP|TRUNCATE)\s+(?:UNIQUE\s+)?(?:TABLE|INDEX|SCHEMA|TYPE|COLUMN|CONSTRAINT|FUNCTION|TRIGGER|VIEW|EXTENSION|DATABASE|ROLE)\b/i;
const PROCESSO = /prisma\s+(?:migrate|db\s+push|db\s+execute)/i;

describe('Estrutura do banco fora do alcance do servidor web', () => {
    it('nenhum arquivo do servidor contém comando de estrutura nem chama a ferramenta de migração', () => {
        const todos = arquivos(SRC);
        expect(todos.length).toBeGreaterThan(80); // a varredura precisa ter lido o servidor inteiro
        const achados = todos.filter(f => { const s = fs.readFileSync(f, 'utf8'); return DDL.test(s) || PROCESSO.test(s); });
        expect(achados.map(f => path.relative(SRC, f))).toEqual([]);
    });

    it('a rota de manutenção não é montada, com nenhum nome', () => {
        const servidor = fs.readFileSync(path.join(SRC, 'server.ts'), 'utf8');
        expect(servidor).not.toMatch(/maintenance|run-migration/i);
        expect(fs.existsSync(path.join(SRC, 'routes/maintenance.ts'))).toBe(false);
    });

    it('a varredura reconhece a rota retirada', () => {
        expect(DDL.test('ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "partner_id" TEXT;')).toBe(true);
        expect(DDL.test('CREATE UNIQUE INDEX IF NOT EXISTS "x" ON "users"("referral_code");')).toBe(true);
    });
});
