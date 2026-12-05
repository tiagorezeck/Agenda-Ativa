import React, { useState, useMemo } from 'react';
import { storage } from '../../services/storageService';
import { getLoggedInUser } from '../../services/authService';
import {
  CrmOportunidadeEntity,
  EstagioCrm,
  LeadEntity,
  StatusClienteLead
} from '../../types/database';
import {
  aplicarMascaraTelefoneBR,
  isEmailValido,
  isTelefoneBRValido,
  normalizarWhatsApp,
  sanitizarEmailInput
} from '../../utils/formatters';
import {
  X,
  Check,
  UserPlus,
  Calendar,
  FileSpreadsheet,
  AlertTriangle,
  Kanban
} from 'lucide-react';

interface NewLeadModalProps {
  /** Se true, marca "Também criar card no CRM Kanban" por padrão (usado quando aberto pelo CRM) */
  defaultCreateInCrm?: boolean;
  onClose: () => void;
  onCreated?: (result: {
    lead: LeadEntity;
    crmCard?: CrmOportunidadeEntity;
    action: 'created' | 'updated';
  }) => void;
}

const isTurmaCampoLabel = (txt: string) => {
  const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /\b(turma|serie|ano escolar|classe|sala|turno|periodo|grau)\b/.test(n);
};

const isAlunoNomeCampoLabel = (txt: string) => {
  if (isTurmaCampoLabel(txt)) return false;
  const n = txt.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /(aluno|ganhador|premiado|estudante|filho|crianca)/.test(n);
};

