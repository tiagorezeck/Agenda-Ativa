import { NotificacaoBackupAnual, NotificacaoEntity } from '../../types/database';

export const NOTIFICACOES_BACKUP_FOLDER = 'notificacoes_backups';

export const MESES_PT_BR: Array<{ num: string; nome: string; abrev: string }> = [
  { num: '01', nome: 'Janeiro', abrev: 'Jan' },
  { num: '02', nome: 'Fevereiro', abrev: 'Fev' },
  { num: '03', nome: 'Março', abrev: 'Mar' },
  { num: '04', nome: 'Abril', abrev: 'Abr' },
  { num: '05', nome: 'Maio', abrev: 'Mai' },
  { num: '06', nome: 'Junho', abrev: 'Jun' },
  { num: '07', nome: 'Julho', abrev: 'Jul' },
  { num: '08', nome: 'Agosto', abrev: 'Ago' },
  { num: '09', nome: 'Setembro', abrev: 'Set' },
  { num: '10', nome: 'Outubro', abrev: 'Out' },
  { num: '11', nome: 'Novembro', abrev: 'Nov' },
  { num: '12', nome: 'Dezembro', abrev: 'Dez' }
];

/**
 * Retorna a data de hoje (YYYY-MM-DD) no fuso oficial America/Sao_Paulo.
 */
export function getBrazilTodayIso(refDate: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(refDate);
  } catch {
    const y = refDate.getFullYear();
    const m = String(refDate.getMonth() + 1).padStart(2, '0');
    const d = String(refDate.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
}

/**
 * Converte o timestamp ISO de uma notificação para YYYY-MM-DD em America/Sao_Paulo.
 */
export function getNotificationDateIso(criadoEm?: string): string {
  if (!criadoEm) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(criadoEm)) return criadoEm;
  const parsed = new Date(criadoEm);
  if (Number.isNaN(parsed.getTime())) return String(criadoEm).slice(0, 10);
  return getBrazilTodayIso(parsed);
}

/**
 * Extrai ano (number) e mês ('01'..'12') da notificação em America/Sao_Paulo.
 */
export function getNotificationYearMonth(criadoEm?: string): {
  ano: number;
  mes: string;
  dateIso: string;
} {
  const dateIso = getNotificationDateIso(criadoEm) || getBrazilTodayIso();
  const [yStr, mStr] = dateIso.split('-');
  return {
    ano: Number(yStr) || new Date().getFullYear(),
    mes: mStr && mStr.length === 2 ? mStr : '01',
    dateIso
  };
}

/**
 * Regra do sininho:
 * Exibe apenas notificações DO DIA e notificações NÃO LIDAS.
 * Quando marcada como lida, permanece visível apenas no próprio dia e some no dia seguinte.
 */
export function isNotificationVisibleInBell(
  notif: NotificacaoEntity,
  todayIso: string = getBrazilTodayIso()
): boolean {
  if (!notif) return false;
  if (!notif.lida) return true;
  const dateIso = getNotificationDateIso(notif.criado_em);
  return dateIso === todayIso;
}

/**
 * Mescla listas de notificações sem duplicar, mantendo o estado lida=true caso já marcada.
 */
export function mergeNotificacoesArquivo(
  ...listas: Array<NotificacaoEntity[] | undefined | null>
): NotificacaoEntity[] {
  const map = new Map<string, NotificacaoEntity>();
  for (const lista of listas) {
    if (!Array.isArray(lista)) continue;
    for (const item of lista) {
      if (!item || !item.id_notificacao) continue;
      const prev = map.get(item.id_notificacao);
      if (!prev) {
        map.set(item.id_notificacao, { ...item });
      } else {
        map.set(item.id_notificacao, {
          ...prev,
          ...item,
          lida: Boolean(prev.lida || item.lida),
          lida_em: item.lida_em || prev.lida_em
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.criado_em || '').localeCompare(String(a.criado_em || ''))
  );
}

/**
 * Gera resumo de contagem por mês ('01'..'12') para um conjunto de notificações.
 */
export function buildResumoPorMes(notificacoes: NotificacaoEntity[]): Record<string, number> {
  const resumo: Record<string, number> = {};
  for (const m of MESES_PT_BR) resumo[m.num] = 0;
  for (const n of notificacoes) {
    const { mes } = getNotificationYearMonth(n.criado_em);
    resumo[mes] = (resumo[mes] || 0) + 1;
  }
  return resumo;
}

/**
 * Dispara o download de um arquivo JSON de backup anual das notificações.
 */
export function downloadBackupNotificacoesJson(backup: NotificacaoBackupAnual): void {
  const payload = {
    sistema: 'Agenda Ativa',
    pasta: backup.pasta || NOTIFICACOES_BACKUP_FOLDER,
    id_backup: backup.id_backup,
    ano: backup.ano,
    gerado_em: backup.criado_em,
    total_notificacoes: backup.total_notificacoes,
    resumo_por_mes: backup.resumo_por_mes,
    notificacoes: backup.notificacoes
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `backup_notificacoes_${backup.ano}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Dispara o download de um arquivo CSV (compatível com Excel) de notificações.
 */
export function downloadNotificacoesCsv(
  notificacoes: NotificacaoEntity[],
  nomeArquivo: string
): void {
  const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const header = ['ID', 'Data', 'Hora', 'Tipo', 'Status', 'Título', 'Mensagem'].join(';');
  const rows = notificacoes.map((n) => {
    const dt = new Date(n.criado_em);
    const valid = !Number.isNaN(dt.getTime());
    const dataStr = valid
      ? dt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
      : n.criado_em;
    const horaStr = valid
      ? dt.toLocaleTimeString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit',
          minute: '2-digit'
        })
      : '';
    return [
      esc(n.id_notificacao),
      esc(dataStr),
      esc(horaStr),
      esc(n.tipo),
      esc(n.lida ? 'Lida' : 'Não lida'),
      esc(n.titulo),
      esc(n.mensagem)
    ].join(';');
  });
  const csv = '\uFEFF' + [header, ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo.endsWith('.csv') ? nomeArquivo : `${nomeArquivo}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
