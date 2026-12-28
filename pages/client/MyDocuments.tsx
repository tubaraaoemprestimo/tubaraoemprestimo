// 📄 My Documents - Portal do Cliente para visualizar documentos
import React, { useState, useEffect, useRef } from 'react';
import {
    FileText, Download, Eye, Shield, CheckCircle, Clock,
    AlertTriangle, QrCode, Pen, X, ChevronRight, FileCheck,
    Receipt, Award, Calendar
} from 'lucide-react';
import { Button } from '../../components/Button';
import { contractService, GeneratedDocument } from '../../services/contractService';
import { documentService } from '../../services/adminService';
import { apiService } from '../../services/apiService';
import { useBrand } from '../../contexts/BrandContext';
import { useToast } from '../../components/Toast';

// Signature Pad Component
const SignaturePad: React.FC<{
    onSave: (signature: string) => void;
    onCancel: () => void;
}> = ({ onSave, onCancel }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [isDrawing, setIsDrawing] = useState(false);
    const [lastPos, setLastPos] = useState({ x: 0, y: 0 });

    useEffect(() => {
        const canvas = canvasRef.current;
        if (canvas) {
            const ctx = canvas.getContext('2d');
            if (ctx) {
                ctx.fillStyle = 'white';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.strokeStyle = '#1a1a1a';
                ctx.lineWidth = 2;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
            }
        }
    }, []);

    const getPos = (e: React.MouseEvent | React.TouchEvent) => {
        const canvas = canvasRef.current;
        if (!canvas) return { x: 0, y: 0 };
        const rect = canvas.getBoundingClientRect();
        const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
        const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
        return {
            x: (clientX - rect.left) * (canvas.width / rect.width),
            y: (clientY - rect.top) * (canvas.height / rect.height)
        };
    };

    const startDrawing = (e: React.MouseEvent | React.TouchEvent) => {
        setIsDrawing(true);
        setLastPos(getPos(e));
    };

    const draw = (e: React.MouseEvent | React.TouchEvent) => {
        if (!isDrawing) return;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!ctx) return;

        const currentPos = getPos(e);
        ctx.beginPath();
        ctx.moveTo(lastPos.x, lastPos.y);
        ctx.lineTo(currentPos.x, currentPos.y);
        ctx.stroke();
        setLastPos(currentPos);
    };

    const stopDrawing = () => setIsDrawing(false);

    const clear = () => {
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (ctx && canvas) {
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
    };

    const save = () => {
        const canvas = canvasRef.current;
        if (canvas) {
            const dataUrl = canvas.toDataURL('image/png');
            onSave(dataUrl);
        }
    };

    return (
        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
            <h3 className="text-tinta font-bold mb-4 flex items-center gap-2">
                <Pen className="text-acento-marca" size={20} />
                Assine no campo abaixo
            </h3>
            <div className="bg-white rounded-xl overflow-hidden mb-4 touch-none">
                <canvas
                    ref={canvasRef}
                    width={500}
                    height={200}
                    className="w-full cursor-crosshair"
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                />
            </div>
            <div className="flex gap-3">
                <Button variant="secondary" onClick={clear} className="flex-1">
                    Limpar
                </Button>
                <Button variant="secondary" onClick={onCancel} className="flex-1">
                    Cancelar
                </Button>
                <Button onClick={save} className="flex-1">
                    <CheckCircle size={18} /> Confirmar Assinatura
                </Button>
            </div>
        </div>
    );
};

