import { useState, useEffect } from 'react';
import {
  BookOpen, BarChart2, MessageCircle, Users, Phone, MessageSquare,
  Play, FileText, Trash2, Edit2, Plus, Save, X, Upload, RefreshCw,
  Send, CheckCircle, XCircle, Clock, TrendingUp, Eye, Settings, Star, Pin, AlertCircle
} from 'lucide-react';
import { apiService } from '../../services/apiService';
import { useToast } from '../../components/Toast';
import { Button } from '../../components/Button';
import { cartao, corpo, dataHora, type DaTela, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

type ActiveTab = 'courses' | 'quiz' | 'leads' | 'comments' | 'automation';

export function MetodoTubarao() {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState<ActiveTab>('courses');

  // ============================
  // COURSES STATE
  // ============================
  const [courses, setCourses] = useState<any[]>([]);
  const [selectedCourse, setSelectedCourse] = useState<any | null>(null);
  const [selectedModule, setSelectedModule] = useState<any | null>(null);
  const [lessonModal, setLessonModal] = useState<any | null>(null);
  const [uploading, setUploading] = useState(false);

  const [courseForm, setCourseForm] = useState({ title: '', description: '', thumbnailUrl: '' });
  const [moduleForm, setModuleForm] = useState({ title: '', description: '' });
  const [lessonForm, setLessonForm] = useState({ title: '', description: '', videoUrl: '', duration: 0 });

  // ============================
  // QUIZ STATE
  // ============================
  const [quizQuestions, setQuizQuestions] = useState<any[]>([]);
  const [scoringRules, setScoringRules] = useState<any[]>([]);
  const [editingQuestion, setEditingQuestion] = useState<any | null>(null);
  const [editingRule, setEditingRule] = useState<any | null>(null);
  const [questionForm, setQuestionForm] = useState({
    step: 1,
    question: '',
    type: 'choice' as 'scale' | 'choice' | 'text',
    options: [''],
    weight: 10,
    category: 'experience',
    order: 1
  });
  const [ruleForm, setRuleForm] = useState({
    condition: '',
    points: 0,
    description: ''
  });

  const [whatsappTemplates, setWhatsappTemplates] = useState({
    HOT: `Opa, *{nome}*! Tudo bem? Aqui é o Bruninho, da equipe VIP do Tubarão Empréstimos. Você tá podendo falar rapidinho?\n\nAcabei de ver suas respostas aqui na pesquisa do curso e seu perfil chamou muito a nossa atenção para a nossa Mentoria Exclusiva. Tenho uma janela na agenda hoje para te explicar como funciona.\n\nFica melhor eu te ligar de manhã ou de tarde?`,
    WARM: `Fala *{nome}*, aqui é o Bruninho da equipe do Tubarão Empréstimos! Parabéns por finalizar o curso!\n\nVi na sua pesquisa que você gostou muito do conteúdo, mas colocou que "talvez" participaria da mentoria. Qual foi a sua maior dúvida durante o curso que te deixou na incerteza de dar o próximo passo?\n\nQuero te ajudar a destravar isso!`,
    COLD: `Olá *{nome}*! Parabéns por concluir o Método Tubarão! 🦈\n\nObrigado pelo seu feedback. Qualquer dúvida, estamos à disposição!`
  });

  const [savingTemplates, setSavingTemplates] = useState(false);

  // ============================
  // LEADS STATE
  // ============================
  const [leads, setLeads] = useState<any[]>([]);
  const [leadFilter, setLeadFilter] = useState<'ALL' | 'HOT' | 'WARM' | 'COLD'>('HOT');
  const [selectedLead, setSelectedLead] = useState<any | null>(null);
  const [contactNotes, setContactNotes] = useState('');

  // ============================
  // COMMENTS STATE
  // ============================
  const [pendingComments, setPendingComments] = useState<any[]>([]);
  const [replyContent, setReplyContent] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [selectedComment, setSelectedComment] = useState<any | null>(null);
  const [commentPriority, setCommentPriority] = useState<number>(0);
  const [commentNotes, setCommentNotes] = useState<string>('');

  // ============================
  // AUTOMATION STATE
  // ============================
  const [automationLogs, setAutomationLogs] = useState<any[]>([]);
  const [automationStats, setAutomationStats] = useState<any>(null);
  const [testPhone, setTestPhone] = useState('');
  const [testName, setTestName] = useState('');
  const [testStatus, setTestStatus] = useState<'HOT' | 'WARM' | 'COLD'>('HOT');
  const [testing, setTesting] = useState(false);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadTabData();
  }, [activeTab]);

  const loadTabData = async () => {
    setLoading(true);
    try {
      switch (activeTab) {
        case 'courses': {
          const coursesData = await apiService.getCourses();
          setCourses(coursesData || []);
          break;
        }
        case 'quiz': {
          const [questions, rules, templates] = await Promise.all([
            apiService.getQuizQuestions(),
            apiService.getScoringRules(),
            apiService.getWhatsappTemplates()
          ]);
          setQuizQuestions(questions || []);
          setScoringRules(rules || []);
          if (templates && (templates.HOT || templates.WARM || templates.COLD)) {
            setWhatsappTemplates(prev => ({
              HOT: templates.HOT || prev.HOT,
              WARM: templates.WARM || prev.WARM,
              COLD: templates.COLD || prev.COLD,
            }));
          }
          break;
        }
        case 'leads': {
          const leadsData = await apiService.getLeads(leadFilter === 'ALL' ? undefined : leadFilter);
          setLeads(leadsData || []);
          break;
        }
        case 'comments': {
          const commentsData = await apiService.getPendingComments();
          setPendingComments(commentsData || []);
          break;
        }
        case 'automation': {
          const [logsData, statsData] = await Promise.all([
            apiService.getAutomationLogs(),
            apiService.getAutomationStats()
          ]);
          setAutomationLogs(logsData || []);
          setAutomationStats(statsData);
          break;
        }
      }
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'leads') loadTabData();
  }, [leadFilter]);

  // ============================
  // COURSE HANDLERS
  // ============================

  const handleCreateModule = async () => {
    if (!selectedCourse || !moduleForm.title) return;
    try {
      await apiService.createModule(selectedCourse.id, moduleForm);
      addToast('Módulo criado!', 'success');
      setModuleForm({ title: '', description: '' });
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleCreateLesson = async () => {
    if (!selectedModule || !lessonForm.title || !lessonForm.videoUrl) {
      addToast('Preencha título e URL do vídeo', 'warning');
      return;
    }
    try {
      await apiService.createLesson(selectedModule.id, lessonForm);
      addToast('Aula criada!', 'success');
      setLessonForm({ title: '', description: '', videoUrl: '', duration: 0 });
      setLessonModal(null);
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    if (!confirm('Excluir esta aula?')) return;
    try {
      await apiService.deleteLesson(lessonId);
      addToast('Aula excluída!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeleteModule = async (moduleId: string) => {
    if (!confirm('Excluir este módulo e todas as aulas?')) return;
    try {
      await apiService.deleteModule(moduleId);
      addToast('Módulo excluído!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  // ============================
  // QUIZ HANDLERS
  // ============================

  const handleSaveTemplates = async () => {
    setSavingTemplates(true);
    try {
      await apiService.saveWhatsappTemplates(whatsappTemplates);
      addToast('Templates salvos!', 'success');
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setSavingTemplates(false);
    }
  };

  // ============================
  // LEAD HANDLERS
  // ============================

  const handleMarkContacted = async () => {
    if (!selectedLead) return;
    try {
      await apiService.markLeadContacted(selectedLead.id, contactNotes);
      addToast('Marcado como contatado!', 'success');
      setSelectedLead(null);
      setContactNotes('');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  // ============================
  // QUIZ HANDLERS
  // ============================

  const loadQuizData = async () => {
    try {
      const [questions, rules] = await Promise.all([
        apiService.getQuizQuestions(),
        apiService.getScoringRules()
      ]);
      setQuizQuestions(questions);
      setScoringRules(rules);
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleSaveQuestion = async () => {
    try {
      if (editingQuestion) {
        await apiService.updateQuizQuestion(editingQuestion.id, questionForm);
        addToast('Pergunta atualizada!', 'success');
      } else {
        await apiService.createQuizQuestion(questionForm);
        addToast('Pergunta criada!', 'success');
      }
      resetQuestionForm();
      loadQuizData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeleteQuestion = async (id: string) => {
    if (!confirm('Excluir esta pergunta?')) return;
    try {
      await apiService.deleteQuizQuestion(id);
      addToast('Pergunta excluída!', 'success');
      loadQuizData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleSaveRule = async () => {
    try {
      if (editingRule) {
        await apiService.updateScoringRule(editingRule.id, ruleForm);
        addToast('Regra atualizada!', 'success');
      } else {
        await apiService.createScoringRule(ruleForm);
        addToast('Regra criada!', 'success');
      }
      resetRuleForm();
      loadQuizData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (!confirm('Excluir esta regra?')) return;
    try {
      await apiService.deleteScoringRule(id);
      addToast('Regra excluída!', 'success');
      loadQuizData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const resetQuestionForm = () => {
    setQuestionForm({
      step: 1,
      question: '',
      type: 'choice',
      options: [''],
      weight: 10,
      category: 'experience',
      order: 1
    });
    setEditingQuestion(null);
  };

  const resetRuleForm = () => {
    setRuleForm({
      condition: '',
      points: 0,
      description: ''
    });
    setEditingRule(null);
  };

  const addOption = () => {
    setQuestionForm({
      ...questionForm,
      options: [...(questionForm.options || []), '']
    });
  };

  const updateOption = (index: number, value: string) => {
    const newOptions = [...(questionForm.options || [])];
    newOptions[index] = value;
    setQuestionForm({ ...questionForm, options: newOptions });
  };

  const removeOption = (index: number) => {
    const newOptions = questionForm.options?.filter((_, i) => i !== index);
    setQuestionForm({ ...questionForm, options: newOptions });
  };

  // ============================
  // COMMENT HANDLERS
  // ============================

  const handleReply = async (commentId: string, lessonId: string) => {
    if (!replyContent.trim()) return;
    try {
      await apiService.createComment(lessonId, { content: replyContent, parentId: commentId });
      addToast('Resposta enviada!', 'success');
      setReplyContent('');
      setReplyingTo(null);
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleRateComment = async (commentId: string, rating: number) => {
    try {
      await apiService.rateComment(commentId, rating);
      addToast('Avaliação salva!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleSetPriority = async (commentId: string, priority: number) => {
    try {
      await apiService.setCommentPriority(commentId, priority);
      addToast('Prioridade atualizada!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handlePinComment = async (commentId: string, isPinned: boolean) => {
    try {
      await apiService.pinComment(commentId, isPinned);
      addToast(isPinned ? 'Comentário fixado!' : 'Comentário desfixado!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  const handleSaveAdminNotes = async (commentId: string, notes: string) => {
    try {
      await apiService.setAdminNotes(commentId, notes);
      addToast('Notas salvas!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  // ============================
  // AUTOMATION HANDLERS
  // ============================

  const handleTest = async () => {
    if (!testPhone || !testName) {
      addToast('Preencha nome e telefone', 'warning');
      return;
    }
    setTesting(true);
    try {
      await apiService.testAutomation(testPhone, testName, testStatus);
      addToast('Teste enviado! Aguarde 3 minutos.', 'success');
      setTestPhone('');
      setTestName('');
    } catch (err: any) {
      addToast(err.message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleRetry = async (id: string) => {
    try {
      await apiService.retryAutomation(id);
      addToast('Mensagem reenviada!', 'success');
      loadTabData();
    } catch (err: any) {
      addToast(err.message, 'error');
    }
  };

  // ============================
  // DETALHES (investigação): só com o que a tela já carregou
  // ============================
  const FONTE_CURSO = 'Curso (GET /curso/admin/course)', FONTE_LEADS = 'Respostas do quiz (GET /quiz/leads)';
  const aulasDe = (m: any): any[] => m.lessons || [];
  const doCurso = (c: any) => (): DaTela => {
    const modulos: any[] = c.modules || [], total = modulos.reduce((a, m) => a + aulasDe(m).length, 0);
    return { titulo: c.title, valor: `${total} aulas`, definicao: 'Aulas cadastradas em todos os módulos do curso.', fonte: FONTE_CURSO, periodo: 'Posição de agora', aviso: 'A consulta traz só o curso publicado. Curso em rascunho não aparece nesta tela.', campos: [['Módulos', modulos.length], ['Situação', c.isPublished ? 'Publicado' : 'Rascunho']], total, registros: modulos.map((m, i) => ({ id: m.id, titulo: m.title, detalhe: `Módulo ${i + 1}`, valor: `${aulasDe(m).length} aulas`, soma: aulasDe(m).length })) };
  };
  const doModulo = (m: any, curso: any) => (): DaTela => ({ titulo: m.title, valor: `${aulasDe(m).length} aulas`, definicao: m.description || 'Módulo do curso.', fonte: FONTE_CURSO, periodo: 'Posição de agora', campos: [['Curso', curso.title]], total: aulasDe(m).length, registros: aulasDe(m).map((l, i) => ({ id: l.id, titulo: l.title, detalhe: `Aula ${i + 1}`, valor: `${l.duration} min`, soma: 1 })) });
  const daAula = (l: any, m: any) => (): DaTela => ({ titulo: l.title, valor: `${l.duration} min`, definicao: l.description || 'Aula do curso.', fonte: FONTE_CURSO, periodo: 'Posição de agora', aviso: 'O lápis desta tela grava uma aula nova em vez de alterar a existente. Confira a lista depois de salvar.', campos: [['Módulo', m.title], ['Vídeo', l.videoUrl ? 'Informado' : 'Não informado'], ['Materiais', l.materials?.length || 0]] });
  const daPergunta = (q: any) => (): DaTela => ({
    titulo: q.question, valor: `${q.weight} pts`, definicao: 'Peso cadastrado para esta pergunta do quiz.', fonte: 'Perguntas (GET /quiz/questions)', periodo: 'Posição de agora', aviso: 'O peso não muda a nota do lead. O cálculo atual usa pontos fixos no sistema.',
    campos: [['Passo', q.step], ['Tipo', ({ scale: 'Escala', choice: 'Múltipla escolha', text: 'Texto livre' } as Record<string, string>)[q.type] || q.type], ['Opções', q.options?.filter(Boolean).join(', ')]]
  });
  const daRegra = (r: any) => (): DaTela => ({ titulo: r.description || 'Regra de pontuação', valor: `${r.points} pts`, definicao: 'Pontos cadastrados para esta condição.', fonte: 'Regras (GET /quiz/scoring-rules)', periodo: 'Posição de agora', aviso: 'Regra sem efeito hoje. O cálculo da nota não lê esta lista e usa pontos fixos no sistema.', campos: [['Condição', r.condition]] });
  const doLeadDoQuiz = (l: any) => (): DaTela => ({
    titulo: l.fullName, valor: `${l.leadScore}/100`, definicao: 'Nota calculada com as respostas do quiz ao fim do curso.', fonte: FONTE_LEADS, periodo: `Respondido em ${dataHora(l.createdAt)}`,
    campos: [['Classificação', l.leadStatus], ['WhatsApp', l.whatsapp], ['Faixa de investimento', l.investmentAmount], ['Mentoria presencial', l.interestPresentialMentorship], ['Mentoria online', l.interestOnlineMentorship], ['Nota de satisfação', l.npsScore == null ? null : `${l.npsScore}/10`], ['Contatado em', l.contactedAt ? dataHora(l.contactedAt) : 'Ainda não contatado'], ['Contatado por', l.contactedBy]]
  });
  /** A lista vem do servidor já filtrada: só dá para contar a temperatura aberta, ou todas em ALL. */
  const contagem = (status: string) => (leadFilter === 'ALL' || leadFilter === status ? leads.filter(l => l.leadStatus === status).length : null);
  const dosLeads = (): DaTela => ({
    titulo: 'Leads na lista', valor: String(leads.length), definicao: leadFilter === 'ALL' ? 'Todas as pessoas que responderam ao quiz.' : `Pessoas com classificação ${leadFilter}.`, fonte: FONTE_LEADS, periodo: 'Todo o histórico', aviso: leadFilter === 'ALL' ? undefined : 'Só a temperatura aberta foi carregada. Para ver a contagem das outras, escolha ALL.',
    campos: ['HOT', 'WARM', 'COLD'].map(s => [s, contagem(s) ?? 'Indisponível'] as [string, string | number]), total: leads.length, registros: leads.map(l => ({ id: l.id, titulo: l.fullName, detalhe: l.leadStatus, quando: l.createdAt, valor: `${l.leadScore}/100`, soma: 1, campos: doLeadDoQuiz(l)().campos }))
  });
  const doComentario = (c: any) => (): DaTela => ({
    titulo: `Comentário de ${c.user?.name || 'aluno'}`, valor: 'Sem resposta', definicao: 'Comentário de aluno que ainda espera resposta.', fonte: 'Comentários (GET /comments/pending)', periodo: dataHora(c.createdAt), aviso: 'O texto do comentário fica só no card.',
    campos: [['Módulo', c.lesson?.module?.title], ['Aula', c.lesson?.title], ['Prioridade', c.priority || 0], ['Avaliação', c.rating > 0 ? `${c.rating} (${c.ratingCount} avaliações)` : 'Sem avaliação'], ['Fixado', c.isPinned ? 'Sim' : 'Não']]
  });
  const dosComentarios = (): DaTela => ({
    titulo: 'Comentários Pendentes', valor: String(pendingComments.length), definicao: 'Comentários de alunos que ainda esperam resposta.', fonte: 'Comentários (GET /comments/pending)', periodo: 'Posição de agora', aviso: 'A consulta traz no máximo 50 comentários. Se ela falhar, aparece zero.',
    total: pendingComments.length, registros: pendingComments.map(c => ({ id: c.id, titulo: c.user?.name || 'Aluno', detalhe: [c.lesson?.module?.title, c.lesson?.title].filter(Boolean).join(', '), quando: c.createdAt, soma: 1, campos: doComentario(c)().campos }))
  });
  const situacaoDoEnvio = (s: string) => ({ SENT: 'Enviada', FAILED: 'Falhou', PENDING: 'Pendente' } as Record<string, string>)[s] || s;
  const registroDoEnvio = (l: any): Registro => ({ id: l.id, titulo: l.clientName || 'Sem nome', detalhe: l.phone, quando: l.createdAt, situacao: situacaoDoEnvio(l.status), campos: [['Telefone', l.phone], ['Classificação do lead', l.leadStatus], ['Criado em', dataHora(l.createdAt)], ['Situação', situacaoDoEnvio(l.status)], ['Erro', l.error]] });
  const doEnvio = (l: any) => (): DaTela => ({ titulo: `Envio para ${l.clientName || 'cliente'}`, valor: situacaoDoEnvio(l.status), definicao: 'Mensagem automática enviada depois do quiz.', fonte: 'Envios (GET /automation/logs)', periodo: dataHora(l.createdAt), campos: registroDoEnvio(l).campos });
  const doTotalDeEnvios = (i: number, valor: any) => (): DaTela => {
    const situacao = [null, 'SENT', 'FAILED', 'PENDING', null][i], lista = automationLogs.filter(l => !situacao || l.status === situacao);
    return {
      titulo: ['Total de envios', 'Enviadas', 'Falhadas', 'Pendentes', 'Taxa de sucesso'][i], valor: String(valor), definicao: ['Mensagens automáticas criadas depois do quiz.', 'Mensagens que saíram sem erro.', 'Mensagens que não saíram.', 'Mensagens que ainda esperam o envio.', 'Mensagens enviadas divididas pelo total.'][i],
      fonte: 'Totais (GET /automation/stats) e lista (GET /automation/logs)', periodo: 'Todo o histórico', aviso: `O total vem do histórico inteiro. A lista abaixo traz só os envios carregados nesta tela, no máximo 100. Se o servidor não conseguir contar, o card mostra zero.`,
      campos: i === 4 ? [['Enviadas', automationStats?.sent], ['Total', automationStats?.total]] : [['Na lista desta tela', lista.length]], registros: lista.map(registroDoEnvio)
    };
  };

  // ============================
  // RENDER
  // ============================

  const tabs = [
    { id: 'courses' as ActiveTab, label: '📚 Cursos', icon: BookOpen },
    { id: 'quiz' as ActiveTab, label: '❓ Quiz & Scoring', icon: Settings },
    { id: 'leads' as ActiveTab, label: '🎯 Leads', icon: Users },
    { id: 'comments' as ActiveTab, label: '💬 Comentários', icon: MessageCircle },
    { id: 'automation' as ActiveTab, label: '📱 WhatsApp', icon: Phone },
  ];

  return (
    <div data-tb-ctx={`admin.metodo.${activeTab}`} data-ui="module" className="min-h-screen bg-base-fundo text-tinta">
      {/* Header */}
      <div className="bg-z-poco-suave border-b border-z-divisoria px-6 py-4">
        <div data-ui="page-heading" className="max-w-7xl mx-auto flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-tinta">🦈 Método Tubarão</h1>
            <p className="text-z-secundario text-sm">Administração Completa</p>
          </div>
          <div data-tb-tour="admin.metodo.abas" className="flex gap-2">
            {tabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-4 py-2 rounded-lg font-bold text-sm transition-all ${
                  activeTab === tab.id
                    ? 'bg-gradient-to-br from-acento to-acento-8b4513 text-white'
                    : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto p-6">
        {loading ? (
          <div className="text-center py-20">
            <div className="text-z-secundario">Carregando...</div>
          </div>
        ) : (
          <>
            {/* ==================== COURSES TAB ==================== */}
            {activeTab === 'courses' && (
              <div data-tb-tour="admin.metodo.cursos">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-bold">📚 Cursos e Aulas</h2>
                </div>

                {courses.map(course => (
                  <div key={course.id} className="bg-z-cartao border border-z-divisoria rounded-lg mb-6">
                    {/* Course Header */}
                    <div {...corpo('admin.metodo.curso', doCurso(course))} className="p-6 border-b border-z-divisoria">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-xl font-bold text-tinta">{course.title}</h3>
                          <p className="text-z-secundario text-sm mt-1">{course.description}</p>
                          <div className="flex flex-wrap items-center gap-4 mt-3 text-sm text-z-apagado">
                            <span>📦 {course.modules?.length || 0} módulos</span>
                            <span>🎬 {course.modules?.reduce((a: number, m: any) => a + (m.lessons?.length || 0), 0)} aulas</span>
                            <VerDetalhes chave="admin.metodo.curso" origem={doCurso(course)} rotulo={course.title} />
                          </div>
                        </div>
                        <span className={`px-3 py-1 rounded-full text-sm font-bold ${
                          course.isPublished ? 'bg-sinal-green-600 text-white' : 'bg-z-trilho text-z-tinta-300'
                        }`}>
                          {course.isPublished ? '✅ Publicado' : '⏸️ Rascunho'}
                        </span>
                      </div>
                    </div>

                    {/* Modules */}
                    <div className="p-6">
                      {/* New Module Form */}
                      {selectedCourse?.id === course.id && (
                        <div className="bg-base-poco border border-z-borda rounded-lg p-4 mb-4">
                          <p className="text-tinta font-bold mb-3">+ Novo Módulo</p>
                          <div className="grid grid-cols-2 gap-3 mb-3">
                            <input
                              type="text"
                              value={moduleForm.title}
                              onChange={e => setModuleForm({ ...moduleForm, title: e.target.value })}
                              placeholder="Título do módulo"
                              className="bg-z-cartao border border-z-campo-700 rounded-lg px-4 py-2 text-tinta text-sm"
                            />
                            <input
                              type="text"
                              value={moduleForm.description}
                              onChange={e => setModuleForm({ ...moduleForm, description: e.target.value })}
                              placeholder="Descrição"
                              className="bg-z-cartao border border-z-campo-700 rounded-lg px-4 py-2 text-tinta text-sm"
                            />
                          </div>
                          <div className="flex gap-2">
                            <Button onClick={handleCreateModule} size="sm">
                              <Save size={14} className="mr-2" /> Salvar
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => setSelectedCourse(null)}>
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      )}

                      {course.modules?.map((module: any, mIdx: number) => (
                        <div key={module.id} className="border border-z-borda rounded-lg mb-4">
                          {/* Module Header */}
                          <div {...corpo('admin.metodo.modulo', doModulo(module, course))} className="flex items-center justify-between p-4 bg-z-apoio rounded-t-lg">
                            <div>
                              <span className="text-z-apagado text-sm">Módulo {mIdx + 1}</span>
                              <h4 className="text-tinta font-bold">{module.title}</h4>
                            </div>
                            <div className="flex gap-2">
                              <VerDetalhes chave="admin.metodo.modulo" origem={doModulo(module, course)} rotulo={module.title} />
                              <Button
                                size="sm"
                                onClick={() => {
                                  setSelectedModule(module);
                                  setLessonModal('new');
                                }}
                              >
                                <Plus size={14} className="mr-1" /> Aula
                              </Button>
                              <button
                                onClick={() => handleDeleteModule(module.id)}
                                className="text-sinal-red-400 hover:text-sinal-red-300 p-1"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>

                          {/* Lessons */}
                          <div className="p-4 space-y-2">
                            {module.lessons?.map((lesson: any, lIdx: number) => (
                              <div key={lesson.id} {...corpo('admin.metodo.aula', daAula(lesson, module))} className="flex items-start gap-4 bg-base-poco border border-z-borda rounded-lg p-4">
                                <div className="bg-z-apoio rounded-lg p-3">
                                  <Play size={20} className="text-acento-marca" />
                                </div>
                                <div className="flex-1">
                                  <div className="flex items-center gap-2 mb-1">
                                    <span className="text-z-apagado text-xs">Aula {lIdx + 1}</span>
                                    <span className="text-z-apagado text-xs">•</span>
                                    <span className="text-z-apagado text-xs">{lesson.duration} min</span>
                                  </div>
                                  <h5 className="text-tinta font-bold mb-1">{lesson.title}</h5>
                                  <p className="text-z-secundario text-sm mb-2">{lesson.description}</p>
                                  <a
                                    href={lesson.videoUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-acento-ouro text-xs hover:underline truncate block max-w-md"
                                  >
                                    🔗 {lesson.videoUrl}
                                  </a>
                                  <VerDetalhes chave="admin.metodo.aula" origem={daAula(lesson, module)} rotulo={lesson.title} className="-ml-2" />
                                  {lesson.materials?.length > 0 && (
                                    <div className="flex gap-2 mt-2">
                                      {lesson.materials.map((m: any) => (
                                        <span key={m.id} className="text-xs bg-z-apoio px-2 py-1 rounded flex items-center gap-1">
                                          <FileText size={12} /> {m.title}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => {
                                      setSelectedModule(module);
                                      setLessonForm({
                                        title: lesson.title,
                                        description: lesson.description,
                                        videoUrl: lesson.videoUrl,
                                        duration: lesson.duration
                                      });
                                      setLessonModal(lesson.id);
                                    }}
                                    className="text-z-secundario hover:text-tinta"
                                  >
                                    <Edit2 size={16} />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteLesson(lesson.id)}
                                    className="text-sinal-red-400 hover:text-sinal-red-300"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              </div>
                            ))}

                            {(!module.lessons || module.lessons.length === 0) && (
                              <div className="text-center py-4">
                                <p className="text-z-apagado text-sm">Nenhuma aula. Clique em "+ Aula" para adicionar.</p>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}

                      <Button
                        variant="secondary"
                        onClick={() => setSelectedCourse(course)}
                        className="w-full mt-2"
                      >
                        <Plus size={16} className="mr-2" /> Adicionar Módulo
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* ==================== QUIZ & SCORING TAB ==================== */}
            {activeTab === 'quiz' && (
              <div className="grid grid-cols-2 gap-6">
                {/* LEFT COLUMN - Questions Management */}
                <div data-tb-tour="admin.metodo.perguntas">
                  <h2 className="text-2xl font-bold mb-6">❓ Gerenciar Perguntas do Quiz</h2>

                  {/* Question Form */}
                  <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6 mb-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">
                      {editingQuestion ? '✏️ Editar Pergunta' : '➕ Nova Pergunta'}
                    </h3>

                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-z-secundario text-sm mb-2">Passo (1-6)</label>
                          <input
                            type="number"
                            value={questionForm.step}
                            onChange={e => setQuestionForm({ ...questionForm, step: parseInt(e.target.value) })}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                            min="1"
                            max="6"
                          />
                        </div>
                        <div>
                          <label className="block text-z-secundario text-sm mb-2">Tipo</label>
                          <select
                            value={questionForm.type}
                            onChange={e => setQuestionForm({ ...questionForm, type: e.target.value as any })}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                          >
                            <option value="scale">Escala (0-10)</option>
                            <option value="choice">Múltipla Escolha</option>
                            <option value="text">Texto Livre</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-z-secundario text-sm mb-2">Pergunta</label>
                        <textarea
                          value={questionForm.question}
                          onChange={e => setQuestionForm({ ...questionForm, question: e.target.value })}
                          className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                          rows={3}
                          placeholder="Digite a pergunta..."
                        />
                      </div>

                      {questionForm.type === 'choice' && (
                        <div>
                          <label className="block text-z-secundario text-sm mb-2">Opções</label>
                          {questionForm.options?.map((option, index) => (
                            <div key={index} className="flex gap-2 mb-2">
                              <input
                                type="text"
                                value={option}
                                onChange={e => updateOption(index, e.target.value)}
                                placeholder={`Opção ${index + 1}`}
                                className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                              />
                              <button
                                onClick={() => removeOption(index)}
                                className="text-sinal-red-400 hover:text-sinal-red-300 px-3"
                              >
                                <X size={20} />
                              </button>
                            </div>
                          ))}
                          <Button variant="secondary" onClick={addOption} size="sm">
                            <Plus size={16} className="mr-2" /> Adicionar Opção
                          </Button>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-z-secundario text-sm mb-2">Peso (Pontos)</label>
                          <input
                            type="number"
                            value={questionForm.weight}
                            onChange={e => setQuestionForm({ ...questionForm, weight: parseInt(e.target.value) })}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                          />
                        </div>
                        <div>
                          <label className="block text-z-secundario text-sm mb-2">Categoria</label>
                          <select
                            value={questionForm.category}
                            onChange={e => setQuestionForm({ ...questionForm, category: e.target.value })}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                          >
                            <option value="experience">Experiência</option>
                            <option value="transformation">Transformação</option>
                            <option value="intention">Intenção</option>
                            <option value="qualification">Qualificação</option>
                            <option value="sales">Venda Direta</option>
                            <option value="contact">Contato</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <Button onClick={handleSaveQuestion}>
                          <Save size={16} className="mr-2" /> Salvar Pergunta
                        </Button>
                        {editingQuestion && (
                          <Button variant="secondary" onClick={resetQuestionForm}>
                            <X size={16} className="mr-2" /> Cancelar
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Questions List */}
                  <div className="space-y-4">
                    {[1, 2, 3, 4, 5, 6].map(step => {
                      const stepQuestions = quizQuestions.filter(q => q.step === step);
                      if (stepQuestions.length === 0) return null;

                      return (
                        <div key={step} className="bg-z-cartao border border-z-divisoria rounded-lg p-6">
                          <h3 className="text-lg font-bold text-tinta mb-4">Passo {step}</h3>
                          <div className="space-y-3">
                            {stepQuestions.map(q => (
                              <div key={q.id} {...corpo('admin.metodo.pergunta', daPergunta(q))} className="bg-base-poco border border-z-borda rounded-lg p-4">
                                <div className="flex items-start justify-between mb-2">
                                  <div className="flex-1">
                                    <p className="text-tinta font-bold mb-1">{q.question}</p>
                                    <div className="flex flex-wrap items-center gap-2 text-sm">
                                      <span className="text-z-apagado">Tipo: {q.type}</span>
                                      <span className="text-z-apagado">•</span>
                                      <span className="text-acento-ouro">Peso: {q.weight} pts</span>
                                      <VerDetalhes chave="admin.metodo.pergunta" origem={daPergunta(q)} rotulo={q.question} />
                                    </div>
                                  </div>
                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => {
                                        setEditingQuestion(q);
                                        setQuestionForm({
                                          step: q.step,
                                          question: q.question,
                                          type: q.type,
                                          options: q.options || [''],
                                          weight: q.weight,
                                          category: q.category,
                                          order: q.order || 1
                                        });
                                      }}
                                      className="text-z-secundario hover:text-tinta"
                                    >
                                      <Edit2 size={16} />
                                    </button>
                                    <button
                                      onClick={() => handleDeleteQuestion(q.id)}
                                      className="text-sinal-red-400 hover:text-sinal-red-300"
                                    >
                                      <Trash2 size={16} />
                                    </button>
                                  </div>
                                </div>
                                {q.options && q.options.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {q.options.map((opt: string, i: number) => (
                                      <span key={i} className="bg-z-apoio px-2 py-1 rounded text-xs text-z-secundario">
                                        {opt}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* RIGHT COLUMN - Scoring Rules & Templates */}
                <div data-tb-tour="admin.metodo.pontuacao">
                  <h2 className="text-2xl font-bold mb-6">🎯 Lead Scoring & Templates</h2>

                  {/* Scoring Rules */}
                  <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6 mb-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">
                      {editingRule ? '✏️ Editar Regra' : '➕ Nova Regra de Scoring'}
                    </h3>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-z-secundario text-sm mb-2">Condição</label>
                        <input
                          type="text"
                          value={ruleForm.condition}
                          onChange={e => setRuleForm({ ...ruleForm, condition: e.target.value })}
                          placeholder="Ex: npsScore >= 8"
                          className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                        />
                        <p className="text-z-sutil text-xs mt-1">
                          Use: npsScore, wouldRecommend, investmentAmount, etc.
                        </p>
                      </div>

                      <div>
                        <label className="block text-z-secundario text-sm mb-2">Pontos</label>
                        <input
                          type="number"
                          value={ruleForm.points}
                          onChange={e => setRuleForm({ ...ruleForm, points: parseInt(e.target.value) })}
                          className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                        />
                      </div>

                      <div>
                        <label className="block text-z-secundario text-sm mb-2">Descrição</label>
                        <textarea
                          value={ruleForm.description}
                          onChange={e => setRuleForm({ ...ruleForm, description: e.target.value })}
                          placeholder="Ex: NPS excelente (8-10)"
                          className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                          rows={2}
                        />
                      </div>

                      <div className="flex gap-2">
                        <Button onClick={handleSaveRule}>
                          <Save size={16} className="mr-2" /> Salvar Regra
                        </Button>
                        {editingRule && (
                          <Button variant="secondary" onClick={resetRuleForm}>
                            <X size={16} className="mr-2" /> Cancelar
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Rules List */}
                  <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6 mb-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">Regras Ativas</h3>
                    <div className="space-y-3">
                      {scoringRules.map(rule => (
                        <div key={rule.id} {...corpo('admin.metodo.regra', daRegra(rule))} className="bg-base-poco border border-z-borda rounded-lg p-4">
                          <div className="flex items-start justify-between">
                            <div className="flex-1">
                              <div className="flex items-center gap-2 mb-1">
                                <span className="text-acento-ouro font-bold">+{rule.points} pts</span>
                                <span className="text-z-apagado">•</span>
                                <code className="text-sm text-z-secundario bg-z-cartao px-2 py-1 rounded">
                                  {rule.condition}
                                </code>
                              </div>
                              <p className="text-tinta text-sm">{rule.description}</p>
                              <VerDetalhes chave="admin.metodo.regra" origem={daRegra(rule)} rotulo={rule.description || rule.condition} className="-ml-2" />
                            </div>
                            <div className="flex gap-2">
                              <button
                                onClick={() => {
                                  setEditingRule(rule);
                                  setRuleForm({
                                    condition: rule.condition,
                                    points: rule.points,
                                    description: rule.description
                                  });
                                }}
                                className="text-z-secundario hover:text-tinta"
                              >
                                <Edit2 size={16} />
                              </button>
                              <button
                                onClick={() => handleDeleteRule(rule.id)}
                                className="text-sinal-red-400 hover:text-sinal-red-300"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Scoring Thresholds */}
                  <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6 mb-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">🎯 Limites de Classificação</h3>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between bg-sinal-red-900/20 border border-red-600 rounded-lg p-4">
                        <div>
                          <p className="text-tinta font-bold">🔥 Lead QUENTE (HOT)</p>
                          <p className="text-z-secundario text-sm">Score ≥ 80 ou (Mentoria + Investimento Alto)</p>
                        </div>
                        <span className="text-2xl font-bold text-sinal-red-500">80+</span>
                      </div>
                      <div className="flex items-center justify-between bg-sinal-orange-900/20 border border-orange-600 rounded-lg p-4">
                        <div>
                          <p className="text-tinta font-bold">⚠️ Lead MORNO (WARM)</p>
                          <p className="text-z-secundario text-sm">Score ≥ 50</p>
                        </div>
                        <span className="text-2xl font-bold text-sinal-orange-500">50-79</span>
                      </div>
                      <div className="flex items-center justify-between bg-sinal-blue-900/20 border border-blue-600 rounded-lg p-4">
                        <div>
                          <p className="text-tinta font-bold">❄️ Lead FRIO (COLD)</p>
                          <p className="text-z-secundario text-sm">Score &lt; 50</p>
                        </div>
                        <span className="text-2xl font-bold text-sinal-blue-500">0-49</span>
                      </div>
                    </div>
                  </div>

                  {/* WhatsApp Templates */}
                  <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">📱 Templates WhatsApp</h3>
                    <p className="text-z-apagado text-sm mb-4">Use <code className="bg-z-apoio px-1 rounded">{'{nome}'}</code> para nome do cliente</p>

                    <div className="space-y-4">
                      <div>
                        <label className="block text-sinal-red-400 font-bold mb-2 text-sm">🔥 HOT</label>
                        <textarea
                          value={whatsappTemplates.HOT}
                          onChange={e => setWhatsappTemplates({ ...whatsappTemplates, HOT: e.target.value })}
                          className="w-full bg-base-campo border border-red-600 rounded-lg px-4 py-2 text-tinta text-sm"
                          rows={4}
                        />
                      </div>

                      <div>
                        <label className="block text-sinal-orange-400 font-bold mb-2 text-sm">⚠️ WARM</label>
                        <textarea
                          value={whatsappTemplates.WARM}
                          onChange={e => setWhatsappTemplates({ ...whatsappTemplates, WARM: e.target.value })}
                          className="w-full bg-base-campo border border-orange-600 rounded-lg px-4 py-2 text-tinta text-sm"
                          rows={4}
                        />
                      </div>

                      <div>
                        <label className="block text-sinal-blue-400 font-bold mb-2 text-sm">❄️ COLD</label>
                        <textarea
                          value={whatsappTemplates.COLD}
                          onChange={e => setWhatsappTemplates({ ...whatsappTemplates, COLD: e.target.value })}
                          className="w-full bg-base-campo border border-blue-600 rounded-lg px-4 py-2 text-tinta text-sm"
                          rows={3}
                        />
                      </div>

                      <Button onClick={handleSaveTemplates} disabled={savingTemplates} className="w-full">
                        <Save size={16} className="mr-2" />
                        {savingTemplates ? 'Salvando...' : 'Salvar Templates'}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ==================== LEADS TAB ==================== */}
            {activeTab === 'leads' && (
              <div>
                <h2 className="text-2xl font-bold mb-6">🎯 Gestão de Leads</h2>

                {/* Filters */}
                <div data-tb-tour="admin.metodo.temperatura" className="flex gap-2 mb-6">
                  {(['HOT', 'WARM', 'COLD', 'ALL'] as const).map(status => (
                    <button
                      key={status}
                      onClick={() => setLeadFilter(status)}
                      className={`px-6 py-3 rounded-lg font-bold transition-all ${
                        leadFilter === status
                          ? 'bg-gradient-to-br from-acento to-acento-8b4513 text-white'
                          : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
                      }`}
                    >
                      {status === 'HOT' && '🔥 '}
                      {status === 'WARM' && '⚠️ '}
                      {status === 'COLD' && '❄️ '}
                      {status}
                      {status !== 'ALL' && contagem(status) != null && ` (${contagem(status)})`}
                    </button>
                  ))}
                  <VerDetalhes chave="admin.metodo.leads" origem={dosLeads} rotulo="leads na lista" />
                </div>

                <div className="grid gap-4">
                  {leads.map(lead => (
                    <div
                      key={lead.id}
                      className={`bg-z-cartao border-2 rounded-lg p-6 cursor-pointer transition-all hover:border-acento-ouro ${
                        lead.leadStatus === 'HOT' ? 'border-red-600' : 'border-z-divisoria'
                      }`}
                      onClick={() => setSelectedLead(lead)}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="flex items-center gap-3 mb-2">
                            <span className={`px-3 py-1 rounded-full text-white text-sm font-bold ${
                              lead.leadStatus === 'HOT' ? 'bg-sinal-red-600' :
                              lead.leadStatus === 'WARM' ? 'bg-sinal-orange-600' : 'bg-blue-600'
                            }`}>
                              {lead.leadStatus === 'HOT' ? '🔥' : lead.leadStatus === 'WARM' ? '⚠️' : '❄️'} {lead.leadStatus}
                            </span>
                            <span className="text-2xl font-bold text-tinta">{lead.leadScore}/100</span>
                            {lead.contactedAt && (
                              <span className="px-2 py-1 rounded bg-sinal-green-600 text-white text-xs font-bold">✅ Contatado</span>
                            )}
                          </div>
                          <h3 className="text-xl font-bold text-tinta mb-1">{lead.fullName}</h3>
                          <div className="flex flex-wrap items-center gap-4 text-sm text-z-secundario">
                            <span>📱 {lead.whatsapp}</span>
                            <span>💰 R$ {lead.investmentAmount}</span>
                            <span>📚 Mentoria: {lead.interestPresentialMentorship === 'Sim' ? 'Presencial' : lead.interestOnlineMentorship === 'Sim' ? 'Online' : 'Talvez'}</span>
                            <VerDetalhes chave="admin.metodo.lead" origem={doLeadDoQuiz(lead)} rotulo={lead.fullName} />
                          </div>
                        </div>
                        <div className="text-z-apagado text-sm">
                          {new Date(lead.createdAt).toLocaleDateString('pt-BR')}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Lead Detail Modal */}
                {selectedLead && (
                  <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl p-8">
                      <div className="flex items-start justify-between mb-6">
                        <div>
                          <h2 className="text-2xl font-bold text-tinta">{selectedLead.fullName}</h2>
                          <span className={`px-3 py-1 rounded-full text-white text-sm font-bold mt-2 inline-block ${
                            selectedLead.leadStatus === 'HOT' ? 'bg-sinal-red-600' :
                            selectedLead.leadStatus === 'WARM' ? 'bg-sinal-orange-600' : 'bg-blue-600'
                          }`}>
                            {selectedLead.leadStatus} — {selectedLead.leadScore}/100
                          </span>
                        </div>
                        <button onClick={() => setSelectedLead(null)} className="text-z-secundario hover:text-tinta text-2xl">×</button>
                      </div>

                      <div {...cartao('admin.metodo.lead.ficha', doLeadDoQuiz(selectedLead))} className="grid grid-cols-2 gap-4 mb-6">
                        <div><p className="text-z-apagado text-sm">WhatsApp</p><p className="text-tinta font-bold">{selectedLead.whatsapp}</p></div>
                        <div><p className="text-z-apagado text-sm">Email</p><p className="text-tinta font-bold">{selectedLead.user?.email}</p></div>
                        <div><p className="text-z-apagado text-sm">Localização</p><p className="text-tinta font-bold">{selectedLead.city || '-'}/{selectedLead.state || '-'}</p></div>
                        <div><p className="text-z-apagado text-sm">Investimento</p><p className="text-tinta font-bold">R$ {selectedLead.investmentAmount}</p></div>
                        <div><p className="text-z-apagado text-sm">NPS</p><p className="text-tinta font-bold">{selectedLead.npsScore}/10</p></div>
                        <div><p className="text-z-apagado text-sm">Data</p><p className="text-tinta font-bold">{new Date(selectedLead.createdAt).toLocaleString('pt-BR')}</p></div>
                      </div>

                      {!selectedLead.contactedAt ? (
                        <div>
                          <label className="block text-tinta font-bold mb-2">Notas do Contato</label>
                          <textarea
                            value={contactNotes}
                            onChange={e => setContactNotes(e.target.value)}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta mb-4"
                            rows={3}
                            placeholder="Resultado do contato..."
                          />
                          <div className="flex gap-3">
                            <Button onClick={handleMarkContacted} className="flex-1">✅ Marcar como Contatado</Button>
                            <Button variant="secondary" onClick={() => setSelectedLead(null)}>Cancelar</Button>
                          </div>
                        </div>
                      ) : (
                        <div className="bg-sinal-green-900/20 border border-green-600 rounded-lg p-4">
                          <p className="text-sinal-green-400 font-bold">✅ Contatado por {selectedLead.contactedBy}</p>
                          <p className="text-z-secundario text-sm mt-1">{selectedLead.notes}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== COMMENTS TAB ==================== */}
            {activeTab === 'comments' && (
              <div data-tb-tour="admin.metodo.comentarios">
                <h2 {...corpo('admin.metodo.comentarios', dosComentarios)} className="text-2xl font-bold mb-6">💬 Comentários Pendentes ({pendingComments.length}) <VerDetalhes chave="admin.metodo.comentarios" origem={dosComentarios} rotulo="Comentários Pendentes" /></h2>

                {pendingComments.length === 0 ? (
                  <div className="text-center py-12">
                    <CheckCircle size={48} className="text-sinal-green-500 mx-auto mb-4" />
                    <p className="text-z-secundario">Todos os comentários foram respondidos!</p>
                  </div>
                ) : (
                  <div className="grid gap-4">
                    {pendingComments.map(comment => (
                      <div key={comment.id} {...corpo('admin.metodo.comentario', doComentario(comment))} className="bg-z-cartao border border-z-divisoria rounded-lg p-6">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-acento to-acento-8b4513 flex items-center justify-center text-white font-bold flex-shrink-0">
                            {comment.user?.name?.charAt(0).toUpperCase()}
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-tinta font-bold">{comment.user?.name}</span>
                              <span className="text-z-apagado text-sm">•</span>
                              <span className="text-z-apagado text-sm">
                                {comment.lesson?.module?.title} › {comment.lesson?.title}
                              </span>
                              {comment.isPinned && (
                                <span className="ml-2 px-2 py-0.5 bg-sinal-yellow-600 text-white text-xs rounded-full flex items-center gap-1">
                                  <Pin size={10} /> Fixado
                                </span>
                              )}
                              {comment.priority > 0 && (
                                <span className="ml-2 px-2 py-0.5 bg-sinal-red-600 text-white text-xs rounded-full flex items-center gap-1">
                                  <AlertCircle size={10} /> P{comment.priority}
                                </span>
                              )}
                            </div>
                            <p className="text-z-tinta-300 mb-3">{comment.content}</p>

                            {/* Rating Display */}
                            {comment.rating > 0 && (
                              <div className="flex items-center gap-2 mb-2">
                                <div className="flex">
                                  {[1, 2, 3, 4, 5].map(star => (
                                    <Star
                                      key={star}
                                      size={14}
                                      className={star <= comment.rating ? 'text-sinal-yellow-500 fill-sinal-yellow-500' : 'text-z-sutil'}
                                    />
                                  ))}
                                </div>
                                <span className="text-z-apagado text-xs">({comment.ratingCount} avaliações)</span>
                              </div>
                            )}

                            <p className="text-z-sutil text-xs mb-4">
                              {new Date(comment.createdAt).toLocaleString('pt-BR')}
                            </p>

                            {/* Admin Controls */}
                            <div className="flex flex-wrap gap-2 mb-4">
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  setSelectedComment(comment);
                                  setCommentPriority(comment.priority || 0);
                                  setCommentNotes(comment.adminNotes || '');
                                }}
                              >
                                <Settings size={14} className="mr-1" /> Gerenciar
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handlePinComment(comment.id, !comment.isPinned)}
                              >
                                <Pin size={14} className="mr-1" /> {comment.isPinned ? 'Desafixar' : 'Fixar'}
                              </Button>
                              <VerDetalhes chave="admin.metodo.comentario" origem={doComentario(comment)} rotulo={`comentário de ${comment.user?.name || 'aluno'}`} />
                            </div>

                            {replyingTo === comment.id ? (
                              <div>
                                <textarea
                                  value={replyContent}
                                  onChange={e => setReplyContent(e.target.value)}
                                  placeholder="Sua resposta..."
                                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta mb-2"
                                  rows={3}
                                />
                                <div className="flex gap-2">
                                  <Button onClick={() => handleReply(comment.id, comment.lesson?.id)} size="sm">
                                    <Send size={14} className="mr-2" /> Responder
                                  </Button>
                                  <Button variant="secondary" size="sm" onClick={() => {
                                    setReplyingTo(null);
                                    setReplyContent('');
                                  }}>
                                    Cancelar
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <Button size="sm" onClick={() => setReplyingTo(comment.id)}>
                                <MessageCircle size={14} className="mr-2" /> Responder
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Comment Management Modal */}
                {selectedComment && (
                  <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl p-6">
                      <div className="flex items-center justify-between mb-6">
                        <h3 className="text-xl font-bold text-tinta">Gerenciar Comentário</h3>
                        <button onClick={() => setSelectedComment(null)} className="text-z-secundario hover:text-tinta">
                          <X size={24} />
                        </button>
                      </div>

                      <div className="space-y-6">
                        {/* User Rating */}
                        <div>
                          <label className="block text-sm font-bold text-tinta mb-2">Avaliar Comentário</label>
                          <div className="flex gap-2">
                            {[1, 2, 3, 4, 5].map(star => (
                              <button
                                key={star}
                                onClick={() => handleRateComment(selectedComment.id, star)}
                                className="transition-transform hover:scale-110"
                              >
                                <Star
                                  size={32}
                                  className={star <= (selectedComment.rating || 0) ? 'text-sinal-yellow-500 fill-sinal-yellow-500' : 'text-z-sutil hover:text-sinal-yellow-500'}
                                />
                              </button>
                            ))}
                          </div>
                          {selectedComment.ratingCount > 0 && (
                            <p className="text-z-apagado text-sm mt-2">
                              Média: {selectedComment.rating.toFixed(1)} ({selectedComment.ratingCount} avaliações)
                            </p>
                          )}
                        </div>

                        {/* Priority */}
                        <div>
                          <label className="block text-sm font-bold text-tinta mb-2">
                            Prioridade (0-10): {commentPriority}
                          </label>
                          <input
                            type="range"
                            min="0"
                            max="10"
                            value={commentPriority}
                            onChange={e => setCommentPriority(parseInt(e.target.value))}
                            className="w-full"
                          />
                          <div className="flex justify-between text-xs text-z-apagado mt-1">
                            <span>Baixa</span>
                            <span>Média</span>
                            <span>Alta</span>
                          </div>
                          <Button
                            size="sm"
                            onClick={() => handleSetPriority(selectedComment.id, commentPriority)}
                            className="mt-2"
                          >
                            Salvar Prioridade
                          </Button>
                        </div>

                        {/* Admin Notes */}
                        <div>
                          <label className="block text-sm font-bold text-tinta mb-2">Notas Internas (Admin)</label>
                          <textarea
                            value={commentNotes}
                            onChange={e => setCommentNotes(e.target.value)}
                            placeholder="Notas privadas sobre este comentário..."
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                            rows={4}
                          />
                          <Button
                            size="sm"
                            onClick={() => handleSaveAdminNotes(selectedComment.id, commentNotes)}
                            className="mt-2"
                          >
                            Salvar Notas
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== AUTOMATION TAB ==================== */}
            {activeTab === 'automation' && (
              <div>
                <h2 className="text-2xl font-bold mb-6">📱 Automação WhatsApp</h2>

                {/* Stats */}
                {automationStats && (
                  <div data-tb-tour="admin.metodo.envios" className="grid grid-cols-5 gap-4 mb-6">
                    {[
                      { label: 'Total', value: automationStats.total, color: 'border-z-borda-forte', text: 'text-tinta' },
                      { label: '✅ Enviadas', value: automationStats.sent, color: 'border-green-600', text: 'text-sinal-green-500' },
                      { label: '❌ Falhadas', value: automationStats.failed, color: 'border-red-600', text: 'text-sinal-red-500' },
                      { label: '⏰ Pendentes', value: automationStats.pending, color: 'border-yellow-600', text: 'text-sinal-yellow-500' },
                      { label: 'Taxa Sucesso', value: automationStats.successRate, color: 'border-acento-ouro', text: 'text-acento-ouro' },
                    ].map((stat, i) => (
                      <div key={i} {...cartao(`admin.metodo.envios.${['total', 'enviadas', 'falhadas', 'pendentes', 'taxa'][i]}`, doTotalDeEnvios(i, stat.value))} className={`bg-z-cartao border ${stat.color} rounded-lg p-5`}>
                        <p className="text-z-secundario text-sm mb-1">{stat.label}</p>
                        <p className={`text-3xl font-bold ${stat.text}`}>{stat.value}</p>
                      </div>
                    ))}
                  </div>
                )}

                {/* Test Form */}
                <div data-tb-tour="admin.metodo.teste" className="bg-z-cartao border border-z-divisoria rounded-lg p-6 mb-6">
                  <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                    <Send size={20} /> Testar Envio Manual
                  </h3>
                  <div className="grid grid-cols-4 gap-4">
                    <input
                      type="text"
                      value={testName}
                      onChange={e => setTestName(e.target.value)}
                      placeholder="Nome do cliente"
                      className="bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                    />
                    <input
                      type="tel"
                      value={testPhone}
                      onChange={e => setTestPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                    />
                    <select
                      value={testStatus}
                      onChange={e => setTestStatus(e.target.value as any)}
                      className="bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta"
                    >
                      <option value="HOT">🔥 Lead Quente</option>
                      <option value="WARM">⚠️ Lead Morno</option>
                      <option value="COLD">❄️ Lead Frio</option>
                    </select>
                    <Button onClick={handleTest} disabled={testing}>
                      {testing ? 'Enviando...' : 'Enviar Teste'}
                    </Button>
                  </div>
                  <p className="text-z-apagado text-xs mt-2">⏰ Mensagem enviada após 3 minutos</p>
                </div>

                {/* Logs */}
                <div className="grid gap-3">
                  {automationLogs.map(log => (
                    <div key={log.id} {...corpo('admin.metodo.envio', doEnvio(log))} className="bg-z-cartao border border-z-divisoria rounded-lg p-5">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-3">
                          {log.status === 'SENT' && <CheckCircle size={20} className="text-sinal-green-500" />}
                          {log.status === 'FAILED' && <XCircle size={20} className="text-sinal-red-500" />}
                          {log.status === 'PENDING' && <Clock size={20} className="text-sinal-yellow-500" />}
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                                log.status === 'SENT' ? 'bg-sinal-green-600' :
                                log.status === 'FAILED' ? 'bg-sinal-red-600' : 'bg-sinal-yellow-600'
                              } text-white`}>{log.status}</span>
                              <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                                log.leadStatus === 'HOT' ? 'bg-sinal-red-600' :
                                log.leadStatus === 'WARM' ? 'bg-sinal-orange-600' : 'bg-blue-600'
                              } text-white`}>{log.leadStatus}</span>
                              <span className="text-tinta font-bold">{log.clientName}</span>
                              <span className="text-z-apagado text-sm">|</span>
                              <span className="text-z-secundario text-sm">{log.phone}</span>
                            </div>
                            <span className="text-z-apagado text-xs">{new Date(log.createdAt).toLocaleString('pt-BR')}</span>
                            {log.error && <p className="text-sinal-red-400 text-xs mt-1">Erro: {log.error}</p>}
                            <VerDetalhes chave="admin.metodo.envio" origem={doEnvio(log)} rotulo={`envio para ${log.clientName}`} className="ml-2" />
                          </div>
                        </div>
                        {log.status === 'FAILED' && (
                          <Button size="sm" variant="secondary" onClick={() => handleRetry(log.id)}>
                            <RefreshCw size={14} className="mr-2" /> Reenviar
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Lesson Modal */}
      {lessonModal && selectedModule && (
        <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50 p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl p-8">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-bold text-tinta">
                {lessonModal === 'new' ? '+ Nova Aula' : '✏️ Editar Aula'} — {selectedModule.title}
              </h3>
              <button onClick={() => {
                setLessonModal(null);
                setLessonForm({ title: '', description: '', videoUrl: '', duration: 0 });
              }} className="text-z-secundario hover:text-tinta text-2xl">×</button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-z-secundario text-sm mb-2">Título *</label>
                <input
                  type="text"
                  value={lessonForm.title}
                  onChange={e => setLessonForm({ ...lessonForm, title: e.target.value })}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta"
                  placeholder="Ex: Introdução ao Método Tubarão"
                />
              </div>

              <div>
                <label className="block text-z-secundario text-sm mb-2">URL do Vídeo *</label>
                <input
                  type="text"
                  value={lessonForm.videoUrl}
                  onChange={e => setLessonForm({ ...lessonForm, videoUrl: e.target.value })}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta"
                  placeholder="https://..."
                />
                <p className="text-z-apagado text-xs mt-1">
                  Suporta: MP4 direto, YouTube, Vimeo, Google Drive, Panda Video, etc.
                </p>
              </div>

              <div>
                <label className="block text-z-secundario text-sm mb-2">Descrição</label>
                <textarea
                  value={lessonForm.description}
                  onChange={e => setLessonForm({ ...lessonForm, description: e.target.value })}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta"
                  rows={3}
                  placeholder="Descrição da aula..."
                />
              </div>

              <div>
                <label className="block text-z-secundario text-sm mb-2">Duração (minutos)</label>
                <input
                  type="number"
                  value={lessonForm.duration}
                  onChange={e => setLessonForm({ ...lessonForm, duration: parseInt(e.target.value) || 0 })}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta"
                  placeholder="30"
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button onClick={handleCreateLesson} className="flex-1">
                  <Save size={20} className="mr-2" /> Salvar Aula
                </Button>
                <Button variant="secondary" onClick={() => {
                  setLessonModal(null);
                  setLessonForm({ title: '', description: '', videoUrl: '', duration: 0 });
                }}>
                  Cancelar
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
