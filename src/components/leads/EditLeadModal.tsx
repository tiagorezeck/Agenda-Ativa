import React, { useMemo, useState } from 'react';
import { storage } from '../../services/storageService';
import {
  AgendamentoEntity,
  CampoFormularioEntity,
  LeadEntity,
  StatusClienteLead
} from '../../types/database';
import {
  aplicarMascaraTelefoneBR,
  formatarDataBR,
  formatarTelefoneBR,
  isEmailValido,
  isTelefoneBRValido,
  normalizarDataIso,
  normalizarHoraHHMM,
  normalizarWhatsApp,
  sanitizarEmailInput
} from '../../utils/formatters';
import { Check, FileSpreadsheet, X } from 'lucide-react';

interface EditLeadModalProps {
  lead: LeadEntity;
  onClose: () => void;
  onSaved?: (savedLead: LeadEntity) => void;
}

type QuestionItem = {
  id_campo: string;
  label: string;
  nome_campo: string;
  tipo: CampoFormularioEntity['tipo'];
  obrigatorio: boolean;
  placeholder?: string;
  opcoes?: string[];
  valorAtual: string;
  isLegacy?: boolean;
};

type QuestionGroup = {
  groupKey: string;
  idEvento: string;
  eventoNome: string;
  idAgendamento: string;
  agendamento?: AgendamentoEntity;
  campos: QuestionItem[];
};

const getRespostaKey = (idAgendamento: string, idCampo: string) =>
  `${idAgendamento || 'LEAD'}::${idCampo}`;

