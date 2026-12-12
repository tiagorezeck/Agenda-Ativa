# Como Usar o WhatsApp no Agenda Ativa (Guia Passo a Passo)

Este guia foi feito para **qualquer pessoa configurar sem saber programar**.

Você pode **testar 100% grátis** rodando o motor do WhatsApp no seu próprio computador com **ngrok** (domínio fixo gratuito) e, quando quiser deixar ligado 24 horas por dia sem depender do computador, **migrar para o Railway trocando apenas 1 endereço (URL)** na Vercel.

---

## O que você precisa antes de começar (só 1 vez)

1. **Node.js instalado no computador** (versão LTS):
   - Acesse: https://nodejs.org
   - Baixe a opção **LTS**, abra o instalador e clique em **Avançar** até concluir.
2. **Uma senha secreta inventada por você** (para proteger a comunicação entre o site e o WhatsApp):
   - Exemplo: `AgendaAtiva#2026!Segredo99` (invente a sua e anote no Bloco de Notas).

---

## Passo 1 — Criar conta grátis no ngrok e pegar sua URL fixa

O **ngrok** cria um endereço fixo na internet (`https://alguma-coisa.ngrok-free.app`) que aponta para o seu computador.

1. Acesse https://ngrok.com e clique em **Sign up for free** (pode entrar com sua conta Google).
2. No painel do ngrok, vá em **Your Authtoken** e copie o comando que começa com:
   ```
   ngrok config add-authtoken ...
   ```
3. Baixe e instale o ngrok no seu computador (menu **Setup & Installation** → escolha **Windows** ou **Mac**).
4. Abra o terminal (**Prompt de Comando** no Windows ou **Terminal** no Mac) e cole o comando `ngrok config add-authtoken ...` apertando **Enter**.
5. Agora volte no site do ngrok → menu **Cloud Edge / Domains** (ou **Universal Gateway → Domains**) e clique em **Create Domain** (o plano gratuito dá **1 domínio fixo grátis**).
6. Copie esse endereço fixo (exemplo: `meu-agenda.ngrok-free.app`). A sua URL completa será:
   ```
   https://meu-agenda.ngrok-free.app
   ```

---

## Passo 2 — Preencher as variáveis na Vercel

1. Acesse o painel da **Vercel** → abra o projeto do **Agenda Ativa**.
2. Clique em **Settings** → **Environment Variables**.
3. Adicione estas variáveis:
   - **Nome:** `WHATSAPP_ENGINE_URL`
     - **Valor:** a URL fixa do ngrok (ex.: `https://meu-agenda.ngrok-free.app`, **sem barra `/` no final**).
   - **Nome:** `WHATSAPP_ENGINE_SECRET`
     - **Valor:** a senha secreta que você inventou.
   - **Nome:** `GEMINI_API_KEY` *(se ainda não existir)*
     - **Valor:** sua chave da API do Gemini (usada pela IA Tira-Dúvidas e pelo Radar de Oportunidades).
4. Salve e clique em **Deployments → Redeploy** para o site carregar as novas variáveis.

> **Dica rápida:** para testes locais, você também pode colar a `WHATSAPP_ENGINE_URL` diretamente dentro do sistema em **WhatsApp → Conexão & QR**.

---

## Passo 3 — Ligar a pasta `/whatsapp-engine` no seu computador

### 3.1. Configurar o arquivo `.env` (só na primeira vez)
1. Abra a pasta **`whatsapp-engine`** dentro do projeto.
2. Copie o arquivo **`.env.example`** e renomeie a cópia para **`.env`** *(se você clicar no arquivo de iniciar abaixo, ele cria o `.env` automaticamente para você!)*.
3. Abra o **`.env`** com o Bloco de Notas (Windows) ou Editor de Texto (Mac) e preencha:
   ```env
   PORT=3001
   WHATSAPP_ENGINE_SECRET=SUA_MESMA_SENHA_DA_VERCEL
   AGENDA_ATIVA_WEBHOOK_URL=https://SEU-SITE.vercel.app/api/whatsapp/webhook
   ```
