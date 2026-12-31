import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { acessoDoCliente } from '../services/acessoDoCliente';
import { mudancasProtegidas, registrarCadastro } from '../services/conta/cadastro';
import { indicadoresDaLista } from '../services/conta/indicadores';
import { enviarImagem, lerFoto, refDoCliente, responderErro, tamanhoDe, versoesPorCliente } from '../services/fotoPerfil';

/** Sem a foto a lista e a ficha continuam: ficam as iniciais. */
const semFotos = (e: any) => { console.error('[Foto] versões:', e?.code || e?.name); return {} as Record<string, string>; };

export const customersRouter = Router();
customersRouter.use(authenticate);

// GET /api/customers — Listar clientes (só admin: lista CPF/telefone de todos)
customersRouter.get('/', requireAdmin, async (_req: Request, res: Response) => {
    try {
        const fotos = await versoesPorCliente().catch(semFotos);
        // Situação real de contrato, acesso, ativação e cadastro, em lote. Falhou: a lista abre sem esses filtros, sem inventar zero.
        const indicadores = await indicadoresDaLista().catch((e: any) => { console.error('[Customers] indicadores:', e?.code || e?.name); return null; });
        const customers = await prisma.customer.findMany({
            orderBy: { joinedAt: 'desc' },
            include: {
                _count: { select: { loanRequests: true } },
                // Nome digitado na solicitação pode ser diferente do cadastro (ex.: com sobrenome do meio): entra na busca.
                loanRequests: { select: { clientName: true } },
            }
        });

        res.json(customers.map(({ _count, loanRequests, ...c }) => {
            const own = c.name.trim().toLowerCase();
            const aliases = [...new Set((loanRequests ?? []).map(r => (r.clientName || '').trim()).filter(n => n && n.toLowerCase() !== own))];
            return { ...c, loanRequestsCount: _count.loanRequests, searchAliases: aliases, foto: fotos[c.id] || null, indicadores: indicadores ? indicadores(c) : null };
        }));
    } catch (error) {
        console.error('[Customers] list error:', error);
        res.status(500).json({ error: 'Erro ao buscar clientes' });
    }
});


// GET /api/customers/fotos — Só as versões, para a lista perceber troca ou remoção sem recarregar tudo
customersRouter.get('/fotos', requireAdmin, async (_req: Request, res: Response) => { try { res.set('Cache-Control', 'private, no-store').json(await versoesPorCliente()); } catch (e) { responderErro(res, e); } });
// GET /api/customers/:id/foto?t=p|g — Foto de perfil da conta ligada a este cadastro. Só consulta.
customersRouter.get('/:id/foto', requireAdmin, async (req: Request, res: Response) => { try { enviarImagem(res, await lerFoto(await refDoCliente(String(req.params.id)), tamanhoDe(req.query.t))); } catch (e) { responderErro(res, e); } });

// PUT /api/customers/location — Salvar localizacao do usuario atual (chamado em cada acesso)
customersRouter.put('/location', async (req: Request, res: Response) => {
    try {
        const email = String(req.body?.customer_email || req.user?.email || '').trim().toLowerCase();
        if (!email) {
            res.status(400).json({ error: 'Email obrigatorio' });
            return;
        }

        const ip = req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || '';
        const userAgent = req.headers['user-agent'] || '';

        await prisma.$executeRawUnsafe(`
            UPDATE customers
            SET latitude = $1, longitude = $2,
                -- Endereço conferido pelo titular ou pela equipe não é trocado pela posição do aparelho.
                city = CASE WHEN address_confirmed_at IS NULL THEN COALESCE($3, city) ELSE city END,
                state = CASE WHEN address_confirmed_at IS NULL THEN COALESCE($4, state) ELSE state END,
                address = CASE WHEN address_confirmed_at IS NULL THEN COALESCE($5, address) ELSE address END,
                location_updated_at = NOW(),
                device_info = $7,
                last_ip = $8
            WHERE LOWER(email) = LOWER($6)
        `,
            req.body?.latitude ?? null,
            req.body?.longitude ?? null,
            req.body?.city ?? null,
            req.body?.state ?? null,
            req.body?.address ?? null,
            email,
            userAgent.substring(0, 500),
            String(ip).substring(0, 100)
        );

        res.json({ success: true });
    } catch (e) {
        console.error('[Customers] location save error:', e);
        res.status(500).json({ error: 'Erro ao salvar localizacao' });
    }
});

