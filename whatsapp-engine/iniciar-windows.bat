@echo off
chcp 65001 >nul
title Agenda Ativa - Motor WhatsApp

echo ========================================================
echo    AGENDA ATIVA - MOTOR WHATSAPP (BAILEYS)
echo ========================================================
echo.

cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERRO] Node.js nao encontrado!
  echo Baixe e instale a versao LTS em: https://nodejs.org
  echo Depois feche esta janela e clique novamente neste arquivo.
  echo.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
    echo [AVISO] Arquivo .env criado a partir do .env.example.
    echo Abra o arquivo .env com o Bloco de Notas e preencha:
    echo   - WHATSAPP_ENGINE_SECRET
    echo   - AGENDA_ATIVA_WEBHOOK_URL
    echo Depois salve e execute este arquivo novamente.
    echo.
    pause
    exit /b 0
  )
)

if not exist "node_modules" (
  echo [1/2] Instalando dependencias pela primeira vez (aguarde)...
  call npm install
  if %errorlevel% neq 0 (
    echo [ERRO] Falha ao instalar dependencias. Verifique sua internet.
    pause
    exit /b 1
  )
)

echo [2/2] Iniciando Motor WhatsApp...
echo Mantenha esta janela aberta enquanto usar o WhatsApp.
echo Dica: em outra janela, ligue o ngrok apontando para a porta configurada (padrao 3001).
echo.
call npm start

echo.
echo Motor encerrado.
pause
