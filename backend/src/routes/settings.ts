import { definirEmpresa, empresaNoPapel, EmpresaInvalida, funcoesDaEmpresa, Papel } from '../services/identidadeEmpresa';
import { recebedorConfigurado, recebedorPix } from '../services/recebedorPix';
import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { publicar } from '../services/documentosPrivados';
import { diferencas, registrarMudanca } from '../services/trilhaAdministrativa';

export const settingsRouter = Router();

// ============ SYSTEM SETTINGS ============

// O que a tela do cliente precisa para simular e pagar. Chave nova só aparece para o cliente se entrar aqui.
const DO_CLIENTE = ['monthlyInterestRate', 'lateFeeRate', 'lateInterestMonthlyType', 'lateInterestYearlyType', 'lateFixedFee', 'lateFixedFeeType', 'lateInterestDaily', 'lateInterestDailyType', 'lateInterestMonthly', 'lateInterestYearly', 'pixKey', 'pixKeyType', 'pixReceiverName', 'pix_key', 'pix_key_type', 'companyName', 'cnpj'];

// GET /api/settings — Configurações do sistema
settingsRouter.get('/', authenticate, async (req: Request, res: Response) => {
    try {
        // Estado de conversa do WhatsApp não é configuração: se fosse e voltasse no "Salvar", desfaria o atendimento em curso.
        const settings = await prisma.systemSetting.findMany(req.user!.role === 'ADMIN' ? { where: { NOT: [{ key: { startsWith: 'wa_atendimento:' } }, { key: 'empresa_por_papel' }] } } : { where: { key: { in: DO_CLIENTE } } });
        const result: Record<string, string> = {};
        settings.forEach(s => { result[s.key] = s.value; });
        // Cliente só recebe chave que possa ser usada agora: cobrança online ligada ou configuração incompleta não devolvem nenhuma.
        if (req.user!.role !== 'ADMIN' && !(await recebedorPix()).ok) for (const k of ['pixKey', 'pixKeyType', 'pixReceiverName', 'pix_key', 'pix_key_type']) delete result[k];
        res.json(result);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar configurações' });
    }
});

// PUT /api/settings — Salvar configurações
settingsRouter.put('/', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        // A empresa por função tem rota própria, com validação e motivo. Tela aberta antes não pode devolver a versão velha por aqui.
        const { motivo: _motivo, empresa_por_papel: _empresa, ...settings } = req.body || {};
        await prisma.$transaction(async (tx: any) => {
            // A chave Pix tem um nome antigo no banco. Mudou a chave, o antigo acompanha: duas chaves diferentes parariam o Pix manual.
            for (const [nova, antiga] of [['pixKey', 'pix_key'], ['pixKeyType', 'pix_key_type']]) if (settings[nova] !== undefined && settings[antiga] === undefined && await tx.systemSetting.findUnique({ where: { key: antiga }, select: { key: true } })) settings[antiga] = settings[nova];
            const antes = Object.fromEntries((await tx.systemSetting.findMany({ where: { key: { in: Object.keys(settings) } } })).map((s: any) => [s.key, s.value]));
            for (const [key, value] of Object.entries(settings)) {
                await tx.systemSetting.upsert({
                    where: { key },
                    update: { value: String(value) },
                    create: { key, value: String(value) }
                });
            }
            const mudancas = diferencas(antes, Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, String(v)])));
            if (mudancas.length) await registrarMudanca(tx, req, { acao: 'CONFIG_ALTERADA', entidade: 'SETTINGS', alvo: mudancas.map(m => m.campo).join(','), mudancas }, res);
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar configurações' });
    }
});

// ============ BRAND SETTINGS ============

// GET /api/settings/brand
settingsRouter.get('/brand', async (_req: Request, res: Response) => {
    try {
        const brand = await prisma.brandSettings.findFirst();
        res.json(brand || {
            systemName: 'TUBARÃO EMPRÉSTIMO',
            primaryColor: '#FF0000',
            secondaryColor: '#D4AF37',
            backgroundColor: '#000000'
        });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar marca' });
    }
});

// GET /api/settings/empresa?modalidade=CLT — Quem assina um documento novo. Sem configuração válida: credor null, e nenhuma tela inventa um nome.
settingsRouter.get('/empresa', authenticate, async (req: Request, res: Response) => {
    try {
        const papeis = Object.fromEntries(await Promise.all((['credor', 'operadora', 'controladora'] as Papel[]).map(async p => [p, await empresaNoPapel(p, p === 'credor' ? String(req.query.modalidade || '') : null)])));
        res.json(papeis);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar os dados da empresa' });
    }
});