export const NewLeadModal: React.FC<NewLeadModalProps> = ({
  defaultCreateInCrm = false,
  onClose,
  onCreated
}) => {
  const db = storage.getDatabase();
  const currentUser = getLoggedInUser();

  // 1. Evento que participa (PRIMEIRO campo — em branco por padrão)
  const [eventoId, setEventoId] = useState('');

  // 2. Dados completos do lead (mesma estrutura do Editar Lead)
  const [nome, setNome] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [email, setEmail] = useState('');
  const [local, setLocal] = useState('');
  const [alunoGanhador, setAlunoGanhador] = useState('');
  const [statusCliente, setStatusCliente] = useState<StatusClienteLead>('LEAD');
  const [responsavelId, setResponsavelId] = useState(
    currentUser?.id_usuario || db.usuarios[0]?.id_usuario || 'USR-001'
  );
  const [observacoes, setObservacoes] = useState('');

  // 3. Respostas das perguntas específicas do evento selecionado
  const [respostas, setRespostas] = useState<Record<string, string>>({});

  // 4. Opções de CRM
  const [createCrmCard, setCreateCrmCard] = useState<boolean>(defaultCreateInCrm);
  const [crmEstagio, setCrmEstagio] = useState<EstagioCrm>('ENTRADA');
  const [crmValorEstimado, setCrmValorEstimado] = useState<string>('');

  // Duplicidade por WhatsApp
  const [mergeIfPhoneExists, setMergeIfPhoneExists] = useState<boolean>(true);
  const [erro, setErro] = useState<string | null>(null);

  const eventoSelecionado = useMemo(
    () => (eventoId ? db.eventos.find(e => e.id_evento === eventoId) : undefined),
    [eventoId, db.eventos]
  );

  const camposEvento = useMemo(() => {
    if (!eventoId) return [];
    return db.campos_formulario
      .filter(c => c.id_evento === eventoId && c.ativo)
      .sort((a, b) => a.ordem - b.ordem);
  }, [eventoId, db.campos_formulario]);

  const localOpcoesSugeridas = useMemo(() => {
    const set = new Set<string>();
    if (eventoSelecionado) {
      for (const opt of eventoSelecionado.local_opcoes || []) {
        const clean = opt.trim();
        if (clean) set.add(clean);
      }
    } else {
      for (const ev of db.eventos) {
        for (const opt of ev.local_opcoes || []) {
          const clean = opt.trim();
          if (clean) set.add(clean);
        }
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [eventoSelecionado, db.eventos]);

  const usuariosAtivos = useMemo(
    () => (db.usuarios || []).filter(u => u.ativo !== false),
    [db.usuarios]
  );

  const duplicateLead = useMemo(() => {
    const digits = whatsapp.replace(/\D/g, '');
    if (digits.length < 10) return null;
    const norm = normalizarWhatsApp(digits);
    const tail = norm.slice(-8);
    return (
      db.leads.find(l => {
        if (l.excluido) return false;
        const d = (l.whatsapp || '').replace(/\D/g, '');
        const n = d.length >= 10 ? normalizarWhatsApp(d) : d;
        return n === norm || (tail.length === 8 && n.endsWith(tail) && n.slice(0, 4) === norm.slice(0, 4));
      }) || null
    );
  }, [whatsapp, db.leads]);

  const handleSelectEvento = (nextEventoId: string) => {
    setEventoId(nextEventoId);
    setRespostas({});
    if (nextEventoId) {
      const ev = db.eventos.find(e => e.id_evento === nextEventoId);
      if (ev) {
        const mensal = Number(ev.produto_valor_mensal) || 0;
        const parcelas = Math.max(1, Number(ev.produto_parcelas) || 1);
        const total = Number(ev.produto_valor) || (mensal > 0 ? mensal * parcelas : 0);
        if (total > 0 && !crmValorEstimado.trim()) {
          setCrmValorEstimado(String(total));
        }
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    if (!nome.trim()) {
      setErro('Informe o nome completo do lead.');
      return;
    }

    if (!isTelefoneBRValido(whatsapp)) {
      setErro('Informe um WhatsApp válido no padrão (XX) XXXXX-XXXX.');
      return;
    }

    if (email.trim() && !isEmailValido(email)) {
      setErro('Informe um e-mail válido contendo @ (ex: seuemail@exemplo.com).');
      return;
    }

    const parsedValor =
      crmValorEstimado.trim() !== ''
        ? Number(crmValorEstimado.replace(',', '.'))
        : undefined;

    try {
      const result = storage.createManualLead({
        nome: nome.trim(),
        whatsapp,
        email: email.trim(),
        local: local.trim() || undefined,
        aluno_ganhador: alunoGanhador.trim() || undefined,
        origem_primeiro_evento: eventoId || '',
        status_cliente: statusCliente,
        responsavel_id: responsavelId,
        observacoes: observacoes.trim(),
        respostas: eventoId
          ? camposEvento.map(c => ({
              id_campo: c.id_campo,
              valor: (respostas[c.id_campo] ?? '').trim()
            }))
          : [],
        createCrmCard,
        crmEstagio,
        crmValorEstimado:
          parsedValor !== undefined && !Number.isNaN(parsedValor) && parsedValor >= 0
            ? parsedValor
            : undefined,
        mergeIfPhoneExists: Boolean(duplicateLead && mergeIfPhoneExists)
      });

      onCreated?.(result);
      onClose();
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível cadastrar o lead.');
    }
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl text-neutral-900 dark:text-neutral-100">
        {/* Cabeçalho */}
        <div className="px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 flex items-center justify-center text-orange-600 dark:text-orange-400">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold">Cadastrar Novo Lead</h4>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Selecione o evento primeiro para habilitar as perguntas específicas (ou deixe em branco).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-neutral-400 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1 text-xs">
          <div className="p-6 space-y-5 overflow-y-auto flex-1">
            {/* 1. SELEÇÃO DO EVENTO (ANTES DOS DADOS) */}
            <div className="p-4 rounded-xl bg-orange-50/60 dark:bg-orange-950/25 border border-orange-200/80 dark:border-orange-900/60 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-neutral-900 dark:text-white flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                  <span>Evento que participa</span>
                </label>
                {eventoId ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-orange-100 dark:bg-orange-900/60 text-orange-800 dark:text-orange-200">
                    {camposEvento.length} pergunta(s) habilitada(s)
                  </span>
                ) : (
                  <span className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    Opcional — sem perguntas
                  </span>
                )}
              </div>

              <select
                value={eventoId}
                onChange={(e) => handleSelectEvento(e.target.value)}
                className="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-orange-300/80 dark:border-orange-800 rounded-lg text-neutral-900 dark:text-white font-medium focus:outline-none focus:border-orange-500"
              >
                <option value="">— Sem evento (deixar em branco) —</option>
                {db.eventos.map((ev) => (
                  <option key={ev.id_evento} value={ev.id_evento}>
                    {ev.nome}
                  </option>
                ))}
              </select>
            </div>

            {/* 2. DADOS PRINCIPAIS (IDENTICO AO EDITAR LEAD) */}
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
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Nome completo do responsável / contato"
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
                    value={whatsapp}
                    onChange={(e) => setWhatsapp(aplicarMascaraTelefoneBR(e.target.value))}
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
                    value={email}
                    onChange={(e) => setEmail(sanitizarEmailInput(e.target.value))}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  />
                </div>
              </div>

              {duplicateLead && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <p className="text-[11px]">
                      Já existe um lead ativo com este WhatsApp:{' '}
                      <strong>{duplicateLead.nome}</strong>.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] font-medium cursor-pointer pl-6">
                    <input
                      type="checkbox"
                      checked={mergeIfPhoneExists}
                      onChange={(e) => setMergeIfPhoneExists(e.target.checked)}
                      className="accent-orange-600"
                    />
                    <span>Atualizar e completar o cadastro existente (evitar duplicidade)</span>
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Escola / Local (Escola, Bairro, Unidade)
                  </label>
                  <input
                    type="text"
                    list="new-lead-locais-list"
                    value={local}
                    onChange={(e) => setLocal(e.target.value)}
                    placeholder="Deixe em branco ou selecione/digite..."
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  />
                  {localOpcoesSugeridas.length > 0 && (
                    <datalist id="new-lead-locais-list">
                      {localOpcoesSugeridas.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  )}
                </div>
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Nome Completo do Aluno Ganhador
                  </label>
                  <input
                    type="text"
                    value={alunoGanhador}
                    onChange={(e) => setAlunoGanhador(e.target.value)}
                    placeholder="Deixe em branco se ainda não informado"
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Status Comercial
                  </label>
                  <select
                    value={statusCliente}
                    onChange={(e) => setStatusCliente(e.target.value as StatusClienteLead)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    <option value="LEAD">Lead (Em Prospecção / Funil)</option>
                    <option value="CLIENTE">Cliente (Já Comprou)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                    Responsável
                  </label>
                  <select
                    value={responsavelId}
                    onChange={(e) => setResponsavelId(e.target.value)}
                    className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    {usuariosAtivos.map((u) => (
                      <option key={u.id_usuario} value={u.id_usuario}>
                        {u.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Observações Comerciais
                </label>
                <textarea
                  rows={2}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Anotações internas sobre este lead..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
              </div>
            </div>

            {/* 3. PERGUNTAS ESPECÍFICAS DO EVENTO (SÓ APARECE SE SELECIONAR UM EVENTO) */}
            {eventoId && (
              <div className="space-y-3 pt-3 border-t border-neutral-200 dark:border-neutral-800">
                <div>
                  <h5 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-orange-500" />
                    <span>Perguntas do Evento: {eventoSelecionado?.nome}</span>
                  </h5>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Nenhuma pergunta abaixo é obrigatória no cadastro interno — deixe em branco o que quiser preencher depois.
                  </p>
                </div>

                {camposEvento.length === 0 ? (
                  <p className="text-[11px] text-neutral-400 italic p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800">
                    Este evento não possui perguntas personalizadas configuradas.
                  </p>
                ) : (
                  <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {camposEvento.map((campo) => {
                      const val = respostas[campo.id_campo] ?? '';
                      const isFullWidth =
                        campo.tipo === 'TEXTO_LONGO' || campo.tipo === 'SELECAO_MULTIPLA';
                      const opcoesLista = campo.opcoes || [];
                      const selectedMulti = val
                        ? val.split(',').map(s => s.trim()).filter(Boolean)
                        : [];

                      const handleFieldChange = (novoValor: string) => {
                        const prevValor = respostas[campo.id_campo] ?? '';
                        setRespostas(prev => ({ ...prev, [campo.id_campo]: novoValor }));
                        const txt = `${campo.label} ${campo.nome_campo}`;
                        if (
                          isAlunoNomeCampoLabel(txt) &&
                          (!alunoGanhador.trim() || alunoGanhador.trim() === prevValor.trim())
                        ) {
                          setAlunoGanhador(novoValor);
                        }
                      };

                      return (
                        <div key={campo.id_campo} className={isFullWidth ? 'sm:col-span-2' : ''}>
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
                              placeholder={campo.placeholder || 'Deixar em branco se não preenchido...'}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                            />
                          ) : campo.tipo === 'SELECAO_UNICA' ? (
                            <select
                              value={val}
                              onChange={(e) => handleFieldChange(e.target.value)}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                            >
                              <option value="">— Deixar em branco —</option>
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
                            </select>
                          ) : campo.tipo === 'SELECAO_MULTIPLA' ? (
                            <div className="flex flex-wrap gap-2 p-2.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg">
                              {opcoesLista.length === 0 ? (
                                <input
                                  type="text"
                                  value={val}
                                  onChange={(e) => handleFieldChange(e.target.value)}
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
                                            : selectedMulti.filter(item => item !== opt);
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
                              placeholder={campo.placeholder || 'Deixar em branco...'}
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
                              placeholder={campo.placeholder || 'Deixar em branco...'}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                            />
                          ) : campo.tipo === 'EMAIL' ? (
                            <input
                              type="text"
                              inputMode="email"
                              value={val}
                              onChange={(e) => handleFieldChange(sanitizarEmailInput(e.target.value))}
                              placeholder={campo.placeholder || 'Deixar em branco...'}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                            />
                          ) : (
                            <input
                              type="text"
                              value={val}
                              onChange={(e) => handleFieldChange(e.target.value)}
                              placeholder={campo.placeholder || 'Deixar em branco se não preenchido...'}
                              className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. INTEGRAÇÃO COM CRM */}
            <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <label className="flex items-center gap-2 font-semibold text-neutral-800 dark:text-neutral-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={createCrmCard}
                  onChange={(e) => setCreateCrmCard(e.target.checked)}
                  className="accent-orange-600"
                />
                <Kanban className="w-3.5 h-3.5 text-orange-500" />
                <span>Também criar card no CRM Kanban</span>
              </label>

              {createCrmCard && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-5">
                  <div>
                    <label className="block font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Coluna inicial no CRM
                    </label>
                    <select
                      value={crmEstagio}
                      onChange={(e) => setCrmEstagio(e.target.value as EstagioCrm)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                    >
                      <option value="ENTRADA">1. Entrada</option>
                      <option value="REUNIAO">2. Reunião</option>
                      <option value="FOLLOW_UP_STAND_BY">3. Follow-up / Stand By</option>
                      <option value="GANHO">4. Ganho</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Valor estimado (R$) — opcional
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={crmValorEstimado}
                      onChange={(e) => setCrmValorEstimado(e.target.value)}
                      placeholder="Automático do evento ou 0"
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            {erro && (
              <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                {erro}
              </p>
            )}
          </div>

          {/* Rodapé */}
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
              <span>
                {duplicateLead && mergeIfPhoneExists
                  ? 'Atualizar Lead'
                  : createCrmCard
                    ? 'Cadastrar Lead e Criar no CRM'
                    : 'Cadastrar Lead'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