// GET /api/customers/locations — Listar localizacoes (admin)
customersRouter.get('/locations', requireAdmin, async (_req: Request, res: Response) => {
    try {
        const rows = await prisma.$queryRawUnsafe(`
            SELECT email, name, phone, latitude, longitude, city, state, address,
                   device_info, last_ip, location_updated_at, joined_at
            FROM customers
            WHERE latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY location_updated_at DESC NULLS LAST, joined_at DESC
        `);

        res.json((rows || []).map((r: any) => ({
            customer_email: r.email,
            customer_name: r.name,
            phone: r.phone,
            latitude: r.latitude,
            longitude: r.longitude,
            city: r.city,
            state: r.state,
            address: r.address,
            device_info: r.device_info,
            last_ip: r.last_ip,
            updated_at: r.location_updated_at || r.joined_at || new Date().toISOString()
        })));
    } catch (e) {
        console.error('[Customers] locations error:', e);
        res.status(500).json({ error: 'Erro ao buscar localizacoes' });
    }
});

// GET /api/customers/locations/:email — Localizacao por email (admin)
customersRouter.get('/locations/:email', requireAdmin, async (req: Request, res: Response) => {
    try {
        const email = decodeURIComponent(String(req.params.email || '')).toLowerCase();
        const rows = await prisma.$queryRawUnsafe(`
            SELECT email, name, phone, latitude, longitude, city, state, address, joined_at
            FROM customers
            WHERE LOWER(email) = LOWER($1)
            LIMIT 1
        `, email);
        const customer: any = rows?.[0];
        if (!customer) {
            res.status(404).json({ error: 'Cliente nao encontrado' });
            return;
        }
        res.json({
            customer_email: customer.email,
            customer_name: customer.name,
            phone: customer.phone,
            latitude: customer.latitude,
            longitude: customer.longitude,
            city: customer.city,
            state: customer.state,
            address: customer.address,
            updated_at: customer.joined_at || new Date().toISOString()
        });
    } catch (e) {
        console.error('[Customers] location by email error:', e);
        res.status(500).json({ error: 'Erro ao buscar localizacao' });
    }
});

// GET /api/customers/:id — Buscar cliente por ID (ficha completa com documentos: só admin)
customersRouter.get('/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        const customer = await prisma.customer.findUnique({
            where: { id: req.params.id as string },
            include: { loanRequests: true, loans: { include: { installments: true } } }
        });
        if (!customer) {
            res.status(404).json({ error: 'Cliente não encontrado' });
            return;
        }
        res.json({ ...customer, foto: (await versoesPorCliente(customer.id).catch(semFotos))[customer.id] || null });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar cliente' });
    }
});

