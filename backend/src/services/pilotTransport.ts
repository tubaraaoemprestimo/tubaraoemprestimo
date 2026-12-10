import axios from 'axios';
import { Kind, PilotError, pilotInstance } from './pilotDto';

const endpoints: Record<Kind,string> = {text:'sendText',buttons:'sendButtons',list:'sendList',media:'sendButtons',carousel:'sendCarousel'};
export function pilotTransport(env: NodeJS.ProcessEnv = process.env) {
    let url: URL;
    try { url = new URL(env.EVO_PILOT_URL || ''); } catch { throw new PilotError(503,'Piloto não configurado'); }
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) || url.username || url.password || url.search || url.hash ||
        env.EVO_PILOT_INSTANCE !== pilotInstance || !env.EVO_PILOT_TOKEN?.trim() || (env.EVO_PILOT_WEBHOOK_SECRET || '').length < 32) throw new PilotError(503,'Configuração inválida do piloto');
    const http = axios.create({baseURL:url.href.replace(/\/+$/,''),headers:{apikey:env.EVO_PILOT_TOKEN},timeout:12000,maxRedirects:0});
    async function state(): Promise<'open'|'connecting'|'close'> {
        try {
            const {data} = await http.get(`/instance/connectionState/${pilotInstance}`);
            const s = data?.instance?.state;
            if (data?.instance?.instanceName && data.instance.instanceName !== pilotInstance) throw new Error();
            if (s === 'open' || s === 'connecting' || s === 'close') return s;
        } catch { /* never surface provider response/headers */ }
        throw new PilotError(503,'Estado do piloto indisponível');
    }
    return { state,
        async connect() {
            if (await state() === 'open') return {qr:null,state:'open'};
            try {
                const {data} = await http.get(`/instance/connect/${pilotInstance}`);
                const qr = data?.base64;
                if (typeof qr === 'string' && qr.length <= 200000 && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(qr)) return {qr,state:'connecting'};
                return {qr:null,state:await state()};
            } catch { throw new PilotError(503,'QR do piloto indisponível'); }
        },
        async send(instance: string, number: string, kind: Kind, payload: object) {
            if (instance !== pilotInstance) throw new PilotError(409,'Instância incompatível');
            const {data} = await http.post(`/message/${endpoints[kind]}/${instance}`,{...payload,number});
            if (typeof data?.key?.id !== 'string' || !data.key.id || data.key.id.length > 256) throw new Error('Resposta sem ID');
            return data.key.id as string;
        },
    };
}
