import { recurrenceCount } from '../../utils/recurrence';
// 📅 Agenda de Recebimentos - Calendário visual com recorrências
import React, { useState, useEffect } from 'react';
import { Calendar, ChevronLeft, ChevronRight, DollarSign, AlertTriangle, CheckCircle, Clock, User, Filter } from 'lucide-react';
import { apiService } from '../../services/apiService';
import { calendarService } from '../../services/adminService';
import { CalendarEvent, Customer, Loan } from '../../types';
import { cartao, corpo, evento, brl, dia, type DaTela } from '../../components/admin/investigacao/loja';

export const AgendaPage: React.FC = () => {
    const [currentDate, setCurrentDate] = useState(new Date());
    const [events, setEvents] = useState<CalendarEvent[]>([]);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [loans, setLoans] = useState<Loan[]>([]);
    const [viewMode, setViewMode] = useState<'month' | 'week' | 'list'>('month');
    const [filter, setFilter] = useState<'all' | 'pending' | 'overdue' | 'paid'>('all');

    useEffect(() => {
        loadData();
    }, [currentDate]);

    const loadData = async () => {
        const [customersData, loansData] = await Promise.all([
            apiService.getCustomers(),
            apiService.getClientLoans()
        ]);
        setCustomers(customersData);
        setLoans(loansData);

        const startOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const endOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0);

        const monthEvents = calendarService.getEvents(
            startOfMonth.toISOString(),
            endOfMonth.toISOString(),
            loansData,
            customersData
        );
        setEvents(monthEvents);
    };

    const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
    const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();

    const prevMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    const nextMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));

    const getEventsForDay = (day: number) => {
        const dateStr = new Date(currentDate.getFullYear(), currentDate.getMonth(), day).toISOString().split('T')[0];
        return events.filter(e => e.date.startsWith(dateStr));
    };

    const filteredEvents = events.filter(e => {
        if (filter === 'all') return true;
        if (filter === 'pending') return e.status === 'PENDING';
        if (filter === 'overdue') return e.status === 'OVERDUE';
        if (filter === 'paid') return e.status === 'PAID';
        return true;
    });

    const totalPending = events.filter(e => e.status === 'PENDING').reduce((a, e) => a + (e.amount || 0), 0);
    const totalOverdue = events.filter(e => e.status === 'OVERDUE').reduce((a, e) => a + (e.amount || 0), 0);
    const totalPaid = events.filter(e => e.status === 'PAID').reduce((a, e) => a + (e.amount || 0), 0);

    // Detalhe dos cards: a mesma lista e o mesmo valor que a tela soma.
    const SITUACAO: Record<string, string> = { PENDING: 'A vencer', OVERDUE: 'Em atraso', PAID: 'Paga' };
    const FONTE = 'Contratos e recorrências (GET /loans)';
    const LIMITES = 'Contratos cancelados também entram, e a recorrência que vence no último dia do mês pode ficar de fora. Se a consulta falhar, a tela mostra zero.';
    const nomeDe = (e: CalendarEvent): string => e.customerName || (loans.find(l => l.id === e.loanId) as any)?.customer?.name || 'Cliente não identificado';
    const registro = (e: CalendarEvent, soma: number) => ({ id: e.id, titulo: nomeDe(e), detalhe: `Vence em ${dia(e.date)}`, situacao: SITUACAO[e.status] || e.status, valor: brl(e.amount), soma, evento: { familia: 'parcelas' as const, id: e.id } });
    const detalheDoTotal = (titulo: string, status: CalendarEvent['status'], total: number, definicao: string, aviso = ''): DaTela => {
        const lista = events.filter(e => e.status === status);
        return {
            titulo, valor: brl(total), definicao, fonte: FONTE,
            periodo: `${currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}, pela data de vencimento`,
            inclui: ['Valor nominal de cada recorrência do mês exibido.'], exclui: ['Multa e juros de atraso.', 'Recorrência que vence em outro mês.'],
            aviso: `${aviso}${LIMITES}`, campos: [['Quantidade', recurrenceCount(lista.length)]],
            total, formatar: brl, registros: lista.map(e => registro(e, e.amount || 0))
        };
    };
    const detalheDoDia = (day: number, lista: CalendarEvent[]): DaTela => ({
        titulo: `Dia ${day} de ${currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`, valor: recurrenceCount(lista.length),
        definicao: 'Todas as recorrências que vencem neste dia. O calendário mostra no máximo três.', fonte: FONTE, periodo: 'Dia escolhido, pela data de vencimento',
        aviso: `O calendário não segue o filtro A Vencer, Atrasados e Pagos. ${LIMITES}`,
        campos: [['Soma do dia', brl(lista.reduce((a, e) => a + (e.amount || 0), 0))]], total: lista.length, registros: lista.map(e => registro(e, 1))
    });

    return (
        <div data-tb-ctx={`admin.agenda.${viewMode}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <Calendar size={32} /> Agenda de Recebimentos
                </h1>
                <div data-tb-tour="admin.agenda.visoes" data-ui="tabs" className="flex gap-2">
                    {(['month', 'week', 'list'] as const).map(mode => (
                        <button
                            key={mode}
                            onClick={() => setViewMode(mode)}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${viewMode === mode ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                }`}
                        >
                            {mode === 'month' ? 'Mês' : mode === 'week' ? 'Semana' : 'Lista'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Summary Cards */}
            <div data-tb-tour="admin.agenda.totais" data-ui="totals" className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                <div {...cartao('admin.agenda.a_vencer', () => detalheDoTotal('A vencer', 'PENDING', totalPending, 'Soma das recorrências do mês exibido que ainda não venceram e não foram pagas.'))} className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <Clock className="text-sinal-yellow-400" size={24} />
                        <span className="text-z-secundario">A Vencer</span>
                    </div>
                    <p className="text-2xl font-bold text-tinta">R$ {totalPending.toLocaleString()}</p>
                    <p className="text-sm text-z-apagado">{recurrenceCount(events.filter(e => e.status === 'PENDING').length)}</p>
                </div>
                <div {...cartao('admin.agenda.em_atraso', () => detalheDoTotal('Em atraso', 'OVERDUE', totalOverdue, 'Soma das recorrências vencidas e não pagas do mês exibido.', 'Não é todo o valor em atraso: só entra o que venceu no mês exibido. O que vence hoje já conta como atrasado. '))} className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <AlertTriangle className="text-sinal-red-400" size={24} />
                        <span className="text-z-secundario">Em Atraso</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-red-400">R$ {totalOverdue.toLocaleString()}</p>
                    <p className="text-sm text-z-apagado">{recurrenceCount(events.filter(e => e.status === 'OVERDUE').length)}</p>
                </div>
                <div {...cartao('admin.agenda.recebido', () => detalheDoTotal('Recebido', 'PAID', totalPaid, 'Soma das recorrências que vencem no mês exibido e já estão pagas.', 'Não é o dinheiro que entrou no mês: conta pela data de vencimento, não pela data do pagamento. Algumas baixas zeram o valor da recorrência. '))} className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <CheckCircle className="text-sinal-green-400" size={24} />
                        <span className="text-z-secundario">Recebido</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-green-400">R$ {totalPaid.toLocaleString()}</p>
                    <p className="text-sm text-z-apagado">{recurrenceCount(events.filter(e => e.status === 'PAID').length)}</p>
                </div>
            </div>

            {/* Calendar Header */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                <div data-tb-tour="admin.agenda.periodo" className="flex items-center justify-between p-4 border-b border-z-divisoria">
                    <button onClick={prevMonth} className="p-2 hover:bg-z-apoio rounded-lg">
                        <ChevronLeft size={24} />
                    </button>
                    <h2 className="text-xl font-bold">
                        {currentDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                    </h2>
                    <button onClick={nextMonth} className="p-2 hover:bg-z-apoio rounded-lg">
                        <ChevronRight size={24} />
                    </button>
                </div>

                {/* Filter */}
                <div data-tb-tour="admin.agenda.filtros" className="flex gap-2 p-4 border-b border-z-divisoria">
                    <Filter size={20} className="text-z-apagado" />
                    {(['all', 'pending', 'overdue', 'paid'] as const).map(f => (
                        <button
                            key={f}
                            onClick={() => setFilter(f)}
                            className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${filter === f ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario'
                                }`}
                        >
                            {f === 'all' ? 'Todos' : f === 'pending' ? 'A Vencer' : f === 'overdue' ? 'Atrasados' : 'Pagos'}
                        </button>
                    ))}
                </div>

                {viewMode === 'month' && (
                    <>
                        {/* Weekday Headers */}
                        <div className="grid grid-cols-7 bg-z-apoio">
                            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(day => (
                                <div key={day} className="p-2 text-center text-sm font-bold text-z-secundario">
                                    {day}
                                </div>
                            ))}
                        </div>

                        {/* Calendar Grid */}
                        <div data-tb-tour="admin.agenda.calendario" className="grid grid-cols-7">
                            {/* Empty cells for days before the first */}
                            {Array.from({ length: firstDayOfMonth }).map((_, i) => (
                                <div key={`empty-${i}`} className="min-h-[100px] border-t border-r border-z-divisoria bg-z-cartao/50" />
                            ))}

                            {/* Days of the month */}
                            {Array.from({ length: daysInMonth }).map((_, i) => {
                                const day = i + 1;
                                const dayEvents = getEventsForDay(day);
                                const isToday = new Date().getDate() === day &&
                                    new Date().getMonth() === currentDate.getMonth() &&
                                    new Date().getFullYear() === currentDate.getFullYear();

                                return (
                                    <div
                                        key={day}
                                        {...(dayEvents.length > 0 ? corpo('admin.agenda.dia', () => detalheDoDia(day, dayEvents)) : {})}
                                        className={`min-h-[100px] border-t border-r border-z-divisoria p-1 ${isToday ? 'bg-acento-ouro/10' : ''
                                            }`}
                                    >
                                        <div {...(dayEvents.length > 0 ? { ...cartao('admin.agenda.dia', () => detalheDoDia(day, dayEvents)), 'aria-label': `Ver detalhes: dia ${day}, ${recurrenceCount(dayEvents.length)}` } : {})} className={`text-sm font-bold mb-1 ${isToday ? 'text-acento-ouro' : 'text-z-secundario'}`}>
                                            {day}
                                        </div>
                                        <div className="space-y-1">
                                            {dayEvents.slice(0, 3).map(event => (
                                                <div
                                                    key={event.id}
                                                    {...cartao('admin.agenda.recorrencia', evento('parcelas', event.id, nomeDe(event)))}
                                                    className={`text-[10px] p-1 rounded truncate ${event.status === 'PAID' ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                                                            event.status === 'OVERDUE' ? 'bg-sinal-red-900/50 text-sinal-red-400' :
                                                                'bg-sinal-yellow-900/50 text-sinal-yellow-400'
                                                        }`}
                                                    title={`${event.customerName} - R$ ${event.amount?.toLocaleString()}`}
                                                >
                                                    R$ {(event.amount || 0) >= 1000 ? `${((event.amount || 0) / 1000).toFixed(0)}K` : event.amount}
                                                </div>
                                            ))}
                                            {dayEvents.length > 3 && (
                                                <div className="text-[10px] text-z-apagado text-center">
                                                    +{dayEvents.length - 3} mais
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </>
                )}

                {viewMode === 'list' && (
                    <div data-tb-tour="admin.agenda.lista" className="divide-y divide-z-divisoria max-h-[500px] overflow-y-auto">
                        {filteredEvents.length === 0 ? (
                            <div className="p-8 text-center text-z-apagado">Nenhum evento encontrado</div>
                        ) : (
                            filteredEvents.map(event => (
                                <div key={event.id} {...cartao('admin.agenda.recorrencia', evento('parcelas', event.id, nomeDe(event)))} className="p-4 hover:bg-z-apoio/50 flex items-center justify-between">
                                    <div className="flex items-center gap-4">
                                        <div className={`p-2 rounded-lg ${event.status === 'PAID' ? 'bg-sinal-green-900/50' :
                                                event.status === 'OVERDUE' ? 'bg-sinal-red-900/50' :
                                                    'bg-sinal-yellow-900/50'
                                            }`}>
                                            {event.status === 'PAID' ? <CheckCircle className="text-sinal-green-400" size={20} /> :
                                                event.status === 'OVERDUE' ? <AlertTriangle className="text-sinal-red-400" size={20} /> :
                                                    <Clock className="text-sinal-yellow-400" size={20} />}
                                        </div>
                                        <div>
                                            <p className="font-bold text-tinta">{event.customerName}</p>
                                            <p className="text-sm text-z-secundario">
                                                {new Date(event.date).toLocaleDateString('pt-BR')}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <p className={`font-bold text-lg ${event.status === 'PAID' ? 'text-sinal-green-400' :
                                                event.status === 'OVERDUE' ? 'text-sinal-red-400' :
                                                    'text-sinal-yellow-400'
                                            }`}>
                                            R$ {event.amount?.toLocaleString()}
                                        </p>
                                        <p className="text-xs text-z-apagado uppercase">{event.status}</p>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