// GET /api/customers/:id/overview — Ficha completa: resumo financeiro, pagamentos, conversas e linha do tempo (admin)
// Só leitura. Valores vêm do que está registrado (parcelas, comprovantes, cobranças); nada é recalculado aqui.
customersRouter.get('/:id/overview', requireAdmin, async (req: Request, res: Response) => {
    try {
        const id = req.params.id as string;
        const customer = await prisma.customer.findUnique({
            where: { id },
            select: { id: true, userId: true, phone: true, joinedAt: true, preApprovedAmount: true, preApprovedAt: true, name: true, cpf: true, isLegacy: true, activationStatus: true },
        });
        if (!customer) { res.status(404).json({ error: 'Cliente não encontrado' }); return; }

        const [loans, requests, receipts, charges] = await Promise.all([
            prisma.loan.findMany({
                where: { customerId: id },
                select: {
                    id: true, status: true, amount: true, principalAmount: true, remainingAmount: true, startDate: true, createdAt: true,
                    lastPaymentDate: true, nextPaymentDate: true, daysOverdue: true,
                    installments: { select: { id: true, amount: true, status: true, dueDate: true, paidAt: true, proofUrl: true, isInterestPayment: true, lateFeeAmount: true, fineAccumulated: true } },
                },
            }),
            prisma.loanRequest.findMany({ where: { customerId: id }, select: { id: true, status: true, amount: true, approvedAmount: true, createdAt: true, approvedAt: true } }),
            prisma.paymentReceipt.findMany({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, installmentId: true, receiptUrl: true, amount: true, status: true, createdAt: true, reviewedAt: true } }),
            prisma.paymentCharge.findMany({ where: { customerId: id }, orderBy: { createdAt: 'desc' }, take: 200, select: { id: true, loanId: true, installmentId: true, amountCents: true, paidAmountCents: true, status: true, paymentMethod: true, paidAt: true, createdAt: true, receiptUrl: true, chargeType: true } }),
        ]);

        // ── Resumo financeiro ──
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const OPEN = new Set(['OPEN', 'LATE', 'AWAITING_CONFIRMATION', 'PENDING']);
        const insts = loans.flatMap(l => l.installments.map(i => ({ ...i, loanId: l.id })));
        const paid = insts.filter(i => i.status === 'PAID');
        const open = insts.filter(i => OPEN.has(i.status));
        const overdue = open.filter(i => new Date(i.dueDate) < today);
        const next = open.filter(i => new Date(i.dueDate) >= today).sort((a, b) => +new Date(a.dueDate) - +new Date(b.dueDate))[0];
        const activeLoans = loans.filter(l => ['ACTIVE', 'LATE', 'DEFAULTED', 'OVERDUE'].includes(l.status));
        const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100;
        const lastPaid = paid.map(i => i.paidAt).filter(Boolean).sort((a, b) => +new Date(b!) - +new Date(a!))[0] || null;
        // Algumas baixas zeram o valor da parcela: o valor pago vem do comprovante aprovado ou da cobrança online paga.
        const approvedByInst = new Map<string, number>(receipts.filter(r => r.status === 'APPROVED' && r.amount).map(r => [r.installmentId, Number(r.amount)]));
        const chargedByInst = new Map<string, number>(charges.filter(c => c.status === 'PAID' && c.installmentId).map(c => [c.installmentId!, (c.paidAmountCents ?? c.amountCents) / 100]));
        const paidValue = (i: { id: string; amount: number }): number => (i.amount > 0 ? i.amount : approvedByInst.get(i.id) ?? chargedByInst.get(i.id) ?? 0);
        const paidWithoutValue = paid.filter(i => paidValue(i) <= 0).length;
        // Cobrança online paga sem parcela ligada (ex.: quitação) também conta como pagamento recebido.
        const extraCharges = charges.filter(c => c.status === 'PAID' && !c.installmentId).map(c => (c.paidAmountCents ?? c.amountCents) / 100);

        const summary = {
            loansTotal: loans.length,
            loansActive: activeLoans.length,
            totalBorrowed: sum(loans.map(l => l.principalAmount || l.amount)),
            totalPaid: sum([...paid.map(paidValue), ...extraCharges]),
            paidWithoutValue,
            outstanding: sum(activeLoans.map(l => l.remainingAmount)),
            installmentsPaid: paid.length,
            installmentsOpen: open.length,
            installmentsOverdue: overdue.length,
            overdueAmount: sum(overdue.map(i => i.amount)),
            maxDaysOverdue: Math.max(0, ...activeLoans.map(l => l.daysOverdue || 0)),
            nextDue: next ? { date: next.dueDate, amount: next.amount, loanId: next.loanId } : null,
            lastPayment: lastPaid,
            requestsTotal: requests.length,
            receiptsPending: receipts.filter(r => r.status === 'PENDING').length,
        };

        // ── Pagamentos (parcelas pagas + comprovantes + cobranças online) ──
        const payments = [
            ...paid.map(i => ({ kind: 'INSTALLMENT', id: i.id, loanId: i.loanId, date: i.paidAt || i.dueDate, amount: paidValue(i) > 0 ? paidValue(i) : null, status: 'PAID', method: i.isInterestPayment ? 'Juros' : 'Recorrência', proofUrl: i.proofUrl || null })),
            ...receipts.map(r => ({ kind: 'RECEIPT', id: r.id, loanId: insts.find(i => i.id === r.installmentId)?.loanId || null, date: r.createdAt, amount: r.amount, status: r.status, method: 'Comprovante enviado', proofUrl: r.receiptUrl })),
            ...charges.map(c => ({ kind: 'CHARGE', id: c.id, loanId: c.loanId, date: c.paidAt || c.createdAt, amount: (c.paidAmountCents ?? c.amountCents) / 100, status: c.status, method: c.paymentMethod ? `InfinitePay (${c.paymentMethod})` : 'InfinitePay', proofUrl: c.receiptUrl || null })),
        ].sort((a, b) => +new Date(b.date as any) - +new Date(a.date as any)).slice(0, 300);

        // ── Conversas na Central (vinculadas ao cliente ou pelo telefone) ──
        const digits = (customer.phone || '').replace(/\D/g, '');
        const phones = digits.length >= 10 ? [...new Set([digits, digits.startsWith('55') ? digits.slice(2) : `55${digits}`])] : [];
        const conversations = await prisma.waConversation.findMany({
            where: { OR: [{ customerId: id }, ...(phones.length ? [{ phone: { in: phones } }] : [])] },
            orderBy: { lastMessageAt: 'desc' },
            take: 10,
            select: { id: true, instance: true, mode: true, lastMessageAt: true, lastMessagePreview: true, lastMessageFromMe: true, unreadCount: true, archived: true },
        });
        const recentMessages = conversations.length ? await prisma.waMessage.findMany({
            where: { conversationId: { in: conversations.map(c => c.id) } },
            orderBy: { timestamp: 'desc' },
            take: 30,
            select: { id: true, conversationId: true, fromMe: true, origin: true, type: true, text: true, timestamp: true },
        }) : [];

        // ── Linha do tempo ──
        type Ev = { date: Date | string; type: string; title: string; detail?: string | null; loanId?: string | null };
        const events: Ev[] = [{ date: customer.joinedAt, type: 'SIGNUP', title: 'Cadastro criado' }];
        if (customer.preApprovedAt) events.push({ date: customer.preApprovedAt, type: 'PREAPPROVED', title: 'Pré-aprovado', detail: customer.preApprovedAmount ? `R$ ${customer.preApprovedAmount.toLocaleString('pt-BR')}` : null });
        for (const r of requests) {
            events.push({ date: r.createdAt, type: 'REQUEST', title: 'Solicitação enviada', detail: `R$ ${Number(r.amount || 0).toLocaleString('pt-BR')} · ${r.status}` });
            if (r.approvedAt) events.push({ date: r.approvedAt, type: 'APPROVED', title: 'Solicitação aprovada', detail: r.approvedAmount ? `R$ ${r.approvedAmount.toLocaleString('pt-BR')}` : null });
        }
        for (const l of loans) events.push({ date: l.startDate || l.createdAt, type: 'LOAN', title: 'Contrato iniciado', detail: `R$ ${Number(l.principalAmount || l.amount).toLocaleString('pt-BR')} · ${l.status}`, loanId: l.id });
        for (const p of payments) {
            if (p.kind === 'INSTALLMENT') events.push({ date: p.date as any, type: 'PAYMENT', title: `${p.method} paga`, detail: p.amount ? `R$ ${Number(p.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'valor não registrado na baixa', loanId: p.loanId });
            else if (p.kind === 'RECEIPT') events.push({ date: p.date as any, type: 'RECEIPT', title: 'Comprovante enviado', detail: p.status, loanId: p.loanId });
            else if (p.status === 'PAID') events.push({ date: p.date as any, type: 'PAYMENT', title: 'Pagamento online confirmado', detail: `R$ ${Number(p.amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, loanId: p.loanId });
        }
        for (const c of conversations) if (c.lastMessageAt) events.push({ date: c.lastMessageAt, type: 'MESSAGE', title: c.lastMessageFromMe ? 'Mensagem enviada' : 'Mensagem recebida', detail: (c.lastMessagePreview || '').slice(0, 80) });
        const timeline = events
            .filter(e => e.date && !isNaN(+new Date(e.date)))
            .sort((a, b) => +new Date(b.date) - +new Date(a.date))
            .slice(0, 150);

        const acesso = await acessoDoCliente(customer).catch(() => null); // não derruba a ficha
        res.json({ summary, payments, conversations, recentMessages, timeline, acesso });
    } catch (error) {
        console.error('[Customers] overview error:', error);
        res.status(500).json({ error: 'Erro ao montar a ficha do cliente' });
    }
});

// GET /api/customers/:id/location-intel — Localizações detalhadas do cliente (admin)
// Agrupa todos os pontos de GPS (logins, biometria, solicitações) em locais
// e calcula o ponto mais preciso de cada um (mediana).
customersRouter.get('/:id/location-intel', requireAdmin, async (req: Request, res: Response) => {
    try {
        const customer = await prisma.customer.findUnique({
            where: { id: req.params.id as string },
            select: {
                id: true, userId: true, name: true, email: true, phone: true,
                address: true, neighborhood: true, city: true, state: true, zipCode: true,
                latitude: true, longitude: true, locationUpdatedAt: true, lastIp: true,
            },
        });
        if (!customer) {
            res.status(404).json({ error: 'Cliente não encontrado' });
            return;
        }

        const userIds = new Set<string>();
        if (customer.userId) userIds.add(customer.userId);
        if (customer.email) {
            const users = await prisma.user.findMany({
                where: { email: { equals: customer.email, mode: 'insensitive' } },
                select: { id: true },
            });
            users.forEach(u => userIds.add(u.id));
        }

        const [events, requests] = await Promise.all([
            userIds.size
                ? prisma.riskEvent.findMany({
                    where: { userId: { in: [...userIds] } },
                    orderBy: { createdAt: 'desc' },
                    take: 3000,
                    select: { id: true, eventType: true, latitude: true, longitude: true, ipAddress: true, createdAt: true, details: true },
                })
                : Promise.resolve([] as any[]),
            prisma.loanRequest.findMany({
                where: { OR: [{ customerId: customer.id }, ...(userIds.size ? [{ userId: { in: [...userIds] } }] : [])] },
                orderBy: { createdAt: 'desc' },
                select: {
                    id: true, status: true, createdAt: true, address: true, neighborhood: true, city: true,
                    state: true, zipCode: true, latitude: true, longitude: true, accuracy: true, companyAddress: true, companyName: true,
                },
            }),
        ]);

        type Pt = { lat: number; lng: number; at: Date; type: string; ip: string | null; source: string };
        const pts: Pt[] = [];
        for (const e of events) {
            if (e.latitude == null || e.longitude == null) continue;
            pts.push({ lat: e.latitude, lng: e.longitude, at: e.createdAt, type: e.eventType, ip: e.ipAddress, source: 'event' });
        }
        for (const r of requests) {
            if (r.latitude == null || r.longitude == null) continue;
            pts.push({ lat: r.latitude, lng: r.longitude, at: r.createdAt, type: 'LOAN_REQUEST', ip: null, source: 'request' });
        }

        const toRad = Math.PI / 180;
        const dist = (aLat: number, aLng: number, bLat: number, bLng: number) => {
            const dLat = (bLat - aLat) * toRad, dLng = (bLng - aLng) * toRad;
            const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) ** 2;
            return 2 * 6371000 * Math.asin(Math.sqrt(h));
        };
        const median = (arr: number[]) => {
            const s = [...arr].sort((a, b) => a - b), m = s.length >> 1;
            return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
        };

        // Agrupamento: pontos a até 200 m do centro de um grupo entram nele
        const RADIUS = 200;
        const groups: { pts: Pt[]; lat: number; lng: number }[] = [];
        for (const p of [...pts].sort((a, b) => a.at.getTime() - b.at.getTime())) {
            let best: typeof groups[number] | null = null, bestD = Infinity;
            for (const g of groups) {
                const d = dist(g.lat, g.lng, p.lat, p.lng);
                if (d < RADIUS && d < bestD) { best = g; bestD = d; }
            }
            if (best) {
                best.pts.push(p);
                best.lat = median(best.pts.map(x => x.lat));
                best.lng = median(best.pts.map(x => x.lng));
            } else {
                groups.push({ pts: [p], lat: p.lat, lng: p.lng });
            }
        }

        const brtHour = (d: Date) => (d.getUTCHours() + 21) % 24; // UTC-3
        const brtDay = (d: Date) => new Date(d.getTime() - 3 * 3600000).getUTCDay();

        const clusters = groups.map((g, i) => {
            const lat = median(g.pts.map(p => p.lat));
            const lng = median(g.pts.map(p => p.lng));
            const ds = g.pts.map(p => dist(lat, lng, p.lat, p.lng)).sort((a, b) => a - b);
            const logins = g.pts.filter(p => p.type === 'LOGIN_SUCCESS');
            const base = logins.length ? logins : g.pts;
            const hours = base.map(p => brtHour(p.at));
            const night = hours.filter(h => h >= 20 || h < 7).length;
            const workday = base.filter(p => {
                const h = brtHour(p.at), wd = brtDay(p.at);
                return wd >= 1 && wd <= 5 && h >= 8 && h < 18;
            }).length;
            const times = g.pts.map(p => p.at.getTime());
            return {
                id: `L${i + 1}`,
                latitude: Number(lat.toFixed(6)),
                longitude: Number(lng.toFixed(6)),
                points: g.pts.length,
                logins: logins.length,
                precisionMeters: Math.round(ds[ds.length >> 1] || 0),
                maxSpreadMeters: Math.round(ds[ds.length - 1] || 0),
                firstSeen: new Date(Math.min(...times)).toISOString(),
                lastSeen: new Date(Math.max(...times)).toISOString(),
                ips: [...new Set(g.pts.map(p => p.ip).filter(ip => ip && ip !== 'unknown'))],
                hasLoanRequest: g.pts.some(p => p.source === 'request' || p.type === 'form_submit'),
                nightRatio: base.length ? night / base.length : 0,
                workdayRatio: base.length ? workday / base.length : 0,
                label: '' as string,
                confidence: '' as 'alta' | 'media' | 'baixa' | '',
            };
        });

        // Classificação
        const recurring = clusters.filter(c => c.logins >= 3);
        const current = [...recurring].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))[0];
        for (const c of clusters) {
            if (c === current) { c.label = 'Local atual mais provável'; c.confidence = c.logins >= 5 ? 'alta' : 'media'; }
            // Um login gera vários eventos (login + biometria): conta como uma visita só
            else if (c.logins <= 1 && !c.hasLoanRequest) { c.label = 'Ponto isolado'; c.confidence = 'baixa'; }
            else if (c.workdayRatio >= 0.6) { c.label = 'Possível trabalho'; c.confidence = c.logins >= 4 ? 'media' : 'baixa'; }
            else if (recurring.includes(c)) { c.label = c.hasLoanRequest ? 'Endereço anterior / da solicitação' : 'Local recorrente'; c.confidence = 'media'; }
            else { c.label = 'Local ocasional'; c.confidence = 'baixa'; }
        }
        const rank = (c: typeof clusters[number]) => (c === current ? 0 : c.label === 'Ponto isolado' ? 2 : 1);
        clusters.sort((a, b) => rank(a) - rank(b) || b.points - a.points || b.lastSeen.localeCompare(a.lastSeen));

        const declared: { source: string; address: string; date: string | null; latitude: number | null; longitude: number | null }[] = [];
        const join = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(', ');
        if (customer.address || customer.city) {
            declared.push({
                source: 'Cadastro do cliente',
                address: join(customer.address, customer.neighborhood, customer.city && `${customer.city}/${customer.state || ''}`, customer.zipCode),
                date: customer.locationUpdatedAt?.toISOString() || null,
                latitude: customer.latitude, longitude: customer.longitude,
            });
        }
        for (const r of requests) {
            if (r.address || r.city) {
                declared.push({
                    source: `Solicitação (${r.status})`,
                    address: join(r.address, r.neighborhood, r.city && `${r.city}/${r.state || ''}`, r.zipCode),
                    date: r.createdAt.toISOString(), latitude: r.latitude, longitude: r.longitude,
                });
            }
            const ca: any = r.companyAddress;
            if (ca && typeof ca === 'object' && (ca.street || ca.address || ca.city)) {
                declared.push({
                    source: `Trabalho${r.companyName ? ` (${r.companyName})` : ''}`,
                    address: join(ca.street || ca.address, ca.number, ca.neighborhood, ca.city && `${ca.city}/${ca.state || ''}`, ca.zipCode || ca.cep),
                    date: r.createdAt.toISOString(), latitude: null, longitude: null,
                });
            }
        }

        const clusterOf = (lat: number, lng: number) => {
            let best = null as string | null, bd = Infinity;
            for (const c of clusters) { const d = dist(c.latitude, c.longitude, lat, lng); if (d < bd) { bd = d; best = c.id; } }
            return bd <= RADIUS * 1.5 ? best : null;
        };

        const timeline = events.slice(0, 500).map(e => ({
            id: e.id,
            type: e.eventType,
            at: e.createdAt.toISOString(),
            latitude: e.latitude,
            longitude: e.longitude,
            ip: e.ipAddress,
            clusterId: e.latitude != null && e.longitude != null ? clusterOf(e.latitude, e.longitude) : null,
        }));

        const lastEvent = events[0];
        res.json({
            customer: { id: customer.id, name: customer.name, phone: customer.phone, email: customer.email },
            summary: {
                totalEvents: events.length,
                eventsWithGps: events.filter(e => e.latitude != null).length,
                logins: events.filter(e => e.eventType === 'LOGIN_SUCCESS').length,
                distinctIps: new Set(events.map(e => e.ipAddress).filter(ip => ip && ip !== 'unknown')).size,
                lastAccess: lastEvent?.createdAt?.toISOString() || null,
                lastIp: lastEvent?.ipAddress || customer.lastIp || null,
            },
            clusters,
            declared,
            timeline,
        });
    } catch (error) {
        console.error('[Customers] location-intel error:', error);
        res.status(500).json({ error: 'Erro ao buscar localizações do cliente' });
    }
});

