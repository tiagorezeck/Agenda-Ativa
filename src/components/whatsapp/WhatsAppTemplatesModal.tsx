import React, { useState, useRef } from 'react';
import {
  WhatsAppQuickTemplate,
  WHATSAPP_TEMPLATE_VARIABLES,
  getWhatsAppTemplates,
  upsertWhatsAppTemplate,
  deleteWhatsAppTemplate,
  moveWhatsAppTemplate,
  resetWhatsAppTemplatesToDefault,
  fillWhatsAppTemplate
} from '../../services/whatsappTemplatesService';
import {
  X,
  Plus,
  Edit3,
  Trash2,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Check,
  MessageCircle
} from 'lucide-react';

interface WhatsAppTemplatesModalProps {
  onClose: () => void;
  onChanged?: () => void;
}

export const WhatsAppTemplatesModal: React.FC<WhatsAppTemplatesModalProps> = ({
  onClose,
  onChanged
}) => {
  const [templates, setTemplates] = useState<WhatsAppQuickTemplate[]>(() => getWhatsAppTemplates());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvoMsg, setSalvoMsg] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const notifyChange = (next: WhatsAppQuickTemplate[]) => {
    setTemplates(next);
    onChanged?.();
  };

  const resetForm = () => {
    setEditingId(null);
    setTitulo('');
    setTexto('');
    setErro(null);
  };

  const handleEdit = (tpl: WhatsAppQuickTemplate) => {
    setEditingId(tpl.id);
    setTitulo(tpl.titulo);
    setTexto(tpl.texto);
    setErro(null);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (!titulo.trim()) {
      setErro('Informe um título curto para identificar esta mensagem.');
      return;
    }
    if (!texto.trim()) {
      setErro('Digite ou cole o texto da mensagem padrão.');
      return;
    }
    const next = upsertWhatsAppTemplate({
      id: editingId || undefined,
      titulo: titulo.trim(),
      texto: texto.trim()
    });
    notifyChange(next);
    resetForm();
    setSalvoMsg(editingId ? 'Padrão atualizado!' : 'Novo padrão salvo!');
    window.setTimeout(() => setSalvoMsg(null), 2200);
  };

  const handleInsertVariable = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setTexto((prev) => (prev ? `${prev} ${token}` : token));
      return;
    }
    const start = el.selectionStart ?? texto.length;
    const end = el.selectionEnd ?? texto.length;
    const updated = texto.slice(0, start) + token + texto.slice(end);
    setTexto(updated);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const previewExample = fillWhatsAppTemplate(texto || 'Olá, {{nome}}! Tudo bem?', {
    nome: 'Maria Silva',
    evento: 'Aluno Nota 10',
    edicao: 'Colégio CEI',
    fase: 1,
    data: '2026-03-17',
    hora: '14:00',
    aluno: 'João Pedro',
    escola: 'Colégio CEI'
  });

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden text-neutral-900 dark:text-neutral-100"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold truncate">
                Mensagens Padrão do WhatsApp
              </h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                Adicione, edite ou ordene modelos para enviar com 1 clique ao abrir o balão do lead.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar gerenciador de mensagens"
            className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Coluna Esquerda: Lista de Padrões */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                Padrões Salvos ({templates.length})
              </h4>

              {confirmReset ? (
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className="text-neutral-600 dark:text-neutral-300">Restaurar originais?</span>
                  <button
                    type="button"
                    onClick={() => {
                      notifyChange(resetWhatsAppTemplatesToDefault());
                      resetForm();
                      setConfirmReset(false);
                    }}
                    className="px-2 py-0.5 bg-orange-600 text-white rounded font-semibold cursor-pointer"
                  >
                    Sim
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2 py-0.5 bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded cursor-pointer"
                  >
                    Não
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="text-[11px] text-neutral-500 hover:text-orange-600 dark:hover:text-orange-400 inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Restaurar padrões iniciais</span>
                </button>
              )}
            </div>

            {templates.length === 0 ? (
              <div className="p-6 text-center border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl text-xs text-neutral-500 dark:text-neutral-400">
                Nenhum padrão cadastrado. Use o formulário ao lado para criar o primeiro modelo.
              </div>
            ) : (
              <div className="space-y-2.5">
                {templates.map((tpl, idx) => {
                  const isEditingThis = editingId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      className={`p-3.5 rounded-xl border transition-colors space-y-2 ${
                        isEditingThis
                          ? 'bg-orange-50/70 dark:bg-orange-950/20 border-orange-300 dark:border-orange-700'
                          : 'bg-neutral-50/70 dark:bg-neutral-950/60 border-neutral-200 dark:border-neutral-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-neutral-900 dark:text-white truncate">
                          {tpl.titulo}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => notifyChange(moveWhatsAppTemplate(tpl.id, 'up'))}
                            title="Subir"
                            className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 text-neutral-500 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === templates.length - 1}
                            onClick={() => notifyChange(moveWhatsAppTemplate(tpl.id, 'down'))}
                            title="Descer"
                            className="p-1 rounded hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-30 text-neutral-500 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(tpl)}
                            title="Editar mensagem"
                            className="p-1 rounded hover:bg-orange-100 dark:hover:bg-orange-950/50 text-neutral-600 dark:text-neutral-300 hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {confirmDeleteId === tpl.id ? (
                            <div className="flex items-center gap-1 text-[10px]">
                              <button
                                type="button"
                                onClick={() => {
                                  notifyChange(deleteWhatsAppTemplate(tpl.id));
                                  if (editingId === tpl.id) resetForm();
                                  setConfirmDeleteId(null);
                                }}
                                className="px-1.5 py-0.5 bg-rose-600 text-white rounded font-semibold cursor-pointer"
                              >
                                Excluir
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-800 rounded cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tpl.id)}
                              title="Excluir mensagem"
                              className="p-1 rounded hover:bg-rose-100 dark:hover:bg-rose-950/50 text-neutral-500 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-400 whitespace-pre-line line-clamp-3 leading-relaxed">
                        {tpl.texto}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Coluna Direita: Editor */}
          <div className="lg:col-span-6">
            <form
              onSubmit={handleSave}
              className="p-4 sm:p-5 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5">
                  <Plus className="w-3.5 h-3.5 text-orange-500" />
                  <span>{editingId ? 'Editar Mensagem Padrão' : 'Nova Mensagem Padrão'}</span>
                </h4>
                {editingId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-white underline cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                  Título do botão *
                </label>
                <input
                  type="text"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  maxLength={60}
                  placeholder="Ex: Boas-vindas, Lembrete, Repick, Retorno..."
                  className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
                    Texto da mensagem (cole ou digite) *
                  </label>
                </div>
                <textarea
                  ref={textareaRef}
                  rows={5}
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  placeholder="Olá, {{nome}}! Tudo bem? ..."
                  className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-orange-500 leading-relaxed"
                />
              </div>

              {/* Variáveis clicáveis */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Clique para inserir dados automáticos do lead:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WHATSAPP_TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => handleInsertVariable(v.token)}
                      title={`${v.label} (ex: ${v.example})`}
                      className="px-2 py-1 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:border-orange-400 text-[10.5px] font-mono text-neutral-700 dark:text-neutral-200 transition-colors cursor-pointer"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pré-visualização */}
              {texto.trim() && (
                <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Prévia de envio
                  </span>
                  <p className="text-[11px] text-neutral-800 dark:text-emerald-100 whitespace-pre-line leading-relaxed">
                    {previewExample}
                  </p>
                </div>
              )}

              {erro && (
                <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{erro}</p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  {salvoMsg && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5" />
                      {salvoMsg}
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingId ? 'Atualizar Padrão' : 'Salvar Novo Padrão'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
};
