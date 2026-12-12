import React, { useState, useMemo } from 'react';
import {
  EventoEntity,
  EventoCustoAdicional,
  HorarioEntity,
  CampoFormularioEntity,
  TipoCampoFormulario,
  ModoDatasEvento,
  MotivoIndisponivelEvento
} from '../../types/database';
import { storage } from '../../services/storageService';
import {
  X,
  Plus,
  Trash2,
  Clock,
  Calendar,
  Check,
  Image as ImageIcon,
  Tag,
  Repeat,
  CalendarDays,
  MapPin,
  Globe,
  FileSpreadsheet,
  ArrowUp,
  ArrowDown,
  ToggleLeft,
  ToggleRight,
  Lock,
  Unlock,
  AlertCircle,
  Copy,
  Edit2,
  RotateCcw,
  Layers
} from 'lucide-react';
import {
  gerarCodigoAleatorio,
  formatarDataBR,
  formatarMoedaBRL,
  obterDiaSemanaAbrev,
  normalizarDataIso,
  normalizarHoraHHMM,
  DIAS_SEMANA_MAP
} from '../../utils/formatters';
import { compressImageFileToDataUrl } from '../../utils/imageCompressor';

export type EventModalTab = 'geral' | 'disponibilidade' | 'formulario' | 'publico';