// PUT /api/customers/:id — Atualizar cliente
customersRouter.put('/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        const customerId = req.params.id as string;

        // Verificar se o cliente existe
        const existing = await prisma.customer.findUnique({ where: { id: customerId } });
        if (!existing) {
            res.status(404).json({ error: 'Cliente não encontrado' });
            return;
        }

        // Whitelist de campos atualizáveis para evitar erros do Prisma
        const allowedFields = [
            'name', 'cpf', 'email', 'phone', 'status',
            'internalScore', 'totalDebt', 'activeLoansCount',
            'address', 'neighborhood', 'city', 'state', 'zipCode',
            'latitude', 'longitude', 'monthlyIncome',
            'preApprovedAmount', 'preApprovedAt',
            'instagram', 'source', 'profilePic', 'birthDate',
            'monthlyInterestRate', 'lateFixedFee', 'lateInterestDaily', 'lateInterestMonthly',
            'installmentOffer', 'referralCode', 'referralPoints',
            'partnerId', 'isPartnerCustomer', 'partnerCommissionRate',
            'contractTermsAccepted'
        ];

        const updateData: any = {};

        for (const field of allowedFields) {
            if (data[field] !== undefined) {
                updateData[field] = data[field];
            }
        }

        // Tratar campos numéricos
        if (updateData.internalScore !== undefined) updateData.internalScore = parseInt(updateData.internalScore) || 0;
        if (updateData.totalDebt !== undefined) updateData.totalDebt = parseFloat(updateData.totalDebt) || 0;
        if (updateData.activeLoansCount !== undefined) updateData.activeLoansCount = parseInt(updateData.activeLoansCount) || 0;
        if (updateData.monthlyIncome !== undefined) updateData.monthlyIncome = parseFloat(updateData.monthlyIncome) || null;
        if (updateData.referralPoints !== undefined) updateData.referralPoints = parseInt(updateData.referralPoints) || 0;
        if (updateData.monthlyInterestRate !== undefined) updateData.monthlyInterestRate = parseFloat(updateData.monthlyInterestRate) || null;
        if (updateData.lateFixedFee !== undefined) updateData.lateFixedFee = parseFloat(updateData.lateFixedFee) || null;
        if (updateData.lateInterestDaily !== undefined) updateData.lateInterestDaily = parseFloat(updateData.lateInterestDaily) || null;
        if (updateData.lateInterestMonthly !== undefined) updateData.lateInterestMonthly = parseFloat(updateData.lateInterestMonthly) || null;

        if (Object.keys(updateData).length === 0) {
            res.status(400).json({ error: 'Nenhum campo válido para atualizar' });
            return;
        }

        const mudancas = mudancasProtegidas(existing as any, updateData);
        if (mudancas.some(m => ['address', 'neighborhood', 'city', 'state', 'zipCode'].includes(m.campo))) updateData.addressConfirmedAt = new Date();
        await prisma.$transaction(async (tx: any) => {
            await tx.customer.update({ where: { id: customerId }, data: updateData });
            await registrarCadastro(tx, req, customerId, 'EQUIPE', mudancas);
        });

        console.log(`[Customers] Updated customer ${customerId}, fields: ${Object.keys(updateData).join(', ')}`);
        res.json({ success: true });
    } catch (error: any) {
        console.error('[Customers] Update error:', error?.message || error);
        res.status(500).json({ error: 'Erro ao atualizar cliente', details: error?.message });
    }
});