// GET /api/settings/empresa/funcoes — Conferência da administração: empresa por função e situação do Pix manual, sem a chave.
settingsRouter.get('/empresa/funcoes', authenticate, requireAdmin, async (_req: Request, res: Response) => {
    try {
        const [itens, uso, cadastro] = await Promise.all([funcoesDaEmpresa(), recebedorPix(), recebedorConfigurado()]);
        res.set('Cache-Control', 'private, no-store'); res.json({ itens, pix: { automatico: uso.motivo === 'AUTOMATICO', valido: cadastro.ok, motivo: cadastro.motivo || null } });
    } catch { res.status(500).json({ error: 'Erro ao conferir a empresa por função' }); }
});
settingsRouter.put('/empresa/funcoes', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const motivo = String(req.body?.motivo || '').trim(); if (motivo.length < 10) { res.status(422).json({ error: 'Escreva o motivo e o documento conferido, com pelo menos 10 letras.' }); return; }
        await prisma.$transaction(async (tx: any) => {
            const r = await definirEmpresa(req.body, tx);
            await tx.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name || 'Painel', action: 'EMPRESA_POR_FUNCAO', entity: 'SYSTEM_SETTING', entityId: `${r.papel}.${r.modalidade}`, details: JSON.stringify({ antes: r.antes, depois: r.depois, motivo: motivo.slice(0, 500) }) } });
        });
        res.json({ success: true, itens: await funcoesDaEmpresa() });
    } catch (e: any) {
        if (e instanceof EmpresaInvalida) { res.status(422).json({ error: e.message }); return; }
        res.status(500).json({ error: 'Não foi possível salvar a empresa' });
    }
});

// PUT /api/settings/brand
settingsRouter.put('/brand', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        if (data.logoUrl) data.logoUrl = await publicar(data.logoUrl);
        delete data.motivo;
        await prisma.$transaction(async (tx: any) => {
            const existing = await tx.brandSettings.findFirst();
            if (existing) await tx.brandSettings.update({ where: { id: existing.id }, data });
            else await tx.brandSettings.create({ data });
            const mudancas = diferencas(existing || {}, data);
            if (mudancas.length) await registrarMudanca(tx, req, { acao: 'EMPRESA_ALTERADA', entidade: 'BRAND', alvo: existing?.id, mudancas }, res);
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao salvar marca' });
    }
});


// GET /api/settings/theme
settingsRouter.get('/theme', async (_req: Request, res: Response) => {
    const fallback = {
        primaryColor: '#D4AF37',
        secondaryColor: '#1a1a1a',
        accentColor: '#10b981',
        dangerColor: '#ef4444',
        warningColor: '#f59e0b',
        successColor: '#22c55e',
        backgroundColor: '#000000',
        cardColor: '#18181b',
        textColor: '#ffffff'
    };

    try {
        const themeSetting = await prisma.systemSetting.findUnique({ where: { key: 'theme' } });
        if (!themeSetting?.value) {
            res.json(fallback);
            return;
        }
        try {
            res.json(JSON.parse(themeSetting.value));
        } catch {
            res.json(fallback);
        }
    } catch {
        res.status(500).json({ error: 'Erro ao buscar tema' });
    }
});

// PUT /api/settings/theme
settingsRouter.put('/theme', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const d = req.body || {};
        const payload = {
            primaryColor: d.primary_color || '#D4AF37',
            secondaryColor: d.secondary_color || '#1a1a1a',
            accentColor: d.accent_color || '#10b981',
            dangerColor: d.danger_color || '#ef4444',
            warningColor: d.warning_color || '#f59e0b',
            successColor: d.success_color || '#22c55e',
            backgroundColor: d.background_color || '#000000',
            cardColor: d.card_color || '#18181b',
            textColor: d.text_color || '#ffffff'
        };

        await prisma.systemSetting.upsert({
            where: { key: 'theme' },
            update: { value: JSON.stringify(payload) },
            create: { key: 'theme', value: JSON.stringify(payload) }
        });

        res.json({ success: true });
    } catch {
        res.status(500).json({ error: 'Erro ao salvar tema' });
    }
});

// ============ WHATSAPP CONFIG ============

