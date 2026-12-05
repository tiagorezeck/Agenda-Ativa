import {
  CrmOportunidadeEntity,
  EventoCustoAdicional,
  EventoEntity,
  FormaPagamentoVenda
} from '../types/database';

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const FORMA_PAGAMENTO_LABELS: Record<FormaPagamentoVenda, string> = {
  PIX: 'Pix',
  DINHEIRO: 'Dinheiro',
  CARTAO_CREDITO: 'Cartão de Crédito',
  CARTAO_DEBITO: 'Cartão de Débito',
  BOLETO: 'Boleto',
  TRANSFERENCIA: 'Transferência',
  OUTRO: 'Outro'
};

export const FORMAS_PAGAMENTO_OPCOES: Array<{ value: FormaPagamentoVenda; label: string }> = [
  { value: 'PIX', label: 'Pix' },
  { value: 'DINHEIRO', label: 'Dinheiro' },
  { value: 'CARTAO_CREDITO', label: 'Cartão de Crédito' },
  { value: 'CARTAO_DEBITO', label: 'Cartão de Débito' },
  { value: 'BOLETO', label: 'Boleto' },
  { value: 'TRANSFERENCIA', label: 'Transferência' },
  { value: 'OUTRO', label: 'Outro' }
];

export interface ProdutoCustosResumo {
  valorMensal: number;
  parcelas: number;
  parcelasTotal: number;
  matriculaIsenta: boolean;
  matriculaValor: number;
  outrosCustos: EventoCustoAdicional[];
  outrosCustosTotal: number;
  valorFinal: number;
}

export function normalizarOutrosCustos(
  raw?: EventoCustoAdicional[] | null
): EventoCustoAdicional[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx) => ({
      id: String(item?.id || `CST-${idx + 1}`),
      nome: String(item?.nome || '').trim(),
      valor: round2(Math.max(0, Number(String(item?.valor ?? 0).replace(',', '.')) || 0))
    }))
    .filter((item) => item.nome.length > 0 || item.valor > 0);
}

export function getEventoCustosResumo(
  evento?: Partial<EventoEntity> | null
): ProdutoCustosResumo {
  const valorMensal = round2(Math.max(0, Number(evento?.produto_valor_mensal) || 0));
  const parcelas = Math.max(1, Math.floor(Number(evento?.produto_parcelas) || 1));
  const parcelasTotal = round2(valorMensal * parcelas);

  const matriculaIsenta =
    evento?.produto_matricula_isenta !== undefined
      ? Boolean(evento.produto_matricula_isenta)
      : (Number(evento?.produto_matricula_valor) || 0) <= 0;

  const matriculaValor = matriculaIsenta
    ? 0
    : round2(Math.max(0, Number(evento?.produto_matricula_valor) || 0));

  const outrosCustos = normalizarOutrosCustos(evento?.produto_outros_custos);
  const outrosCustosTotal = round2(
    outrosCustos.reduce((acc, item) => acc + item.valor, 0)
  );

  const somaCalculada = round2(matriculaValor + parcelasTotal + outrosCustosTotal);
  const valorFinal =
    somaCalculada > 0
      ? somaCalculada
      : round2(Math.max(0, Number(evento?.produto_valor) || 0));

  return {
    valorMensal,
    parcelas,
    parcelasTotal: somaCalculada > 0 ? parcelasTotal : valorFinal,
    matriculaIsenta,
    matriculaValor,
    outrosCustos,
    outrosCustosTotal,
    valorFinal
  };
}

export interface CrmVendaBreakdown {
  matriculaValor: number;
  matriculaIsenta: boolean;
  matriculaPagaConfirmada: boolean;
  parcelasTotal: number;
  outrosCustos: EventoCustoAdicional[];
  outrosCustosTotal: number;
  outrosCustosPagos: number;
  totalRecebidoAgora: number;
  total: number;
  possuiRegistroPagamento: boolean;
  pagamentosPorForma: Array<{ forma: FormaPagamentoVenda; valor: number }>;
}

