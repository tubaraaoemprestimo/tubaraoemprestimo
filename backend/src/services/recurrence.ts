// Só para textos de apresentação. Preserva endereços, atributos HTML e variáveis dos modelos antigos.
export function recurrenceText(text: string): string {
    return text.replace(/https?:\/\/[^\s<>]+|<[^>]+>|\{\{?[\w.]+\}\}?|\b(?:parcelas?|1x)\b/gi, token => {
        if (/^1x$/i.test(token)) return '1 recorrência';
        if (!/^parcelas?$/i.test(token)) return token;
        const label = token.toLowerCase().endsWith('s') ? 'recorrências' : 'recorrência';
        return token === token.toUpperCase() ? label.toUpperCase() : token[0] === 'P' ? `R${label.slice(1)}` : label;
    });
}

export function displayTemplate<T extends {name:string; subject?:string|null; content?:string}>(t: T): T {
    return { ...t, name: recurrenceText(t.name), ...(t.subject && {subject:recurrenceText(t.subject)}), ...(t.content && {content:recurrenceText(t.content)}) };
}

export const recurrenceCount = (n: number) => Number(n) === 1 ? '1 recorrência' : `${n} recorrências`;