// GET /api/settings/whatsapp
settingsRouter.get('/whatsapp', authenticate, requireAdmin, async (_req: Request, res: Response) => {
    try {
        const config = await prisma.whatsappConfig.findFirst();
        if (!config) {
            res.json({ apiUrl: '', apiKey: '', instanceName: '', isConnected: false });
            return;
        }

        // Retorna a chave real — o frontend precisa dela para autenticar
        // diretamente com a Evolution API. A rota já exige admin autenticado.
        res.json(config);
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// PUT /api/settings/whatsapp
settingsRouter.put('/whatsapp', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const { apiUrl, apiKey, instanceName } = req.body;

        // Obter configuração existente para preservar chave não atualizada
        const existingConfig = await prisma.whatsappConfig.findFirst();
        let updatedApiKey = apiKey;

        // Se a chave da API está mascarada, preservamos a existente
        if (apiKey && typeof apiKey === 'string' && apiKey.startsWith('****')) {
            updatedApiKey = existingConfig?.apiKey || '';
        }

        const data = {
            apiUrl,
            apiKey: updatedApiKey,
            instanceName
        };

        await prisma.$transaction(async (tx: any) => {
            if (existingConfig) await tx.whatsappConfig.update({ where: { id: existingConfig.id }, data });
            else await tx.whatsappConfig.create({ data });
            const mudancas = diferencas(existingConfig || {}, data);
            if (mudancas.length) await registrarMudanca(tx, req, { acao: 'WHATSAPP_CONFIG_ALTERADA', entidade: 'WHATSAPP_CONFIG', alvo: existingConfig?.id, mudancas }, res);
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// ============ GOALS ============

// GET /api/settings/goals — metas internas, só administração
settingsRouter.get('/goals', authenticate, requireAdmin, async (_req: Request, res: Response) => {
    try {
        const goals = await prisma.goalsSetting.findFirst();
        res.json(goals || {
            monthlyLoanGoal: 0,
            monthlyClientGoal: 0,
            monthlyApprovalRateGoal: 0,
            projections: null,
            expectedGrowthRate: 0,
            goalPeriod: ''
        });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// PUT /api/settings/goals
settingsRouter.put('/goals', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        const existing = await prisma.goalsSetting.findFirst();
        if (existing) {
            await prisma.goalsSetting.update({ where: { id: existing.id }, data });
        } else {
            await prisma.goalsSetting.create({ data });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// ============ PACKAGES ============

// GET /api/settings/packages
settingsRouter.get('/packages', authenticate, async (_req: Request, res: Response) => {
    try {
        const packages = await prisma.loanPackage.findMany({ orderBy: { createdAt: 'desc' } });
        res.json(packages);
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// POST /api/settings/packages
settingsRouter.post('/packages', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        delete data.motivo;
        await prisma.$transaction(async (tx: any) => {
            const antes = data.id ? await tx.loanPackage.findUnique({ where: { id: data.id } }) : null;
            const salvo = data.id ? await tx.loanPackage.update({ where: { id: data.id }, data }) : await tx.loanPackage.create({ data });
            const mudancas = diferencas(antes || {}, data);
            if (mudancas.length) await registrarMudanca(tx, req, { acao: 'PACOTE_DE_CREDITO_ALTERADO', entidade: 'LOAN_PACKAGE', alvo: salvo.id, mudancas }, res);
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// DELETE /api/settings/packages/:id
settingsRouter.delete('/packages/:id', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        await prisma.$transaction(async (tx: any) => {
            const antes = await tx.loanPackage.delete({ where: { id: req.params.id as string } });
            await registrarMudanca(tx, req, { acao: 'PACOTE_DE_CREDITO_EXCLUIDO', entidade: 'LOAN_PACKAGE', alvo: antes.id, mudancas: diferencas(antes, { name: null, interestRate: null, minValue: null, maxValue: null }) }, res);
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// ============ COLLECTION RULES ============

// GET /api/settings/collection-rules
settingsRouter.get('/collection-rules', authenticate, requireAdmin, async (_req: Request, res: Response) => {
    try {
        const rules = await prisma.collectionRule.findMany({ orderBy: { daysOffset: 'asc' } });
        res.json(rules);
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// POST /api/settings/collection-rules
settingsRouter.post('/collection-rules', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        if (data.id) {
            await prisma.collectionRule.update({ where: { id: data.id }, data });
        } else {
            await prisma.collectionRule.create({ data });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// DELETE /api/settings/collection-rules/:id
settingsRouter.delete('/collection-rules/:id', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        await prisma.collectionRule.delete({ where: { id: req.params.id as string } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});
