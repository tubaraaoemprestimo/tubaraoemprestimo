import fs from 'fs';
import path from 'path';

/** Todas as rotas publicadas, lidas do próprio server.ts e dos roteadores. Rota nova entra na conferência sozinha. */
export function rotasPublicadas(): { metodo: string; caminho: string }[] {
    const src = path.join(__dirname, '../..'), fonte = fs.readFileSync(path.join(src, 'server.ts'), 'utf8'), de = new Map<string, [string, string]>(), saida: { metodo: string; caminho: string }[] = [];
    for (const m of fonte.matchAll(/^import (\w+)?,?\s*(?:\{([^}]+)\})?\s*from '(\.\/routes\/[^']+)';/gm)) { if (m[1]) de.set(m[1], [m[3], 'default']); for (const n of (m[2] || '').split(',')) if (n.trim()) de.set(n.trim(), [m[3], n.trim()]); }
    for (const m of fonte.matchAll(/^app\.use\('(\/api\/[^']+)', (?:express\.raw\([^)]*\), )?(\w+)\);/gm)) {
        const o = de.get(m[2]); if (!o) continue;
        const r = require(path.join(src, o[0]))[o[1]];
        for (const c of r?.stack || []) if (c.route) for (const metodo of Object.keys(c.route.methods)) for (const p of [c.route.path].flat()) saida.push({ metodo: metodo.toUpperCase(), caminho: m[1] + (typeof p === 'string' ? (p === '/' ? '' : p) : '/-regex') });
    }
    return saida;
}
