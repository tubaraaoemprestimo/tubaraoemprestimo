import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import { Button } from '../Button';
import { apiService } from '../../services/apiService';
import { useToast } from '../Toast';
import type { LoanRequest } from '../../types';
import { corpo, evento } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

type Decision = 'APPROVED' | 'REJECTED';

export function SupplementalReview({ request, onReviewed }: {request: LoanRequest; onReviewed: () => void}) {
    const { addToast } = useToast();
    const [decision, setDecision] = useState<Decision | null>(null);
    const [reason, setReason] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const info = request.supplementalInfo;
    if (!info) return null;
    if (info.reviewStatus === 'APPROVED' || info.reviewStatus === 'REJECTED') {
        const accepted = info.reviewStatus === 'APPROVED';
        const origem = evento('pedidos', request.id, `Solicitação de ${request.clientName}`);
        return <div {...corpo('admin.solicitacoes.documento_decisao', origem)} className="mt-3 text-sm" role="status">
            <p className={accepted ? 'font-semibold text-sinal-emerald-400' : 'font-semibold text-sinal-red-300'}>
                {accepted ? 'Documentos aprovados' : 'Documentos reprovados — aguardando novo envio'}
                {info.reviewedAt && ` · ${new Date(info.reviewedAt).toLocaleString('pt-BR')}`}
            </p>
            {info.reason && <p className="mt-1 whitespace-pre-wrap break-words text-z-tinta-200">{info.reason}</p>}
            <VerDetalhes chave="admin.solicitacoes.documento_decisao" origem={origem} rotulo={`decisão dos documentos de ${request.clientName}`} className="-ml-2" />
        </div>;
    }
    if (request.status !== 'PENDING' || !info.docUrl || !info.uploadedAt) return null;
    const rejecting = decision === 'REJECTED';
    async function confirm(e: React.FormEvent) {
        e.preventDefault();
        if (!decision || !info?.uploadedAt || saving) return;
        if (rejecting && !reason.trim()) { setError('Explique o que precisa ser corrigido.'); return; }
        setSaving(true); setError('');
        try {
            await apiService.reviewSupplementalDoc(request.id, decision, reason.trim(), info.uploadedAt);
            addToast(rejecting ? 'Reenvio solicitado ao cliente.' : 'Documentos aprovados. O crédito continua em análise.', 'success');
            onReviewed();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Não foi possível registrar a decisão.');
        } finally { setSaving(false); }
    }
    return <div className="mt-4 border-t border-sinal-blue-800/50 pt-3 text-sm">
        <p className="mb-3 text-z-tinta-300">A decisão vale para todos os arquivos deste envio. Não aprova nem reprova o crédito.</p>
        {!decision ? <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="text-sinal-emerald-300 border-sinal-emerald-700" onClick={() => setDecision('APPROVED')}><Check size={16}/> Aprovar documentos</Button>
            <Button type="button" variant="danger" onClick={() => setDecision('REJECTED')}><X size={16}/> Reprovar documentos</Button>
        </div> : <form className="space-y-3" onSubmit={confirm}>
            <label className="block text-z-tinta-200">{rejecting ? 'Motivo da reprovação (obrigatório)' : 'Observação da aprovação (opcional)'}
                <textarea autoFocus required={rejecting} disabled={saving} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)}
                    className="mt-2 block w-full rounded-lg border border-z-campo-600 bg-z-poco-suave p-3 text-tinta focus:border-yellow-500" rows={3}
                    placeholder={rejecting ? 'Ex.: a foto está cortada. Reenvie o documento inteiro.' : 'Escreva uma observação para o cliente.'}/>
            </label>
            <p className="text-xs text-z-secundario">O cliente verá este texto no aplicativo. Não inclua dados pessoais nem anotações internas.</p>
            {error && <p role="alert" className="text-sinal-red-300">{error}</p>}
            <div className="flex flex-wrap gap-2">
                <Button type="submit" variant={rejecting ? 'danger' : 'gold'} isLoading={saving}>{rejecting ? 'Confirmar reprovação e pedir reenvio' : 'Confirmar aprovação dos documentos'}</Button>
                <Button type="button" variant="secondary" disabled={saving} onClick={() => { setDecision(null); setReason(''); setError(''); }}>Cancelar</Button>
            </div>
        </form>}
    </div>;
}