interface EventModalProps {
  eventoParaEditar?: EventoEntity | null;
  initialTab?: EventModalTab;
  requireConfirmOnEdit?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const DIAS_SEMANA_OPCOES = [
  { id: 'SEG', curto: 'Seg', label: 'Segunda' },
  { id: 'TER', curto: 'Ter', label: 'Terça' },
  { id: 'QUA', curto: 'Qua', label: 'Quarta' },
  { id: 'QUI', curto: 'Qui', label: 'Quinta' },
  { id: 'SEX', curto: 'Sex', label: 'Sexta' },
  { id: 'SAB', curto: 'Sáb', label: 'Sábado' },
  { id: 'DOM', curto: 'Dom', label: 'Domingo' }
];

const TIPOS_CAMPOS: { id: TipoCampoFormulario; label: string; desc: string }[] = [
  { id: 'TEXTO_CURTO', label: 'Texto Curto', desc: '1 linha (ex: Nome do Aluno)' },
  { id: 'TEXTO_LONGO', label: 'Texto Longo', desc: 'Observações / Detalhes' },
  { id: 'TELEFONE', label: 'Telefone / WhatsApp', desc: 'Máscara (XX) XXXXX-XXXX' },
  { id: 'EMAIL', label: 'E-mail', desc: 'Validação de e-mail' },
  { id: 'NUMERO', label: 'Número', desc: 'Valores numéricos' },
  { id: 'DATA', label: 'Data', desc: 'Seletor de data' },
  { id: 'SELECAO_UNICA', label: 'Seleção Única', desc: 'Lista suspensa de opções' },
  { id: 'SELECAO_MULTIPLA', label: 'Seleção Múltipla', desc: 'Múltiplas opções' },
  { id: 'SIM_NAO', label: 'Sim / Não', desc: 'Escolha binária' }
];

export const EventModal: React.FC<EventModalProps> = ({
  eventoParaEditar,
  initialTab = 'geral',
  requireConfirmOnEdit = false,
  onClose,
  onSaved
}) => {
  const db = storage.getDatabase();
  const isEditing = !!eventoParaEditar;
  const [activeTab, setActiveTab] = useState<EventModalTab>(initialTab);

  // =========================================================================
  // ABA 1: INFORMAÇÕES GERAIS, PRODUTO, LOCAL & CONFIRMAÇÃO
  // =========================================================================
  const [nome, setNome] = useState(eventoParaEditar?.nome || '');
  const [slug, setSlug] = useState(eventoParaEditar?.slug || '');
  const [nomeEdicao, setNomeEdicao] = useState(eventoParaEditar?.nome_edicao || '');
  const [faseRotulo, setFaseRotulo] = useState(eventoParaEditar?.fase_rotulo || '');
  const DESCRICAO_MAX_CHARS = 1000;
  const [descricao, setDescricao] = useState(eventoParaEditar?.descricao || '');
  const [imagemUrl, setImagemUrl] = useState(eventoParaEditar?.imagem_url || '');

  const [produtoNome, setProdutoNome] = useState(eventoParaEditar?.produto_nome || '');
  const [produtoValorMensal, setProdutoValorMensal] = useState<string>(() => {
    if (eventoParaEditar?.produto_valor_mensal !== undefined && eventoParaEditar.produto_valor_mensal > 0) {
      return String(eventoParaEditar.produto_valor_mensal);
    }
    if (eventoParaEditar?.produto_valor !== undefined && eventoParaEditar.produto_valor > 0) {
      const p = Math.max(1, eventoParaEditar.produto_parcelas || 1);
      return String(Number((eventoParaEditar.produto_valor / p).toFixed(2)));
    }
    return '';
  });
  const [produtoParcelas, setProdutoParcelas] = useState<number>(
    eventoParaEditar?.produto_parcelas && eventoParaEditar.produto_parcelas > 0
      ? eventoParaEditar.produto_parcelas
      : 1
  );
  const [matriculaIsenta, setMatriculaIsenta] = useState<boolean>(() => {
    if (eventoParaEditar?.produto_matricula_isenta !== undefined) {
      return Boolean(eventoParaEditar.produto_matricula_isenta);
    }
    return (Number(eventoParaEditar?.produto_matricula_valor) || 0) <= 0;
  });
  const [matriculaValor, setMatriculaValor] = useState<string>(() => {
    const val = Number(eventoParaEditar?.produto_matricula_valor) || 0;
    return val > 0 ? String(val) : '';
  });
  const [outrosCustos, setOutrosCustos] = useState<Array<{ id: string; nome: string; valor: string }>>(() => {
    if (!Array.isArray(eventoParaEditar?.produto_outros_custos)) return [];
    return eventoParaEditar.produto_outros_custos.map((c, idx) => ({
      id: c.id || `CST-${idx + 1}`,
      nome: c.nome || '',
      valor: Number(c.valor) > 0 ? String(c.valor) : ''
    }));
  });
  const [exibirProdutoPublico, setExibirProdutoPublico] = useState<boolean>(
    eventoParaEditar?.exibir_produto_publico ?? false
  );

  const valorMensalNum = Math.max(0, Number(String(produtoValorMensal).replace(',', '.')) || 0);
  const parcelasNum = Math.max(1, Math.floor(Number(produtoParcelas) || 1));
  const parcelasTotalCalculado = Number((valorMensalNum * parcelasNum).toFixed(2));
  const matriculaValorNum = matriculaIsenta
    ? 0
    : Number(Math.max(0, Number(String(matriculaValor).replace(',', '.')) || 0).toFixed(2));
  const outrosCustosNormalizados: EventoCustoAdicional[] = outrosCustos
    .map((c) => ({
      id: c.id,
      nome: c.nome.trim(),
      valor: Number(Math.max(0, Number(String(c.valor).replace(',', '.')) || 0).toFixed(2))
    }))
    .filter((c) => c.nome.length > 0 || c.valor > 0);
  const outrosCustosTotalCalculado = Number(
    outrosCustosNormalizados.reduce((acc, c) => acc + c.valor, 0).toFixed(2)
  );
  const valorTotalCalculado = Number(
    (matriculaValorNum + parcelasTotalCalculado + outrosCustosTotalCalculado).toFixed(2)
  );

  const handleAdicionarOutroCusto = (nomeSugerido: string = '') => {
    setOutrosCustos((prev) => [
      ...prev,
      { id: `CST-${gerarCodigoAleatorio(4)}`, nome: nomeSugerido, valor: '' }
    ]);
  };

  const handleAtualizarOutroCusto = (id: string, campo: 'nome' | 'valor', val: string) => {
    setOutrosCustos((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [campo]: val } : item))
    );
  };

  const handleRemoverOutroCusto = (id: string) => {
    setOutrosCustos((prev) => prev.filter((item) => item.id !== id));
  };

  const [labelLocal, setLabelLocal] = useState<string>(
    eventoParaEditar?.label_local?.trim() || 'Bairro / Escola / Local'
  );
  const [localOpcoes, setLocalOpcoes] = useState<string[]>(() =>
    Array.isArray(eventoParaEditar?.local_opcoes)
      ? eventoParaEditar!.local_opcoes!.map((s) => String(s).trim()).filter(Boolean)
      : []
  );
  const [novaLocalOpcao, setNovaLocalOpcao] = useState<string>('');

  const [responsavelId, setResponsavelId] = useState(eventoParaEditar?.responsavel_id || 'USR-001');
  const [status, setStatus] = useState<EventoEntity['status']>(eventoParaEditar?.status || 'PUBLICADO');
  const [duracaoMinutos, setDuracaoMinutos] = useState(eventoParaEditar?.duracao_minutos || 60);
  const [intervaloMinutos, setIntervaloMinutos] = useState(eventoParaEditar?.intervalo_minutos || 15);
  const [capacidadePadrao, setCapacidadePadrao] = useState(eventoParaEditar?.capacidade_padrao || 5);

  const [mensagemConfirmacao, setMensagemConfirmacao] = useState(
    eventoParaEditar?.mensagem_confirmacao ||
      'Seu agendamento foi confirmado com sucesso! Entraremos em contato para orientações.'
  );
  const [permiteCancelamento, setPermiteCancelamento] = useState(eventoParaEditar?.permite_cancelamento ?? true);
  const [horasAntecedencia, setHorasAntecedencia] = useState(
    eventoParaEditar?.horas_antecedencia_cancelamento || 24
  );

  // =========================================================================
  // ABA 2: DISPONIBILIDADE, DIAS DA SEMANA & HORÁRIOS POR DIA
  // =========================================================================
  const initialModoDatas: ModoDatasEvento =
    eventoParaEditar?.modo_datas || (eventoParaEditar?.recorrencia_ativa ? 'TOTAL' : 'SEMANAL');
  const [modoDatas, setModoDatas] = useState<ModoDatasEvento>(initialModoDatas);
  const [datasEspecificas, setDatasEspecificas] = useState<string[]>(
    Array.isArray(eventoParaEditar?.datas_especificas)
      ? Array.from(
          new Set(
            eventoParaEditar!.datas_especificas!
              .map((d) => normalizarDataIso(d) || d)
              .filter(Boolean)
          )
        ).sort()
      : []
  );
  const [novaDataEspecifica, setNovaDataEspecifica] = useState(new Date().toISOString().slice(0, 10));

  const [dataInicio, setDataInicio] = useState(
    normalizarDataIso(eventoParaEditar?.data_inicio || '') ||
      eventoParaEditar?.data_inicio ||
      new Date().toISOString().slice(0, 10)
  );
  const [dataFim, setDataFim] = useState(
    normalizarDataIso(eventoParaEditar?.data_fim || '') ||
      eventoParaEditar?.data_fim ||
      new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  );
  const [diasSemana, setDiasSemana] = useState<string[]>(
    eventoParaEditar?.dias_semana && eventoParaEditar.dias_semana.length > 0
      ? eventoParaEditar.dias_semana
      : ['SEG', 'TER', 'QUA', 'QUI', 'SEX']
  );

  const horariosIniciais: HorarioEntity[] = isEditing
    ? db.horarios
        .filter((h) => h.id_evento === eventoParaEditar!.id_evento)
        .map((h) => ({
          ...h,
          hora_inicio: normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio,
          hora_fim: normalizarHoraHHMM(h.hora_fim) || h.hora_fim,
          dias_aplicaveis:
            Array.isArray(h.dias_aplicaveis) && h.dias_aplicaveis.length > 0
              ? [...h.dias_aplicaveis]
              : [...(eventoParaEditar?.dias_semana || ['SEG', 'TER', 'QUA', 'QUI', 'SEX'])],
          ativo: h.ativo !== false
        }))
        .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio))
    : [
        {
          id_horario: 'SCH-TEMP-1',
          id_evento: '',
          hora_inicio: '09:00',
          hora_fim: '10:00',
          capacidade: 5,
          dias_aplicaveis: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
          ativo: true
        },
        {
          id_horario: 'SCH-TEMP-2',
          id_evento: '',
          hora_inicio: '10:00',
          hora_fim: '11:00',
          capacidade: 5,
          dias_aplicaveis: ['SEG', 'TER', 'QUA', 'QUI', 'SEX'],
          ativo: true
        }
      ];

  const [horarios, setHorarios] = useState<HorarioEntity[]>(horariosIniciais);
  const [diaFiltroHorario, setDiaFiltroHorario] = useState<string>('TODOS');
  const [novoInicio, setNovoInicio] = useState('14:00');
  const [novoFim, setNovoFim] = useState('15:00');
  const [novaCapacidade, setNovaCapacidade] = useState(eventoParaEditar?.capacidade_padrao || 5);
  const [diasNovoHorario, setDiasNovoHorario] = useState<string[]>(
    eventoParaEditar?.dias_semana && eventoParaEditar.dias_semana.length > 0
      ? [...eventoParaEditar.dias_semana]
      : ['SEG', 'TER', 'QUA', 'QUI', 'SEX']
  );

  // Bloqueios pontuais na edição
  const [bloqueioData, setBloqueioData] = useState(new Date().toISOString().slice(0, 10));
  const [bloqueioMotivo, setBloqueioMotivo] = useState('');
  const [bloqueioTick, setBloqueioTick] = useState(0);

  // =========================================================================
  // ABA 3: FORMULÁRIO EXCLUSIVO DESTE EVENTO
  // =========================================================================
  const [camposFormulario, setCamposFormulario] = useState<CampoFormularioEntity[]>(() => {
    if (!isEditing) return [];
    return db.campos_formulario
      .filter((c) => c.id_evento === eventoParaEditar!.id_evento)
      .sort((a, b) => a.ordem - b.ordem)
      .map((c) => ({ ...c, opcoes: c.opcoes ? [...c.opcoes] : undefined }));
  });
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

  // =========================================================================
  // ABA 4: PÁGINA PÚBLICA & LISTA DE ESPERA
  // =========================================================================
  const [agendaPublicaAtiva, setAgendaPublicaAtiva] = useState<boolean>(
    eventoParaEditar?.agenda_publica_ativa !== false &&
      eventoParaEditar?.status !== 'PAUSADO' &&
      eventoParaEditar?.status !== 'ENCERRADO'
  );
  const [motivoIndisponivel, setMotivoIndisponivel] = useState<MotivoIndisponivelEvento>(
    eventoParaEditar?.motivo_indisponivel ||
      (eventoParaEditar?.status === 'ENCERRADO' ? 'ENCERRADO' : 'AGENDA_FECHADA')
  );
  const [mensagemIndisponivel, setMensagemIndisponivel] = useState<string>(
    eventoParaEditar?.mensagem_indisponivel || ''
  );
  const [permitirListaEspera, setPermitirListaEspera] = useState<boolean>(
    eventoParaEditar?.permitir_lista_espera !== false
  );

  const [formErro, setFormErro] = useState<string | null>(null);
  const [pendingSavePayload, setPendingSavePayload] = useState<{
    evento: EventoEntity;
    horarios: HorarioEntity[];
    campos: CampoFormularioEntity[];
  } | null>(null);

  // Handlers Aba 1
  const handleNomeChange = (val: string) => {
    setNome(val);
    if (!isEditing || !slug) {
      const gerado = val
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      setSlug(gerado);
    }
  };

  const handleAddLocalOpcao = () => {
    const raw = novaLocalOpcao.trim();
    if (!raw) return;
    const novosItens = raw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (novosItens.length === 0) return;

    setLocalOpcoes((prev) => {
      const existingLower = new Set(prev.map((item) => item.toLowerCase()));
      const next = [...prev];
      for (const item of novosItens) {
        if (!existingLower.has(item.toLowerCase())) {
          existingLower.add(item.toLowerCase());
          next.push(item);
        }
      }
      return next;
    });
    setNovaLocalOpcao('');
  };

  const handleRemoveLocalOpcao = (index: number) => {
    setLocalOpcoes((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleMoveLocalOpcao = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= localOpcoes.length) return;
    setLocalOpcoes((prev) => {
      const next = [...prev];
      const tmp = next[index];
      next[index] = next[target];
      next[target] = tmp;
      return next;
    });
  };

  // Handlers Aba 2 (Dias e Horários por Dia)
  const applyDiasAtivosPreset = (novosDias: string[]) => {
    setDiasSemana(novosDias);
    if (diaFiltroHorario !== 'TODOS' && !novosDias.includes(diaFiltroHorario)) {
      setDiaFiltroHorario('TODOS');
    }
    setDiasNovoHorario(novosDias);
    setHorarios((prev) =>
      prev.map((h) => {
        const intersect = h.dias_aplicaveis.filter((d) => novosDias.includes(d));
        return {
          ...h,
          dias_aplicaveis: intersect
        };
      })
    );
    setFormErro(null);
  };

  const toggleDiaSemana = (dia: string) => {
    const isRemoving = diasSemana.includes(dia);
    const nextDias = isRemoving
      ? diasSemana.filter((d) => d !== dia)
      : [...diasSemana, dia];
    setDiasSemana(nextDias);

    if (isRemoving) {
      if (diaFiltroHorario === dia) setDiaFiltroHorario('TODOS');
      setDiasNovoHorario((prev) => prev.filter((d) => d !== dia));
      setHorarios((prev) =>
        prev.map((h) => ({
          ...h,
          dias_aplicaveis: h.dias_aplicaveis.filter((d) => d !== dia)
        }))
      );
    } else {
      setDiasNovoHorario((prev) => (prev.includes(dia) ? prev : [...prev, dia]));
    }
    setFormErro(null);
  };

  const handleSelectDiaFiltro = (dia: string) => {
    setDiaFiltroHorario(dia);
    if (dia === 'TODOS') {
      setDiasNovoHorario(
        modoDatas === 'DATAS_ESPECIFICAS'
          ? DIAS_SEMANA_OPCOES.map((d) => d.id)
          : [...diasSemana]
      );
    } else {
      setDiasNovoHorario([dia]);
      if (modoDatas !== 'DATAS_ESPECIFICAS' && !diasSemana.includes(dia)) {
        setDiasSemana((prev) => [...prev, dia]);
      }
    }
  };

  const handleAddDataEspecifica = () => {
    const normDate = normalizarDataIso(novaDataEspecifica) || novaDataEspecifica;
    if (!normDate) return;
    if (!datasEspecificas.includes(normDate)) {
      setDatasEspecificas([...datasEspecificas, normDate].sort());
      const diaDaData = obterDiaSemanaAbrev(normDate);
      if (diaDaData) {
        setDiasNovoHorario((prev) => (prev.includes(diaDaData) ? prev : [...prev, diaDaData]));
        const jaCoberto = horarios.some(
          (h) => h.ativo !== false && h.dias_aplicaveis.includes(diaDaData)
        );
        if (!jaCoberto) {
          setHorarios((prev) =>
            prev.map((h) =>
              h.ativo !== false && !h.dias_aplicaveis.includes(diaDaData)
                ? { ...h, dias_aplicaveis: [...h.dias_aplicaveis, diaDaData] }
                : h
            )
          );
        }
      }
    }
    setFormErro(null);
  };

  const handleRemoveDataEspecifica = (iso: string) => {
    setDatasEspecificas(datasEspecificas.filter((d) => d !== iso));
  };

  const toggleDiaNovoHorario = (dia: string) => {
    setDiasNovoHorario((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const handleAddHorario = () => {
    setFormErro(null);
    if (!novoInicio || !novoFim) {
      setFormErro('Informe o horário inicial e final.');
      return;
    }
    if (novoFim <= novoInicio) {
      setFormErro('O horário final precisa ser maior que o horário inicial.');
      return;
    }
    const diasParaAdicionar =
      diasNovoHorario.length > 0
        ? [...diasNovoHorario]
        : diaFiltroHorario !== 'TODOS'
        ? [diaFiltroHorario]
        : modoDatas === 'DATAS_ESPECIFICAS'
        ? DIAS_SEMANA_OPCOES.map((d) => d.id)
        : [...diasSemana];

    if (diasParaAdicionar.length === 0) {
      setFormErro('Selecione pelo menos 1 dia da semana para este horário.');
      return;
    }

    if (modoDatas !== 'DATAS_ESPECIFICAS') {
      const missingDays = diasParaAdicionar.filter((d) => !diasSemana.includes(d));
      if (missingDays.length > 0) {
        setDiasSemana((prev) => [...prev, ...missingDays]);
      }
    }

    const novoH: HorarioEntity = {
      id_horario: `SCH-${gerarCodigoAleatorio(4)}`,
      id_evento: eventoParaEditar?.id_evento || '',
      hora_inicio: novoInicio,
      hora_fim: novoFim,
      capacidade: Math.max(1, Number(novaCapacidade) || 1),
      dias_aplicaveis: diasParaAdicionar,
      ativo: true
    };
    setHorarios((prev) => [...prev, novoH].sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio)));
  };

  const handleToggleDiaSlot = (idHorario: string, dia: string) => {
    setHorarios((prev) =>
      prev.map((h) => {
        if (h.id_horario !== idHorario) return h;
        const exists = h.dias_aplicaveis.includes(dia);
        const next = exists
          ? h.dias_aplicaveis.filter((d) => d !== dia)
          : [...h.dias_aplicaveis, dia];
        return { ...h, dias_aplicaveis: next };
      })
    );
    if (modoDatas !== 'DATAS_ESPECIFICAS' && !diasSemana.includes(dia)) {
      setDiasSemana((prev) => [...prev, dia]);
    }
  };

  const handleUpdateSlotField = (
    idHorario: string,
    field: 'hora_inicio' | 'hora_fim' | 'capacidade',
    value: string | number
  ) => {
    setFormErro(null);
    setHorarios((prev) =>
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
    setFormErro(null);
    setHorarios((prev) =>
      prev.map((h) => (h.id_horario === idHorario ? { ...h, ativo: h.ativo === false } : h))
    );
  };

  const handleAplicarNosDiasDasDatasEspecificas = () => {
    const diasDasDatas = Array.from(new Set(datasEspecificas.map((iso) => obterDiaSemanaAbrev(iso))));
    if (diasDasDatas.length === 0) return;
    setHorarios((prev) =>
      prev.map((h) =>
        h.ativo === false
          ? h
          : {
              ...h,
              dias_aplicaveis: Array.from(new Set([...h.dias_aplicaveis, ...diasDasDatas]))
            }
      )
    );
    setFormErro(null);
  };

  const handleRemoveHorario = (idHorario: string) => {
    if (diaFiltroHorario !== 'TODOS') {
      // Se estiver filtrando um dia específico e o slot estiver em outros dias, remove apenas deste dia
      const alvo = horarios.find((h) => h.id_horario === idHorario);
      if (alvo && alvo.dias_aplicaveis.length > 1) {
        setHorarios((prev) =>
          prev.map((h) =>
            h.id_horario === idHorario
              ? { ...h, dias_aplicaveis: h.dias_aplicaveis.filter((d) => d !== diaFiltroHorario) }
              : h
          )
        );
        return;
      }
    }
    setHorarios((prev) => prev.filter((h) => h.id_horario !== idHorario));
  };

  const handleCopiarHorariosParaOutrosDias = (diaOrigem: string) => {
    const destinos = (modoDatas === 'DATAS_ESPECIFICAS'
      ? DIAS_SEMANA_OPCOES.map((d) => d.id)
      : diasSemana
    ).filter((d) => d !== diaOrigem);
    if (destinos.length === 0) return;

    setHorarios((prev) =>
      prev.map((h) => {
        if (!h.dias_aplicaveis.includes(diaOrigem)) return h;
        const merged = Array.from(new Set([...h.dias_aplicaveis, ...destinos]));
        return { ...h, dias_aplicaveis: merged };
      })
    );
  };

  // Bloqueios pontuais (para evento existente)
  const bloqueiosDoEvento = useMemo(() => {
    if (!eventoParaEditar) return [];
    void bloqueioTick;
    return storage
      .getDatabase()
      .bloqueios.filter((b) => b.id_evento === eventoParaEditar.id_evento);
  }, [eventoParaEditar, bloqueioTick]);

  const handleToggleBloqueioData = (horaInicio: string) => {
    if (!eventoParaEditar || !bloqueioData) return;
    storage.toggleSlotBlock(
      eventoParaEditar.id_evento,
      bloqueioData,
      horaInicio,
      bloqueioMotivo.trim() || 'Bloqueio administrativo'
    );
    setBloqueioMotivo('');
    setBloqueioTick((t) => t + 1);
  };

  // Handlers Aba 3 (Formulário Exclusivo do Evento)
  const handleAddCampoFormulario = () => {
    setFormErro(null);
    if (!novoCampoLabel.trim()) {
      setFormErro('Informe a pergunta ou rótulo do campo.');
      return;
    }

    const trimmedLabel = novoCampoLabel.trim();
    const nomeCampo = trimmedLabel
      .replace(/\s*\*+\s*$/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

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
      setFormErro('Adicione pelo menos uma opção de resposta (uma por linha).');
      return;
    }

    const marcarObrigatorio = novoCampoObrigatorio || /\*\s*$/.test(trimmedLabel);

    const novoCampo: CampoFormularioEntity = {
      id_campo: `FLD-${gerarCodigoAleatorio(4)}`,
      id_evento: eventoParaEditar?.id_evento || '',
      nome_campo: nomeCampo || `campo_${camposFormulario.length + 1}`,
      label: trimmedLabel,
      tipo: novoCampoTipo,
      obrigatorio: marcarObrigatorio,
      placeholder: novoCampoPlaceholder.trim() || undefined,
      opcoes: opcoesArr,
      ordem: camposFormulario.length + 1,
      ativo: true
    };

    setCamposFormulario((prev) => [...prev, novoCampo]);
    setNovoCampoLabel('');
    setNovoCampoPlaceholder('');
    setNovoCampoOpcoes('');
    setNovoCampoObrigatorio(false);
  };

  const handleMoveCampo = (index: number, direction: 'up' | 'down') => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= camposFormulario.length) return;
    setCamposFormulario((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[target];
      next[target] = temp;
      return next.map((c, idx) => ({ ...c, ordem: idx + 1 }));
    });
  };

  const handleToggleCampoAtivo = (idCampo: string) => {
    setCamposFormulario((prev) =>
      prev.map((c) => (c.id_campo === idCampo ? { ...c, ativo: !c.ativo } : c))
    );
  };

  const handleToggleCampoObrigatorio = (idCampo: string) => {
    setCamposFormulario((prev) =>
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
    setCamposFormulario((prev) =>
      prev.filter((c) => c.id_campo !== idCampo).map((c, idx) => ({ ...c, ordem: idx + 1 }))
    );
  };

  const handleStartEditCampo = (campo: CampoFormularioEntity) => {
    setFormErro(null);
    setEditingCampoId(campo.id_campo);
    setEditCampoLabel(campo.label);
    setEditCampoTipo(campo.tipo);
    setEditCampoPlaceholder(campo.placeholder || '');
    setEditCampoOpcoes(Array.isArray(campo.opcoes) ? campo.opcoes.join('\n') : '');
    setEditCampoObrigatorio(Boolean(campo.obrigatorio));
  };

  const handleSaveEditCampo = (idCampo: string) => {
    setFormErro(null);
    const trimmed = editCampoLabel.trim();
    if (!trimmed) {
      setFormErro('Informe a pergunta ou rótulo do campo.');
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
      setFormErro('Adicione pelo menos uma opção de resposta (uma por linha).');
      return;
    }
    const nomeCampo = trimmed
      .replace(/\s*\*+\s*$/, '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    setCamposFormulario((prev) =>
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

  // Submissão Final
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormErro(null);

    if (!nome.trim() || !slug.trim()) {
      setActiveTab('geral');
      setFormErro('Preencha o Nome do Evento e o Link Exclusivo (Slug).');
      return;
    }

    if (descricao.length > DESCRICAO_MAX_CHARS) {
      setActiveTab('geral');
      setFormErro(`A Descrição do Atendimento deve ter no máximo ${DESCRICAO_MAX_CHARS} caracteres (atual: ${descricao.length}).`);
      return;
    }

    const isDatasEspecificas = modoDatas === 'DATAS_ESPECIFICAS';

    if (!isDatasEspecificas && diasSemana.length === 0) {
      setActiveTab('disponibilidade');
      setFormErro('Selecione pelo menos 1 dia da semana para este evento.');
      return;
    }

    if (isDatasEspecificas && datasEspecificas.length === 0) {
      setActiveTab('disponibilidade');
      setFormErro('Adicione pelo menos 1 data específica para este evento.');
      return;
    }

    const horariosNormalizados = horarios.map((h) => ({
      ...h,
      hora_inicio: normalizarHoraHHMM(h.hora_inicio) || h.hora_inicio,
      hora_fim: normalizarHoraHHMM(h.hora_fim) || h.hora_fim
    }));

    const horariosValidos = horariosNormalizados.filter((h) => h.ativo !== false);
    if (horariosValidos.length === 0) {
      setActiveTab('disponibilidade');
      setFormErro('Configure pelo menos 1 horário ativo para este evento.');
      return;
    }

    for (const h of horariosValidos) {
      if (!h.hora_inicio || !h.hora_fim || h.hora_fim <= h.hora_inicio) {
        setActiveTab('disponibilidade');
        setFormErro(`Horário inválido (${h.hora_inicio || '--'} às ${h.hora_fim || '--'}). A hora final deve ser maior que a inicial.`);
        return;
      }
      if (!Array.isArray(h.dias_aplicaveis) || h.dias_aplicaveis.length === 0) {
        setActiveTab('disponibilidade');
        setFormErro(`O horário ${h.hora_inicio}–${h.hora_fim} precisa ter pelo menos 1 dia da semana selecionado.`);
        return;
      }
    }

    if (isDatasEspecificas) {
      const diasDasDatasEsp = Array.from(
        new Set(datasEspecificas.map((iso) => obterDiaSemanaAbrev(iso)))
      );
      const diasEspSemSlot = diasDasDatasEsp.filter(
        (dia) => !horariosValidos.some((h) => h.dias_aplicaveis.includes(dia))
      );
      if (diasEspSemSlot.length > 0) {
        const nomes = diasEspSemSlot.map((d) => DIAS_SEMANA_MAP[d]?.split('-')[0] || d).join(', ');
        setActiveTab('disponibilidade');
        setFormErro(
          `As datas específicas incluem ${nomes}, mas nenhum horário está marcado para esse dia. Clique em "Liberar horários nestes dias" ou marque o dia no horário.`
        );
        return;
      }
    }

    if (!isDatasEspecificas) {
      const diasSemSlot = diasSemana.filter(
        (dia) => !horariosValidos.some((h) => h.dias_aplicaveis.includes(dia))
      );
      if (diasSemSlot.length > 0) {
        const nomes = diasSemSlot.map((d) => DIAS_SEMANA_MAP[d]?.split('-')[0] || d).join(', ');
        setActiveTab('disponibilidade');
        setFormErro(
          `Você marcou ${nomes} como dia ativo, mas não há horários atribuídos a esse(s) dia(s). Adicione um horário ou desmarque o dia.`
        );
        return;
      }
    }

    const idEvento = eventoParaEditar?.id_evento || `EVT-${gerarCodigoAleatorio(4)}`;
    const isRecorrente = modoDatas === 'SEMANAL' || modoDatas === 'MENSAL' || modoDatas === 'TOTAL';

    const extraDraft = novaLocalOpcao
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedLower = new Set(localOpcoes.map((o) => o.toLowerCase()));
    const localOpcoesArray = [...localOpcoes];
    for (const item of extraDraft) {
      if (!mergedLower.has(item.toLowerCase())) {
        mergedLower.add(item.toLowerCase());
        localOpcoesArray.push(item);
      }
    }

    const diasComSlots = Array.from(
      new Set(horariosValidos.flatMap((h) => h.dias_aplicaveis))
    );
    const diasSemanaFinal = isDatasEspecificas
      ? diasComSlots.length > 0
        ? diasComSlots
        : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SAB', 'DOM']
      : Array.from(new Set([...diasSemana]));

    const eventoFinal: EventoEntity = {
      id_evento: idEvento,
      slug: slug.trim(),
      nome: nome.trim(),
      descricao: descricao.trim(),
      imagem_url: imagemUrl.trim() || undefined,
      produto_nome: produtoNome.trim() || undefined,
      produto_valor_mensal: valorMensalNum,
      produto_parcelas: parcelasNum,
      produto_matricula_isenta: matriculaIsenta || matriculaValorNum <= 0,
      produto_matricula_valor: matriculaIsenta ? 0 : matriculaValorNum,
      produto_outros_custos: outrosCustosNormalizados,
      produto_valor: valorTotalCalculado,
      exibir_produto_publico: exibirProdutoPublico,
      solicitar_local: true,
      label_local: labelLocal.trim() || 'Local (Escola, Bairro, etc.)',
      local_opcoes: localOpcoesArray,
      modo_datas: modoDatas,
      recorrencia_ativa: isRecorrente,
      datas_especificas: isDatasEspecificas ? [...datasEspecificas].sort() : [],
      data_inicio: isDatasEspecificas ? datasEspecificas[0] || dataInicio : dataInicio,
      data_fim: isRecorrente
        ? ''
        : isDatasEspecificas
        ? datasEspecificas[datasEspecificas.length - 1] || dataFim
        : dataFim,
      dias_semana: diasSemanaFinal,
      duracao_minutos: Number(duracaoMinutos) || 60,
      intervalo_minutos: Number(intervaloMinutos) || 0,
      capacidade_padrao: Number(capacidadePadrao) || 5,
      responsavel_id: responsavelId,
      status: status as EventoEntity['status'],
      agenda_publica_ativa: status === 'PUBLICADO' ? agendaPublicaAtiva : false,
      motivo_indisponivel: motivoIndisponivel,
      mensagem_indisponivel: mensagemIndisponivel.trim() || undefined,
      permitir_lista_espera: permitirListaEspera,
      mensagem_confirmacao: mensagemConfirmacao.trim(),
      permite_cancelamento: permiteCancelamento,
      horas_antecedencia_cancelamento: Number(horasAntecedencia) || 24,
      visitas: eventoParaEditar?.visitas || 0,
      id_evento_pai: eventoParaEditar?.id_evento_pai,
      nome_edicao: eventoParaEditar?.id_evento_pai
        ? (nomeEdicao.trim() || eventoParaEditar?.nome_edicao)
        : eventoParaEditar?.nome_edicao,
      numero_edicao: eventoParaEditar?.numero_edicao,
      fase_atual: eventoParaEditar?.fase_atual ?? 1,
      fase_rotulo: faseRotulo.trim() || undefined,
      fases_historico: eventoParaEditar?.fases_historico,
      criado_em: eventoParaEditar?.criado_em || new Date().toISOString(),
      atualizado_em: new Date().toISOString()
    };

    const horariosFinais: HorarioEntity[] = horariosNormalizados.map((h) => ({
      ...h,
      id_evento: idEvento,
      dias_aplicaveis: [...h.dias_aplicaveis]
    }));

    const camposFinais: CampoFormularioEntity[] = camposFormulario.map((c, idx) => ({
      ...c,
      obrigatorio: Boolean(c.obrigatorio) || /\*\s*$/.test(String(c.label || '').trim()),
      id_evento: idEvento,
      ordem: idx + 1
    }));

    if (requireConfirmOnEdit && isEditing) {
      setPendingSavePayload({
        evento: eventoFinal,
        horarios: horariosFinais,
        campos: camposFinais
      });
      return;
    }

    storage.saveEvento(eventoFinal, horariosFinais, camposFinais);
    onSaved();
  };

  const horariosExibidos = useMemo(() => {
    if (diaFiltroHorario === 'TODOS') return horarios;
    return horarios.filter((h) => h.dias_aplicaveis.includes(diaFiltroHorario));
  }, [horarios, diaFiltroHorario]);

  const diasVisiveisAgenda =
    modoDatas === 'DATAS_ESPECIFICAS' ? DIAS_SEMANA_OPCOES : DIAS_SEMANA_OPCOES.filter((d) => diasSemana.includes(d.id));

  const diasEspSemSlot = useMemo(() => {
    if (modoDatas !== 'DATAS_ESPECIFICAS' || datasEspecificas.length === 0) return [];
    const diasDasDatas = Array.from(new Set(datasEspecificas.map((iso) => obterDiaSemanaAbrev(iso))));
    const ativos = horarios.filter((h) => h.ativo !== false);
    return diasDasDatas.filter((dia) => !ativos.some((h) => h.dias_aplicaveis.includes(dia)));
  }, [modoDatas, datasEspecificas, horarios]);

  const tabs: { id: EventModalTab; label: string; icon: React.ElementType; badge?: number }[] = [
    { id: 'geral', label: '1. Dados Gerais', icon: Calendar },
    {
      id: 'disponibilidade',
      label: '2. Disponibilidade & Horários',
      icon: Clock,
      badge: horarios.length
    },
    {
      id: 'formulario',
      label: '3. Formulário do Evento',
      icon: FileSpreadsheet,
      badge: camposFormulario.length
    },
    { id: 'publico', label: '4. Página Pública', icon: Globe }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100 transition-colors">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Calendar className="w-5 h-5 text-orange-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold truncate">
                {isEditing ? `Editar Evento: ${eventoParaEditar?.nome}` : 'Criar Novo Evento'}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Configure informações, agenda por dia da semana e perguntas exclusivas deste evento.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Barra de Abas */}
        <div className="px-6 pt-3 bg-neutral-50 dark:bg-neutral-950 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-2 overflow-x-auto shrink-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2.5 rounded-t-xl border-b-2 text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-neutral-900 border-orange-500 text-orange-600 dark:text-orange-400'
                    : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                      active
                        ? 'bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300'
                        : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Modal Body */}
        <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 p-6 space-y-6 overflow-y-auto">
            {/* =============================================================== */}
            {/* ABA 1: DADOS GERAIS                                             */}
            {/* =============================================================== */}
            {activeTab === 'geral' && (
              <div className="space-y-6">
                <div className="space-y-4">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Informações do Evento
                  </h4>

                  {isEditing && (
                    <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1 flex items-center gap-1.5">
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-500" />
                          <span>Rótulo da Etapa Vigente (Fase {eventoParaEditar?.fase_atual ?? 1})</span>
                        </label>
                        <input
                          type="text"
                          value={faseRotulo}
                          onChange={(e) => setFaseRotulo(e.target.value)}
                          placeholder={`Ex: Repick ${eventoParaEditar?.fase_atual ?? 1}, Segunda Chamada...`}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                        />
                      </div>

                      {eventoParaEditar?.id_evento_pai ? (
                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1 flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-orange-500" />
                            <span>Nome da Edição (#{eventoParaEditar.numero_edicao || 1})</span>
                          </label>
                          <input
                            type="text"
                            value={nomeEdicao}
                            onChange={(e) => setNomeEdicao(e.target.value)}
                            placeholder="Ex: Colégio CEI"
                            className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                          />
                        </div>
                      ) : (
                        <div className="flex items-end pb-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                          <span>Você pode editar datas, horários, perguntas e este rótulo livremente a qualquer momento.</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Nome do Evento *
                      </label>
                      <input
                        type="text"
                        required
                        value={nome}
                        onChange={(e) => handleNomeChange(e.target.value)}
                        placeholder="Ex: Sessão de Consultoria Estratégica"
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Link Exclusivo (Slug URL) *
                      </label>
                      <div className="flex items-center bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg overflow-hidden focus-within:border-orange-500">
                        <span className="pl-2.5 pr-1 text-xs text-neutral-500 dark:text-neutral-400 font-mono">/</span>
                        <input
                          type="text"
                          required
                          value={slug}
                          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                          placeholder="consultoria-estrategica"
                          className="w-full py-2 px-1 bg-transparent text-sm text-neutral-900 dark:text-white focus:outline-none font-mono"
                        />
                        <span className="pr-2.5 pl-1 text-xs text-neutral-400 dark:text-neutral-500 font-mono whitespace-nowrap">
                          /{Math.max(1, Number(eventoParaEditar?.fase_atual) || 1) > 1 ? `etapa${Math.max(2, Number(eventoParaEditar?.fase_atual) || 2)}-repick` : 'etapa1'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                        Descrição do Atendimento
                      </label>
                      <span
                        className={`text-[11px] font-mono tabular-nums font-medium ${
                          descricao.length >= DESCRICAO_MAX_CHARS
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : descricao.length >= Math.floor(DESCRICAO_MAX_CHARS * 0.85)
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      >
                        {descricao.length} / {DESCRICAO_MAX_CHARS} caracteres
                      </span>
                    </div>
                    <textarea
                      rows={7}
                      maxLength={DESCRICAO_MAX_CHARS}
                      value={descricao}
                      onChange={(e) => setDescricao(e.target.value.slice(0, DESCRICAO_MAX_CHARS))}
                      placeholder="Explique o objetivo deste atendimento, tópicos abordados e orientações aos participantes. Quebras de linha (Enter) serão mantidas na página pública."
                      className="w-full min-h-[168px] px-3 py-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 resize-y leading-relaxed"
                    />
                  </div>

                  {/* Logo do Projeto */}
                  <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2.5">
                    <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      Logo / Ícone do Projeto (fica à frente do nome na página pública)
                    </label>

                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                      {imagemUrl ? (
                        <div className="relative group shrink-0">
                          <img
                            src={imagemUrl}
                            alt="Logo do Evento"
                            className="w-14 h-14 rounded-xl object-cover border border-neutral-300 dark:border-neutral-700 shadow-xs bg-white dark:bg-neutral-800"
                          />
                          <button
                            type="button"
                            onClick={() => setImagemUrl('')}
                            className="absolute -top-1.5 -right-1.5 p-1 bg-rose-600 hover:bg-rose-500 text-white rounded-full shadow-xs"
                            title="Remover logo"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="w-14 h-14 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 flex flex-col items-center justify-center text-neutral-400 shrink-0 bg-white dark:bg-neutral-900">
                          <ImageIcon className="w-5 h-5 opacity-60" />
                          <span className="text-[9px] mt-0.5">Sem logo</span>
                        </div>
                      )}

                      <div className="flex-1 space-y-2 w-full">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={imagemUrl}
                            onChange={(e) => setImagemUrl(e.target.value)}
                            placeholder="Cole a URL da imagem ou escolha um arquivo..."
                            className="flex-1 px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                          />
                          <label className="px-3 py-2 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-semibold cursor-pointer shrink-0 transition-colors">
                            <span>Escolher Arquivo</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  try {
                                    const compressed = await compressImageFileToDataUrl(file, 256, 0.82);
                                    setImagemUrl(compressed);
                                  } catch (err) {
                                    console.warn('Erro ao comprimir imagem:', err);
                                  }
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Responsável
                      </label>
                      <select
                        value={responsavelId}
                        onChange={(e) => setResponsavelId(e.target.value)}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      >
                        {db.usuarios.map((u) => (
                          <option key={u.id_usuario} value={u.id_usuario}>
                            {u.nome} ({u.perfil})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Status
                      </label>
                      <select
                        value={status}
                        onChange={(e) => {
                          const nextStatus = e.target.value as EventoEntity['status'];
                          setStatus(nextStatus);
                          if (nextStatus === 'PUBLICADO') {
                            setAgendaPublicaAtiva(true);
                          } else if (nextStatus === 'ENCERRADO') {
                            setAgendaPublicaAtiva(false);
                            setMotivoIndisponivel('ENCERRADO');
                          } else if (nextStatus === 'PAUSADO') {
                            setAgendaPublicaAtiva(false);
                            setMotivoIndisponivel('AGENDA_FECHADA');
                          } else {
                            setAgendaPublicaAtiva(false);
                          }
                        }}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      >
                        <option value="PUBLICADO">Publicado (Aberto)</option>
                        <option value="PAUSADO">Pausado (Agenda Fechada)</option>
                        <option value="ENCERRADO">Encerrado (Finalizado)</option>
                        <option value="RASCUNHO">Rascunho</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Capacidade Padrão por Slot *
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        required
                        value={capacidadePadrao}
                        onChange={(e) => setCapacidadePadrao(Number(e.target.value))}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Produto & Parcelamento */}
                <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Tag className="w-4 h-4 text-emerald-500" />
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Produto, Parcelamento &amp; Valor Final (CRM)
                      </h4>
                    </div>
                    {valorTotalCalculado > 0 && (
                      <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        Total: {formatarMoedaBRL(valorTotalCalculado)}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                    <div className="sm:col-span-5">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Produto / Serviço Atrelado
                      </label>
                      <input
                        type="text"
                        value={produtoNome}
                        onChange={(e) => setProdutoNome(e.target.value)}
                        placeholder="Ex: Mentoria Comercial 90 Dias"
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Valor Mensal / Parcela (R$)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={produtoValorMensal}
                        onChange={(e) => setProdutoValorMensal(e.target.value)}
                        placeholder="1000.00"
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Parcelas (x)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={produtoParcelas}
                        onChange={(e) => setProdutoParcelas(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Valor Final
                      </label>
                      <div
                        title="Matrícula + Total de Parcelas + Outros Custos"
                        className="w-full px-2.5 py-2 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-lg text-sm font-mono font-bold text-emerald-700 dark:text-emerald-300 truncate"
                      >
                        {formatarMoedaBRL(valorTotalCalculado)}
                      </div>
                    </div>
                  </div>

                  {/* Matrícula (Padrão) + Outros Custos */}
                  <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
                    {/* Linha Padrão: Matrícula */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          Matrícula
                        </span>
                        <div className="inline-flex rounded-lg border border-neutral-300 dark:border-neutral-700 overflow-hidden text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => setMatriculaIsenta(false)}
                            className={`px-2.5 py-1 transition-colors cursor-pointer ${
                              !matriculaIsenta
                                ? 'bg-emerald-600 text-white'
                                : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                            }`}
                          >
                            Tem matrícula
                          </button>
                          <button
                            type="button"
                            onClick={() => setMatriculaIsenta(true)}
                            className={`px-2.5 py-1 border-l border-neutral-300 dark:border-neutral-700 transition-colors cursor-pointer ${
                              matriculaIsenta
                                ? 'bg-neutral-800 dark:bg-neutral-200 text-white dark:text-neutral-900'
                                : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                            }`}
                          >
                            Isento
                          </button>
                        </div>
                      </div>

                      {matriculaIsenta ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-neutral-200/80 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-xs font-semibold font-mono">
                          ISENTO (R$ 0,00)
                        </span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                            Valor (R$):
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={matriculaValor}
                            onChange={(e) => setMatriculaValor(e.target.value)}
                            placeholder="150.00"
                            className="w-32 px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white font-mono focus:outline-none focus:border-emerald-500"
                          />
                        </div>
                      )}
                    </div>

                    {/* Outros Custos (Material, Certificação, etc.) */}
                    <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                          Outros Custos <span className="font-normal text-neutral-400">(opcional)</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {['Material', 'Certificação', 'Uniforme'].map((sug) => (
                            <button
                              key={sug}
                              type="button"
                              onClick={() => handleAdicionarOutroCusto(sug)}
                              className="px-2 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:border-orange-400 text-[10px] font-medium text-neutral-600 dark:text-neutral-300 cursor-pointer transition-colors"
                            >
                              + {sug}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => handleAdicionarOutroCusto('')}
                            className="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 dark:bg-orange-950/40 dark:hover:bg-orange-900/50 border border-orange-200 dark:border-orange-800 text-orange-700 dark:text-orange-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Adicionar custo</span>
                          </button>
                        </div>
                      </div>

                      {outrosCustos.length > 0 && (
                        <div className="space-y-2">
                          {outrosCustos.map((custo) => (
                            <div
                              key={custo.id}
                              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                            >
                              <input
                                type="text"
                                value={custo.nome}
                                onChange={(e) =>
                                  handleAtualizarOutroCusto(custo.id, 'nome', e.target.value)
                                }
                                placeholder="Ex: Material didático, Certificação..."
                                className="flex-1 px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                              />
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={custo.valor}
                                  onChange={(e) =>
                                    handleAtualizarOutroCusto(custo.id, 'valor', e.target.value)
                                  }
                                  placeholder="Valor (R$)"
                                  className="w-32 px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white font-mono focus:outline-none focus:border-orange-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoverOutroCusto(custo.id)}
                                  title="Remover custo"
                                  aria-label="Remover custo"
                                  className="p-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg cursor-pointer transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Resumo da fórmula */}
                    {valorTotalCalculado > 0 && (
                      <div className="pt-2.5 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
                        <div className="flex flex-wrap items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                          <span>
                            Matrícula:{' '}
                            <strong className="text-neutral-900 dark:text-white">
                              {matriculaIsenta || matriculaValorNum <= 0
                                ? 'Isento'
                                : formatarMoedaBRL(matriculaValorNum)}
                            </strong>
                          </span>
                          <span className="text-neutral-400">+</span>
                          <span>
                            Parcelas ({parcelasNum}x {formatarMoedaBRL(valorMensalNum)}):{' '}
                            <strong className="text-neutral-900 dark:text-white">
                              {formatarMoedaBRL(parcelasTotalCalculado)}
                            </strong>
                          </span>
                          {outrosCustosTotalCalculado > 0 && (
                            <>
                              <span className="text-neutral-400">+</span>
                              <span>
                                Outros custos:{' '}
                                <strong className="text-neutral-900 dark:text-white">
                                  {formatarMoedaBRL(outrosCustosTotalCalculado)}
                                </strong>
                              </span>
                            </>
                          )}
                        </div>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          = {formatarMoedaBRL(valorTotalCalculado)}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl">
                    <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={exibirProdutoPublico}
                        onChange={(e) => setExibirProdutoPublico(e.target.checked)}
                        className="rounded bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                      />
                      <span>Exibir produto, parcelas e valor total na página pública do agendamento</span>
                    </label>
                  </div>
                </div>

                {/* Campo Obrigatório de Local */}
                <div className="space-y-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-orange-500" />
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Campo de Local / Direcionamento (Escola, Bairro, Unidade...)
                      </h4>
                    </div>
                    <span className="text-[11px] font-semibold text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-900/50 px-2 py-0.5 rounded-md">
                      Sempre obrigatório no agendamento
                    </span>
                  </div>

                  <div className="p-4 bg-orange-50/50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-900/50 rounded-xl space-y-3">
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          Nome do campo exibido ao participante *
                        </label>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[10px] text-neutral-400">Atalhos:</span>
                          {['Bairro', 'Escola', 'Unidade', 'Cidade', 'Empresa'].map((atalho) => (
                            <button
                              key={atalho}
                              type="button"
                              onClick={() => setLabelLocal(atalho)}
                              className="px-2 py-0.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:border-orange-500 rounded text-[10px] font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              {atalho}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        required
                        value={labelLocal}
                        onChange={(e) => setLabelLocal(e.target.value)}
                        placeholder="Ex: Bairro, Escola, Unidade ou Local de Origem"
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                          Opções pré-definidas da lista suspensa (opcional — só para o lead marcar)
                        </label>
                        {localOpcoes.length > 0 && (
                          <span className="text-[11px] font-mono font-semibold text-orange-700 dark:text-orange-300">
                            {localOpcoes.length} {localOpcoes.length === 1 ? 'opção' : 'opções'} na lista
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={novaLocalOpcao}
                          onChange={(e) => setNovaLocalOpcao(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddLocalOpcao();
                            }
                          }}
                          placeholder="Digite uma opção (ex: Colégio Municipal Prefeito Luiz Amaral) e clique em Adicionar"
                          className="flex-1 px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                        />
                        <button
                          type="button"
                          onClick={handleAddLocalOpcao}
                          disabled={!novaLocalOpcao.trim()}
                          className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Adicionar</span>
                        </button>
                      </div>

                      {localOpcoes.length > 0 ? (
                        <div className="bg-white dark:bg-neutral-900 border border-orange-200/80 dark:border-orange-900/50 rounded-xl divide-y divide-neutral-100 dark:divide-neutral-800 max-h-52 overflow-y-auto">
                          {localOpcoes.map((opcao, idx) => (
                            <div
                              key={`${opcao}-${idx}`}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="w-5 h-5 rounded-md bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                  {idx + 1}
                                </span>
                                <span className="text-neutral-800 dark:text-neutral-100 font-medium truncate">
                                  {opcao}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveLocalOpcao(idx, 'up')}
                                  title="Mover para cima"
                                  className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === localOpcoes.length - 1}
                                  onClick={() => handleMoveLocalOpcao(idx, 'down')}
                                  title="Mover para baixo"
                                  className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveLocalOpcao(idx)}
                                  title="Remover opção"
                                  className="p-1 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          Nenhuma opção na lista. Deixe vazio caso queira que o lead digite livremente, ou adicione as opções acima para exibir uma lista suspensa fechada.
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Confirmação & Cancelamento */}
                <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Confirmação e Cancelamento
                  </h4>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Mensagem de Confirmação Exibida ao Cliente
                    </label>
                    <textarea
                      rows={4}
                      value={mensagemConfirmacao}
                      onChange={(e) => setMensagemConfirmacao(e.target.value)}
                      className="w-full min-h-[100px] px-3 py-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 resize-y leading-relaxed"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permiteCancelamento}
                        onChange={(e) => setPermiteCancelamento(e.target.checked)}
                        className="rounded bg-neutral-100 dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                      />
                      <span>Permitir cancelamento/remarcação pelo cliente</span>
                    </label>

                    {permiteCancelamento && (
                      <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span>com até</span>
                        <input
                          type="number"
                          min={1}
                          max={72}
                          value={horasAntecedencia}
                          onChange={(e) => setHorasAntecedencia(Number(e.target.value))}
                          className="w-16 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs text-neutral-900 dark:text-white font-mono"
                        />
                        <span>horas de antecedência</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* =============================================================== */}
            {/* ABA 2: DISPONIBILIDADE, DIAS SELECIONÁVEIS & HORÁRIOS POR DIA   */}
            {/* =============================================================== */}
            {activeTab === 'disponibilidade' && (
              <div className="space-y-6">
                {/* Período e Modalidade de Datas */}
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Recorrência, Período &amp; Dias Ativos
                    </h4>
                    <div className="flex items-center gap-3 text-xs">
                      <label className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                        <span>Duração (min):</span>
                        <input
                          type="number"
                          min={5}
                          max={480}
                          value={duracaoMinutos}
                          onChange={(e) => setDuracaoMinutos(Number(e.target.value))}
                          className="w-16 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono text-neutral-900 dark:text-white"
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-300">
                        <span>Intervalo (min):</span>
                        <input
                          type="number"
                          min={0}
                          max={120}
                          value={intervaloMinutos}
                          onChange={(e) => setIntervaloMinutos(Number(e.target.value))}
                          className="w-16 px-2 py-1 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono text-neutral-900 dark:text-white"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModoDatas('SEMANAL');
                        setFormErro(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        modoDatas === 'SEMANAL'
                          ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-900 dark:text-orange-100 shadow-xs'
                          : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Repeat className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span>Semanal</span>
                      </div>
                      <p className="text-[11px] opacity-75 mt-1 leading-snug">
                        Datas daquela semana conforme dias marcados.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModoDatas('MENSAL');
                        setFormErro(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        modoDatas === 'MENSAL'
                          ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-900 dark:text-orange-100 shadow-xs'
                          : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Calendar className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span>Mensal</span>
                      </div>
                      <p className="text-[11px] opacity-75 mt-1 leading-snug">
                        Datas do mês inteiro separadas por semana.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModoDatas('TOTAL');
                        setFormErro(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        modoDatas === 'TOTAL'
                          ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-900 dark:text-orange-100 shadow-xs'
                          : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Repeat className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span>Total (Anual)</span>
                      </div>
                      <p className="text-[11px] opacity-75 mt-1 leading-snug">
                        Agenda recorrente durante todo o ano.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setModoDatas('DATAS_ESPECIFICAS');
                        setFormErro(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        modoDatas === 'DATAS_ESPECIFICAS'
                          ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-500 text-orange-900 dark:text-orange-100 shadow-xs'
                          : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <CalendarDays className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                        <span>Datas Específicas</span>
                      </div>
                      <p className="text-[11px] opacity-75 mt-1 leading-snug">
                        Datas avulsas escolhidas no calendário.
                      </p>
                    </button>
                  </div>

                  {modoDatas === 'DATAS_ESPECIFICAS' ? (
                    <div className="p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[180px]">
                          <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                            Adicionar Data Distinta
                          </label>
                          <input
                            type="date"
                            value={novaDataEspecifica}
                            onChange={(e) => setNovaDataEspecifica(e.target.value)}
                            className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddDataEspecifica}
                          className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Adicionar Data</span>
                        </button>
                      </div>

                      {datasEspecificas.length === 0 ? (
                        <p className="text-xs text-neutral-500 dark:text-neutral-400">
                          Nenhuma data adicionada ainda.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {datasEspecificas.map((iso) => {
                            const abrev = obterDiaSemanaAbrev(iso);
                            return (
                              <span
                                key={iso}
                                className="inline-flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-800 dark:text-neutral-200"
                              >
                                <span>{formatarDataBR(iso)}</span>
                                <span className="text-[10px] text-orange-600 dark:text-orange-400 font-sans font-semibold">
                                  {DIAS_SEMANA_MAP[abrev]?.split('-')[0] || abrev}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDataEspecifica(iso)}
                                  className="text-neutral-400 hover:text-rose-500 cursor-pointer"
                                  title="Remover data"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      {diasEspSemSlot.length > 0 && (
                        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Atenção: você adicionou datas de{' '}
                            <strong>
                              {diasEspSemSlot
                                .map((d) => DIAS_SEMANA_MAP[d]?.split('-')[0] || d)
                                .join(', ')}
                            </strong>
                            , mas os horários ativos abaixo ainda não estão marcados para esses dias.
                          </span>
                          <button
                            type="button"
                            onClick={handleAplicarNosDiasDasDatasEspecificas}
                            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-md text-[11px] font-semibold cursor-pointer"
                          >
                            Liberar horários nestes dias
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                            Data Inicial (a partir de)
                          </label>
                          <input
                            type="date"
                            required
                            value={dataInicio}
                            onChange={(e) => setDataInicio(e.target.value)}
                            className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                          />
                        </div>

                        {modoDatas === 'PERIODO' ? (
                          <div>
                            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                              Data Final
                            </label>
                            <input
                              type="date"
                              required
                              value={dataFim}
                              onChange={(e) => setDataFim(e.target.value)}
                              className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 font-mono"
                            />
                          </div>
                        ) : (
                          <div className="flex flex-col justify-end">
                            <div className="px-3 py-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                              <Repeat className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              <span>Sem data final — ativo continuamente até você pausar</span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300">
                            1º Passo — Quais dias da semana este evento atende?
                          </label>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => applyDiasAtivosPreset(['SEG', 'TER'])}
                              className="px-2 py-0.5 bg-neutral-100 hover:bg-orange-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[10px] rounded text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              Seg e Ter
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDiasAtivosPreset(['TER', 'QUI'])}
                              className="px-2 py-0.5 bg-neutral-100 hover:bg-orange-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[10px] rounded text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              Ter e Qui
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDiasAtivosPreset(['SEG', 'QUA', 'SEX'])}
                              className="px-2 py-0.5 bg-neutral-100 hover:bg-orange-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[10px] rounded text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              Seg, Qua e Sex
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDiasAtivosPreset(['SEG', 'TER', 'QUA', 'QUI', 'SEX'])}
                              className="px-2 py-0.5 bg-neutral-100 hover:bg-orange-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-[10px] rounded text-neutral-700 dark:text-neutral-300 cursor-pointer"
                            >
                              Seg a Sex
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDiasAtivosPreset([])}
                              className="px-2 py-0.5 bg-neutral-100 hover:bg-rose-100 dark:bg-neutral-800 dark:hover:bg-rose-950 text-[10px] rounded text-neutral-600 dark:text-neutral-400 cursor-pointer"
                            >
                              Limpar
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {DIAS_SEMANA_OPCOES.map((d) => {
                            const sel = diasSemana.includes(d.id);
                            return (
                              <button
                                type="button"
                                key={d.id}
                                onClick={() => toggleDiaSemana(d.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                                  sel
                                    ? 'bg-orange-600 text-white font-semibold shadow-xs'
                                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                                }`}
                              >
                                {d.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {/* Horários Selecionáveis por Dia da Semana */}
                <div className="space-y-4 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        2º Passo — Horários por Dia da Semana (Personalizável por Dia)
                      </h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Escolha um dia abaixo para definir horários exclusivos (ex: Segunda de 10h às 12h, Terça de 14h às 16h).
                      </p>
                    </div>
                    <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                      {horarios.length} horário{horarios.length !== 1 ? 's' : ''} no total
                    </span>
                  </div>

                  {/* Filtro de Dia da Semana para Montagem da Grade */}
                  <div className="flex flex-wrap items-center gap-1.5 p-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                    <button
                      type="button"
                      onClick={() => handleSelectDiaFiltro('TODOS')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        diaFiltroHorario === 'TODOS'
                          ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900'
                          : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800'
                      }`}
                    >
                      Todos ({horarios.length})
                    </button>

                    {(diasVisiveisAgenda.length > 0 ? diasVisiveisAgenda : DIAS_SEMANA_OPCOES).map((d) => {
                      const countDia = horarios.filter((h) => h.dias_aplicaveis.includes(d.id)).length;
                      const isSel = diaFiltroHorario === d.id;
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => handleSelectDiaFiltro(d.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                            isSel
                              ? 'bg-orange-600 text-white font-semibold shadow-xs'
                              : countDia === 0
                              ? 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                              : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 hover:border-orange-500'
                          }`}
                        >
                          <span>{d.label}</span>
                          <span
                            className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                              isSel
                                ? 'bg-orange-700 text-white'
                                : countDia === 0
                                ? 'bg-rose-200/70 dark:bg-rose-900 text-rose-800 dark:text-rose-200'
                                : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                            }`}
                          >
                            {countDia}
                          </span>
                        </button>
                      );
                    })}

                    {diaFiltroHorario !== 'TODOS' && (
                      <button
                        type="button"
                        onClick={() => handleCopiarHorariosParaOutrosDias(diaFiltroHorario)}
                        title="Aplicar todos os horários deste dia para os outros dias ativos"
                        className="ml-auto px-2.5 py-1.5 bg-neutral-200/70 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 rounded-lg text-[11px] font-medium text-neutral-700 dark:text-neutral-200 flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copiar para outros dias</span>
                      </button>
                    )}
                  </div>

                  {/* Lista dos Horários Filtrados com Seleção de Dias Inline */}
                  {horariosExibidos.length === 0 ? (
                    <div className="p-5 text-center bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-500 dark:text-neutral-400">
                      {diaFiltroHorario === 'TODOS'
                        ? 'Nenhum horário configurado ainda. Adicione abaixo.'
                        : `Nenhum horário cadastrado especificamente para ${
                            DIAS_SEMANA_MAP[diaFiltroHorario] || diaFiltroHorario
                          }. Adicione um horário abaixo!`}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {horariosExibidos.map((h) => {
                        const slotAtivo = h.ativo !== false;
                        return (
                        <div
                          key={h.id_horario}
                          className={`p-3 border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-opacity ${
                            slotAtivo
                              ? 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                              : 'bg-neutral-100/70 dark:bg-neutral-950/40 border-neutral-200/60 dark:border-neutral-800/60 opacity-60'
                          }`}
                        >
                          <div className="flex flex-wrap items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={slotAtivo}
                              onChange={() => handleToggleSlotAtivo(h.id_horario)}
                              title={slotAtivo ? 'Horário ativo (desmarque para pausar)' : 'Horário pausado (marque para ativar)'}
                              className="rounded border-neutral-300 dark:border-neutral-700 accent-orange-600 cursor-pointer"
                            />
                            <Clock className="w-4 h-4 text-orange-500 shrink-0" />
                            <input
                              type="time"
                              value={h.hora_inicio}
                              onChange={(e) => handleUpdateSlotField(h.id_horario, 'hora_inicio', e.target.value)}
                              className="px-2 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono font-semibold text-neutral-900 dark:text-white"
                            />
                            <span className="text-xs text-neutral-400">às</span>
                            <input
                              type="time"
                              value={h.hora_fim}
                              onChange={(e) => handleUpdateSlotField(h.id_horario, 'hora_fim', e.target.value)}
                              className="px-2 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono font-semibold text-neutral-900 dark:text-white"
                            />
                            <div className="flex items-center gap-1 ml-1">
                              <span className="text-[11px] text-neutral-500">Vagas:</span>
                              <input
                                type="number"
                                min={1}
                                max={99}
                                value={h.capacidade}
                                onChange={(e) => handleUpdateSlotField(h.id_horario, 'capacidade', e.target.value)}
                                className="w-14 px-2 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded text-xs font-mono text-neutral-900 dark:text-white"
                              />
                            </div>
                          </div>

                          {/* Dias em que este horário roda */}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {(modoDatas === 'DATAS_ESPECIFICAS' ? DIAS_SEMANA_OPCOES : DIAS_SEMANA_OPCOES).map(
                                (d) => {
                                  const dayActiveInEvent =
                                    modoDatas === 'DATAS_ESPECIFICAS' || diasSemana.includes(d.id);
                                  const checked = h.dias_aplicaveis.includes(d.id);
                                  if (!dayActiveInEvent && !checked) return null;
                                  return (
                                    <button
                                      key={d.id}
                                      type="button"
                                      onClick={() => handleToggleDiaSlot(h.id_horario, d.id)}
                                      className={`px-2 py-1 rounded text-[10px] font-semibold transition-colors cursor-pointer ${
                                        checked
                                          ? 'bg-orange-600 text-white'
                                          : 'bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 hover:border-orange-500'
                                      }`}
                                      title={`Ativar/desativar este horário na ${d.label}`}
                                    >
                                      {d.curto}
                                    </button>
                                  );
                                }
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveHorario(h.id_horario)}
                              title={
                                diaFiltroHorario !== 'TODOS' && h.dias_aplicaveis.length > 1
                                  ? `Remover apenas de ${DIAS_SEMANA_MAP[diaFiltroHorario]}`
                                  : 'Excluir horário'
                              }
                              className="p-1.5 text-neutral-400 hover:text-rose-500 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Adicionar Novo Horário Selecionando os Dias */}
                  <div className="p-4 bg-neutral-50 dark:bg-neutral-950/70 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">De:</span>
                        <input
                          type="time"
                          value={novoInicio}
                          onChange={(e) => setNovoInicio(e.target.value)}
                          className="px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white font-mono"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">Até:</span>
                        <input
                          type="time"
                          value={novoFim}
                          onChange={(e) => setNovoFim(e.target.value)}
                          className="px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white font-mono"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs text-neutral-500 dark:text-neutral-400">Vagas:</span>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={novaCapacidade}
                          onChange={(e) => setNovaCapacidade(Number(e.target.value))}
                          className="w-16 px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white font-mono"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleAddHorario}
                        className="ml-auto px-4 py-1.5 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Adicionar Horário</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-neutral-200/70 dark:border-neutral-800/70">
                      <span className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                        Aplicar este novo horário em:
                      </span>
                      {DIAS_SEMANA_OPCOES.map((d) => {
                        const checked = diasNovoHorario.includes(d.id);
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => toggleDiaNovoHorario(d.id)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                              checked
                                ? 'bg-orange-600 text-white'
                                : 'bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 hover:border-orange-500'
                            }`}
                          >
                            {d.curto}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Resumo Visual da Grade Semanal */}
                  {diasVisiveisAgenda.length > 0 && (
                    <div className="p-3.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Resumo da Agenda por Dia
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {diasVisiveisAgenda.map((d) => {
                          const slotsDia = horarios
                            .filter((h) => h.dias_aplicaveis.includes(d.id))
                            .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
                          return (
                            <div
                              key={d.id}
                              onClick={() => handleSelectDiaFiltro(d.id)}
                              className={`p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                slotsDia.length === 0
                                  ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/50'
                                  : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 hover:border-orange-400'
                              }`}
                            >
                              <div className="flex items-center justify-between font-semibold text-neutral-900 dark:text-white mb-1">
                                <span>{d.label}</span>
                                <span className="text-[10px] font-mono text-neutral-500">
                                  {slotsDia.length} faixa{slotsDia.length !== 1 ? 's' : ''}
                                </span>
                              </div>
                              {slotsDia.length === 0 ? (
                                <p className="text-[11px] text-rose-600 dark:text-rose-400">
                                  Sem horário definido (clique para adicionar)
                                </p>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {slotsDia.map((s) => (
                                    <span
                                      key={s.id_horario}
                                      className="px-1.5 py-0.5 rounded bg-orange-500/10 text-orange-700 dark:text-orange-300 font-mono text-[10px]"
                                    >
                                      {s.hora_inicio}–{s.hora_fim} ({s.capacidade}v)
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Bloqueios Pontuais (Somente ao editar evento existente) */}
                {isEditing && (
                  <div className="space-y-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Bloqueios Pontuais em Datas Específicas
                      </h4>
                      <span className="text-[11px] font-mono text-neutral-400">
                        {bloqueiosDoEvento.length} bloqueio(s) ativo(s)
                      </span>
                    </div>

                    <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl flex flex-wrap items-end gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                          Data do Bloqueio
                        </label>
                        <input
                          type="date"
                          value={bloqueioData}
                          onChange={(e) => setBloqueioData(e.target.value)}
                          className="px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white"
                        />
                      </div>
                      <div className="flex-1 min-w-[180px]">
                        <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                          Motivo (opcional)
                        </label>
                        <input
                          type="text"
                          value={bloqueioMotivo}
                          onChange={(e) => setBloqueioMotivo(e.target.value)}
                          placeholder="Ex: Feriado, Reunião interna..."
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleBloqueioData('ALL_DAY')}
                        className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Bloquear / Desbloquear Dia Todo</span>
                      </button>
                    </div>

                    {bloqueiosDoEvento.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {bloqueiosDoEvento.map((b) => (
                          <span
                            key={b.id_bloqueio}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300"
                          >
                            <span className="font-mono font-semibold">{formatarDataBR(b.data)}</span>
                            <span>{b.hora_inicio === 'ALL_DAY' ? '(Dia todo)' : b.hora_inicio}</span>
                            {b.motivo && <span className="opacity-75">· {b.motivo}</span>}
                            <button
                              type="button"
                              onClick={() => {
                                storage.toggleSlotBlock(b.id_evento, b.data, b.hora_inicio, b.motivo);
                                setBloqueioTick((t) => t + 1);
                              }}
                              title="Desbloquear"
                              className="text-amber-700 dark:text-amber-300 hover:text-rose-500 cursor-pointer"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* =============================================================== */}
            {/* ABA 3: FORMULÁRIO EXCLUSIVO DESTE EVENTO                        */}
            {/* =============================================================== */}
            {activeTab === 'formulario' && (
              <div className="space-y-5">
                <div className="p-3.5 bg-orange-50/70 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-900/50 rounded-xl flex items-start gap-2.5 text-xs text-orange-900 dark:text-orange-200">
                  <FileSpreadsheet className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">
                      Perguntas exclusivas de &quot;{nome.trim() || 'Novo Evento'}&quot;
                    </p>
                    <p className="text-[11px] opacity-85 mt-0.5">
                      As perguntas adicionadas aqui aparecem somente na página pública deste evento, sem afetar outros eventos.
                    </p>
                  </div>
                </div>

                {/* Campos Padrão Fixos */}
                <div className="p-3.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    Campos Padrão (Sempre Coletados)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                    <div className="p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-between">
                      <span className="font-semibold">Nome Completo</span>
                      <span className="text-[10px] text-rose-500">* Obrig.</span>
                    </div>
                    <div className="p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-between">
                      <span className="font-semibold">WhatsApp</span>
                      <span className="text-[10px] text-rose-500">* Obrig.</span>
                    </div>
                    <div className="p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-between">
                      <span className="font-semibold">E-mail</span>
                      <span className="text-[10px] text-neutral-400">Opcional</span>
                    </div>
                    <div className="p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-lg flex items-center justify-between">
                      <span className="font-semibold truncate">{labelLocal || 'Local'}</span>
                      <span className="text-[10px] text-rose-500 shrink-0">* Obrig.</span>
                    </div>
                  </div>
                </div>

                {/* Construtor Inline de Perguntas */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 p-4 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-3 h-fit">
                    <div className="flex items-center gap-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      <Plus className="w-4 h-4 text-orange-500" />
                      <span>Adicionar Pergunta a Este Evento</span>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Pergunta / Rótulo *
                      </label>
                      <input
                        type="text"
                        value={novoCampoLabel}
                        onChange={(e) => setNovoCampoLabel(e.target.value)}
                        placeholder="Ex: Nome completo do aluno ganhador"
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Tipo de Resposta
                      </label>
                      <select
                        value={novoCampoTipo}
                        onChange={(e) => setNovoCampoTipo(e.target.value as TipoCampoFormulario)}
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      >
                        {TIPOS_CAMPOS.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label} ({t.desc})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                        Texto de Ajuda (Placeholder)
                      </label>
                      <input
                        type="text"
                        value={novoCampoPlaceholder}
                        onChange={(e) => setNovoCampoPlaceholder(e.target.value)}
                        placeholder="Ex: Digite aqui..."
                        className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                      />
                    </div>

                    {(novoCampoTipo === 'SELECAO_UNICA' || novoCampoTipo === 'SELECAO_MULTIPLA') && (
                      <div>
                        <label className="block text-[11px] font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                          Opções (uma por linha) *
                        </label>
                        <textarea
                          rows={3}
                          value={novoCampoOpcoes}
                          onChange={(e) => setNovoCampoOpcoes(e.target.value)}
                          placeholder={'Opção A\nOpção B\nOpção C'}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={novoCampoObrigatorio}
                        onChange={(e) => setNovoCampoObrigatorio(e.target.checked)}
                        className="rounded bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                      />
                      <span>Preenchimento obrigatório</span>
                    </label>

                    <button
                      type="button"
                      onClick={handleAddCampoFormulario}
                      className="w-full py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Adicionar Pergunta</span>
                    </button>
                  </div>

                  {/* Lista das Perguntas do Evento */}
                  <div className="lg:col-span-7 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                        Perguntas Adicionais deste Evento
                      </span>
                      <span className="font-mono text-neutral-500">
                        {camposFormulario.length} campo{camposFormulario.length !== 1 ? 's' : ''}
                      </span>
                    </div>

                    {camposFormulario.length === 0 ? (
                      <div className="p-8 text-center bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-500 dark:text-neutral-400">
                        Nenhuma pergunta extra adicionada para este evento. O participante preencherá apenas os campos padrão acima.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {camposFormulario.map((campo, idx) => {
                          const isEditingCampo = editingCampoId === campo.id_campo;
                          return (
                            <div
                              key={campo.id_campo}
                              className={`p-3 rounded-xl border transition-all ${
                                campo.ativo
                                  ? 'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                                  : 'bg-neutral-50 dark:bg-neutral-950/40 border-neutral-200 dark:border-neutral-800/50 opacity-75'
                              }`}
                            >
                              {isEditingCampo ? (
                                <div className="space-y-2.5">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <div>
                                      <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                                        Pergunta / Rótulo *
                                      </label>
                                      <input
                                        type="text"
                                        value={editCampoLabel}
                                        onChange={(e) => setEditCampoLabel(e.target.value)}
                                        className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                                      />
                                    </div>
                                    <div>
                                      <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                                        Tipo de Resposta
                                      </label>
                                      <select
                                        value={editCampoTipo}
                                        onChange={(e) => setEditCampoTipo(e.target.value as TipoCampoFormulario)}
                                        className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                                      >
                                        {TIPOS_CAMPOS.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                                      Placeholder (Opcional)
                                    </label>
                                    <input
                                      type="text"
                                      value={editCampoPlaceholder}
                                      onChange={(e) => setEditCampoPlaceholder(e.target.value)}
                                      className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                                    />
                                  </div>

                                  {(editCampoTipo === 'SELECAO_UNICA' || editCampoTipo === 'SELECAO_MULTIPLA') && (
                                    <div>
                                      <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                                        Opções (Uma por linha) *
                                      </label>
                                      <textarea
                                        rows={3}
                                        value={editCampoOpcoes}
                                        onChange={(e) => setEditCampoOpcoes(e.target.value)}
                                        className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                                      />
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                    <label className="flex items-center gap-1.5 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={editCampoObrigatorio}
                                        onChange={(e) => setEditCampoObrigatorio(e.target.checked)}
                                        className="rounded border-neutral-300 dark:border-neutral-700 accent-orange-600"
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
                                <div className="flex items-center justify-between gap-3">
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="text-xs font-mono text-neutral-400">{idx + 1}.</span>
                                      <span className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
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
                                        title="Clique para alternar obrigatório/opcional"
                                      >
                                        {campo.obrigatorio ? '* Obrigatório' : 'Opcional'}
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                                      <span className="font-mono text-orange-600 dark:text-orange-400">
                                        {campo.tipo}
                                      </span>
                                      {campo.opcoes && campo.opcoes.length > 0 && (
                                        <span>· {campo.opcoes.join(', ')}</span>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => handleStartEditCampo(campo)}
                                      className="p-1 text-neutral-400 hover:text-orange-600 dark:hover:text-orange-400 rounded cursor-pointer"
                                      title="Editar pergunta"
                                    >
                                      <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => handleMoveCampo(idx, 'up')}
                                      className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 rounded cursor-pointer"
                                      title="Mover para cima"
                                    >
                                      <ArrowUp className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === camposFormulario.length - 1}
                                      onClick={() => handleMoveCampo(idx, 'down')}
                                      className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white disabled:opacity-30 rounded cursor-pointer"
                                      title="Mover para baixo"
                                    >
                                      <ArrowDown className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleCampoAtivo(campo.id_campo)}
                                      className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white rounded cursor-pointer"
                                      title={campo.ativo ? 'Desativar' : 'Ativar'}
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
                                      className="p-1 text-neutral-400 hover:text-rose-500 rounded cursor-pointer"
                                      title="Excluir pergunta"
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
                  </div>
                </div>
              </div>
            )}

            {/* =============================================================== */}
            {/* ABA 4: PÁGINA PÚBLICA & LISTA DE ESPERA                         */}
            {/* =============================================================== */}
            {activeTab === 'publico' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-orange-500" />
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      Página Pública &amp; Lista de Espera
                    </h4>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={agendaPublicaAtiva && status === 'PUBLICADO'}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAgendaPublicaAtiva(checked);
                        if (checked && status !== 'PUBLICADO') {
                          setStatus('PUBLICADO');
                        }
                      }}
                      className="rounded bg-neutral-100 dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                    />
                    <span>Agendamentos abertos na Landing Page</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                      Motivo / Aviso quando indisponível ou sem vagas
                    </label>
                    <select
                      value={motivoIndisponivel}
                      onChange={(e) => setMotivoIndisponivel(e.target.value as MotivoIndisponivelEvento)}
                      className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                    >
                      <option value="AGENDA_FECHADA">Agenda Fechada (Aguardando reabertura)</option>
                      <option value="ENCERRADO">Evento Finalizado / Encerrado</option>
                      <option value="SEM_VAGAS">Acabaram as Vagas (Turma Lotada)</option>
                      <option value="PERSONALIZADO">Mensagem Personalizada</option>
                    </select>
                  </div>

                  <div className="flex items-end pb-1.5">
                    <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={permitirListaEspera}
                        onChange={(e) => setPermitirListaEspera(e.target.checked)}
                        className="rounded bg-neutral-100 dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-orange-600 focus:ring-0"
                      />
                      <span>Permitir cadastro na lista de espera (avise-me quando abrir)</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Mensagem exibida ao visitante quando o evento estiver indisponível
                  </label>
                  <textarea
                    rows={4}
                    value={mensagemIndisponivel}
                    onChange={(e) => setMensagemIndisponivel(e.target.value)}
                    placeholder={storage.getDefaultMensagemIndisponivel(motivoIndisponivel)}
                    className="w-full min-h-[104px] px-3 py-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 resize-y leading-relaxed"
                  />
                </div>
              </div>
            )}

          </div>

          {formErro && (
            <div className="px-6 py-2.5 bg-rose-50 dark:bg-rose-950/70 border-t border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-center gap-2 shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{formErro}</span>
            </div>
          )}

          {/* Modal Footer */}
          <div className="px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-[11px] text-neutral-500">
              <span>
                {horarios.length} horário{horarios.length !== 1 ? 's' : ''} · {camposFormulario.length} pergunta
                {camposFormulario.length !== 1 ? 's' : ''} exclusiva{camposFormulario.length !== 1 ? 's' : ''}
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-neutral-200 hover:bg-neutral-300 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg text-xs font-medium transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-xs font-semibold shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isEditing ? 'Salvar Alterações' : 'Criar Evento'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>

      {pendingSavePayload && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                  Confirmar alterações no evento?
                </h4>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Você está prestes a atualizar o evento "{pendingSavePayload.evento.nome}". Deseja salvar essas alterações?
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPendingSavePayload(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  storage.saveEvento(
                    pendingSavePayload.evento,
                    pendingSavePayload.horarios,
                    pendingSavePayload.campos
                  );
                  setPendingSavePayload(null);
                  onSaved();
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-orange-600 hover:bg-orange-500 cursor-pointer"
              >
                Confirmar e Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
