// 📄 Payment Receipt Upload Component
// Componente para cliente anexar comprovante de pagamento PIX

import React, { useState, useRef } from 'react';
import { Upload, FileText, Image, X, Check, Loader2, AlertCircle } from 'lucide-react';
import { Button } from './Button';
import { api } from '../services/apiClient';

interface PaymentReceiptUploadProps {
    installmentId: string;
    loanId: string;
    customerId: string;
    customerName: string;
    amount: number;
    onUploadSuccess?: (receiptUrl: string) => void;
    onUploadError?: (error: string) => void;
}

export const PaymentReceiptUpload: React.FC<PaymentReceiptUploadProps> = ({
    installmentId,
    loanId,
    customerId,
    customerName,
    amount,
    onUploadSuccess,
    onUploadError
}) => {
    const [file, setFile] = useState<File | null>(null);
    const [preview, setPreview] = useState<string | null>(null);
    const [uploading, setUploading] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const selectedFile = e.target.files?.[0];
        if (!selectedFile) return;

        // Validar tipo de arquivo
        const validTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
        if (!validTypes.includes(selectedFile.type)) {
            setError('Formato inválido. Use: JPG, PNG, WebP ou PDF');
            return;
        }

        // Validar tamanho (máx 5MB)
        if (selectedFile.size > 5 * 1024 * 1024) {
            setError('Arquivo muito grande. Máximo 5MB.');
            return;
        }

        setFile(selectedFile);
        setError(null);

        // Criar preview se for imagem
        if (selectedFile.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setPreview(reader.result as string);
            };
            reader.readAsDataURL(selectedFile);
        } else {
            setPreview(null);
        }
    };

    const handleRemoveFile = () => {
        setFile(null);
        setPreview(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const enviando = useRef(false);
    const handleSubmit = async () => {
        if (enviando.current) return;
        if (!file) {
            setError('Selecione um arquivo primeiro');
            return;
        }

        enviando.current = true;
        setUploading(true);
        setError(null);

        try {
            // Upload via API
            const { data, error: uploadError } = await api.upload(file, file.name);

            if (uploadError || !data) {
                throw new Error(uploadError?.message || 'Erro ao fazer upload');
            }

            const receiptUrl = (data as any).url;

            const { error: dbError } = await api.post('/payment-receipts', { installmentId, amount, receiptUrl });
            // Já há um desta parcela em análise: para a pessoa o resultado é o mesmo, e nada foi duplicado.
            if (dbError && (dbError as any).code !== 'JA_EM_ANALISE') throw new Error((dbError as any).error || 'Não foi possível registrar o comprovante. Tente de novo.');

            setSubmitted(true);
            onUploadSuccess?.(receiptUrl);

        } catch (err: any) {
            console.error('Upload error:', err);
            const errorMsg = err.message || 'Erro ao enviar comprovante';
            setError(errorMsg);
            onUploadError?.(errorMsg);
        }

        enviando.current = false;
        setUploading(false);
    };

    if (submitted) {
        return (
            <div className="bg-sinal-green-900/20 border border-sinal-green-700/30 rounded-2xl p-6 text-center">
                <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Check size={32} className="text-sinal-green-400" />
                </div>
                <h3 className="text-lg font-bold text-tinta mb-2">Recebido, aguardando análise</h3>
                <p className="text-z-secundario text-sm">
                    A equipe vai conferir seu comprovante. Receber o arquivo ainda não confirma o pagamento.
                </p>
                <p className="text-sinal-green-400 text-xs mt-4">
                    Acompanhe em Meus Documentos, Comprovantes enviados.
                </p>
            </div>
        );
    }

    return (
        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-blue-500/20 rounded-xl">
                    <Upload size={24} className="text-sinal-blue-400" />
                </div>
                <div>
                    <h3 className="text-lg font-bold text-tinta">Anexar Comprovante</h3>
                    <p className="text-xs text-z-apagado">Envie o comprovante do PIX realizado</p>
                </div>
            </div>

            {/* Upload Area */}
            <div
                className={`relative border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors ${file
                    ? 'border-acento-ouro bg-acento-ouro/5'
                    : 'border-z-borda hover:border-z-borda-extra bg-base-rebaixo/30'
                    }`}
                onClick={() => fileInputRef.current?.click()}
            >
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleFileSelect}
                    className="hidden"
                />

                {file ? (
                    <div className="flex flex-col items-center">
                        {preview ? (
                            <img src={preview} alt="Preview" className="w-32 h-32 object-cover rounded-lg mb-4" />
                        ) : (
                            <div className="w-32 h-32 bg-z-apoio rounded-lg flex items-center justify-center mb-4">
                                <FileText size={48} className="text-acento-marca" />
                            </div>
                        )}
                        <p className="text-tinta font-medium">{file.name}</p>
                        <p className="text-z-apagado text-xs mt-1">
                            {(file.size / 1024).toFixed(1)} KB
                        </p>
                        <button
                            onClick={(e) => { e.stopPropagation(); handleRemoveFile(); }}
                            className="mt-4 flex items-center gap-2 text-sinal-red-400 hover:text-sinal-red-300 text-sm"
                        >
                            <X size={16} /> Remover
                        </button>
                    </div>
                ) : (
                    <>
                        <div className="w-16 h-16 bg-z-apoio rounded-full flex items-center justify-center mx-auto mb-4">
                            <Upload size={24} className="text-z-apagado" />
                        </div>
                        <p className="text-z-secundario mb-2">Clique para selecionar ou arraste o arquivo</p>
                        <div className="flex items-center justify-center gap-4 text-xs text-z-sutil">
                            <span className="flex items-center gap-1"><Image size={14} /> JPG, PNG, WebP</span>
                            <span className="flex items-center gap-1"><FileText size={14} /> PDF</span>
                        </div>
                        <p className="text-z-minimo text-[10px] mt-2">Máximo 5MB</p>
                    </>
                )}
            </div>

            {/* Error Message */}
            {error && (
                <div className="mt-4 p-3 bg-sinal-red-900/20 border border-sinal-red-700/30 rounded-lg flex items-center gap-2 text-sinal-red-400 text-sm">
                    <AlertCircle size={16} />
                    {error}
                </div>
            )}

            {/* Submit Button */}
            <Button
                onClick={handleSubmit}
                disabled={!file || uploading}
                isLoading={uploading}
                className="w-full mt-6"
            >
                {uploading ? (
                    <>
                        <Loader2 size={18} className="animate-spin" />
                        Enviando...
                    </>
                ) : (
                    <>
                        <Check size={18} />
                        Enviar Comprovante
                    </>
                )}
            </Button>

            {/* Help Text */}
            <p className="text-xs text-z-sutil text-center mt-4">
                O comprovante será analisado e sua recorrência será baixada após confirmação.
            </p>
        </div>
    );
};

export default PaymentReceiptUpload;
