#!/usr/bin/env bash
set -e

cd "$(dirname "$0")"

echo "========================================================"
echo "   AGENDA ATIVA - MOTOR WHATSAPP (BAILEYS)"
echo "========================================================"
echo ""

if ! command -v node >/dev/null 2>&1; then
  echo "[ERRO] Node.js nao encontrado!"
  echo "Baixe e instale a versao LTS em: https://nodejs.org"
  exit 1
fi

if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp ".env.example" ".env"
  echo "[AVISO] Arquivo .env criado a partir do .env.example."
  echo "Abra o arquivo .env e preencha WHATSAPP_ENGINE_SECRET e AGENDA_ATIVA_WEBHOOK_URL."
  echo "Depois rode este script novamente."
  exit 0
fi

if [ ! -d "node_modules" ]; then
  echo "[1/2] Instalando dependencias pela primeira vez (aguarde)..."
  npm install
fi

echo "[2/2] Iniciando Motor WhatsApp..."
echo "Mantenha esta janela aberta enquanto usar o WhatsApp."
echo "Dica: em outro terminal, rode o ngrok na porta configurada (padrao 3001)."
echo ""
npm start
