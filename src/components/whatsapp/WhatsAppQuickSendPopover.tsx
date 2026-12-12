import React, { useState, useEffect, useMemo } from 'react';
import {
  WhatsAppLeadContext,
  WhatsAppQuickTemplate,
  getWhatsAppTemplates,
  fillWhatsAppTemplate,
  buildWhatsAppDirectUrl
} from '../../services/whatsappTemplatesService';
import { formatarTelefoneBR } from '../../utils/formatters';
import { WhatsAppTemplatesModal } from './WhatsAppTemplatesModal';
import {
  MessageCircle,
  X,
  Copy,
  Check,
  ExternalLink,
  Settings2,
  Sparkles,
  FileEdit
} from 'lucide-react';

export interface WhatsAppQuickSendPopoverProps {
  leadName: string;
  rawPhone: string;
  context?: WhatsAppLeadContext;
  anchorRect?: { top: number; bottom: number; left: number; right: number } | null;
  onClose: () => void;
}

export const WhatsAppQuickSendPopover: React.FC<WhatsAppQuickSendPopoverProps> = ({
  leadName,
  rawPhone,
  context,
  anchorRect,
  onClose
}) => {
  const [templates, setTemplates] = useState<WhatsAppQuickTemplate[]>(() => getWhatsAppTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [messageText, setMessageText] = useState<string>('');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);

  const mergedCtx: WhatsAppLeadContext = useMemo(
    () => ({
      nome: leadName,
      whatsapp: rawPhone,
      ...context
    }),
    [leadName, rawPhone, context]
  );

  // Pré-seleciona o primeiro padrão ao abrir para agilizar o envio (editável livremente)
  useEffect(() => {
    if (templates.length > 0 && selectedTemplateId === null && !messageText) {
      const first = templates[0];
      setSelectedTemplateId(first.id);
      setMessageText(fillWhatsAppTemplate(first.texto, mergedCtx));
    }
  }, [templates, selectedTemplateId, messageText, mergedCtx]);

  // Fechar com Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !managerOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, managerOpen]);

  const formattedPhone = rawPhone ? formatarTelefoneBR(rawPhone) : '';
  const waUrlWithText = buildWhatsAppDirectUrl(rawPhone, messageText);
  const waUrlEmpty = buildWhatsAppDirectUrl(rawPhone);

  const handleSelectTemplate = (tpl: WhatsAppQuickTemplate) => {
    setSelectedTemplateId(tpl.id);
    setMessageText(fillWhatsAppTemplate(tpl.texto, mergedCtx));
  };

  const handleClearForCustom = () => {
    setSelectedTemplateId('CUSTOM');
    setMessageText('');
  };

  const reloadTemplates = () => {
    const fresh = getWhatsAppTemplates();
    setTemplates(fresh);
    if (selectedTemplateId && selectedTemplateId !== 'CUSTOM') {
      const match = fresh.find((t) => t.id === selectedTemplateId);
      if (match) {
        setMessageText(fillWhatsAppTemplate(match.texto, mergedCtx));
      }
    }
  };

  // Posicionamento inteligente no desktop quando há anchorRect; em telas pequenas centraliza
  const popoverStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (typeof window === 'undefined' || !anchorRect || window.innerWidth < 640) {
      return undefined;
    }
    const width = 344;
    const estHeight = 410;
    const margin = 12;
    const rawLeft = anchorRect.right - width;
    const left = Math.max(margin, Math.min(rawLeft, window.innerWidth - width - margin));
    const spaceBelow = window.innerHeight - anchorRect.bottom - margin;
    const spaceAbove = anchorRect.top - margin;

    if (spaceBelow >= estHeight || spaceBelow >= spaceAbove) {
      const top = Math.min(anchorRect.bottom + 8, window.innerHeight - estHeight - margin);
      return {
        position: 'fixed',
        left: `${left}px`,
        top: `${Math.max(margin, top)}px`,
        width: `${width}px`
      };
    }

    const bottom = window.innerHeight - anchorRect.top + 8;
    return {
      position: 'fixed',
      left: `${left}px`,
      bottom: `${Math.max(margin, bottom)}px`,
      width: `${width}px`
    };
  }, [anchorRect]);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black/25 sm:bg-black/15 backdrop-blur-[1px]"
        onClick={onClose}
      />

      {/* Balão Flutuante */}
      <div
        style={popoverStyle}
        onClick={(e) => e.stopPropagation()}
        className={`fixed z-[60] bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-800/80 rounded-2xl shadow-2xl p-4 space-y-3 text-neutral-900 dark:text-neutral-100 ${
          popoverStyle
            ? ''
            : 'inset-x-4 top-1/2 -translate-y-1/2 max-w-md mx-auto'
        }`}
      >
        {/* Cabeçalho */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-xs font-bold">
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Enviar no WhatsApp</span>
            </div>
            <p className="text-xs font-semibold text-neutral-900 dark:text-white truncate mt-0.5">
              {leadName || 'Lead'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar balão de WhatsApp"
            className="p-1 text-neutral-400 hover:text-neutral-800 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!waUrlEmpty ? (
          <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
            Este contato não possui um número de WhatsApp válido cadastrado.
          </div>
        ) : (
          <>
            {/* Número formatado + Copiar */}
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-900/60">
              <span className="font-mono tabular-nums text-xs font-bold text-neutral-900 dark:text-emerald-100 select-all">
                {formattedPhone || rawPhone}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(formattedPhone || rawPhone);
                  setCopiedPhone(true);
                  window.setTimeout(() => setCopiedPhone(false), 1800);
                }}
                className="px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {copiedPhone ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>

            {/* Seleção de Mensagens Padrão */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-orange-500" />
                  <span>Mensagens Padrão</span>
                </span>
                <button
                  type="button"
                  onClick={() => setManagerOpen(true)}
                  className="text-[10.5px] font-semibold text-orange-600 dark:text-orange-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  <span>Editar padrões</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-0.5">
                {templates.map((tpl) => {
                  const active = selectedTemplateId === tpl.id;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-orange-600 text-white border-orange-600 shadow-2xs'
                          : 'bg-neutral-50 dark:bg-neutral-800/80 text-neutral-700 dark:text-neutral-200 border-neutral-200 dark:border-neutral-700 hover:border-orange-400'
                      }`}
                    >
                      {tpl.titulo}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={handleClearForCustom}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    selectedTemplateId === 'CUSTOM'
                      ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white'
                      : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-neutral-500'
                  }`}
                >
                  <FileEdit className="w-3 h-3" />
                  <span>Avulsa</span>
                </button>
              </div>
            </div>

            {/* Campo da mensagem (padrão editável ou texto colado avulso) */}
            <div className="space-y-1">
              <label className="block text-[10.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                Texto que vai preenchido no WhatsApp (edite ou cole aqui):
              </label>
              <textarea
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder="Cole ou digite sua mensagem avulsa aqui..."
                className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-emerald-500 leading-relaxed resize-y"
              />
            </div>

            {/* Ações */}
            <div className="flex items-center gap-2 pt-0.5">
              <a
                href={waUrlEmpty}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-700 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 transition-colors whitespace-nowrap"
              >
                Sem texto
              </a>
              <a
                href={waUrlWithText}
                target="_blank"
                rel="noopener noreferrer"
                onClick={onClose}
                className="flex-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Abrir WhatsApp</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            </div>
          </>
        )}
      </div>

      {/* Modal de Gerenciamento de Padrões */}
      {managerOpen && (
        <WhatsAppTemplatesModal
          onClose={() => setManagerOpen(false)}
          onChanged={reloadTemplates}
        />
      )}
    </>
  );
};
