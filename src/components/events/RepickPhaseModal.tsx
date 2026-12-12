import React, { useMemo, useState } from 'react';
import {
  CampoFormularioEntity,
  EventoEntity,
  HorarioEntity,
  ModoDatasEvento,
  TipoCampoFormulario
} from '../../types/database';
import { storage } from '../../services/storageService';
import {
  formatarDataBR,
  gerarCodigoAleatorio,
  normalizarDataIso,
  normalizarHoraHHMM
} from '../../utils/formatters';
import {
  X,
  RotateCcw,
  Calendar,
  Plus,
  Trash2,
  History,
  Clock,
  FileSpreadsheet,
  Edit2,
  Check,
  ArrowUp,
  ArrowDown,
  ToggleLeft,
  ToggleRight,
  AlertCircle
} from 'lucide-react';

interface RepickPhaseModalProps {
  evento: EventoEntity;
  mode?: 'create_next' | 'edit_current';
  onClose: () => void;
  onReactivated: (updated: EventoEntity) => void;
}

const DIAS_SEMANA_OPCOES = [
  { id: 'SEG', curto: 'Seg' },
  { id: 'TER', curto: 'Ter' },
  { id: 'QUA', curto: 'Qua' },
  { id: 'QUI', curto: 'Qui' },
  { id: 'SEX', curto: 'Sex' },
  { id: 'SAB', curto: 'Sáb' },
  { id: 'DOM', curto: 'Dom' }
];

const TIPOS_CAMPOS: { id: TipoCampoFormulario; label: string }[] = [
  { id: 'TEXTO_CURTO', label: 'Texto Curto' },
  { id: 'TEXTO_LONGO', label: 'Texto Longo' },
  { id: 'TELEFONE', label: 'Telefone / WhatsApp' },
  { id: 'EMAIL', label: 'E-mail' },
  { id: 'NUMERO', label: 'Número' },
  { id: 'DATA', label: 'Data' },
  { id: 'SELECAO_UNICA', label: 'Seleção Única (Dropdown)' },
  { id: 'SELECAO_MULTIPLA', label: 'Seleção Múltipla (Checkboxes)' },
  { id: 'SIM_NAO', label: 'Sim / Não' }
];

function obterDiaSemanaAbrevLocal(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return 'SEG';
  const d = new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
  const map = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB'];
  return map[d.getDay()] || 'SEG';
}

function getInitialModoDatas(ev: EventoEntity, isEditCurrent: boolean): 'DATAS_ESPECIFICAS' | 'PERIODO' | 'RECORRENTE' {
  if (!isEditCurrent) return 'DATAS_ESPECIFICAS';
  if (ev.modo_datas === 'DATAS_ESPECIFICAS') return 'DATAS_ESPECIFICAS';
  if (
    ev.modo_datas === 'RECORRENTE' ||
    ev.modo_datas === 'SEMANAL' ||
    ev.modo_datas === 'MENSAL' ||
    ev.modo_datas === 'TOTAL' ||
    ev.recorrencia_ativa
  ) {
    return 'RECORRENTE';
  }
  return 'PERIODO';
}

