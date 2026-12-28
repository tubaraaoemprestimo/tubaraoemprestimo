import React from 'react';

/** Se uma parte nova falhar ao carregar ou desenhar, só ela some. Atendimento, cadastro e painel continuam. */
export class Protegido extends React.Component<{ children: React.ReactNode; espera?: React.ReactNode; falha?: React.ReactNode }, { quebrou: boolean }> {
  state = { quebrou: false };
  static getDerivedStateFromError() { return { quebrou: true }; }
  render() { return this.state.quebrou ? this.props.falha ?? null : <React.Suspense fallback={this.props.espera ?? null}>{this.props.children}</React.Suspense>; }
}
export const ParteIndisponivel = () => <p role="alert" className="rounded-lg border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-3 text-sm text-sinal-amber-200">Esta parte não carregou. O restante continua funcionando. Atualize a página para tentar de novo.</p>;
