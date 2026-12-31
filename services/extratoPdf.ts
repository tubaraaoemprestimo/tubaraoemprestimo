import { brl, dataBR, Extrato, quando } from './conta';

type Doc = { setFont: (f: string, e?: string) => any; setFontSize: (n: number) => any; setTextColor: (...c: number[]) => any; setDrawColor: (...c: number[]) => any; text: (t: string | string[], x: number, y: number, o?: object) => any; line: (a: number, b: number, c: number, d: number) => any; addPage: () => any; setPage: (n: number) => any; getNumberOfPages: () => number; splitTextToSize: (t: string, w: number) => string[]; output: (t: 'blob') => Blob };

/** Mesma lista que está na tela, inteira: quantas páginas forem precisas, com o cabeçalho da tabela em cada uma. */
export function montarExtrato(doc: Doc, d: Extrato, nome: string, periodo: string) {
  const M = 16, FIM = 278; let y = 0;
  const cabecalho = () => { doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(90, 90, 90); for (const [t, x] of [['Data', M], ['Descrição', 42], ['Contrato', 112], ['Situação', 140]] as [string, number][]) doc.text(t, x, y); doc.text('Valor', 194, y, { align: 'right' }); doc.setDrawColor(200, 200, 200); doc.line(M, y + 2, 194, y + 2); y += 8; };
  doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(20, 20, 20); doc.text('Pagamentos confirmados', M, 20);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(['Tubarão Empréstimos', `Cliente: ${nome}`, `Período: ${periodo}`, `Emitido em ${quando(new Date().toISOString())}`], M, 28); y = 52; cabecalho();
  for (const p of d.itens) {
    const desc = doc.splitTextToSize(`${p.descricao}, ${p.produto}`, 66), alto = desc.length * 4.5 + 3;
    if (y + alto > FIM) { doc.addPage(); y = 20; cabecalho(); }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(20, 20, 20); doc.text(dataBR(p.dia), M, y); doc.text(desc, 42, y); doc.text(`final ${p.contratoFinal}`, 112, y); doc.text('Confirmado', 140, y); doc.text(p.valorCentavos === null ? 'não registrado' : brl(p.valorCentavos).replace(/\u00a0/g, ' '), 194, y, { align: 'right' }); y += alto;
  }
  if (y + 24 > FIM) { doc.addPage(); y = 20; }
  doc.line(M, y, 194, y); y += 7; doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text(`${d.itens.length} ${d.itens.length === 1 ? 'pagamento' : 'pagamentos'}`, M, y); doc.text(`Total: ${brl(d.totalCentavos).replace(/\u00a0/g, ' ')}`, 194, y, { align: 'right' }); y += 7;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(90, 90, 90); doc.text(doc.splitTextToSize(`${d.semValor ? `${d.semValor} sem valor registrado, fora da soma. ` : ''}Este documento lista baixas registradas no sistema. Não substitui o recibo de cada pagamento nem declara quitação.`, 178), M, y);
  const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(120, 120, 120); doc.text(`Página ${i} de ${n}`, 194, 290, { align: 'right' }); }
  return doc;
}

export async function baixarExtrato(d: Extrato, nome: string, periodo: string) {
  const { jsPDF } = await import('jspdf'), blob = montarExtrato(new jsPDF({ unit: 'mm', format: 'a4' }) as unknown as Doc, d, nome, periodo).output('blob'), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = `extrato-tubarao${d.de ? `-${d.de}` : ''}${d.ate ? `-${d.ate}` : ''}.pdf`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
}
