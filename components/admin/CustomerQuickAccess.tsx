import React from 'react';
import { corpo, evento } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

/**
 * Bloco "Acesso rápido" da ficha do cliente: contato direto com o TITULAR e
 * documentos de identificação, reunidos de todas as solicitações. Só exibe o
 * que existe no cadastro; não calcula nada.
 *
 * Fora daqui de propósito (24/11/2026), até avaliação jurídica e de privacidade
 * (CDC art. 42, LGPD): endereço/mapa, fotos e vídeo da residência, contatos de
 * referência e familiares.
 */

type Doc = { url: string; label: string };

const first = (v: unknown): string | null => {
  if (!v) return null;
  if (Array.isArray(v)) return typeof v[0] === 'string' ? v[0] : null;
  return typeof v === 'string' ? v : null;
};
const all = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : typeof v === 'string' && v ? [v] : []);
const digits = (s?: string | null) => (s || '').replace(/\D/g, '');
export const waLink = (phone?: string | null) => {
  const d = digits(phone);
  return d.length >= 10 ? `https://wa.me/${d.startsWith('55') ? d : `55${d}`}` : null;
};
const parseJson = (s: unknown): any => {
  if (typeof s !== 'string') return null;
  try { return JSON.parse(s); } catch { return null; }
};
const instaHandle = (s?: string | null) => (s || '').trim().replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');

/**
 * Documentos de identificação e Instagram do titular, sem duplicar (solicitação mais recente primeiro).
 * `proofs`: comprovantes do próprio titular (renda, endereço, carteira de trabalho, assinatura).
 */
export function collectQuickAccess(customer: any) {
  const reqs: any[] = [...(customer?.loanRequests || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const docs: Doc[] = [];
  const proofs: Doc[] = [];
  const seen = new Set<string>();
  const addTo = (list: Doc[]) => (url: string | null, label: string) => {
    if (!url || seen.has(url)) return;
    seen.add(url); list.push({ url, label });
  };
  const addDoc = addTo(docs);
  const addProof = addTo(proofs);
  let instagram = instaHandle(customer?.instagram);

  for (const r of reqs) {
    const extra = parseJson(r.supplementalDescription) || {};
    addDoc(first(r.selfieUrl), 'Selfie');
    addDoc(first(r.idCardUrl), 'Documento (frente)');
    addDoc(first(r.idCardBackUrl), 'Documento (verso)');
    all(extra.cnh).forEach((u, i) => addDoc(u, `CNH ${i + 1}`));
    addDoc(first(r.videoSelfieUrl), 'Vídeo selfie');
    addProof(first(r.proofIncomeUrl), 'Comprovante de renda');
    addProof(first(r.proofOfAddressUrl), 'Comprovante de endereço');
    addProof(first(r.workCardUrl), 'Carteira de trabalho');
    addProof(first(r.signatureUrl), 'Assinatura');
    if (!instagram) instagram = instaHandle(r.instagram || extra.instagram);
  }
  return { docs, proofs, instagram: instagram || null };
}

export const CustomerQuickAccess: React.FC<{ customer: any; renderDoc: (url: string, label: string) => React.ReactNode }> = ({ customer, renderDoc }) => {
  const q = collectQuickAccess(customer);
  const wa = waLink(customer?.phone);
  const origem = customer?.id ? evento('clientes', customer.id, customer.name) : null;
  return (
    <section {...(origem ? corpo('admin.clientes.acesso_rapido', origem) : {})} aria-label="Acesso rápido" className="bg-z-poco-suave border border-acento-ouro/40 rounded-xl p-4 space-y-4">
      <h4 className="text-acento-ouro font-bold text-sm">Acesso rápido</h4>

      <div className="flex flex-wrap items-center gap-2">
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-sinal-green-600 px-4 text-sm font-bold text-white hover:bg-sinal-green-700">
            WhatsApp {customer.phone}
          </a>
        )}
        {q.instagram && (
          <a href={`https://instagram.com/${q.instagram}`} target="_blank" rel="noopener noreferrer" className="min-h-[44px] inline-flex items-center gap-2 rounded-lg bg-pink-700 px-4 text-sm font-bold text-white hover:bg-sinal-pink-800">
            Instagram @{q.instagram}
          </a>
        )}
        {!wa && !q.instagram && <p className="text-z-sutil text-sm">Nenhum contato do titular no cadastro.</p>}
        {origem && <VerDetalhes chave="admin.clientes.acesso_rapido" origem={origem} rotulo={customer.name} />}
      </div>

      <div>
        <p className="text-z-apagado text-xs mb-2">Documentos de identificação</p>
        {q.docs.length === 0 ? <p className="text-z-sutil text-sm">Nenhum documento enviado.</p> : (
          <div className="flex flex-wrap gap-2">{q.docs.map(d => <React.Fragment key={d.url}>{renderDoc(d.url, d.label)}</React.Fragment>)}</div>
        )}
      </div>

      {q.proofs.length > 0 && (
        <div>
          <p className="text-z-apagado text-xs mb-2">Comprovantes do titular</p>
          <div className="flex flex-wrap gap-2">{q.proofs.map(d => <React.Fragment key={d.url}>{renderDoc(d.url, d.label)}</React.Fragment>)}</div>
        </div>
      )}
    </section>
  );
};
