import React, { useMemo } from 'react';
import { storage } from '../../services/storageService';
import { StatusAgendamento, TipoAtendimentoAgendamento } from '../../types/database';
import { formatarDataBR, obterDiaSemanaAbrev } from '../../utils/formatters';
import { Calendar, Clock, Sparkles, AlertCircle } from 'lucide-react';

export interface SchedulePickerValue {
  enabled: boolean;
  mode: 'AGENDA' | 'AVULSO';
  data: string; // YYYY-MM-DD
  hora_inicio: string; // HH:mm
  hora_fim: string; // HH:mm
  status: StatusAgendamento;
  tipo_atendimento: TipoAtendimentoAgendamento;
}

export function createEmptyScheduleValue(defaultStatus: StatusAgendamento = 'CONFIRMADO'): SchedulePickerValue {
  return {
    enabled: false,
    mode: 'AGENDA',
    data: '',
    hora_inicio: '',
    hora_fim: '',
    status: defaultStatus,
    tipo_atendimento: 'NORMAL'
  };
}

interface EventSchedulePickerProps {
  eventoId: string;
  value: SchedulePickerValue;
  onChange: (next: SchedulePickerValue) => void;
  allowNone?: boolean;
  title?: string;
  excludeAgendamentoId?: string;
}

function getTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export const EventSchedulePicker: React.FC<EventSchedulePickerProps> = ({
  eventoId,
  value,
  onChange,
  allowNone = true,
  title = 'Agenda / Horário de Atendimento'
}) => {
  const db = storage.getDatabase();
  const evento = useMemo(
    () => db.eventos.find(e => e.id_evento === eventoId),
    [db.eventos, eventoId]
  );

  const suggestedDates = useMemo(
    () => (eventoId ? storage.getEventSuggestedDates(eventoId) : []),
    [eventoId, db.eventos, db.agendamentos]
  );

  const activeDate = value.data || suggestedDates[0] || getTodayIso();

  const adminSlots = useMemo(
    () => (eventoId && activeDate ? storage.getAdminSlotsForEventDate(eventoId, activeDate) : []),
    [eventoId, activeDate, db.horarios, db.agendamentos, db.bloqueios]
  );

  const selectedSlotInfo = useMemo(
    () => adminSlots.find(s => s.hora_inicio === value.hora_inicio),
    [adminSlots, value.hora_inicio]
  );

  if (!evento) return null;

  const duracao = evento.duracao_minutos || 30;

  const selectMode = (target: 'NONE' | 'AGENDA' | 'AVULSO') => {
    if (target === 'NONE') {
      onChange({ ...value, enabled: false, hora_inicio: '', hora_fim: '' });
      return;
    }
    const baseDate = value.data || suggestedDates[0] || getTodayIso();
    if (target === 'AGENDA') {
      onChange({
        ...value,
        enabled: true,
        mode: 'AGENDA',
        data: baseDate,
        tipo_atendimento: selectedSlotInfo?.lotado || selectedSlotInfo?.bloqueado ? 'ENCAIXE' : 'NORMAL'
      });
    } else {
      const defaultHi = value.hora_inicio || '09:00';
      onChange({
        ...value,
        enabled: true,
        mode: 'AVULSO',
        data: baseDate,
        hora_inicio: defaultHi,
        hora_fim: value.hora_fim || storage.computeHoraFim(defaultHi, duracao),
        tipo_atendimento: 'AVULSO'
      });
    }
  };

  const handleSelectDate = (newDate: string) => {
    if (value.mode === 'AGENDA') {
      const nextSlots = storage.getAdminSlotsForEventDate(eventoId, newDate);
      const stillExists = nextSlots.find(s => s.hora_inicio === value.hora_inicio);
      onChange({
        ...value,
        enabled: true,
        data: newDate,
        hora_inicio: stillExists ? stillExists.hora_inicio : '',
        hora_fim: stillExists ? stillExists.hora_fim : '',
        tipo_atendimento: stillExists
          ? stillExists.lotado || stillExists.bloqueado
            ? 'ENCAIXE'
            : 'NORMAL'
          : 'NORMAL'
      });
    } else {
      onChange({ ...value, enabled: true, data: newDate, tipo_atendimento: 'AVULSO' });
    }
  };

  const handleSelectSlot = (slot: (typeof adminSlots)[number]) => {
    const isExtra = slot.lotado || slot.bloqueado;
    onChange({
      ...value,
      enabled: true,
      mode: 'AGENDA',
      data: activeDate,
      hora_inicio: slot.hora_inicio,
      hora_fim: slot.hora_fim,
      tipo_atendimento: isExtra ? 'ENCAIXE' : value.tipo_atendimento === 'ENCAIXE' ? 'ENCAIXE' : 'NORMAL'
    });
  };

  const currentTab: 'NONE' | 'AGENDA' | 'AVULSO' = !value.enabled
    ? 'NONE'
    : value.mode === 'AVULSO'
      ? 'AVULSO'
      : 'AGENDA';

  return (
    <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-orange-500" />
          <span>{title}</span>
        </span>
        {value.enabled && value.hora_inicio && (
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
              value.tipo_atendimento === 'ENCAIXE'
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-700'
                : value.tipo_atendimento === 'AVULSO'
                  ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-200 border-purple-300 dark:border-purple-700'
                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-700'
            }`}
          >
            {value.tipo_atendimento === 'ENCAIXE'
              ? 'ENCAIXE (EXTRA)'
              : value.tipo_atendimento === 'AVULSO'
                ? 'AVULSO'
                : 'NORMAL'}
          </span>
        )}
      </div>

      {/* Seletor de modo */}
      <div className="flex flex-wrap gap-1.5">
        {allowNone && (
          <button
            type="button"
            onClick={() => selectMode('NONE')}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
              currentTab === 'NONE'
                ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white'
                : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:border-neutral-400'
            }`}
          >
            Sem horário
          </button>
        )}
        <button
          type="button"
          onClick={() => selectMode('AGENDA')}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
            currentTab === 'AGENDA'
              ? 'bg-orange-600 text-white border-orange-600'
              : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border-neutral-300 dark:border-neutral-700 hover:border-orange-400'
          }`}
        >
          Agenda (Normal / Encaixe)
        </button>
        <button
          type="button"
          onClick={() => selectMode('AVULSO')}
          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
            currentTab === 'AVULSO'
              ? 'bg-purple-600 text-white border-purple-600'
              : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border-neutral-300 dark:border-neutral-700 hover:border-purple-400'
          }`}
        >
          Avulso (Horário livre)
        </button>
      </div>

      {value.enabled && (
        <div className="space-y-3 pt-1">
          {/* Datas rápidas do evento + input de data livre */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Data do atendimento
                </label>
                <input
                  type="date"
                  value={activeDate}
                  onChange={(e) => handleSelectDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Status do atendimento
                </label>
                <select
                  value={value.status}
                  onChange={(e) =>
                    onChange({ ...value, status: e.target.value as StatusAgendamento })
                  }
                  className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                >
                  <option value="CONFIRMADO">Confirmado (Agendado)</option>
                  <option value="REALIZADO">Realizado (Já atendido)</option>
                  <option value="NO_SHOW">Não compareceu</option>
                </select>
              </div>
            </div>

            {suggestedDates.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {suggestedDates.slice(0, 8).map(dt => {
                  const selected = dt === activeDate;
                  return (
                    <button
                      key={dt}
                      type="button"
                      onClick={() => handleSelectDate(dt)}
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-orange-100 dark:bg-orange-950/60 border-orange-400 dark:border-orange-700 text-orange-800 dark:text-orange-200 font-bold'
                          : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:border-orange-300'
                      }`}
                    >
                      {obterDiaSemanaAbrev(dt)} {formatarDataBR(dt).slice(0, 5)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {value.mode === 'AGENDA' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-orange-500" />
                  <span>
                    Horários de {formatarDataBR(activeDate)} (horários lotados aceitam encaixe extra)
                  </span>
                </span>
              </div>

              {adminSlots.length === 0 ? (
                <div className="p-2.5 rounded-lg bg-white dark:bg-neutral-900 border border-dashed border-neutral-300 dark:border-neutral-700 text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center justify-between gap-2">
                  <span>Nenhum horário configurado neste evento.</span>
                  <button
                    type="button"
                    onClick={() => selectMode('AVULSO')}
                    className="text-purple-600 dark:text-purple-400 font-semibold hover:underline cursor-pointer shrink-0"
                  >
                    Usar Avulso →
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                  {adminSlots.map(slot => {
                    const isSelected = value.hora_inicio === slot.hora_inicio;
                    const isExtra = slot.lotado || slot.bloqueado;
                    return (
                      <button
                        key={slot.hora_inicio}
                        type="button"
                        onClick={() => handleSelectSlot(slot)}
                        className={`p-2 rounded-lg border text-left transition-all cursor-pointer ${
                          isSelected
                            ? isExtra
                              ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                              : 'bg-orange-600 text-white border-orange-600 shadow-xs'
                            : isExtra
                              ? 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:border-amber-500'
                              : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 hover:border-orange-400'
                        }`}
                      >
                        <div className="font-mono font-bold text-xs flex items-center justify-between gap-1">
                          <span>{slot.hora_inicio}</span>
                          <span
                            className={`text-[9px] font-semibold px-1 py-0.2 rounded ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : isExtra
                                  ? 'bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-100'
                                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {slot.ocupados}/{slot.capacidade}
                          </span>
                        </div>
                        <div
                          className={`text-[9px] mt-0.5 truncate ${
                            isSelected
                              ? 'text-white/90'
                              : isExtra
                                ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {slot.bloqueado
                            ? 'Bloqueado · Encaixe'
                            : slot.lotado
                              ? 'Lotado · Encaixe extra'
                              : `${slot.vagas_restantes} vaga(s)`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {value.hora_inicio && (selectedSlotInfo?.lotado || selectedSlotInfo?.bloqueado) && (
                <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    Horário <strong>{value.hora_inicio}</strong> já está completo ({selectedSlotInfo.ocupados}/{selectedSlotInfo.capacidade}) — será salvo como <strong>Encaixe (Extra)</strong>.
                  </span>
                </div>
              )}

              {value.hora_inicio && !selectedSlotInfo?.lotado && !selectedSlotInfo?.bloqueado && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={value.tipo_atendimento === 'ENCAIXE'}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        tipo_atendimento: e.target.checked ? 'ENCAIXE' : 'NORMAL'
                      })
                    }
                    className="accent-amber-600"
                  />
                  <span>Marcar manualmente como Encaixe (Extra)</span>
                </label>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Hora início *
                  </label>
                  <input
                    type="time"
                    value={value.hora_inicio}
                    onChange={(e) => {
                      const hi = e.target.value;
                      onChange({
                        ...value,
                        enabled: true,
                        mode: 'AVULSO',
                        data: activeDate,
                        hora_inicio: hi,
                        hora_fim: hi ? storage.computeHoraFim(hi, duracao) : '',
                        tipo_atendimento: 'AVULSO'
                      });
                    }}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Hora fim
                  </label>
                  <input
                    type="time"
                    value={value.hora_fim}
                    onChange={(e) =>
                      onChange({
                        ...value,
                        enabled: true,
                        mode: 'AVULSO',
                        data: activeDate,
                        hora_fim: e.target.value,
                        tipo_atendimento: 'AVULSO'
                      })
                    }
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <p className="text-[10px] text-purple-700 dark:text-purple-300 flex items-center gap-1">
                <Sparkles className="w-3 h-3 shrink-0" />
                <span>Atendimento avulso entra fora da grade padrão, com protocolo próprio e sem bloquear vagas da agenda.</span>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