export function getCrmCardVendaBreakdown(
  card: CrmOportunidadeEntity,
  eventoFallback?: EventoEntity | null
): CrmVendaBreakdown {
  const reg = card.pagamento_ganho;
  if (reg && Array.isArray(reg.itens)) {
    const matItem = reg.itens.find((i) => i.tipo === 'MATRICULA');
    const outrosItens = reg.itens.filter((i) => i.tipo === 'OUTRO_CUSTO');
    const formaMap = new Map<FormaPagamentoVenda, number>();

    for (const item of reg.itens) {
      if (item.pago && !item.isento && item.valor > 0) {
        const f: FormaPagamentoVenda = item.forma_pagamento || 'OUTRO';
        formaMap.set(f, round2((formaMap.get(f) || 0) + item.valor));
      }
    }

    const matPaga = round2(Math.max(0, Number(reg.total_matricula_paga) || 0));
    const outrosContrato = round2(
      Math.max(
        0,
        Number(reg.total_outros_contrato) ||
          outrosItens.reduce((acc, i) => acc + (i.isento ? 0 : Math.max(0, i.valor)), 0)
      )
    );
    const outrosPagos = round2(Math.max(0, Number(reg.total_outros_pagos) || 0));
    const parcelasTotal = round2(Math.max(0, Number(reg.total_parcelas_contratado) || 0));
    const totalContrato = round2(
      Math.max(0, Number(reg.total_contrato) || matPaga + parcelasTotal + outrosContrato)
    );
    const totalRecebidoAgora = round2(
      Math.max(0, Number(reg.total_recebido_agora) || matPaga + outrosPagos)
    );

    return {
      matriculaValor: matPaga,
      matriculaIsenta: Boolean(matItem?.isento) || (matPaga <= 0 && !matItem?.valor),
      matriculaPagaConfirmada: Boolean(matItem?.pago && !matItem?.isento && matPaga > 0),
      parcelasTotal,
      outrosCustos: outrosItens
        .filter((i) => !i.isento && i.valor > 0)
        .map((i) => ({ id: i.id, nome: i.nome, valor: round2(i.valor) })),
      outrosCustosTotal: outrosContrato,
      outrosCustosPagos: outrosPagos,
      totalRecebidoAgora,
      total: totalContrato,
      possuiRegistroPagamento: true,
      pagamentosPorForma: Array.from(formaMap.entries()).map(([forma, valor]) => ({
        forma,
        valor
      }))
    };
  }

  // Fallback para cards antigos (fechados antes do modal de pagamento)
  const hasCardMatricula =
    card.produto_matricula_isenta !== undefined ||
    card.produto_matricula_valor !== undefined;
  const hasCardOutros = Array.isArray(card.produto_outros_custos);

  const evResumo = getEventoCustosResumo(eventoFallback);

  const matriculaIsenta = hasCardMatricula
    ? Boolean(card.produto_matricula_isenta) ||
      (Number(card.produto_matricula_valor) || 0) <= 0
    : evResumo.matriculaIsenta;

  const baseMatricula = matriculaIsenta
    ? 0
    : hasCardMatricula
      ? round2(Math.max(0, Number(card.produto_matricula_valor) || 0))
      : evResumo.matriculaValor;

  const outrosCustos = hasCardOutros
    ? normalizarOutrosCustos(card.produto_outros_custos)
    : evResumo.outrosCustos;

  const baseOutrosTotal = round2(
    outrosCustos.reduce((acc, item) => acc + item.valor, 0)
  );

  const cardMensal = round2(Math.max(0, Number(card.produto_valor_mensal) || 0));
  const cardParcelas = Math.max(1, Math.floor(Number(card.produto_parcelas) || 1));
  const baseParcelas =
    cardMensal > 0 ? round2(cardMensal * cardParcelas) : evResumo.parcelasTotal;

  const somaBase = round2(baseMatricula + baseParcelas + baseOutrosTotal);
  const valorRegistrado = round2(
    Math.max(0, Number(card.valor_fechado) || Number(card.valor_estimado) || 0)
  );

  if (valorRegistrado === 0 || Math.abs(valorRegistrado - somaBase) < 0.02) {
    return {
      matriculaValor: baseMatricula,
      matriculaIsenta: baseMatricula <= 0,
      matriculaPagaConfirmada: baseMatricula > 0,
      parcelasTotal: baseParcelas,
      outrosCustos,
      outrosCustosTotal: baseOutrosTotal,
      outrosCustosPagos: 0,
      totalRecebidoAgora: baseMatricula,
      total: somaBase,
      possuiRegistroPagamento: false,
      pagamentosPorForma: []
    };
  }

  if (
    baseParcelas > 0 &&
    (baseMatricula > 0 || baseOutrosTotal > 0) &&
    Math.abs(valorRegistrado - baseParcelas) < 0.02 &&
    !card.valor_fechado
  ) {
    return {
      matriculaValor: baseMatricula,
      matriculaIsenta: baseMatricula <= 0,
      matriculaPagaConfirmada: baseMatricula > 0,
      parcelasTotal: baseParcelas,
      outrosCustos,
      outrosCustosTotal: baseOutrosTotal,
      outrosCustosPagos: 0,
      totalRecebidoAgora: baseMatricula,
      total: somaBase,
      possuiRegistroPagamento: false,
      pagamentosPorForma: []
    };
  }

  const mat = round2(Math.min(baseMatricula, valorRegistrado));
  const outros = round2(
    Math.min(baseOutrosTotal, Math.max(0, valorRegistrado - mat))
  );
  const parcelado = round2(Math.max(0, valorRegistrado - mat - outros));

  return {
    matriculaValor: mat,
    matriculaIsenta: mat <= 0,
    matriculaPagaConfirmada: mat > 0,
    parcelasTotal: parcelado,
    outrosCustos,
    outrosCustosTotal: outros,
    outrosCustosPagos: 0,
    totalRecebidoAgora: mat,
    total: valorRegistrado,
    possuiRegistroPagamento: false,
    pagamentosPorForma: []
  };
}

export function isGanhoPagamentoPendente(card?: CrmOportunidadeEntity | null): boolean {
  if (!card || card.estagio !== 'GANHO') return false;
  const reg = card.pagamento_ganho;
  if (!reg) return false;
  if (typeof reg.pagamento_pendente === 'boolean') return reg.pagamento_pendente;
  return (reg.itens || []).some(
    (item) =>
      (item.tipo === 'MATRICULA' || item.tipo === 'OUTRO_CUSTO') &&
      !item.isento &&
      (Number(item.valor) || 0) > 0 &&
      !item.pago
  );
}

