import React, { useMemo, useState } from 'react';
import {
  CrmOportunidadeEntity,
  EventoEntity,
  FormaPagamentoVenda,
  ItemPagamentoVenda,
  PagamentoGanhoRegistro
} from '../../types/database';
import {
  formatarDataBR,
  formatarMoedaBRL,
  gerarCodigoAleatorio
} from '../../utils/formatters';
import {
  FORMA_PAGAMENTO_LABELS,
  FORMAS_PAGAMENTO_OPCOES,
  getEventoCustosResumo,
  normalizarOutrosCustos
} from '../../utils/produtoCustos';
import { CalendarClock, Check, CreditCard, DollarSign, Plus, Trash2, X } from 'lucide-react';

interface GanhoPaymentModalProps {
  card: CrmOportunidadeEntity;
  leadNome: string;
  evento?: EventoEntity;
  onClose: () => void;
  onConfirm: (registro: PagamentoGanhoRegistro, descricaoHistorico: string) => void;
}

type MatriculaStatus = 'PAGO' | 'ISENTO' | 'PENDENTE';

interface OutroCustoRow {
  id: string;
  nome: string;
  valor: string;
  incluido: boolean;
  pago: boolean;
  forma: FormaPagamentoVenda;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const parseMoney = (s: string) =>
  r2(Math.max(0, Number(String(s || '0').replace(',', '.')) || 0));

export const GanhoPaymentModal: React.FC<GanhoPaymentModalProps> = ({
  card,
  leadNome,
  evento,
  onClose,
  onConfirm
}) => {
  const existing = card.pagamento_ganho;
  const evResumo = getEventoCustosResumo(evento);

  const [dataPagamento, setDataPagamento] = useState<string>(
    existing?.data_pagamento || card.data_fechamento || new Date().toISOString().slice(0, 10)
  );

  // 1. Matrícula
  const existingMat = existing?.itens.find((i) => i.tipo === 'MATRICULA');
  const initialMatValor = existingMat
    ? existingMat.valor
    : card.produto_matricula_valor !== undefined
      ? Number(card.produto_matricula_valor) || 0
      : evResumo.matriculaValor;
  const initialMatIsenta = existingMat
    ? Boolean(existingMat.isento)
    : card.produto_matricula_isenta !== undefined
      ? Boolean(card.produto_matricula_isenta)
      : evResumo.matriculaIsenta;

  const [matriculaStatus, setMatriculaStatus] = useState<MatriculaStatus>(() => {
    if (existingMat) {
      if (existingMat.isento) return 'ISENTO';
      return existingMat.pago ? 'PAGO' : 'PENDENTE';
    }
    return initialMatIsenta || initialMatValor <= 0 ? 'ISENTO' : 'PAGO';
  });
  const [matriculaValor, setMatriculaValor] = useState<string>(() =>
    initialMatValor > 0 ? String(initialMatValor) : ''
  );
  const [matriculaForma, setMatriculaForma] = useState<FormaPagamentoVenda>(
    existingMat?.forma_pagamento || 'PIX'
  );

  // 2. Outros custos (Material, Certificação, etc. lançados no evento ou extras)
  const [outrosCustos, setOutrosCustos] = useState<OutroCustoRow[]>(() => {
    if (existing) {
      const rows = existing.itens
        .filter((i) => i.tipo === 'OUTRO_CUSTO')
        .map((i) => ({
          id: i.id,
          nome: i.nome,
          valor: i.valor > 0 ? String(i.valor) : '',
          incluido: !i.isento,
          pago: Boolean(i.pago && !i.isento),
          forma: i.forma_pagamento || 'PIX'
        }));
      if (rows.length > 0) return rows;
    }

    const baseList =
      Array.isArray(card.produto_outros_custos) && card.produto_outros_custos.length > 0
        ? normalizarOutrosCustos(card.produto_outros_custos)
        : evResumo.outrosCustos;

    return baseList.map((c) => ({
      id: c.id,
      nome: c.nome,
      valor: c.valor > 0 ? String(c.valor) : '',
      incluido: true,
      pago: true,
      forma: 'PIX' as FormaPagamentoVenda
    }));
  });

  // 3. Parcelas / Mensalidades
  const existingParc = existing?.itens.find((i) => i.tipo === 'PARCELAS');
  const initialParcelas = existingParc?.parcelas
    ? Math.max(1, existingParc.parcelas)
    : card.produto_parcelas && card.produto_parcelas > 0
      ? card.produto_parcelas
      : evResumo.parcelas;
  const initialValorParcela = existingParc?.valor_parcela !== undefined
    ? existingParc.valor_parcela
    : card.produto_valor_mensal && card.produto_valor_mensal > 0
      ? card.produto_valor_mensal
      : evResumo.valorMensal > 0
        ? evResumo.valorMensal
        : initialParcelas > 0 && card.valor_estimado > 0
          ? r2(
              Math.max(
                0,
                card.valor_estimado -
                  (initialMatIsenta ? 0 : initialMatValor) -
                  evResumo.outrosCustosTotal
              ) / initialParcelas
            )
          : 0;

  const [parcelasQtd, setParcelasQtd] = useState<number>(initialParcelas);
  const [valorParcela, setValorParcela] = useState<string>(() =>
    initialValorParcela > 0 ? String(initialValorParcela) : ''
  );
  const [parcelasForma, setParcelasForma] = useState<FormaPagamentoVenda>(
    existingParc?.forma_pagamento || 'BOLETO'
  );
  const [parcelasPagasAgora, setParcelasPagasAgora] = useState<boolean>(
    Boolean(existingParc?.pago)
  );
  const [observacao, setObservacao] = useState<string>(existing?.observacao || '');
  const [pagamentoAgendado, setPagamentoAgendado] = useState<boolean>(
    Boolean(existing?.pagamento_agendado)
  );
  const [dataAgendamentoPagamento, setDataAgendamentoPagamento] = useState<string>(
    existing?.data_agendamento_pagamento || ''
  );

  const handleAddCusto = (nomeSugerido: string = '') => {
    setOutrosCustos((prev) => [
      ...prev,
      {
        id: `CST-${gerarCodigoAleatorio(4)}`,
        nome: nomeSugerido,
        valor: '',
        incluido: true,
        pago: true,
        forma: 'PIX'
      }
    ]);
  };

  const handleUpdateCusto = (id: string, patch: Partial<OutroCustoRow>) => {
    setOutrosCustos((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleRemoveCusto = (id: string) => {
    setOutrosCustos((prev) => prev.filter((r) => r.id !== id));
  };

  const resumo = useMemo(() => {
    const matVal = matriculaStatus === 'ISENTO' ? 0 : parseMoney(matriculaValor);
    const matPaga = matriculaStatus === 'PAGO' ? matVal : 0;

    let outrosContrato = 0;
    let outrosPagos = 0;
    for (const row of outrosCustos) {
      if (!row.incluido) continue;
      const v = parseMoney(row.valor);
      outrosContrato += v;
      if (row.pago) outrosPagos += v;
    }

    const qtd = Math.max(1, Math.floor(Number(parcelasQtd) || 1));
    const vParc = parseMoney(valorParcela);
    const parcelasTotal = r2(qtd * vParc);

    const totalRecebidoAgora = r2(
      matPaga + outrosPagos + (parcelasPagasAgora ? parcelasTotal : 0)
    );
    const totalContrato = r2(matVal + outrosContrato + parcelasTotal);

    const temMatriculaPendente = matriculaStatus === 'PENDENTE';
    const temOutroPendente = outrosCustos.some(
      (row) => row.incluido && parseMoney(row.valor) > 0 && !row.pago
    );
    const hasPendencia = temMatriculaPendente || temOutroPendente;

    return {
      matVal: r2(matVal),
      matPaga: r2(matPaga),
      outrosContrato: r2(outrosContrato),
      outrosPagos: r2(outrosPagos),
      qtd,
      vParc,
      parcelasTotal,
      totalRecebidoAgora,
      totalContrato,
      hasPendencia
    };
  }, [
    matriculaStatus,
    matriculaValor,
    outrosCustos,
    parcelasQtd,
    valorParcela,
    parcelasPagasAgora
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const itens: ItemPagamentoVenda[] = [
      {
        id: 'MATRICULA',
        tipo: 'MATRICULA',
        nome: 'Matrícula',
        valor: resumo.matVal,
        pago: matriculaStatus === 'PAGO' && resumo.matVal > 0,
        isento: matriculaStatus === 'ISENTO',
        forma_pagamento: matriculaStatus === 'PAGO' ? matriculaForma : undefined
      }
    ];

    for (const row of outrosCustos) {
      const v = parseMoney(row.valor);
      const nome = row.nome.trim();
      if (!nome && v <= 0) continue;
      itens.push({
        id: row.id,
        tipo: 'OUTRO_CUSTO',
        nome: nome || 'Custo adicional',
        valor: row.incluido ? v : 0,
        pago: row.incluido && row.pago && v > 0,
        isento: !row.incluido,
        forma_pagamento: row.incluido && row.pago ? row.forma : undefined
      });
    }

    itens.push({
      id: 'PARCELAS',
      tipo: 'PARCELAS',
      nome:
        resumo.qtd > 1
          ? `Parcelas (${resumo.qtd}x de ${formatarMoedaBRL(resumo.vParc)})`
          : 'Valor do Curso / Produto',
      valor: resumo.parcelasTotal,
      pago: parcelasPagasAgora && resumo.parcelasTotal > 0,
      forma_pagamento: parcelasForma,
      parcelas: resumo.qtd,
      valor_parcela: resumo.vParc
    });

    const registro: PagamentoGanhoRegistro = {
      data_pagamento: dataPagamento || new Date().toISOString().slice(0, 10),
      itens,
      total_matricula_paga: resumo.matPaga,
      total_outros_pagos: resumo.outrosPagos,
      total_outros_contrato: resumo.outrosContrato,
      total_parcelas_contratado: resumo.parcelasTotal,
      total_recebido_agora: resumo.totalRecebidoAgora,
      total_contrato: resumo.totalContrato,
      pagamento_pendente: resumo.hasPendencia,
      pagamento_agendado: resumo.hasPendencia ? pagamentoAgendado : false,
      data_agendamento_pagamento:
        resumo.hasPendencia && pagamentoAgendado && dataAgendamentoPagamento
          ? dataAgendamentoPagamento
          : undefined,
      observacao: observacao.trim() || undefined
    };

    const partes: string[] = [];
    if (matriculaStatus === 'ISENTO') {
      partes.push('Matrícula: Isento');
    } else if (matriculaStatus === 'PAGO' && resumo.matPaga > 0) {
      partes.push(
        `Matrícula paga: ${formatarMoedaBRL(resumo.matPaga)} (${FORMA_PAGAMENTO_LABELS[matriculaForma]})`
      );
    } else if (resumo.matVal > 0) {
      partes.push(`Matrícula pendente: ${formatarMoedaBRL(resumo.matVal)}`);
    }

    const outrosPagosLista = itens.filter(
      (i) => i.tipo === 'OUTRO_CUSTO' && !i.isento && i.valor > 0
    );
    if (outrosPagosLista.length > 0) {
      partes.push(
        outrosPagosLista
          .map(
            (i) =>
              `${i.nome}: ${formatarMoedaBRL(i.valor)}${
                i.pago && i.forma_pagamento
                  ? ` (Pago · ${FORMA_PAGAMENTO_LABELS[i.forma_pagamento]})`
                  : ' (Pendente)'
              }`
          )
          .join(', ')
      );
    }

    if (resumo.parcelasTotal > 0) {
      partes.push(
        `Parcelado: ${resumo.qtd}x ${formatarMoedaBRL(resumo.vParc)} = ${formatarMoedaBRL(
          resumo.parcelasTotal
        )} (${FORMA_PAGAMENTO_LABELS[parcelasForma]}${parcelasPagasAgora ? ' · Quitado' : ''})`
      );
    }

    const statusPgtoTexto = resumo.hasPendencia
      ? pagamentoAgendado
        ? `Pagamento pendente (agendado${
            dataAgendamentoPagamento ? ` para ${formatarDataBR(dataAgendamentoPagamento)}` : ''
          })`
        : 'Pagamento pendente (não agendado)'
      : 'Venda confirmada (Ganho)';

    const descricao = `${statusPgtoTexto} · Recebido no ato: ${formatarMoedaBRL(
      resumo.totalRecebidoAgora
    )} · Total do contrato: ${formatarMoedaBRL(resumo.totalContrato)}. ${partes.join(' | ')}${
      registro.observacao ? ` · Obs: ${registro.observacao}` : ''
    }`;

    onConfirm(registro, descricao);
  };

  return (
    <div
      className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/65 dark:bg-black/80 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-neutral-900 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-neutral-900 dark:text-neutral-100">
        {/* Header */}
        <div className="px-6 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 bg-emerald-50/60 dark:bg-emerald-950/25 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <CreditCard className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                {existing ? 'Editar Pagamento da Venda' : 'Registrar Pagamento — Venda Ganha'}
              </h3>
              <p className="text-[11px] text-neutral-600 dark:text-neutral-400 truncate">
                {leadNome}
                {evento ? ` · ${evento.nome}` : ''}
                {card.produto_nome ? ` (${card.produto_nome})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-white/70 dark:hover:bg-neutral-800 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1 text-xs">
          <div className="p-6 space-y-4 overflow-y-auto flex-1">
            {/* 1. Matrícula */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-neutral-900 dark:text-white">
                  1. Matrícula
                </span>
                <div className="inline-flex rounded-lg border border-neutral-300 dark:border-neutral-700 overflow-hidden text-[11px] font-semibold">
                  {(
                    [
                      { id: 'PAGO', label: 'Pago agora', cls: 'bg-emerald-600 text-white' },
                      { id: 'PENDENTE', label: 'Pendente', cls: 'bg-amber-400 text-amber-950' },
                      {
                        id: 'ISENTO',
                        label: 'Isento',
                        cls: 'bg-neutral-800 dark:bg-neutral-200 text-white dark:text-neutral-900'
                      }
                    ] as const
                  ).map((opt, idx) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMatriculaStatus(opt.id)}
                      className={`px-2.5 py-1 transition-colors cursor-pointer ${
                        idx > 0 ? 'border-l border-neutral-300 dark:border-neutral-700' : ''
                      } ${
                        matriculaStatus === opt.id
                          ? opt.cls
                          : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {matriculaStatus === 'ISENTO' ? (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                  Matrícula marcada como <strong>ISENTO (R$ 0,00)</strong>.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Valor da Matrícula (R$)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={matriculaValor}
                      onChange={(e) => setMatriculaValor(e.target.value)}
                      placeholder="150.00"
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                      Forma de Pagamento
                    </label>
                    <select
                      value={matriculaForma}
                      onChange={(e) => setMatriculaForma(e.target.value as FormaPagamentoVenda)}
                      disabled={matriculaStatus !== 'PAGO'}
                      className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white disabled:opacity-50 focus:outline-none focus:border-emerald-500"
                    >
                      {FORMAS_PAGAMENTO_OPCOES.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Pergunta de agendamento quando houver pagamento pendente */}
            {resumo.hasPendencia && (
              <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-700/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                    <CalendarClock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <div>
                      <p className="text-xs font-bold">
                        Pagamento pendente — foi agendado?
                      </p>
                      <p className="text-[10.5px] text-amber-800/80 dark:text-amber-300/80">
                        O card permanecerá em <strong>Ganho</strong> na cor <strong>amarela</strong> até a confirmação do pagamento.
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-amber-300 dark:border-amber-700 overflow-hidden text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setPagamentoAgendado(true)}
                      className={`px-3 py-1 transition-colors cursor-pointer ${
                        pagamentoAgendado
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70'
                      }`}
                    >
                      Sim, agendado
                    </button>
                    <button
                      type="button"
                      onClick={() => setPagamentoAgendado(false)}
                      className={`px-3 py-1 border-l border-amber-300 dark:border-amber-700 transition-colors cursor-pointer ${
                        !pagamentoAgendado
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 hover:bg-amber-100/70'
                      }`}
                    >
                      Não, em aberto
                    </button>
                  </div>
                </div>

                {pagamentoAgendado && (
                  <div className="max-w-xs">
                    <label className="block text-[11px] font-medium text-amber-900 dark:text-amber-200 mb-1">
                      Data agendada para o pagamento
                    </label>
                    <input
                      type="date"
                      value={dataAgendamentoPagamento}
                      onChange={(e) => setDataAgendamentoPagamento(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white dark:bg-neutral-900 border border-amber-300 dark:border-amber-700 rounded-lg font-mono text-xs text-neutral-900 dark:text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                )}
              </div>
            )}

            {/* 2. Material e Outros Custos */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-neutral-900 dark:text-white">
                    2. Material e Outros Custos
                  </span>
                  <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                    Marque os custos aplicáveis e se foram pagos agora.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {['Material', 'Certificação'].map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => handleAddCusto(sug)}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 hover:border-emerald-400 text-[10px] font-medium text-neutral-600 dark:text-neutral-300 cursor-pointer"
                    >
                      + {sug}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => handleAddCusto('')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Adicionar</span>
                  </button>
                </div>
              </div>

              {outrosCustos.length === 0 ? (
                <p className="text-[11px] text-neutral-400 italic">
                  Nenhum custo extra lançado neste evento. Use os botões acima se precisar cobrar material, certificação ou outra taxa.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {outrosCustos.map((row) => (
                    <div
                      key={row.id}
                      className={`p-2.5 rounded-lg border space-y-2 transition-colors ${
                        row.incluido
                          ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700'
                          : 'bg-neutral-100/60 dark:bg-neutral-900/40 border-dashed border-neutral-300 dark:border-neutral-800 opacity-65'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 cursor-pointer shrink-0">
                          <input
                            type="checkbox"
                            checked={row.incluido}
                            onChange={(e) =>
                              handleUpdateCusto(row.id, {
                                incluido: e.target.checked,
                                pago: e.target.checked ? row.pago : false
                              })
                            }
                            className="accent-emerald-600"
                          />
                          <span>Cobrar</span>
                        </label>
                        <input
                          type="text"
                          value={row.nome}
                          onChange={(e) => handleUpdateCusto(row.id, { nome: e.target.value })}
                          placeholder="Descrição (ex: Material didático)"
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveCusto(row.id)}
                          title="Remover item"
                          className="p-1 text-neutral-400 hover:text-rose-600 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {row.incluido && (
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-4">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.valor}
                              onChange={(e) => handleUpdateCusto(row.id, { valor: e.target.value })}
                              placeholder="Valor (R$)"
                              className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-xs text-neutral-900 dark:text-white"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={row.pago}
                                onChange={(e) =>
                                  handleUpdateCusto(row.id, { pago: e.target.checked })
                                }
                                className="accent-emerald-600"
                              />
                              <span>{row.pago ? 'Pago agora' : 'Pendente'}</span>
                            </label>
                          </div>
                          <div className="sm:col-span-5">
                            <select
                              value={row.forma}
                              onChange={(e) =>
                                handleUpdateCusto(row.id, {
                                  forma: e.target.value as FormaPagamentoVenda
                                })
                              }
                              disabled={!row.pago}
                              className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-neutral-900 dark:text-white disabled:opacity-50"
                            >
                              {FORMAS_PAGAMENTO_OPCOES.map((op) => (
                                <option key={op.value} value={op.value}>
                                  {op.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. Parcelas / Mensalidades */}
            <div className="p-4 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-neutral-900 dark:text-white">
                  3. Mensalidades / Parcelas
                </span>
                <span className="text-xs font-mono font-bold text-neutral-800 dark:text-neutral-200">
                  {resumo.qtd}x de {formatarMoedaBRL(resumo.vParc)} ={' '}
                  {formatarMoedaBRL(resumo.parcelasTotal)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Parcelas (x)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={parcelasQtd}
                    onChange={(e) => setParcelasQtd(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Valor da Parcela (R$)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={valorParcela}
                    onChange={(e) => setValorParcela(e.target.value)}
                    placeholder="159.90"
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                    Forma de Pagamento
                  </label>
                  <select
                    value={parcelasForma}
                    onChange={(e) => setParcelasForma(e.target.value as FormaPagamentoVenda)}
                    className="w-full px-3 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                  >
                    {FORMAS_PAGAMENTO_OPCOES.map((op) => (
                      <option key={op.value} value={op.value}>
                        {op.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={parcelasPagasAgora}
                  onChange={(e) => setParcelasPagasAgora(e.target.checked)}
                  className="accent-emerald-600"
                />
                <span>Valor total das parcelas já foi pago à vista / quitado agora</span>
              </label>
            </div>

            {/* Data + Observação */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Data do Pagamento
                </label>
                <input
                  type="date"
                  value={dataPagamento}
                  onChange={(e) => setDataPagamento(e.target.value)}
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg font-mono text-neutral-900 dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mb-1">
                  Observação do Pagamento (opcional)
                </label>
                <input
                  type="text"
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  placeholder="Ex: Comprovante enviado no WhatsApp, 1ª parcela vence dia 10..."
                  className="w-full px-3 py-2 bg-neutral-50 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-neutral-900 dark:text-white"
                />
              </div>
            </div>

            {/* Resumo Contábil */}
            <div className="p-4 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Matrícula Paga
                </p>
                <p className="text-sm font-bold font-mono text-neutral-900 dark:text-white mt-0.5">
                  {matriculaStatus === 'ISENTO' ? 'Isento' : formatarMoedaBRL(resumo.matPaga)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Extras Pagos
                </p>
                <p className="text-sm font-bold font-mono text-neutral-900 dark:text-white mt-0.5">
                  {formatarMoedaBRL(resumo.outrosPagos)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Recebido no Ato
                </p>
                <p className="text-base font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatarMoedaBRL(resumo.totalRecebidoAgora)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  Total Contrato
                </p>
                <p className="text-sm font-bold font-mono text-neutral-900 dark:text-white mt-0.5">
                  {formatarMoedaBRL(resumo.totalContrato)}
                </p>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/60 flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
              Contabilizado automaticamente no Dashboard
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className={`px-4 py-2 font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors ${
                  resumo.hasPendencia
                    ? 'bg-amber-400 hover:bg-amber-300 text-amber-950'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {existing
                    ? 'Salvar Pagamento'
                    : resumo.hasPendencia
                      ? pagamentoAgendado
                        ? 'Manter em Ganho (Agendado)'
                        : 'Manter em Ganho (Pendente)'
                      : 'Confirmar Pagamento e Ganho'}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