export const RepickPhaseModal: React.FC<RepickPhaseModalProps> = ({
  evento,
  mode = 'create_next',
  onClose,
  onReactivated
}) => {
  const db = storage.getDatabase();
  const isEditCurrent = mode === 'edit_current';
  const faseAtual = Math.max(1, Number(evento.fase_atual) || 1);
  const targetFase = isEditCurrent ? faseAtual : faseAtual + 1;
  const historico = Array.isArray(evento.fases_historico) ? evento.fases_historico : [];

  const [rotulo, setRotulo] = useState(isEditCurrent ? evento.fase_rotulo || '' : '');
  const [modoDatas, setModoDatas] = useState<'DATAS_ESPECIFICAS' | 'PERIODO' | 'RECORRENTE'>(() =>
    getInitialModoDatas(evento, isEditCurrent)
  );
  const [datasEspecificas, setDatasEspecificas] = useState<string[]>(() => {
    if (!isEditCurrent || !Array.isArray(evento.datas_especificas)) return [];
    return Array.from(
      new Set(evento.datas_especificas.map((d) => normalizarDataIso(d) || d).filter(Boolean))
    ).sort();
  });
  const [novaDataInput, setNovaDataInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [dataInicio, setDataInicio] = useState(
    () =>
      (isEditCurrent ? normalizarDataIso(evento.data_inicio || '') || evento.data_inicio : '') ||
      new Date().toISOString().slice(0, 10)
  );
  const [dataFim, setDataFim] = useState(() => {
    if (isEditCurrent && evento.data_fim) {
      return normalizarDataIso(evento.data_fim) || evento.data_fim;
    }
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [diasSemana, setDiasSemana] = useState<string[]>(
    Array.isArray(evento.dias_semana) && evento.dias_semana.length > 0
      ? [...evento.dias_semana]
      : ['SEG', 'TER', 'QUA', 'QUI', 'SEX']
  );

  // Horários editáveis da agenda durante o Repick / Edição da Etapa
  const [duracaoMinutos, setDuracaoMinutos] = useState<number>(evento.duracao_minutos || 30);
  const [horariosDraft, setHorariosDraft] = useState<HorarioEntity[]>(() =>
    db.horarios
      .filter((h) => h.id_evento === evento.id_evento)
      .map((h) => ({
        ...h,
        hora_inicio: normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio,
        hora_fim: normalizarHoraHHMM(h.hora_fim) || h.hora_fim,
        dias_aplicaveis:
          Array.isArray(h.dias_aplicaveis) && h.dias_aplicaveis.length > 0
            ? [...h.dias_aplicaveis]
            : ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
        ativo: h.ativo !== false
      }))
      .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio))
  );
  const [novoInicio, setNovoInicio] = useState('09:00');
  const [novoFim, setNovoFim] = useState('09:30');
  const [novaCapacidade, setNovaCapacidade] = useState<number>(evento.capacidade_padrao || 5);

  // Questionário editável (perguntas exclusivas)
  const [camposDraft, setCamposDraft] = useState<CampoFormularioEntity[]>(() =>
    db.campos_formulario
      .filter((c) => c.id_evento === evento.id_evento)
      .sort((a, b) => a.ordem - b.ordem)
      .map((c) => ({ ...c, opcoes: c.opcoes ? [...c.opcoes] : undefined }))
  );
  const [novoCampoLabel, setNovoCampoLabel] = useState('');
  const [novoCampoTipo, setNovoCampoTipo] = useState<TipoCampoFormulario>('TEXTO_CURTO');
  const [novoCampoObrigatorio, setNovoCampoObrigatorio] = useState(false);
  const [novoCampoPlaceholder, setNovoCampoPlaceholder] = useState('');
  const [novoCampoOpcoes, setNovoCampoOpcoes] = useState('');
  const [editingCampoId, setEditingCampoId] = useState<string | null>(null);
  const [editCampoLabel, setEditCampoLabel] = useState('');
  const [editCampoTipo, setEditCampoTipo] = useState<TipoCampoFormulario>('TEXTO_CURTO');
  const [editCampoPlaceholder, setEditCampoPlaceholder] = useState('');
  const [editCampoOpcoes, setEditCampoOpcoes] = useState('');
  const [editCampoObrigatorio, setEditCampoObrigatorio] = useState(false);

  const [erro, setErro] = useState<string | null>(null);

  const diasAlvoFase = useMemo(() => {
    if (modoDatas === 'DATAS_ESPECIFICAS') {
      return Array.from(new Set(datasEspecificas.map(obterDiaSemanaAbrevLocal)));
    }
    return diasSemana;
  }, [modoDatas, datasEspecificas, diasSemana]);

  const diasSemCobertura = useMemo(() => {
    return diasAlvoFase.filter(
      (dia) =>
        !horariosDraft.some(
          (h) => h.ativo !== false && (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.includes(dia))
        )
    );
  }, [diasAlvoFase, horariosDraft]);

  const handleAddData = () => {
    const norm = normalizarDataIso(novaDataInput) || novaDataInput;
    if (!norm) return;
    if (!datasEspecificas.includes(norm)) {
      const nextDates = [...datasEspecificas, norm].sort();
      setDatasEspecificas(nextDates);

      const diaDaData = obterDiaSemanaAbrevLocal(norm);
      const jaCoberto = horariosDraft.some(
        (h) => h.ativo !== false && h.dias_aplicaveis.includes(diaDaData)
      );
      if (!jaCoberto) {
        setHorariosDraft((prev) =>
          prev.map((h) =>
            h.ativo !== false && !h.dias_aplicaveis.includes(diaDaData)
              ? { ...h, dias_aplicaveis: [...h.dias_aplicaveis, diaDaData] }
              : h
          )
        );
      }
    }
    setErro(null);
  };

  const handleToggleDia = (dia: string) => {
    setDiasSemana((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
    setErro(null);
  };

  const handleUpdateSlotField = (
    idHorario: string,
    field: 'hora_inicio' | 'hora_fim' | 'capacidade',
    value: string | number
  ) => {
    setErro(null);
    setHorariosDraft((prev) =>
      prev.map((h) => {
        if (h.id_horario !== idHorario) return h;
        if (field === 'capacidade') {
          return { ...h, capacidade: Math.max(1, Number(value) || 1) };
        }
        return { ...h, [field]: String(value) };
      })
    );
  };

  const handleToggleSlotAtivo = (idHorario: string) => {
    setErro(null);
    setHorariosDraft((prev) =>
      prev.map((h) => (h.id_horario === idHorario ? { ...h, ativo: h.ativo === false } : h))
    );
  };

  const handleToggleSlotDia = (idHorario: string, dia: string) => {
    setErro(null);
    setHorariosDraft((prev) =>
      prev.map((h) => {
        if (h.id_horario !== idHorario) return h;
        const exists = h.dias_aplicaveis.includes(dia);
        return {
          ...h,
          dias_aplicaveis: exists
            ? h.dias_aplicaveis.filter((d) => d !== dia)
            : [...h.dias_aplicaveis, dia]
        };
      })
    );
  };

  const handleRemoveSlot = (idHorario: string) => {
    setErro(null);
    setHorariosDraft((prev) => prev.filter((h) => h.id_horario !== idHorario));
  };

  const handleAddSlot = () => {
    setErro(null);
    const hi = normalizarHoraHHMM(novoInicio) || novoInicio;
    const hf = normalizarHoraHHMM(novoFim) || novoFim;
    if (!hi || !hf || hf <= hi) {
      setErro('Informe um horário inicial e final válido (término maior que o início).');
      return;
    }
    const diasDefault =
      diasAlvoFase.length > 0
        ? [...diasAlvoFase]
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM'];

    const novoH: HorarioEntity = {
      id_horario: `SCH-${gerarCodigoAleatorio(4)}`,
      id_evento: evento.id_evento,
      hora_inicio: hi,
      hora_fim: hf,
      capacidade: Math.max(1, Number(novaCapacidade) || 1),
      dias_aplicaveis: diasDefault,
      ativo: true
    };
    setHorariosDraft((prev) =>
      [...prev, novoH].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio))
    );
  };

  const handleAplicarNosDiasDaFase = () => {
    if (diasAlvoFase.length === 0) return;
    setErro(null);
    setHorariosDraft((prev) =>
      prev.map((h) =>
        h.ativo === false
          ? h
          : {
              ...h,
              dias_aplicaveis: Array.from(new Set([...h.dias_aplicaveis, ...diasAlvoFase]))
            }
      )
    );
  };

  // Handlers de Questionário
  const handleAddCampo = () => {
    setErro(null);
    const trimmed = novoCampoLabel.trim();
    if (!trimmed) {
      setErro('Informe a pergunta ou rótulo do campo do questionário.');
      return;
    }
    const opcoesArr =
      novoCampoTipo === 'SELECAO_UNICA' || novoCampoTipo === 'SELECAO_MULTIPLA'
        ? novoCampoOpcoes
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (
      (novoCampoTipo === 'SELECAO_UNICA' || novoCampoTipo === 'SELECAO_MULTIPLA') &&
      (!opcoesArr || opcoesArr.length === 0)
    ) {
      setErro('Adicione pelo menos uma opção de resposta (uma por linha).');
      return;
    }

    const nomeCampo = trimmed
      .replace(/\s*\*+\s*$/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    const novoCampo: CampoFormularioEntity = {
      id_campo: `FLD-${gerarCodigoAleatorio(4)}`,
      id_evento: evento.id_evento,
      nome_campo: nomeCampo || `campo_${camposDraft.length + 1}`,
      label: trimmed,
      tipo: novoCampoTipo,
      obrigatorio: novoCampoObrigatorio || /\*\s*$/.test(trimmed),
      placeholder: novoCampoPlaceholder.trim() || undefined,
      opcoes: opcoesArr,
      ordem: camposDraft.length + 1,
      ativo: true
    };

    setCamposDraft((prev) => [...prev, novoCampo]);
    setNovoCampoLabel('');
    setNovoCampoPlaceholder('');
    setNovoCampoOpcoes('');
    setNovoCampoObrigatorio(false);
  };

  const handleStartEditCampo = (campo: CampoFormularioEntity) => {
    setErro(null);
    setEditingCampoId(campo.id_campo);
    setEditCampoLabel(campo.label);
    setEditCampoTipo(campo.tipo);
    setEditCampoPlaceholder(campo.placeholder || '');
    setEditCampoOpcoes(Array.isArray(campo.opcoes) ? campo.opcoes.join('\n') : '');
    setEditCampoObrigatorio(Boolean(campo.obrigatorio));
  };

  const handleSaveEditCampo = (idCampo: string) => {
    setErro(null);
    const trimmed = editCampoLabel.trim();
    if (!trimmed) {
      setErro('Informe a pergunta ou rótulo do campo.');
      return;
    }
    const opcoesArr =
      editCampoTipo === 'SELECAO_UNICA' || editCampoTipo === 'SELECAO_MULTIPLA'
        ? editCampoOpcoes
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;

    if (
      (editCampoTipo === 'SELECAO_UNICA' || editCampoTipo === 'SELECAO_MULTIPLA') &&
      (!opcoesArr || opcoesArr.length === 0)
    ) {
      setErro('Adicione pelo menos uma opção de resposta (uma por linha).');
      return;
    }

    const nomeCampo = trimmed
      .replace(/\s*\*+\s*$/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    setCamposDraft((prev) =>
      prev.map((c) =>
        c.id_campo === idCampo
          ? {
              ...c,
              label: trimmed,
              nome_campo: nomeCampo || c.nome_campo,
              tipo: editCampoTipo,
              placeholder: editCampoPlaceholder.trim() || undefined,
              opcoes: opcoesArr,
              obrigatorio: editCampoObrigatorio || /\*\s*$/.test(trimmed)
            }
          : c
      )
    );
    setEditingCampoId(null);
  };

  const handleMoveCampo = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= camposDraft.length) return;
    setCamposDraft((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next.map((c, idx) => ({ ...c, ordem: idx + 1 }));
    });
  };

  const handleToggleCampoAtivo = (idCampo: string) => {
    setCamposDraft((prev) =>
      prev.map((c) => (c.id_campo === idCampo ? { ...c, ativo: !c.ativo } : c))
    );
  };

  const handleToggleCampoObrigatorio = (idCampo: string) => {
    setCamposDraft((prev) =>
      prev.map((c) => {
        if (c.id_campo !== idCampo) return c;
        const nextObrigatorio = !c.obrigatorio;
        const cleanLabel = !nextObrigatorio ? c.label.replace(/\s*\*+\s*$/, '').trim() : c.label;
        return { ...c, label: cleanLabel, obrigatorio: nextObrigatorio };
      })
    );
  };

  const handleDeleteCampo = (idCampo: string) => {
    if (editingCampoId === idCampo) setEditingCampoId(null);
    setCamposDraft((prev) =>
      prev.filter((c) => c.id_campo !== idCampo).map((c, idx) => ({ ...c, ordem: idx + 1 }))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    if (modoDatas === 'DATAS_ESPECIFICAS' && datasEspecificas.length === 0) {
      setErro(`Adicione pelo menos 1 data para salvar a Fase ${targetFase}.`);
      return;
    }

    if (modoDatas === 'PERIODO') {
      if (!dataInicio || !dataFim || dataFim < dataInicio) {
        setErro('Informe um período válido (data final igual ou posterior à inicial).');
        return;
      }
      if (diasSemana.length === 0) {
        setErro('Selecione pelo menos 1 dia da semana.');
        return;
      }
    }

    if (modoDatas === 'RECORRENTE' && diasSemana.length === 0) {
      setErro('Selecione pelo menos 1 dia da semana.');
      return;
    }

    const horariosNormalizados = horariosDraft.map((h) => ({
      ...h,
      hora_inicio: normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio,
      hora_fim: normalizarHoraHHMM(h.hora_fim) || h.hora_fim
    }));

    const activeSlots = horariosNormalizados.filter((h) => h.ativo !== false);
    if (activeSlots.length === 0) {
      setErro('Mantenha ou adicione pelo menos 1 horário ativo para a agenda desta fase.');
      return;
    }

    for (const h of activeSlots) {
      if (!h.hora_inicio || !h.hora_fim || h.hora_fim <= h.hora_inicio) {
        setErro(
          `Horário inválido (${h.hora_inicio || '--'} às ${h.hora_fim || '--'}). O término precisa ser maior que o início.`
        );
        return;
      }
      if (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.length === 0) {
        setErro(
          `O horário ${h.hora_inicio}–${h.hora_fim} precisa ter pelo menos 1 dia da semana selecionado.`
        );
        return;
      }
    }

    const updated = storage.reativarEventoNovaFase(evento.id_evento, {
      rotulo: rotulo.trim() || undefined,
      modo_datas: modoDatas as ModoDatasEvento,
      data_inicio: dataInicio,
      data_fim: dataFim,
      datas_especificas: datasEspecificas,
      dias_semana: diasSemana,
      duracao_minutos: Math.max(5, Number(duracaoMinutos) || evento.duracao_minutos || 30),
      horarios: horariosNormalizados,
      campos_formulario: camposDraft,
      editarFaseAtual: isEditCurrent
    });

    if (!updated) {
      setErro('Evento não encontrado para salvar alterações.');
      return;
    }
    onReactivated(updated);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <RotateCcw className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                {isEditCurrent
                  ? `Editar Etapa Vigente — Fase ${faseAtual}`
                  : `Repick — Reativar na Fase ${targetFase}`}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                {evento.nome} ·{' '}
                {isEditCurrent
                  ? 'Edite datas, horários da agenda e questionário da etapa atual.'
                  : 'Define novas datas, ajusta horários e questionário sem duplicar o evento.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body + Pinned Error & Footer */}
        <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
            <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200 space-y-1">
              <p className="font-bold">
                {isEditCurrent
                  ? `Editando a Etapa Vigente (Fase ${faseAtual}):`
                  : `Como funciona a Fase ${targetFase} (Repick):`}
              </p>
              <p className="text-[11px] leading-relaxed">
                {isEditCurrent
                  ? `Todas as alterações de datas, horários e questionário atualizam diretamente a Fase ${faseAtual} sem criar uma etapa extra no histórico.`
                  : `Os agendamentos da Fase ${faseAtual} ficam preservados no histórico. Este evento é republicado com as novas datas, horários e questionário configurados abaixo, marcando as novas reservas como `}
                {!isEditCurrent && <strong>Fase {targetFase}</strong>}
                {!isEditCurrent && '.'}
              </p>
            </div>

            {historico.length > 0 && (
              <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
                <p className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-orange-500" />
                  <span>Histórico de Etapas Anteriores</span>
                </p>
                <div className="divide-y divide-neutral-200/70 dark:divide-neutral-800/70">
                  {historico.map((h) => (
                    <div
                      key={h.fase}
                      className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-[11px] text-neutral-600 dark:text-neutral-300"
                    >
                      <span className="truncate">
                        <strong className="text-neutral-900 dark:text-white">Fase {h.fase}</strong>
                        {h.rotulo ? ` · ${h.rotulo}` : ''} ·{' '}
                        <span className="font-mono tabular-nums">
                          {h.datas_especificas && h.datas_especificas.length > 0
                            ? h.datas_especificas.map((d) => formatarDataBR(d)).join(', ')
                            : `${formatarDataBR(h.data_inicio)}${h.data_fim ? ` até ${formatarDataBR(h.data_fim)}` : ''}`}
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-neutral-500 shrink-0">
                        {h.total_agendamentos ?? 0} agend.
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Rótulo da Fase {targetFase} (opcional)
              </label>
              <input
                type="text"
                value={rotulo}
                onChange={(e) => setRotulo(e.target.value)}
                placeholder={`Ex: Repick ${targetFase}, Segunda Chamada, Reagendamento...`}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            {/* 1. Novas Datas */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3.5">
              <label className="block font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                <Calendar className="w-4 h-4 text-orange-500" />
                <span>1. Datas da Fase {targetFase} *</span>
              </label>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'DATAS_ESPECIFICAS', label: 'Dias Específicos' },
                    { id: 'PERIODO', label: 'Período (De/Até)' },
                    { id: 'RECORRENTE', label: 'Semanal Contínuo' }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setModoDatas(opt.id);
                      setErro(null);
                    }}
                    className={`px-3 py-2 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      modoDatas === opt.id
                        ? 'bg-orange-600 text-white border-orange-600'
                        : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:border-orange-400'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {modoDatas === 'DATAS_ESPECIFICAS' && (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={novaDataInput}
                      onChange={(e) => setNovaDataInput(e.target.value)}
                      className="flex-1 px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                    />
                    <button
                      type="button"
                      onClick={handleAddData}
                      className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Adicionar Dia</span>
                    </button>
                  </div>

                  {datasEspecificas.length === 0 ? (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 italic">
                      Selecione cada dia e clique em &ldquo;Adicionar Dia&rdquo; para atender quem ficou de fora.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {datasEspecificas.map((iso) => {
                        const diaAbrev = obterDiaSemanaAbrevLocal(iso);
                        const diaLabel = DIAS_SEMANA_OPCOES.find((d) => d.id === diaAbrev)?.curto || diaAbrev;
                        return (
                          <span
                            key={iso}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-orange-300 dark:border-orange-800 text-neutral-800 dark:text-neutral-100 font-mono text-[11px]"
                          >
                            <span>{formatarDataBR(iso)}</span>
                            <span className="font-sans text-[10px] font-semibold text-orange-600 dark:text-orange-400">
                              ({diaLabel})
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDatasEspecificas((prev) => prev.filter((d) => d !== iso))
                              }
                              className="text-neutral-400 hover:text-rose-600 cursor-pointer"
                              aria-label={`Remover ${iso}`}
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {modoDatas === 'PERIODO' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Data Início
                    </label>
                    <input
                      type="date"
                      value={dataInicio}
                      onChange={(e) => setDataInicio(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Data Fim
                    </label>
                    <input
                      type="date"
                      value={dataFim}
                      onChange={(e) => setDataFim(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                    />
                  </div>
                </div>
              )}

              {modoDatas !== 'DATAS_ESPECIFICAS' && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                    Dias da semana disponíveis
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {DIAS_SEMANA_OPCOES.map((d) => {
                      const active = diasSemana.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => handleToggleDia(d.id)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-orange-600 text-white border-orange-600'
                              : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700'
                          }`}
                        >
                          {d.curto}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 2. Horários da Agenda nesta Fase */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-orange-500" />
                    <span>2. Horários da Agenda na Fase {targetFase}</span>
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Edite horários existentes, altere vagas, desative faixas ou adicione novos horários exclusivos.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                    <span>Duração (min):</span>
                    <input
                      type="number"
                      min={5}
                      max={480}
                      value={duracaoMinutos}
                      onChange={(e) => setDuracaoMinutos(Number(e.target.value))}
                      className="w-16 px-2 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono text-neutral-900 dark:text-white"
                    />
                  </label>
                  {diasAlvoFase.length > 0 && horariosDraft.length > 0 && (
                    <button
                      type="button"
                      onClick={handleAplicarNosDiasDaFase}
                      className="px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 hover:border-orange-500 rounded-lg text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer whitespace-nowrap"
                    >
                      Aplicar em todos os dias escolhidos
                    </button>
                  )}
                </div>
              </div>

              {diasSemCobertura.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Atenção: os dias{' '}
                    <strong>
                      {diasSemCobertura
                        .map((d) => DIAS_SEMANA_OPCOES.find((o) => o.id === d)?.curto || d)
                        .join(', ')}
                    </strong>{' '}
                    ainda não possuem horários marcados.
                  </span>
                  <button
                    type="button"
                    onClick={handleAplicarNosDiasDaFase}
                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-md text-[11px] font-semibold cursor-pointer"
                  >
                    Liberar horários nestes dias
                  </button>
                </div>
              )}

              {/* Lista de Horários Editáveis */}
              {horariosDraft.length === 0 ? (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 italic">
                  Nenhum horário cadastrado. Adicione pelo menos um horário abaixo.
                </p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {horariosDraft.map((h) => {
                    const isAtivo = h.ativo !== false;
                    return (
                      <div
                        key={h.id_horario}
                        className={`p-2.5 rounded-xl border flex flex-col gap-2 transition-opacity ${
                          isAtivo
                            ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                            : 'bg-neutral-100/70 dark:bg-neutral-900/40 border-neutral-200 dark:border-neutral-800 opacity-60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isAtivo}
                              onChange={() => handleToggleSlotAtivo(h.id_horario)}
                              title={isAtivo ? 'Horário ativo (clique para desativar)' : 'Horário pausado'}
                              className="accent-orange-600 rounded cursor-pointer"
                            />
                            <input
                              type="time"
                              value={h.hora_inicio}
                              onChange={(e) => handleUpdateSlotField(h.id_horario, 'hora_inicio', e.target.value)}
                              className="px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono font-semibold text-neutral-900 dark:text-white"
                            />
                            <span className="text-neutral-400">às</span>
                            <input
                              type="time"
                              value={h.hora_fim}
                              onChange={(e) => handleUpdateSlotField(h.id_horario, 'hora_fim', e.target.value)}
                              className="px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono font-semibold text-neutral-900 dark:text-white"
                            />
                            <label className="flex items-center gap-1 ml-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                              <span>Vagas:</span>
                              <input
                                type="number"
                                min={1}
                                max={99}
                                value={h.capacidade}
                                onChange={(e) => handleUpdateSlotField(h.id_horario, 'capacidade', e.target.value)}
                                className="w-14 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono text-neutral-900 dark:text-white"
                              />
                            </label>
                          </div>

                          <div className="flex items-center gap-1">
                            {DIAS_SEMANA_OPCOES.map((d) => {
                              const checked = h.dias_aplicaveis.includes(d.id);
                              return (
                                <button
                                  key={d.id}
                                  type="button"
                                  onClick={() => handleToggleSlotDia(h.id_horario, d.id)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-orange-600 text-white'
                                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700'
                                  }`}
                                >
                                  {d.curto}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() => handleRemoveSlot(h.id_horario)}
                              title="Remover horário"
                              className="p-1 ml-1 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Adicionar Novo Horário */}
              <div className="pt-2.5 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                  Novo horário:
                </span>
                <input
                  type="time"
                  value={novoInicio}
                  onChange={(e) => setNovoInicio(e.target.value)}
                  className="px-2 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white"
                />
                <span className="text-neutral-400">às</span>
                <input
                  type="time"
                  value={novoFim}
                  onChange={(e) => setNovoFim(e.target.value)}
                  className="px-2 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white"
                />
                <label className="flex items-center gap-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                  <span>Vagas:</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={novaCapacidade}
                    onChange={(e) => setNovaCapacidade(Number(e.target.value))}
                    className="w-14 px-2 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleAddSlot}
                  className="ml-auto px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar Horário</span>
                </button>
              </div>
            </div>

            {/* 3. Questionário do Evento (Perguntas Exclusivas) */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                    <FileSpreadsheet className="w-4 h-4 text-orange-500" />
                    <span>3. Questionário do Evento ({camposDraft.length} pergunta{camposDraft.length !== 1 ? 's' : ''})</span>
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Adicione, edite ou reordene perguntas exclusivas exibidas no formulário público.
                  </p>
                </div>
              </div>

              {camposDraft.length === 0 ? (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 italic">
                  Nenhuma pergunta personalizada cadastrada ainda.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {camposDraft.map((campo, idx) => {
                    const isEditingCampo = editingCampoId === campo.id_campo;
                    return (
                      <div
                        key={campo.id_campo}
                        className={`p-2.5 rounded-xl border transition-all ${
                          campo.ativo
                            ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                            : 'bg-neutral-100/70 dark:bg-neutral-900/40 border-neutral-200 dark:border-neutral-800 opacity-65'
                        }`}
                      >
                        {isEditingCampo ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                value={editCampoLabel}
                                onChange={(e) => setEditCampoLabel(e.target.value)}
                                placeholder="Pergunta / Rótulo *"
                                className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                              />
                              <select
                                value={editCampoTipo}
                                onChange={(e) => setEditCampoTipo(e.target.value as TipoCampoFormulario)}
                                className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                              >
                                {TIPOS_CAMPOS.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <input
                              type="text"
                              value={editCampoPlaceholder}
                              onChange={(e) => setEditCampoPlaceholder(e.target.value)}
                              placeholder="Placeholder (opcional)"
                              className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                            />
                            {(editCampoTipo === 'SELECAO_UNICA' || editCampoTipo === 'SELECAO_MULTIPLA') && (
                              <textarea
                                rows={2}
                                value={editCampoOpcoes}
                                onChange={(e) => setEditCampoOpcoes(e.target.value)}
                                placeholder={'Opção 1\nOpção 2'}
                                className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                              />
                            )}
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              <label className="flex items-center gap-1.5 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editCampoObrigatorio}
                                  onChange={(e) => setEditCampoObrigatorio(e.target.checked)}
                                  className="accent-orange-600 rounded"
                                />
                                <span>Obrigatório</span>
                              </label>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingCampoId(null)}
                                  className="px-2.5 py-1 rounded-lg bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditCampo(campo.id_campo)}
                                  className="px-3 py-1 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Atualizar</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-neutral-400">{idx + 1}.</span>
                                <span className="font-semibold text-neutral-900 dark:text-white truncate">
                                  {campo.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleCampoObrigatorio(campo.id_campo)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                    campo.obrigatorio
                                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400'
                                      : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-500'
                                  }`}
                                >
                                  {campo.obrigatorio ? '* Obrigatório' : 'Opcional'}
                                </button>
                              </div>
                              <div className="text-[11px] text-neutral-500">
                                <span className="font-mono text-orange-600 dark:text-orange-400">{campo.tipo}</span>
                                {campo.opcoes && campo.opcoes.length > 0 && (
                                  <span> · {campo.opcoes.join(', ')}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditCampo(campo)}
                                title="Editar pergunta"
                                className="p-1 text-neutral-400 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveCampo(idx, 'up')}
                                title="Mover para cima"
                                className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === camposDraft.length - 1}
                                onClick={() => handleMoveCampo(idx, 'down')}
                                title="Mover para baixo"
                                className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleCampoAtivo(campo.id_campo)}
                                title={campo.ativo ? 'Desativar' : 'Ativar'}
                                className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                              >
                                {campo.ativo ? (
                                  <ToggleRight className="w-5 h-5 text-emerald-500" />
                                ) : (
                                  <ToggleLeft className="w-5 h-5 text-neutral-400" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCampo(campo.id_campo)}
                                title="Excluir pergunta"
                                className="p-1 text-neutral-400 hover:text-rose-500 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Adicionar Nova Pergunta */}
              <div className="pt-2.5 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={novoCampoLabel}
                    onChange={(e) => setNovoCampoLabel(e.target.value)}
                    placeholder="Nova pergunta (ex: Série do aluno)"
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                  <select
                    value={novoCampoTipo}
                    onChange={(e) => setNovoCampoTipo(e.target.value as TipoCampoFormulario)}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  >
                    {TIPOS_CAMPOS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                {(novoCampoTipo === 'SELECAO_UNICA' || novoCampoTipo === 'SELECAO_MULTIPLA') && (
                  <textarea
                    rows={2}
                    value={novoCampoOpcoes}
                    onChange={(e) => setNovoCampoOpcoes(e.target.value)}
                    placeholder={'Opções (uma por linha)'}
                    className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                  />
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 flex-1 min-w-[200px]">
                    <input
                      type="text"
                      value={novoCampoPlaceholder}
                      onChange={(e) => setNovoCampoPlaceholder(e.target.value)}
                      placeholder="Texto de ajuda (opcional)"
                      className="flex-1 px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                    />
                    <label className="flex items-center gap-1.5 text-[11px] text-neutral-700 dark:text-neutral-300 cursor-pointer whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={novoCampoObrigatorio}
                        onChange={(e) => setNovoCampoObrigatorio(e.target.checked)}
                        className="accent-orange-600 rounded"
                      />
                      <span>Obrigatório</span>
                    </label>
                  </div>

                  <button
                    type="button"
                    onClick={handleAddCampo}
                    className="px-3 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Pergunta</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {erro && (
            <div className="px-6 py-2.5 bg-rose-50 dark:bg-rose-950/70 border-t border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-center gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{erro}</span>
            </div>
          )}

          <div className="px-6 py-4 flex items-center justify-between gap-2 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 shrink-0">
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {horariosDraft.filter((h) => h.ativo !== false).length} horário(s) ativo(s) · {camposDraft.length} pergunta(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEditCurrent ? `Salvar Etapa (Fase ${targetFase})` : `Ativar Fase ${targetFase}`}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