export const EditLeadModal: React.FC<EditLeadModalProps> = ({
  lead,
  onClose,
  onSaved
}) => {
  const db = storage.getDatabase();

  const agendamentosDoLead = useMemo(() => {
    return db.agendamentos
      .filter((a) => a.id_lead === lead.id_lead)
      .sort((a, b) => {
        const keyA = `${normalizarDataIso(a.data_agendamento)} ${normalizarHoraHHMM(a.hora_inicio)}`;
        const keyB = `${normalizarDataIso(b.data_agendamento)} ${normalizarHoraHHMM(b.hora_inicio)}`;
        return keyB.localeCompare(keyA);
      });
  }, [db.agendamentos, lead.id_lead]);

  const buildGroups = (origemEventoOverride?: string): QuestionGroup[] => {
    const groups: QuestionGroup[] = [];
    const coveredRespostaIds = new Set<string>();
    const agdIdsSet = new Set(agendamentosDoLead.map((a) => a.id_agendamento));
    const allLeadRespostas = db.respostas.filter(
      (r) =>
        r.id_lead === lead.id_lead ||
        (r.id_agendamento && agdIdsSet.has(r.id_agendamento))
    );

    const eventosComAgendamento = new Set<string>();

    for (const agd of agendamentosDoLead) {
      eventosComAgendamento.add(agd.id_evento);
      const ev = db.eventos.find((e) => e.id_evento === agd.id_evento);
      const activeCampos = db.campos_formulario
        .filter((c) => c.id_evento === agd.id_evento && c.ativo)
        .sort((a, b) => a.ordem - b.ordem);

      const seenCampoIds = new Set<string>();
      const campos: QuestionItem[] = [];

      for (const c of activeCampos) {
        seenCampoIds.add(c.id_campo);
        const exactResp = allLeadRespostas.find(
          (r) => r.id_agendamento === agd.id_agendamento && r.id_campo === c.id_campo
        );
        const legacyResp = !exactResp
          ? allLeadRespostas.find(
              (r) =>
                r.id_lead === lead.id_lead &&
                !r.id_agendamento &&
                r.id_campo === c.id_campo
            )
          : undefined;
        const matched = exactResp || legacyResp;
        if (matched) coveredRespostaIds.add(matched.id_resposta);
        campos.push({
          id_campo: c.id_campo,
          label: c.label,
          nome_campo: c.nome_campo,
          tipo: c.tipo,
          obrigatorio: c.obrigatorio,
          placeholder: c.placeholder,
          opcoes: c.opcoes,
          valorAtual: (matched?.valor || '').trim()
        });
      }

      for (const r of allLeadRespostas) {
        if (r.id_agendamento === agd.id_agendamento && !seenCampoIds.has(r.id_campo)) {
          seenCampoIds.add(r.id_campo);
          coveredRespostaIds.add(r.id_resposta);
          const campoDef = db.campos_formulario.find((c) => c.id_campo === r.id_campo);
          campos.push({
            id_campo: r.id_campo,
            label: campoDef?.label || r.id_campo,
            nome_campo: campoDef?.nome_campo || r.id_campo,
            tipo: campoDef?.tipo || 'TEXTO_CURTO',
            obrigatorio: Boolean(campoDef?.obrigatorio),
            placeholder: campoDef?.placeholder,
            opcoes: campoDef?.opcoes,
            valorAtual: (r.valor || '').trim(),
            isLegacy: true
          });
        }
      }

      groups.push({
        groupKey: `agd-${agd.id_agendamento}`,
        idEvento: agd.id_evento,
        eventoNome: ev?.nome || 'Evento',
        idAgendamento: agd.id_agendamento,
        agendamento: agd,
        campos
      });
    }

    const origemId =
      origemEventoOverride !== undefined
        ? origemEventoOverride
        : lead.origem_primeiro_evento;

    if (origemId && !eventosComAgendamento.has(origemId)) {
      const ev = db.eventos.find((e) => e.id_evento === origemId);
      const activeCampos = db.campos_formulario
        .filter((c) => c.id_evento === origemId && c.ativo)
        .sort((a, b) => a.ordem - b.ordem);
      const campos: QuestionItem[] = activeCampos.map((c) => {
        const matched = allLeadRespostas.find(
          (r) =>
            r.id_lead === lead.id_lead &&
            !r.id_agendamento &&
            r.id_campo === c.id_campo
        );
        if (matched) coveredRespostaIds.add(matched.id_resposta);
        return {
          id_campo: c.id_campo,
          label: c.label,
          nome_campo: c.nome_campo,
          tipo: c.tipo,
          obrigatorio: c.obrigatorio,
          placeholder: c.placeholder,
          opcoes: c.opcoes,
          valorAtual: (matched?.valor || '').trim()
        };
      });

      if (ev || campos.length > 0) {
        groups.push({
          groupKey: `ev-${origemId}`,
          idEvento: origemId,
          eventoNome: ev?.nome || 'Evento Vinculado',
          idAgendamento: '',
          campos
        });
      }
    }

    const orphanRespostas = allLeadRespostas.filter(
      (r) => !coveredRespostaIds.has(r.id_resposta)
    );
    if (orphanRespostas.length > 0) {
      const orphanCampos: QuestionItem[] = [];
      const seenOrphan = new Set<string>();
      for (const r of orphanRespostas) {
        const key = getRespostaKey(r.id_agendamento || '', r.id_campo);
        if (seenOrphan.has(key)) continue;
        seenOrphan.add(key);
        const campoDef = db.campos_formulario.find((c) => c.id_campo === r.id_campo);
        orphanCampos.push({
          id_campo: r.id_campo,
          label: campoDef?.label || r.id_campo,
          nome_campo: campoDef?.nome_campo || r.id_campo,
          tipo: campoDef?.tipo || 'TEXTO_CURTO',
          obrigatorio: Boolean(campoDef?.obrigatorio),
          placeholder: campoDef?.placeholder,
          opcoes: campoDef?.opcoes,
          valorAtual: (r.valor || '').trim(),
          isLegacy: true
        });
      }
      if (orphanCampos.length > 0) {
        groups.push({
          groupKey: 'orphan-respostas',
          idEvento: '',
          eventoNome: 'Outras respostas registradas',
          idAgendamento: '',
          campos: orphanCampos
        });
      }
    }

    return groups;
  };

  const origemInicial =
    lead.origem_primeiro_evento || agendamentosDoLead[0]?.id_evento || '';
  const localInicial =
    (lead.local || lead.empresa || '').trim() ||
    agendamentosDoLead.find((a) => (a.local || '').trim())?.local?.trim() ||
    '';

  const [editNome, setEditNome] = useState(lead.nome || '');
  const [editWhatsapp, setEditWhatsapp] = useState(
    lead.whatsapp ? formatarTelefoneBR(lead.whatsapp) : ''
  );
  const [editEmail, setEditEmail] = useState(lead.email || '');
  const [editLocal, setEditLocal] = useState(localInicial);
  const [editOrigemEvento, setEditOrigemEvento] = useState(origemInicial);
  const [editStatusCliente, setEditStatusCliente] = useState<StatusClienteLead>(
    lead.status_cliente || 'LEAD'
  );
  const [editObservacoes, setEditObservacoes] = useState(lead.observacoes || '');
  const [editErro, setEditErro] = useState<string | null>(null);

  const [editRespostas, setEditRespostas] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    const groups = buildGroups(origemInicial);
    for (const grp of groups) {
      for (const c of grp.campos) {
        initial[getRespostaKey(grp.idAgendamento, c.id_campo)] = c.valorAtual;
      }
    }
    return initial;
  });

  const editQuestionGroups = useMemo(
    () => buildGroups(editOrigemEvento),
    [editOrigemEvento, agendamentosDoLead, db.campos_formulario, db.respostas, db.eventos]
  );

  const localOpcoesSugeridas = useMemo(() => {
    const set = new Set<string>();
    for (const ev of db.eventos) {
      if (Array.isArray(ev.local_opcoes)) {
        ev.local_opcoes.forEach((opt) => {
          const clean = String(opt || '').trim();
          if (clean) set.add(clean);
        });
      }
    }
    for (const l of db.leads) {
      const clean = (l.local || l.empresa || '').trim();
      if (clean) set.add(clean);
    }
    for (const a of db.agendamentos) {
      const clean = (a.local || '').trim();
      if (clean) set.add(clean);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [db.eventos, db.leads, db.agendamentos]);

  const handleChangeOrigemEvento = (novoEventoId: string) => {
    setEditOrigemEvento(novoEventoId);
    const groups = buildGroups(novoEventoId);
    setEditRespostas((prev) => {
      const next = { ...prev };
      for (const grp of groups) {
        for (const c of grp.campos) {
          const key = getRespostaKey(grp.idAgendamento, c.id_campo);
          if (!(key in next)) {
            next[key] = c.valorAtual;
          }
        }
      }
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setEditErro(null);

    if (!editNome.trim()) {
      setEditErro('Informe o nome do lead.');
      return;
    }

    if (!isTelefoneBRValido(editWhatsapp)) {
      setEditErro('Informe um WhatsApp válido no padrão (XX) XXXXX-XXXX.');
      return;
    }

    if (editEmail.trim() && !isEmailValido(editEmail)) {
      setEditErro('Informe um e-mail válido contendo @ (ex: seuemail@exemplo.com).');
      return;
    }

    const respostaEntries: Array<{ id_agendamento: string; id_campo: string; valor: string }> = [];
    for (const grp of editQuestionGroups) {
      for (const c of grp.campos) {
        const key = getRespostaKey(grp.idAgendamento, c.id_campo);
        respostaEntries.push({
          id_agendamento: grp.idAgendamento,
          id_campo: c.id_campo,
          valor: (editRespostas[key] ?? '').trim()
        });
      }
    }

    const leadAtualizado: LeadEntity = {
      ...lead,
      nome: editNome.trim(),
      whatsapp: normalizarWhatsApp(editWhatsapp),
      email: editEmail.trim().toLowerCase(),
      local: editLocal.trim() || undefined,
      origem_primeiro_evento: editOrigemEvento || lead.origem_primeiro_evento || '',
      status_cliente: editStatusCliente,
      observacoes: editObservacoes.trim(),
      atualizado_em: new Date().toISOString()
    };

    const saved = storage.updateLeadWithRespostas(leadAtualizado, respostaEntries);
    onSaved?.(saved || leadAtualizado);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl text-neutral-900 dark:text-neutral-100">
        <div className="px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div>
            <h4 className="text-sm font-bold">Editar Dados do Lead e Perguntas</h4>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              Corrija ou complete informações faltantes. Perguntas sem resposta podem ficar em branco.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar edição"
            className="p-1 text-neutral-400 hover:text-neutral-900 dark:hover:text-white rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1 text-xs">
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            {/* Dados Principais */}
            <div className="space-y-3">
              <h5 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Dados Principais
              </h5>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={editNome}
                  onChange={(e) => setEditNome(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    WhatsApp *
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    maxLength={15}
                    pattern="\(\d{2}\)\s?\d{4,5}-\d{4}"
                    title="Informe o WhatsApp no padrão (XX) XXXXX-XXXX"
                    placeholder="(11) 99999-9999"
                    value={editWhatsapp}
                    onChange={(e) => setEditWhatsapp(aplicarMascaraTelefoneBR(e.target.value))}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    inputMode="email"
                    pattern="[^@\s]+@[^@\s]+\.[^@\s]+"
                    title="Informe um e-mail válido contendo @"
                    placeholder="seuemail@exemplo.com"
                    value={editEmail}
                    onChange={(e) => setEditEmail(sanitizarEmailInput(e.target.value))}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Escola / Local (Escola, Bairro, Unidade)
                </label>
                <input
                  type="text"
                  list="crm-lead-edit-locais-list"
                  value={editLocal}
                  onChange={(e) => setEditLocal(e.target.value)}
                  placeholder="Deixe em branco ou selecione/digite..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
                {localOpcoesSugeridas.length > 0 && (
                  <datalist id="crm-lead-edit-locais-list">
                    {localOpcoesSugeridas.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Evento de Origem / Vinculado
                  </label>
                  <select
                    value={editOrigemEvento}
                    onChange={(e) => handleChangeOrigemEvento(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    <option value="">— Nenhum evento selecionado —</option>
                    {db.eventos.map((ev) => (
                      <option key={ev.id_evento} value={ev.id_evento}>
                        {ev.nome}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Status Comercial
                  </label>
                  <select
                    value={editStatusCliente}
                    onChange={(e) =>
                      setEditStatusCliente(e.target.value as StatusClienteLead)
                    }
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    <option value="LEAD">Lead (Em Prospecção / Funil)</option>
                    <option value="CLIENTE">Cliente (Já Comprou)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Observações Comerciais
                </label>
                <textarea
                  rows={2}
                  value={editObservacoes}
                  onChange={(e) => setEditObservacoes(e.target.value)}
                  placeholder="Anotações internas sobre este lead..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
              </div>
            </div>

            {/* Perguntas dos Eventos */}
            <div className="space-y-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
              <div>
                <h5 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-orange-500" />
                  <span>Perguntas dos Eventos</span>
                </h5>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Nenhuma pergunta abaixo é obrigatória na edição — deixe em branco as que ainda não foram respondidas para perguntar e preencher depois.
                </p>
              </div>

              {editQuestionGroups.length === 0 ? (
                <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-700 text-neutral-500 dark:text-neutral-400 text-[11px]">
                  Selecione um &ldquo;Evento de Origem / Vinculado&rdquo; acima para visualizar e preencher as perguntas do formulário.
                </div>
              ) : (
                <div className="space-y-3">
                  {editQuestionGroups.map((grp) => (
                    <div
                      key={grp.groupKey}
                      className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-200 dark:border-neutral-800">
                        <span className="font-bold text-neutral-900 dark:text-white">
                          {grp.eventoNome}
                        </span>
                        {grp.agendamento ? (
                          <span className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400">
                            {formatarDataBR(grp.agendamento.data_agendamento)} ·{' '}
                            {normalizarHoraHHMM(grp.agendamento.hora_inicio)} ·{' '}
                            {grp.agendamento.protocolo}
                          </span>
                        ) : grp.idEvento ? (
                          <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                            Respostas do evento vinculado
                          </span>
                        ) : null}
                      </div>

                      {grp.campos.length === 0 ? (
                        <p className="text-[11px] text-neutral-400 italic">
                          Este evento não possui perguntas personalizadas.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {grp.campos.map((campo) => {
                            const key = getRespostaKey(grp.idAgendamento, campo.id_campo);
                            const val = editRespostas[key] ?? '';
                            const isFullWidth =
                              campo.tipo === 'TEXTO_LONGO' ||
                              campo.tipo === 'SELECAO_MULTIPLA';

                            const handleFieldChange = (novoValor: string) => {
                              setEditRespostas((prev) => ({ ...prev, [key]: novoValor }));
                            };

                            const opcoesLista = campo.opcoes || [];
                            const selectedMulti = val
                              ? val
                                  .split(',')
                                  .map((s) => s.trim())
                                  .filter(Boolean)
                              : [];

                            return (
                              <div
                                key={key}
                                className={isFullWidth ? 'sm:col-span-2' : ''}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1">
                                  <label className="font-medium text-neutral-700 dark:text-neutral-300">
                                    {campo.label}
                                    {!campo.obrigatorio && (
                                      <span className="ml-1 text-[10px] font-normal text-neutral-400">
                                        (opcional)
                                      </span>
                                    )}
                                  </label>
                                  {val.trim() !== '' && (
                                    <button
                                      type="button"
                                      onClick={() => handleFieldChange('')}
                                      className="text-[10px] text-neutral-400 hover:text-rose-500 cursor-pointer shrink-0"
                                    >
                                      Limpar
                                    </button>
                                  )}
                                </div>

                                {campo.tipo === 'TEXTO_LONGO' ? (
                                  <textarea
                                    rows={2}
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    placeholder={
                                      campo.placeholder ||
                                      'Deixar em branco se não preenchido...'
                                    }
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  />
                                ) : campo.tipo === 'SELECAO_UNICA' ? (
                                  <select
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  >
                                    <option value="">— Deixar em branco —</option>
                                    {val && !opcoesLista.includes(val) && (
                                      <option value={val}>{val}</option>
                                    )}
                                    {opcoesLista.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : campo.tipo === 'SIM_NAO' ? (
                                  <select
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  >
                                    <option value="">— Deixar em branco —</option>
                                    <option value="Sim">Sim</option>
                                    <option value="Não">Não</option>
                                    {val && val !== 'Sim' && val !== 'Não' && (
                                      <option value={val}>{val}</option>
                                    )}
                                  </select>
                                ) : campo.tipo === 'SELECAO_MULTIPLA' ? (
                                  <div className="flex flex-wrap gap-2 p-2.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg">
                                    {opcoesLista.length === 0 ? (
                                      <input
                                        type="text"
                                        value={val}
                                        onChange={(e) =>
                                          handleFieldChange(e.target.value)
                                        }
                                        placeholder="Deixar em branco..."
                                        className="w-full bg-transparent text-neutral-900 dark:text-white outline-none"
                                      />
                                    ) : (
                                      opcoesLista.map((opt) => {
                                        const checked = selectedMulti.includes(opt);
                                        return (
                                          <label
                                            key={opt}
                                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] cursor-pointer transition-colors ${
                                              checked
                                                ? 'bg-orange-50 dark:bg-orange-950/40 border-orange-300 dark:border-orange-700 text-orange-800 dark:text-orange-200 font-semibold'
                                                : 'bg-neutral-50 dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                                            }`}
                                          >
                                            <input
                                              type="checkbox"
                                              checked={checked}
                                              onChange={(e) => {
                                                const nextList = e.target.checked
                                                  ? [...selectedMulti, opt]
                                                  : selectedMulti.filter(
                                                      (item) => item !== opt
                                                    );
                                                handleFieldChange(nextList.join(', '));
                                              }}
                                              className="accent-orange-600"
                                            />
                                            <span>{opt}</span>
                                          </label>
                                        );
                                      })
                                    )}
                                  </div>
                                ) : campo.tipo === 'TELEFONE' ? (
                                  <input
                                    type="tel"
                                    inputMode="tel"
                                    maxLength={15}
                                    value={val}
                                    onChange={(e) =>
                                      handleFieldChange(
                                        e.target.value.trim()
                                          ? aplicarMascaraTelefoneBR(e.target.value)
                                          : ''
                                      )
                                    }
                                    placeholder={
                                      campo.placeholder || 'Deixar em branco...'
                                    }
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                                  />
                                ) : campo.tipo === 'DATA' ? (
                                  <input
                                    type="date"
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  />
                                ) : campo.tipo === 'NUMERO' ? (
                                  <input
                                    type="number"
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    placeholder={
                                      campo.placeholder || 'Deixar em branco...'
                                    }
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  />
                                ) : campo.tipo === 'EMAIL' ? (
                                  <input
                                    type="text"
                                    inputMode="email"
                                    value={val}
                                    onChange={(e) =>
                                      handleFieldChange(
                                        sanitizarEmailInput(e.target.value)
                                      )
                                    }
                                    placeholder={
                                      campo.placeholder || 'Deixar em branco...'
                                    }
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    value={val}
                                    onChange={(e) => handleFieldChange(e.target.value)}
                                    placeholder={
                                      campo.placeholder ||
                                      'Deixar em branco se não preenchido...'
                                    }
                                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {editErro && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {editErro}
              </p>
            )}
          </div>

          <div className="px-6 py-3.5 flex items-center justify-end gap-2 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white font-semibold rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Salvar Dados e Respostas</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