4. Salve e feche o arquivo.

### 3.2. Iniciar com 1 clique
- **No Windows:** dê dois cliques em **`iniciar-windows.bat`**.
  - Na primeira vez ele baixa as bibliotecas sozinho (leva 1 a 2 minutos). Nas próximas vezes liga em segundos!
- **No Mac:** abra o Terminal dentro da pasta `whatsapp-engine` e rode:
  ```bash
  chmod +x iniciar-mac.sh
  ./iniciar-mac.sh
  ```

### 3.3. Ligar o túnel ngrok (em outra janela do terminal)
Abra uma **segunda janela** do Prompt de Comando / Terminal e rode:
```bash
ngrok http --url=SEU-DOMINIO.ngrok-free.app 3001
```
*(troque `SEU-DOMINIO.ngrok-free.app` pelo domínio fixo criado no Passo 1).*

### 3.4. Ler o QR Code dentro do Agenda Ativa
1. Abra o **Agenda Ativa** no navegador.
2. No menu lateral, clique em **WhatsApp → Conexão & QR**.
3. Clique em **Conectar / Gerar QR Code**.
4. No celular, abra o **WhatsApp → Aparelhos conectados → Conectar aparelho** e aponte a câmera para o QR Code na tela.
5. Pronto! A sessão fica salva na pasta `whatsapp-engine/data`. Quando reiniciar o computador, ele reconecta sozinho sem precisar ler o QR de novo.

---

## Passo 4 — Como migrar para o Railway no futuro (24h online sem PC ligado)

Quando quiser parar de usar seu computador e deixar o WhatsApp rodando na nuvem 24/7:

1. Crie uma conta em https://railway.app e conecte o mesmo repositório GitHub do projeto.
2. Clique em **New Project → Deploy from GitHub repo** e escolha o repositório do Agenda Ativa.
3. Abra o serviço criado → **Settings**:
   - Em **Root Directory**, coloque: `/whatsapp-engine`
   - Em **Networking → Generate Domain**, clique para gerar a URL pública (ex.: `https://agenda-whatsapp.up.railway.app`).
4. **IMPORTANTE — Criar Volume persistente** (para não perder o QR Code quando o Railway reiniciar):
   - No serviço, clique em **Volumes → Add Volume**.
   - Em **Mount Path**, coloque: `/app/data`
5. Em **Variables** no Railway, adicione:
   - `PORT` = `3001`
   - `DATA_DIR` = `/app/data`
   - `WHATSAPP_ENGINE_SECRET` = *(a mesma senha da Vercel)*
   - `AGENDA_ATIVA_WEBHOOK_URL` = `https://SEU-SITE.vercel.app/api/whatsapp/webhook`
6. Aguarde o deploy ficar verde (**Online**).
7. Volte na **Vercel → Settings → Environment Variables** e **troque apenas `WHATSAPP_ENGINE_URL`** para a nova URL do Railway (ex.: `https://agenda-whatsapp.up.railway.app`).
8. Faça **Redeploy** na Vercel, abra **WhatsApp → Conexão & QR** no sistema e leia o QR Code uma última vez.

**Nenhum código precisa ser alterado!**

---

## Dúvidas comuns

- **Desliguei o computador. As mensagens automáticas somem?**
  Não! Quando o motor está offline, o Agenda Ativa guarda as mensagens na aba **WhatsApp → Lembretes & Fila**. Assim que você ligar o motor novamente, clique em **Reenviar Agora**.
- **Respondi um cliente pelo celular. A IA vai atrapalhar a conversa?**
  Não! Sempre que você responde pelo celular ou manualmente pelo chat do sistema, a IA é **pausada automaticamente** para aquele contato pelo tempo configurado em **Automações & IA** (padrão: 60 minutos).
- **Como usar o Radar de Oportunidades (repick e novos interesses)?**
  Vá em **WhatsApp → Radar IA** e clique em **Escanear Oportunidades**. O agente lê as conversas recentes, cruza com o CRM e lista quem merece repick, quem tem perfil para outro curso/evento e já monta a mensagem pronta para enviar em 1 clique.
