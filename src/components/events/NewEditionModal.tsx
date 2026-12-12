import React, { useState } from 'react';
import { EventoEntity, ModoDatasEvento } from '../../types/database';
import { storage } from '../../services/storageService';
import { formatarDataBR, formatarMoedaBRL } from '../../utils/formatters';
import {
  X,
  Plus,
  Calendar,
  Layers,
  Check,
  MapPin,
  Clock,
  FileSpreadsheet,
  Tag,
  Trash2
} from 'lucide-react';

interface NewEditionModalProps {
  parentEvento: EventoEntity;
  onClose: () => void;
  onCreated: (edicao: EventoEntity) => void;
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

function slugifyPart(val: string): string {
  return val
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const NewEditionModal: React.FC<NewEditionModalProps> = ({
  parentEvento,
  onClose,
  onCreated
}) => {
  const db = storage.getDatabase();
  const edicoesAtuais = storage.getEdicoesDoEvento(parentEvento.id_evento);
  const nextNumber = Math.max(0, ...edicoesAtuais.map((e) => e.numero_edicao || 0)) + 1;
  const parentHorariosCount = db.horarios.filter(
    (h) => h.id_evento === parentEvento.id_evento && h.ativo
  ).length;
  const parentCamposCount = db.campos_formulario.filter(
    (c) => c.id_evento === parentEvento.id_evento && c.ativo !== false
  ).length;

  const [nomeEdicao, setNomeEdicao] = useState('');
  const [nomeCompletoManual, setNomeCompletoManual] = useState('');
  const [slugManual, setSlugManual] = useState('');
  const [localPadrao, setLocalPadrao] = useState('');
  const [modoDatas, setModoDatas] = useState<ModoDatasEvento>('DATAS_ESPECIFICAS');
  const [datasEspecificas, setDatasEspecificas] = useState<string[]>([]);
  const [novaDataInput, setNovaDataInput] = useState(() => new Date().toISOString().slice(0, 10));
  const [dataInicio, setDataInicio] = useState(() => new Date().toISOString().slice(0, 10));
  const [dataFim, setDataFim] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [diasSemana, setDiasSemana] = useState<string[]>(
    Array.isArray(parentEvento.dias_semana) && parentEvento.dias_semana.length > 0
      ? [...parentEvento.dias_semana]
      : ['SEG', 'TER', 'QUA', 'QUI', 'SEX']
  );
  const [publicarAgora, setPublicarAgora] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const previewNome =
    nomeCompletoManual.trim() ||
    (nomeEdicao.trim() ? `${parentEvento.nome} - ${nomeEdicao.trim()}` : `${parentEvento.nome} - Edição ${nextNumber}`);

  const previewSlug =
    slugManual.trim() ||
    storage.generateUniqueEventSlug(
      `${parentEvento.slug}-${slugifyPart(nomeEdicao.trim() || `edicao-${nextNumber}`)}`
    );

  const handleAddData = () => {
    if (!novaDataInput) return;
    if (!datasEspecificas.includes(novaDataInput)) {
      setDatasEspecificas((prev) => [...prev, novaDataInput].sort());
    }
    setErro(null);
  };

  const handleToggleDia = (dia: string) => {
    setDiasSemana((prev) =>
      prev.includes(dia) ? prev.filter((d) => d !== dia) : [...prev, dia]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);

    if (!nomeEdicao.trim()) {
      setErro('Informe o nome desta edição (ex: Colégio CEI, Turma Março).');
      return;
    }

    if (modoDatas === 'DATAS_ESPECIFICAS' && datasEspecificas.length === 0) {
      setErro('Adicione pelo menos 1 data para esta edição.');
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
      setErro('Selecione pelo menos 1 dia da semana para recorrência.');
      return;
    }

    try {
      const edicao = storage.createEventoEdicao(parentEvento.id_evento, {
        nomeEdicao: nomeEdicao.trim(),
        nomeCompleto: nomeCompletoManual.trim() || undefined,
        slug: slugManual.trim() || undefined,
        localPadrao: localPadrao.trim() || undefined,
        modo_datas: modoDatas,
        data_inicio: dataInicio,
        data_fim: dataFim,
        datas_especificas: datasEspecificas,
        dias_semana: diasSemana,
        publicarAgora
      });
      onCreated(edicao);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível criar a edição.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-orange-50 dark:bg-orange-950/60 border border-orange-200 dark:border-orange-800 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                Nova Edição #{nextNumber} — {parentEvento.nome}
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                Herda automaticamente 100% do produto, formulário, horários e regras do evento principal.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de nova edição"
            className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
          {/* Resumo do que é herdado */}
          <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Herdado automaticamente de &ldquo;{parentEvento.nome}&rdquo;
            </p>
            <div className="flex flex-wrap gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200">
                <Clock className="w-3 h-3 text-orange-500" />
                <span>{parentHorariosCount} horário(s) · {parentEvento.duracao_minutos} min</span>
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200">
                <FileSpreadsheet className="w-3 h-3 text-blue-500" />
                <span>{parentCamposCount} pergunta(s) no formulário</span>
              </span>
              {(parentEvento.produto_nome || (parentEvento.produto_valor && parentEvento.produto_valor > 0)) && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-emerald-700 dark:text-emerald-300">
                  <Tag className="w-3 h-3 text-emerald-500" />
                  <span>
                    {parentEvento.produto_nome || 'Produto'}
                    {parentEvento.produto_valor ? ` (${formatarMoedaBRL(parentEvento.produto_valor)})` : ''}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Nome da Edição *
              </label>
              <input
                type="text"
                required
                value={nomeEdicao}
                onChange={(e) => setNomeEdicao(e.target.value)}
                placeholder="Ex: Colégio CEI, Colégio Barão de Aiuruoca..."
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-orange-500" />
                <span>Local / Escola padrão (opcional)</span>
              </label>
              <input
                type="text"
                value={localPadrao}
                onChange={(e) => setLocalPadrao(e.target.value)}
                placeholder="Ex: Colégio CEI"
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Nome Completo da Edição (opcional)
              </label>
              <input
                type="text"
                value={nomeCompletoManual}
                onChange={(e) => setNomeCompletoManual(e.target.value)}
                placeholder={previewNome}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                Link próprio (/{previewSlug || 'edicao'}/etapa1)
              </label>
              <input
                type="text"
                value={slugManual}
                onChange={(e) => setSlugManual(slugifyPart(e.target.value))}
                placeholder={previewSlug}
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
              />
            </div>
          </div>

          {/* Seletor de Datas da Edição */}
          <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3.5">
            <label className="block font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-orange-500" />
              <span>Datas de Atendimento desta Edição *</span>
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
                  onClick={() => setModoDatas(opt.id)}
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
                    className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Adicionar Dia</span>
                  </button>
                </div>

                {datasEspecificas.length === 0 ? (
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 italic">
                    Escolha cada data acima e clique em &ldquo;Adicionar Dia&rdquo; (ex: 17, 18 e 19 de março).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {datasEspecificas.map((iso) => (
                      <span
                        key={iso}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-orange-300 dark:border-orange-800 text-neutral-800 dark:text-neutral-100 font-mono text-[11px]"
                      >
                        <span>{formatarDataBR(iso)}</span>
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
                    ))}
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

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={publicarAgora}
              onChange={(e) => setPublicarAgora(e.target.checked)}
              className="accent-orange-600 rounded"
            />
            <span className="font-medium text-neutral-800 dark:text-neutral-200">
              Publicar esta edição imediatamente (já aparece no Portal de &ldquo;{parentEvento.nome}&rdquo; e aceita agendamentos)
            </span>
          </label>

          {erro && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{erro}</p>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-200 dark:border-neutral-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl font-semibold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Criar Edição</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