// PUT /api/customers/:id/status — Toggle status
customersRouter.put('/:id/status', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { status } = req.body;
        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: { status }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao atualizar status' });
    }
});

// PUT /api/customers/:id/rates — Taxas personalizadas
customersRouter.put('/:id/rates', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { monthlyInterestRate, lateFixedFee, lateInterestDaily, lateInterestMonthly } = req.body;
        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: { monthlyInterestRate, lateFixedFee, lateInterestDaily, lateInterestMonthly }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao atualizar taxas' });
    }
});

// POST /api/customers/:id/pre-approval — Pré-aprovação
customersRouter.post('/:id/pre-approval', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { amount } = req.body;
        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: {
                preApprovedAmount: amount,
                preApprovedAt: new Date()
            }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao enviar pré-aprovação' });
    }
});

// POST /api/customers/:id/installment-offer — Oferta de parcelamento
customersRouter.post('/:id/installment-offer', requireAdmin, async (req: Request, res: Response) => {
    try {
        const offer = req.body;
        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: { installmentOffer: offer }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao enviar oferta' });
    }
});

// DELETE /api/customers/:id/installment-offer
customersRouter.delete('/:id/installment-offer', requireAdmin, async (req: Request, res: Response) => {
    try {
        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: { installmentOffer: null as any }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao remover oferta' });
    }
});

