/**
 * Utilitários de geração e formatação de protocolos sequenciais por evento/ano.
 * Padrão: <INICIAIS_EVENTO>-<SEQUENCIA_4_DIGITOS>/<ANO>
 * Exemplo: "Aluno Nota 10" -> "AN10-0001/2026"
 */

const STOPWORDS_PT = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'para',
  'por',
  'com',
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'ao',
  'aos'
]);

export function buildEventProtocolPrefix(eventName?: string): string {
  const normalized = String(eventName || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();

  if (!normalized) return 'EVT';

  const rawTokens = normalized.split(/\s+/).filter(Boolean);
  const meaningful = rawTokens.filter(
    (tok) => /^\d+$/.test(tok) || !STOPWORDS_PT.has(tok.toLowerCase())
  );
  const tokens = meaningful.length > 0 ? meaningful : rawTokens;

  let prefix = '';
  for (const tok of tokens) {
    if (/^\d+$/.test(tok)) {
      prefix += tok;
    } else {
      prefix += tok.charAt(0).toUpperCase();
    }
  }

  prefix = prefix.replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return prefix || 'EVT';
}

export function extractYearFromDateIso(dateIso?: string): number {
  const m = /^(\d{4})/.exec(String(dateIso || '').trim());
  if (m) {
    const y = Number(m[1]);
    if (y >= 2000 && y <= 2100) return y;
  }
  return new Date().getFullYear();
}

export function extractSequenceFromProtocol(protocolo?: string, expectedYear?: number): number {
  const str = String(protocolo || '').trim().toUpperCase();
  const match = /^([A-Z0-9]+)-(\d{1,6})\/(\d{4})$/.exec(str);
  if (!match) return 0;
  const year = Number(match[3]);
  if (expectedYear && year !== expectedYear) return 0;
  return Number(match[2]) || 0;
}

export function generateNextEventProtocol(
  eventName: string,
  dataIso: string,
  existingEventProtocols: string[]
): { protocolo: string; prefixo: string; ano: number; sequencia: number } {
  const prefixo = buildEventProtocolPrefix(eventName);
  const ano = extractYearFromDateIso(dataIso);

  let maxSeq = 0;
  for (const prot of existingEventProtocols) {
    const seq = extractSequenceFromProtocol(prot, ano);
    if (seq > maxSeq) maxSeq = seq;
  }

  const nextSeq = maxSeq + 1;
  const seqStr = String(nextSeq).padStart(4, '0');
  return {
    protocolo: `${prefixo}-${seqStr}/${ano}`,
    prefixo,
    ano,
    sequencia: nextSeq
  };
}

export function downloadJsonFile(fileName: string, payload: unknown): void {
  const safeName = fileName.endsWith('.json') ? fileName : `${fileName}.json`;
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