export const MyDocuments: React.FC = () => {
    const { addToast } = useToast();
    const { settings: brandSettings } = useBrand();
    const [activeTab, setActiveTab] = useState<'all' | 'contracts' | 'receipts'>('all');
    const [documents, setDocuments] = useState<GeneratedDocument[]>([]);
    const [selectedDoc, setSelectedDoc] = useState<GeneratedDocument | null>(null);
    const [isPreviewOpen, setIsPreviewOpen] = useState(false);
    const [isSigningOpen, setIsSigningOpen] = useState(false);
    const [previewHTML, setPreviewHTML] = useState('');

    useEffect(() => {
        loadDocuments();
    }, []);

    const loadDocuments = async () => {
        try {
            const docs = await apiService.getDocuments();
            setDocuments(docs);
        } catch (error) {
            console.error('Erro ao carregar documentos:', error);
            addToast('Erro ao carregar documentos', 'error');
        }
    };

    const handlePreview = async (doc: GeneratedDocument) => {
        try {
            const fullDoc = await apiService.getDocument(doc.id);
            setPreviewHTML(fullDoc.html_content);
            setSelectedDoc(fullDoc);
            setIsPreviewOpen(true);
        } catch (error) {
            console.error('Erro ao carregar documento:', error);
            addToast('Erro ao carregar documento', 'error');
        }
    };

    const handleSign = (doc: GeneratedDocument) => {
        setSelectedDoc(doc);
        setIsSigningOpen(true);
    };

    const handleSaveSignature = (signatureData: string) => {
        if (selectedDoc) {
            const signed = contractService.signDocument(selectedDoc.id, signatureData);
            if (signed) {
                addToast('Documento assinado com sucesso!', 'success');
                loadDocuments();
                setIsSigningOpen(false);

                // Show updated preview
                const html = contractService.generateDocumentHTML(signed, brandSettings);
                setPreviewHTML(html);
                setSelectedDoc(signed);
                setIsPreviewOpen(true);
            }
        }
    };

    const handleDownload = () => {
        if (!selectedDoc) return;
        const html = contractService.generateDocumentHTML(selectedDoc, brandSettings);
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${selectedDoc.title.replace(/\s+/g, '_')}_${selectedDoc.id}.html`;
        a.click();
        URL.revokeObjectURL(url);
        addToast('Documento baixado!', 'success');
    };

    const handlePrint = () => {
        const printWindow = window.open('', '_blank');
        if (printWindow) {
            printWindow.document.write(previewHTML);
            printWindow.document.close();
            setTimeout(() => printWindow.print(), 500);
        }
    };

    const getStatusIcon = (status: GeneratedDocument['status']) => {
        switch (status) {
            case 'SIGNED': return <CheckCircle className="text-sinal-green-400" size={20} />;
            case 'DRAFT': return <Clock className="text-sinal-yellow-400" size={20} />;
            case 'EXPIRED': return <AlertTriangle className="text-sinal-red-400" size={20} />;
            default: return <FileText className="text-z-secundario" size={20} />;
        }
    };

    const getStatusLabel = (status: GeneratedDocument['status']) => {
        const labels = { DRAFT: 'Aguardando Assinatura', SIGNED: 'Assinado', EXPIRED: 'Expirado', CANCELLED: 'Cancelado' };
        return labels[status];
    };

    const getStatusColor = (status: GeneratedDocument['status']) => {
        const colors = {
            DRAFT: 'border-yellow-500/30 bg-sinal-yellow-900/10',
            SIGNED: 'border-green-500/30 bg-sinal-green-900/10',
            EXPIRED: 'border-red-500/30 bg-sinal-red-900/10',
            CANCELLED: 'border-z-borda-extra/30 bg-z-cartao/10'
        };
        return colors[status];
    };

    const filteredDocs = documents.filter(d => {
        if (activeTab === 'contracts') return d.type === 'CONTRACT';
        if (activeTab === 'receipts') return d.type === 'RECEIPT' || d.type === 'DISCHARGE';
        return true;
    });

    const pendingCount = documents.filter(d => d.status === 'DRAFT').length;

    return (
        <div data-tb-ctx={`cliente.documentos.${activeTab}`} data-ui="documents" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            {/* Header */}
            <div data-ui="page-heading" className="mb-8">
                <h1 className="text-3xl font-bold text-tinta mb-2">Meus Documentos</h1>
                <p className="text-z-secundario">Acesse seus contratos, recibos e declarações</p>
            </div>

            {/* Pending Alert */}
            {pendingCount > 0 && (
                <div data-tb-tour="cliente.documentos.assinar" className="bg-sinal-yellow-900/20 border border-yellow-500/30 rounded-2xl p-4 mb-6 flex items-center gap-4">
                    <div className="p-3 bg-sinal-yellow-900/50 rounded-xl">
                        <Pen className="text-sinal-yellow-400" size={24} />
                    </div>
                    <div className="flex-1">
                        <p className="font-bold text-tinta">Você tem {pendingCount} documento(s) aguardando assinatura</p>
                        <p className="text-sm text-sinal-yellow-400/80">Assine digitalmente para validar seus contratos</p>
                    </div>
                    <ChevronRight className="text-sinal-yellow-400" size={20} />
                </div>
            )}

            {/* Stats */}
            <div data-tb-tour="cliente.documentos.totais" data-ui="doc-stats" className="grid grid-cols-3 gap-4 mb-6">
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4 text-center">
                    <FileText className="text-acento-marca mx-auto mb-2" size={24} />
                    <p className="text-2xl font-bold text-tinta">{documents.filter(d => d.type === 'CONTRACT').length}</p>
                    <p className="text-xs text-z-secundario">Contratos</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4 text-center">
                    <Receipt className="text-sinal-blue-400 mx-auto mb-2" size={24} />
                    <p className="text-2xl font-bold text-tinta">{documents.filter(d => d.type === 'RECEIPT').length}</p>
                    <p className="text-xs text-z-secundario">Recibos</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4 text-center">
                    <Award className="text-sinal-green-400 mx-auto mb-2" size={24} />
                    <p className="text-2xl font-bold text-tinta">{documents.filter(d => d.type === 'DISCHARGE').length}</p>
                    <p className="text-xs text-z-secundario">Quitações</p>
                </div>
            </div>

            {/* Tabs */}
            <div data-tb-tour="cliente.documentos.filtros" data-ui="tabs" className="flex gap-2 mb-6 overflow-x-auto pb-2">
                {(['all', 'contracts', 'receipts'] as const).map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className={`px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition-all ${activeTab === tab ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario'
                            }`}
                    >
                        {tab === 'all' ? 'Todos' : tab === 'contracts' ? 'Contratos' : 'Recibos'}
                    </button>
                ))}
            </div>

            {/* Document List */}
            {filteredDocs.length === 0 ? (
                <div data-tb-tour="cliente.documentos.vazio" className="text-center py-16 bg-z-cartao border border-z-divisoria rounded-2xl">
                    <FileCheck size={64} className="mx-auto mb-4 text-z-sutil" />
                    <p className="text-z-secundario text-lg">Nenhum documento encontrado</p>
                    <p className="text-sm text-z-apagado">Seus contratos e recibos aparecerão aqui</p>
                </div>
            ) : (
                <div data-tb-tour="cliente.documentos.lista" data-ui="doc-list" className="space-y-4">
                    {filteredDocs.map(doc => (
                        <div
                            key={doc.id}
                            className={`border rounded-2xl p-4 transition-all ${getStatusColor(doc.status)}`}
                        >
                            <div data-ui="doc-row" className="flex items-start gap-4">
                                <div className={`p-3 rounded-xl ${doc.status === 'SIGNED' ? 'bg-sinal-green-900/50' :
                                        doc.status === 'DRAFT' ? 'bg-sinal-yellow-900/50' : 'bg-z-apoio'
                                    }`}>
                                    {doc.type === 'CONTRACT' ? <FileText size={24} className={doc.status === 'SIGNED' ? 'text-sinal-green-400' : 'text-sinal-yellow-400'} /> :
                                        doc.type === 'RECEIPT' ? <Receipt size={24} className="text-sinal-blue-400" /> :
                                            <Award size={24} className="text-sinal-green-400" />}
                                </div>

                                <div data-ui="doc-content" className="flex-1">
                                    <div className="flex items-start justify-between gap-2 mb-2">
                                        <div>
                                            <h3 className="font-bold text-tinta">{doc.title}</h3>
                                            <p className="text-sm text-z-secundario flex items-center gap-2 mt-1">
                                                <Calendar size={14} />
                                                {new Date(doc.createdAt).toLocaleDateString('pt-BR')}
                                            </p>
                                        </div>
                                        <span className={`text-xs px-3 py-1 rounded-full flex items-center gap-1 ${doc.status === 'SIGNED' ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                                                doc.status === 'DRAFT' ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                                                    'bg-z-apoio text-z-secundario'
                                            }`}>
                                            {getStatusIcon(doc.status)}
                                            {getStatusLabel(doc.status)}
                                        </span>
                                    </div>

                                    {/* Verification */}
                                    <div className="flex items-center gap-2 bg-base-rebaixo/30 rounded-lg px-3 py-2 mb-3">
                                        <Shield className="text-acento-marca" size={14} />
                                        <code className="text-xs text-z-apagado font-mono flex-1 truncate">{doc.hash}</code>
                                        <QrCode className="text-z-sutil" size={14} />
                                    </div>

                                    {/* Actions */}
                                    <div data-ui="doc-actions" className="flex gap-2">
                                        <button
                                            onClick={() => handlePreview(doc)}
                                            className="flex-1 bg-z-apoio hover:bg-z-trilho text-tinta py-2 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                                        >
                                            <Eye size={16} /> Visualizar
                                        </button>
                                        {doc.status === 'DRAFT' && doc.type === 'CONTRACT' && (
                                            <button
                                                onClick={() => handleSign(doc)}
                                                className="flex-1 bg-acento hover:bg-yellow-600 text-base-sobre-destaque py-2 px-4 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                                            >
                                                <Pen size={16} /> Assinar
                                            </button>
                                        )}
                                        {doc.status === 'SIGNED' && (
                                            <button
                                                onClick={() => { setSelectedDoc(doc); handleDownload(); }}
                                                className="flex-1 bg-sinal-green-900/50 hover:bg-sinal-green-900 text-sinal-green-400 py-2 px-4 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors"
                                            >
                                                <Download size={16} /> Baixar
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {/* Signature Modal */}
            {isSigningOpen && selectedDoc && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="w-full max-w-lg">
                        <div className="text-center mb-6">
                            <h2 className="text-2xl font-bold text-white mb-2">Assinar Documento</h2>
                            <p className="text-zinc-400">{selectedDoc.title}</p>
                        </div>
                        <SignaturePad
                            onSave={handleSaveSignature}
                            onCancel={() => setIsSigningOpen(false)}
                        />
                        <p className="text-center text-xs text-zinc-500 mt-4">
                            Ao assinar, você concorda com todos os termos do contrato
                        </p>
                    </div>
                </div>
            )}

            {/* Preview Modal */}
            {isPreviewOpen && selectedDoc && (
                <div className="fixed inset-0 bg-black/95 z-50 flex flex-col">
                    {/* Header */}
                    <div className="bg-z-cartao border-b border-z-divisoria p-4 flex items-center justify-between shrink-0">
                        <div>
                            <h2 className="text-tinta font-bold">{selectedDoc.title}</h2>
                            <div className="flex items-center gap-2 mt-1">
                                <span className={`text-xs px-2 py-0.5 rounded ${selectedDoc.status === 'SIGNED' ? 'bg-sinal-green-900/50 text-sinal-green-400' : 'bg-sinal-yellow-900/50 text-sinal-yellow-400'
                                    }`}>
                                    {getStatusLabel(selectedDoc.status)}
                                </span>
                                <span className="text-xs text-z-apagado">
                                    {new Date(selectedDoc.createdAt).toLocaleDateString('pt-BR')}
                                </span>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            {selectedDoc.status === 'SIGNED' && (
                                <Button variant="secondary" onClick={handleDownload}>
                                    <Download size={18} /> Baixar
                                </Button>
                            )}
                            {selectedDoc.status === 'DRAFT' && selectedDoc.type === 'CONTRACT' && (
                                <Button onClick={() => { setIsPreviewOpen(false); handleSign(selectedDoc); }}>
                                    <Pen size={18} /> Assinar Agora
                                </Button>
                            )}
                            <button onClick={() => setIsPreviewOpen(false)} className="p-2 hover:bg-z-apoio rounded-lg">
                                <X size={24} className="text-tinta" />
                            </button>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="flex-1 overflow-auto bg-z-poco-suave p-4">
                        <iframe
                            srcDoc={previewHTML}
                            className="w-full h-full min-h-[600px] rounded-xl"
                            title="Document Preview"
                            style={{ border: 'none' }}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};