// POST /api/customers/:id/create-user — Criar acesso para cliente
customersRouter.post('/:id/create-user', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { password } = req.body;
        const customer = await prisma.customer.findUnique({ where: { id: req.params.id as string } });
        if (!customer) { res.status(404).json({ error: 'Cliente não encontrado' }); return; }

        const bcryptjs = require('bcryptjs');
        const hashedPassword = await bcryptjs.hash(password, 12);

        const user = await prisma.user.create({
            data: {
                name: customer.name,
                email: customer.email,
                password: hashedPassword,
                role: 'CLIENT',
                phone: customer.phone,
                authId: null
            }
        });

        await prisma.customer.update({
            where: { id: req.params.id as string },
            data: { userId: user.id }
        });

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao criar acesso' });
    }
});

// POST /api/customers/import — Importar leads
customersRouter.post('/import', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { leads } = req.body;
        let added = 0, errors = 0;

        for (const lead of leads) {
            try {
                const existing = await prisma.customer.findFirst({
                    where: { phone: lead.phone }
                });
                if (existing) {
                    await prisma.customer.update({
                        where: { id: existing.id },
                        data: { name: lead.name, profilePic: lead.profilePic }
                    });
                } else {
                    await prisma.customer.create({
                        data: {
                            name: lead.name,
                            phone: lead.phone,
                            email: `${lead.phone}@imported.local`,
                            cpf: `IMP_${lead.phone.slice(-8)}`,
                            source: 'IMPORT',
                            profilePic: lead.profilePic
                        }
                    });
                }
                added++;
            } catch {
                errors++;
            }
        }

        res.json({ added, errors });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao importar' });
    }
});

// DELETE /api/customers/bulk — Deletar em massa
customersRouter.delete('/bulk', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { ids } = req.body;
        await prisma.customer.deleteMany({ where: { id: { in: ids } } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao deletar' });
    }
});

// DELETE /api/customers/whatsapp-leads — Deletar leads importados do WhatsApp
customersRouter.delete('/whatsapp-leads', requireAdmin, async (_req: Request, res: Response) => {
    try {
        await prisma.customer.deleteMany({
            where: {
                OR: [
                    { source: 'WHATSAPP' },
                    { source: 'IMPORT' },
                    { email: { endsWith: '@whatsapp.lead' } },
                    { email: { endsWith: '@imported.local' } }
                ]
            }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao deletar leads' });
    }
});
