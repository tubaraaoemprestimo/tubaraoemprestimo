import { createHash } from 'node:crypto';

export const kinds = ['text','buttons','list','media','carousel'] as const;
export type Kind = typeof kinds[number];
export type Provider = 'evolution' | 'whaileys';
export const pilotInstance = 'tubarao-tecnico-v2';
export class PilotError extends Error {
    constructor(public readonly status: number, message: string) { super(message); }
}
const invalid = (msg: string): never => { throw new PilotError(400, msg); };
function object(input: unknown, fields: readonly string[]): Record<string, any> {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !fields.includes(k))) invalid('Campos inválidos no DTO');
    return input as Record<string, any>;
}
function string(v: unknown, max: number, optional = false): string {
    if (optional && v === undefined) return '';
    if (typeof v !== 'string' || !v.trim() || v.length > max || v.includes('\0')) invalid('Texto ausente ou acima do limite');
    return v as string;
}
function array(v: unknown, max: number): unknown[] {
    if (!Array.isArray(v) || !v.length || v.length > max) invalid('Quantidade de itens inválida');
    return v as unknown[];
}
export function selection(input: unknown): { provider: Provider; features: Kind[] } {
    const { provider, features, technical } = object(input, ['provider','features','technical']);
    if (!['evolution','whaileys'].includes(provider) || technical !== true || !Array.isArray(features) || features.length > kinds.length || features.some(f => !kinds.includes(f)) || new Set(features).size !== features.length) invalid('Seleção de piloto inválida');
    return { provider, features: [...features].sort() };
}
function inlineMedia(v: unknown, type: unknown) {
    if (type !== 'image' && type !== 'video') invalid('Tipo de mídia inválido');
    if (typeof v !== 'string') invalid('Mídia inline obrigatória');
    const uri = v as string;
    const header = /^data:(image\/(?:jpeg|png)|video\/mp4);base64,/.exec(uri);
    if (!header || !header[1].startsWith(type + '/')) invalid('Mídia precisa ser PNG, JPEG ou MP4 inline');
    const data = uri.slice(header[0].length);
    const limit = type === 'video' ? 8*1024*1024 : 2*1024*1024;
    if (data.length > Math.ceil(limit/3)*4) throw new PilotError(413, 'Mídia acima do limite');
    if (!data || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) invalid('Base64 inválido');
    const bytes = Buffer.from(data,'base64');
    if (bytes.length > limit) throw new PilotError(413, 'Mídia acima do limite');
    const ok = header[1] === 'image/png' ? bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' : header[1] === 'image/jpeg' ? bytes.subarray(0,3).toString('hex') === 'ffd8ff' : bytes.subarray(4,8).toString('ascii') === 'ftyp';
    if (!ok) invalid('Assinatura de mídia incompatível');
}
function canonical(value: any): any {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k,canonical(value[k])]));
    return value;
}
export function parsePilotSend(input: unknown) {
    const { clientRequestId, kind, payload } = object(input, ['clientRequestId','kind','payload']);
    if (typeof clientRequestId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(clientRequestId) || !kinds.includes(kind)) invalid('Chave ou tipo inválido');
    const ids = new Set<string>();
    const required = new Set<Kind>([kind]);
    function recordId(value: unknown) {
        const id = string(value,256);
        if (ids.has(id)) invalid('ID de opção duplicado');
        ids.add(id);
    }
    function buttons(raw: unknown) {
        const types = new Set<string>(); const labels = new Set<string>();
        for (const value of array(raw,3)) {
            const b = object(value,['type','displayText','id','url','phoneNumber','copyCode']);
            const field = new Map([['reply','id'],['url','url'],['call','phoneNumber'],['copy','copyCode']]).get(b.type);
            if (!field) invalid('Tipo de botão inválido');
            object(b,['type','displayText',field]);
            const label = string(b.displayText,20).trim().toLowerCase();
            if (labels.has(label)) invalid('Rótulo duplicado');
            labels.add(label); types.add(b.type);
            if (b.type === 'reply') recordId(b.id);
            if (b.type === 'copy') string(b.copyCode,512);
            if (b.type === 'url') {
                let url: URL; try { url = new URL(string(b.url,2000)); } catch { invalid('URL inválida'); }
                if (url.protocol !== 'https:' || url.username || url.password) invalid('URL HTTPS sem credenciais obrigatória');
            }
            if (b.type === 'call' && !/^\+?[1-9]\d{7,14}$/.test(string(b.phoneNumber,16))) invalid('Telefone de CTA inválido');
        }
        if (types.has('reply') && types.size > 1) invalid('Não misture respostas rápidas e CTAs');
    }
    if (kind === 'text') string(object(payload,['text']).text,4000);
    if (kind === 'buttons' || kind === 'media') {
        const p = object(payload,['title','description','footer','buttons',...(kind === 'media' ? ['mediaType','mediaUrl'] : [])]);
        const title = string(p.title,60); const description = string(p.description,1024,true);
        if (title.length + description.length + 4 > 1024) invalid('Texto acima do limite');
        string(p.footer,60,true); buttons(p.buttons);
        if (kind === 'media') inlineMedia(p.mediaUrl,p.mediaType);
    }
    if (kind === 'list') {
        const p = object(payload,['title','description','footerText','buttonText','sections']);
        string(p.title,60); string(p.description,1024); string(p.footerText,60,true); string(p.buttonText,20);
        for (const value of array(p.sections,10)) {
            const s = object(value,['title','rows']); string(s.title,24);
            for (const item of array(s.rows,10)) {
                const r = object(item,['rowId','title','description']); string(r.title,24); string(r.description,72,true); recordId(r.rowId);
            }
        }
        if (ids.size > 10) invalid('Máximo de 10 opções');
    }
    if (kind === 'carousel') {
        const p = object(payload,['body','footer','cards']); string(p.body,1024); string(p.footer,60,true);
        for (const item of array(p.cards,10)) {
            const c = object(item,['title','body','footer','imageUrl','buttons']);
            string(c.title,60,true); string(c.body,1024); string(c.footer,60,true); buttons(c.buttons);
            if (c.imageUrl !== undefined) { inlineMedia(c.imageUrl,'image'); required.add('media'); }
        }
    }
    return { clientRequestId: clientRequestId as string, kind: kind as Kind, payload, optionIds: [...ids], required: [...required], hash: createHash('sha256').update(JSON.stringify(canonical({ kind,payload }))).digest('hex') };
}
