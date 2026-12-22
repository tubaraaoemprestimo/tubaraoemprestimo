/** Quantidade contratada, sem alterar periodicidade, valor ou número de pagamentos. */
export function recurrenceCount(count: number | string) {
  return Number(count) === 1 ? '1 recorrência' : `${count} recorrências`;
}
