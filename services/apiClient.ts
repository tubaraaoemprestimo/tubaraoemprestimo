import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { getApiBaseUrl } from './runtimeConfig';
import { conexao } from './conexao';

// URL da API (dev ou prod)
const API_URL = getApiBaseUrl();

/** Dono do token, só para saber se ainda é a mesma conta. Quem confere o token é o servidor. */
const donoDe = (token?: string | null): string | null => {
    try { return JSON.parse(atob(String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).id || null; } catch { return null; }
};
const guardada = (): { accessToken?: string; refreshToken?: string } | null => { try { return JSON.parse(localStorage.getItem('tubarao_auth') || 'null'); } catch { return null; } };
const consulta = (c: any) => `${c?.url} ${JSON.stringify(c?.params || '')}`;

class ApiClient {
    private client: AxiosInstance;
    private token: string | null = null;
    private refreshToken: string | null = null;
    /** Muda a cada entrada e saída. Resposta atrasada de uma conta não mexe na sessão da outra. */
    private sessao = 0;
    private renovacao: Promise<{ accessToken: string; refreshToken: string }> | null = null;

    constructor() {
        this.client = axios.create({
            baseURL: API_URL,
            headers: {
                'Content-Type': 'application/json'
            }
        });

        // Carrega tokens do storage
        const storedAuth = localStorage.getItem('tubarao_auth');
        if (storedAuth) {
            const { accessToken, refreshToken } = JSON.parse(storedAuth);
            this.token = accessToken;
            this.refreshToken = refreshToken;
            this.client.defaults.headers.Authorization = `Bearer ${accessToken}`;
        }

        this.client.interceptors.request.use(config => { (config as any)._sessao ??= this.sessao; return config; });

        // Outra aba saiu ou entrou com outra conta, ou o navegador devolveu a página guardada ao voltar: recomeça, sem os dados da anterior na tela.
        window.addEventListener('storage', e => { if (e.key === 'tubarao_auth' || e.key === null) this.conferirConta(); });
        window.addEventListener('pageshow', e => { if (e.persisted) this.conferirConta(); });

        // Interceptor para refresh token
        this.client.interceptors.response.use(
            (response) => { if (response.config.method === 'get') conexao.respondeu(consulta(response.config)); return response; },
            async (error) => {
                const originalRequest = error.config;
                if (originalRequest?.method === 'get' && !axios.isCancel(error)) {
                    if (error.response) conexao.respondeu(consulta(originalRequest)); else conexao.falhou(consulta(originalRequest));
                }
                const outraConta = () => originalRequest._sessao !== this.sessao || !this.mesmaConta();

                // Se erro 401 e não tentou refresh ainda
                if (error.response?.status === 401 && !originalRequest._retry && this.refreshToken && !outraConta()) {
                    originalRequest._retry = true;
                    try {
                        this.renovacao ??= axios.post(`${API_URL}/auth/refresh`, {
                            refreshToken: this.refreshToken
                        }).then(r => r.data).finally(() => { this.renovacao = null; });
                        const data = await this.renovacao;
                        if (outraConta()) return Promise.reject(error);

                        this.guardar(data.accessToken, data.refreshToken);
                        originalRequest.headers.Authorization = `Bearer ${data.accessToken}`;
                        return this.client(originalRequest);
                    } catch (refreshError: any) {
                        if (outraConta()) return Promise.reject(error);
                        // Sem internet não é sessão vencida: não expulsa a pessoa nem mostra dado.
                        if (!refreshError.response) { conexao.falhou(consulta(originalRequest)); return Promise.reject(refreshError); }
                        // Refresh falhou -> Logout
                        this.clearSession();
                        window.location.href = '/login';
                        return Promise.reject(refreshError);
                    }
                }
                return Promise.reject(error);
            }
        );
    }

    /** A conta desta aba ainda é a que está guardada no aparelho? */
    private mesmaConta() {
        const g = guardada();
        return !!g && donoDe(g.accessToken) === donoDe(this.token);
    }

    private conferirConta() {
        if (!this.token) {
            // Aba aberta antes do login: sem adotar a sessão, ela consultaria sem token e as telas mostrariam zero.
            const g = guardada();
            if (g?.accessToken && g.refreshToken) { this.sessao++; this.token = g.accessToken; this.refreshToken = g.refreshToken; this.client.defaults.headers.Authorization = `Bearer ${this.token}`; }
            return;
        }
        if (!this.mesmaConta()) { window.location.reload(); return; }
        const g = guardada()!; // a outra aba só renovou a mesma sessão
        this.token = g.accessToken!; this.refreshToken = g.refreshToken!;
        this.client.defaults.headers.Authorization = `Bearer ${this.token}`;
    }

    // Gerenciamento de Sessão
    setSession(accessToken: string, refreshToken: string) {
        this.sessao++; this.renovacao = null;
        this.guardar(accessToken, refreshToken);
    }

    private guardar(accessToken: string, refreshToken: string) {
        this.token = accessToken;
        this.refreshToken = refreshToken;
        this.client.defaults.headers.Authorization = `Bearer ${accessToken}`;
        localStorage.setItem('tubarao_auth', JSON.stringify({ accessToken, refreshToken }));
    }

    clearSession() {
        this.sessao++; this.renovacao = null;
        this.token = null;
        this.refreshToken = null;
        delete this.client.defaults.headers.Authorization;
        localStorage.removeItem('tubarao_auth');
    }

    // Métodos Genéricos (Simulando Supabase)
    async get<T>(url: string, config?: AxiosRequestConfig): Promise<{ data: T | null; error: any }> {
        try {
            const response = await this.client.get<T>(url, config);
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    async post<T>(url: string, body: any, config?: AxiosRequestConfig): Promise<{ data: T | null; error: any }> {
        try {
            const response = await this.client.post<T>(url, body, config);
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    async put<T>(url: string, body: any, config?: AxiosRequestConfig): Promise<{ data: T | null; error: any }> {
        try {
            const response = await this.client.put<T>(url, body, config);
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    async patch<T>(url: string, body: any, config?: AxiosRequestConfig): Promise<{ data: T | null; error: any }> {
        try {
            const response = await this.client.patch<T>(url, body, config);
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    async delete<T>(url: string, config?: AxiosRequestConfig): Promise<{ data: T | null; error: any }> {
        try {
            const response = await this.client.delete<T>(url, config);
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    // Upload helper (multipart/form-data)
    async upload(file: File | Blob, filename?: string): Promise<{ data: any; error: any }> {
        try {
            const formData = new FormData();
            formData.append('file', file, filename || (file as File).name || 'upload');
            const response = await this.client.post('/upload', formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
                timeout: 600000, // 10 minutos: vídeo grande em 4G fraco
                maxContentLength: 104857600, // 100MB
                maxBodyLength: 104857600, // 100MB
            });
            return { data: response.data, error: null };
        } catch (error: any) {
            return { data: null, error: error.response?.data || error.message };
        }
    }

    async uploadBase64(base64: string, filename?: string): Promise<{ data: any; error: any }> {
        return this.post('/upload/base64', { base64, filename });
    }

    // Auth Helpers
    get auth() {
        return {
            signIn: async (creds: any) => {
                const { data, error } = await this.post('/auth/login', creds);
                if (data) this.setSession(data.accessToken, data.refreshToken);
                return { data, error };
            },
            signUp: async (creds: any) => this.post('/auth/register', creds),
            signOut: async () => {
                this.clearSession();
                return { error: null };
            },
            resetPassword: async (email: string) => this.post('/auth/forgot-password', { email }),
            updateUser: async (data: any) => this.put('/auth/me', data), // Update profile
            getSession: () => ({ access_token: this.token, refresh_token: this.refreshToken }),
            getUser: async () => this.get('/auth/me')
        };
    }
}

const _realApi = new ApiClient();

// Em DEMO, redireciona todos os imports de apiClient para o mock
// Isso cobre todos os 15+ arquivos que fazem `import { api } from './apiClient'`
const IS_DEMO_MODE = import.meta.env.VITE_DEMO_MODE === 'true';

let _mockApi: any = null;

if (IS_DEMO_MODE) {
  // Import síncrono — possível pois mockApiClient não importa apiClient (sem circular)
  import('./mockApiClient').then((mod) => { _mockApi = mod.api; });
}

export const api: ApiClient = IS_DEMO_MODE
  ? new Proxy({} as any, {
      get(_t, prop) {
        if (_mockApi) return (_mockApi as any)[prop];
        // Fallback enquanto mock carrega (primeira render): retorna função que retorna vazio seguro
        return async () => ({ data: null, error: null });
      }
    })
  : _realApi;
