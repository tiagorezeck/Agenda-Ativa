// =========================================================================
// AGENDA ATIVA — MOTOR UNIVERSAL v2.1 UNIFICADO (DRIVE + SHEETS + SETUP + ENGSEG)
// Arquitetura Híbrida: Google Drive (JSON Mestre) + Sheets (Batch) + GAS
// =========================================================================
//
// INSTRUÇÕES DE IMPLANTAÇÃO (CÓDIGO ÚNICO):
// 1. Acesse script.new (ou Extensões > Apps Script na sua planilha).
// 2. Cole TODO este código único em Code.gs (já inclui o instalador das 13 abas).
// 3. (Opcional) Execute 'testConnection' ou 'inicializarPlanilha' para autorizar/criar abas.
// 4. Clique em Implantar > Nova Implantação > Tipo: App da Web.
// 5. Executar como: "Eu" | Quem tem acesso: "Qualquer pessoa".
// 6. Copie a URL /exec e cole em Configurações > Motor DADOS DRIVE.
// =========================================================================

// Função de teste para executar no editor e autorizar todas as permissões com 1 clique:
function testConnection() {
  var props = PropertiesService.getScriptProperties();
  props.getProperty("API_SECRET");
  var cache = CacheService.getScriptCache();
  cache.put("AGENDA_ATIVA_PING_TEST", "ok", 10);
  var folders = getAgendaAtivaFolders();
  var ss = getOrCreateSpreadsheet(folders.data);
  try { ScriptApp.getProjectTriggers(); } catch (eTrig) {}
  var pingOut = doGet({ parameter: { action: "ping" } });
  var pingText = pingOut && pingOut.getContent ? pingOut.getContent() : "";
  Logger.log("Conexão e permissões ativas! Planilha: " + ss.getName() + " (" + ss.getUrl() + ")");
  Logger.log("Resposta Ping: " + pingText);
  return "OK: Conexão autorizada com sucesso! Planilha: " + ss.getUrl();
}

// Instalador unificado (antigo SetupSheet.gs): cria e formata todas as 13 abas
function inicializarPlanilha() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    var folders = getAgendaAtivaFolders();
    ss = getOrCreateSpreadsheet(folders.data);
  }

  for (var sheetName in SHEETS_SCHEMA) {
    getOrCreateSheet(ss, sheetName, SHEETS_SCHEMA[sheetName]);
  }

  var configSheet = ss.getSheetByName("CONFIG");
  if (configSheet && configSheet.getLastRow() <= 1) {
    var now = new Date().toISOString();
    configSheet.appendRow(["EMPRESA_NOME", "Agenda Ativa", "Razão Social / Nome Fantasia", now]);
    configSheet.appendRow(["FUSO_HORARIO", "America/Sao_Paulo", "Fuso horário oficial", now]);
    configSheet.appendRow(["WHATSAPP_CONTATO", "", "WhatsApp de suporte", now]);
    configSheet.appendRow(["TERMOS_LGPD", "Seus dados serão utilizados exclusivamente para contato e realização do atendimento.", "Texto de consentimento LGPD", now]);
  }

  var userSheet = ss.getSheetByName("USUARIOS");
  if (userSheet && userSheet.getLastRow() <= 1) {
    var nowUsr = new Date().toISOString();
    userSheet.appendRow([
      "USR-001", "Administrador", "admin", "admin", "",
      "", "Administrador", "Administração", "", "ADMIN", "{}", true, nowUsr, nowUsr
    ]);
  }

  try {
    SpreadsheetApp.getUi().alert("Sucesso! As 13 abas do Agenda Ativa foram criadas e formatadas.");
  } catch (eUi) {}

  Logger.log("Planilha inicializada com as 13 abas: " + ss.getUrl());
  return "OK: As 13 abas foram criadas e formatadas em " + ss.getName() + " (" + ss.getUrl() + ")";
}

var ROOT_FOLDER_NAME = "Agenda Ativa";
var DATA_FOLDER_NAME = "AppDatabase_Data";
var BACKUP_FOLDER_NAME = "Backups";
var MEDIA_FOLDER_NAME = "Midia";
var SPREADSHEET_BASE_NAME = "AGENDA_ATIVA_DATABASE_SHEETS";
var ROOT_FILE_NAME = "database_root.json";

var CACHE_KEY_ROOT = "AGENDA_ATIVA_DATABASE_ROOT_V2";
var CACHE_CHUNK_SIZE = 80000; // Seguro abaixo do limite de 100KB do CacheService
var CACHE_TTL_SECONDS = 1800; // 30 minutos em memória
var MAX_LOGS_IN_ROOT = 500;

var SHEETS_SCHEMA = {
  CONFIG: ["chave", "valor", "descricao", "atualizado_em"],
  USUARIOS: [
    "id_usuario", "nome", "email", "senha", "foto_url", "telefone",
    "cargo", "departamento", "observacoes", "perfil", "permissoes", "ativo", "criado_em", "atualizado_em"
  ],
  EVENTOS: [
    "id_evento", "slug", "nome", "descricao", "imagem_url",
    "produto_nome", "produto_valor_mensal", "produto_parcelas", "produto_valor", "exibir_produto_publico",
    "solicitar_local", "label_local", "local_opcoes",
    "modo_datas", "recorrencia_ativa", "datas_especificas",
    "data_inicio", "data_fim", "dias_semana", "duracao_minutos",
    "intervalo_minutos", "capacidade_padrao", "responsavel_id",
    "status", "agenda_publica_ativa", "motivo_indisponivel", "mensagem_indisponivel", "permitir_lista_espera",
    "mensagem_confirmacao", "permite_cancelamento",
    "horas_antecedencia_cancelamento", "visitas",
    "id_evento_pai", "nome_edicao", "numero_edicao", "fase_atual", "fase_rotulo", "fases_historico",
    "criado_em", "atualizado_em"
  ],
  HORARIOS: ["id_horario", "id_evento", "hora_inicio", "hora_fim", "capacidade", "dias_aplicaveis", "ativo"],
  BLOQUEIOS: ["id_bloqueio", "id_evento", "data", "hora_inicio", "hora_fim", "motivo", "criado_por", "criado_em"],
  AGENDAMENTOS: [
    "id_agendamento", "protocolo", "id_evento", "id_lead",
    "data_agendamento", "hora_inicio", "hora_fim", "status",
    "local", "aluno_ganhador", "turma", "fase_numero",
    "motivo_cancelamento", "cancelado_em", "criado_em"
  ],
  LEADS: [
    "id_lead", "nome", "whatsapp", "email", "local", "aluno_ganhador", "status_cliente",
    "origem_primeiro_evento", "total_agendamentos", "data_ultimo_agendamento",
    "responsavel_id", "observacoes", "excluido", "excluido_em", "criado_em", "atualizado_em"
  ],
  CAMPOS_FORMULARIO: [
    "id_campo", "id_evento", "nome_campo", "label", "tipo",
    "obrigatorio", "placeholder", "opcoes", "ordem", "ativo"
  ],
  RESPOSTAS: ["id_resposta", "id_agendamento", "id_lead", "id_campo", "label_campo", "valor", "criado_em"],
  CRM: [
    "id_oportunidade", "id_lead", "id_agendamento_origem", "titulo", "produto_nome",
    "produto_valor_mensal", "produto_parcelas",
    "estagio", "sub_status", "valor_estimado", "valor_fechado", "responsavel_id",
    "data_proximo_followup", "motivo_perda", "data_fechamento",
    "ordem_coluna", "criado_em", "atualizado_em", "repick", "repick_fase"
  ],
  HISTORICO_CRM: [
    "id_historico", "id_oportunidade", "tipo", "estagio_anterior",
    "estagio_novo", "descricao", "usuario_id", "criado_em"
  ],
  TAREFAS: [
    "id_tarefa", "id_oportunidade", "id_lead", "titulo", "descricao",
    "data_vencimento", "hora", "concluida", "cancelada",
    "responsavel_id", "criada_em", "concluida_em", "cancelada_em"
  ],
  NOTIFICACOES: [
    "id_notificacao", "tipo", "titulo", "mensagem", "lida", "criado_em"
  ],
  METAS: [
    "id_meta", "responsavel_id", "titulo", "tipo", "meta_alvo",
    "valor_manual", "periodo", "id_evento", "meta_visitas",
    "meta_leads", "meta_conversao", "criado_em"
  ],
  LOGS: ["id_log", "nivel", "origem", "acao", "detalhes", "ip_ou_user_agent", "timestamp"]
};

// =========================================================================
// DO GET (CONSULTAS RÁPIDAS COM CACHE <100ms ANTES DE TOCAR NO DRIVE)
// =========================================================================
function buildPublicBookingPayload(dbObj) {
  var db = dbObj || {};
  var rawLeads = Array.isArray(db.leads) ? db.leads : [];
  var slimLeads = [];
  for (var i = 0; i < rawLeads.length; i++) {
    var l = rawLeads[i];
    if (!l || l.excluido === true) continue;
    slimLeads.push({
      id_lead: l.id_lead,
      nome: l.nome,
      whatsapp: l.whatsapp,
      email: l.email || ""
    });
  }
  return {
    config: Array.isArray(db.config) ? db.config : [],
    usuarios: [],
    eventos: Array.isArray(db.eventos) ? db.eventos : [],
    horarios: Array.isArray(db.horarios) ? db.horarios : [],
    bloqueios: Array.isArray(db.bloqueios) ? db.bloqueios : [],
    agendamentos: Array.isArray(db.agendamentos) ? db.agendamentos : [],
    leads: slimLeads,
    campos_formulario: Array.isArray(db.campos_formulario) ? db.campos_formulario : [],
    respostas: [],
    crm: [],
    historico_crm: [],
    tarefas: [],
    logs: []
  };
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = params.action || "get";

    // 0. Validação de Token de Segurança (API_SECRET)
    var auth = validateSecurityToken(e, null);
    if (!auth.valid) {
      return jsonResponse({ status: "unauthorized", statusCode: 401, message: auth.error }, 401);
    }

    // 0B. VIA EXPRESSA DE CACHE EM MEMÓRIA (<100ms — SEM CHAMAR DRIVEAPP)
    var isFastReadAction =
      action === "get" ||
      action === "GET_DATABASE" ||
      action === "GET_PUBLIC_BOOKING" ||
      action === "GET_EVENT_BY_SLUG";

    if (isFastReadAction && !params.nocache) {
      var cachedRoot = getFromCache(CACHE_KEY_ROOT);
      if (cachedRoot) {
        if (action === "GET_PUBLIC_BOOKING") {
          return jsonResponse({ status: "success", data: buildPublicBookingPayload(JSON.parse(cachedRoot)), cached: true });
        }
        if (action === "GET_EVENT_BY_SLUG") {
          var parsedFast = JSON.parse(cachedRoot);
          var evListFast = Array.isArray(parsedFast.eventos) ? parsedFast.eventos : [];
          var slugFast = String(params.slug || "").trim();
          var evFoundFast = null;
          for (var fi = 0; fi < evListFast.length; fi++) {
            if (evListFast[fi].slug === slugFast || evListFast[fi].id_evento === slugFast) {
              evFoundFast = evListFast[fi];
              break;
            }
          }
          if (!evFoundFast) {
            return jsonResponse({ status: "error", statusCode: 404, message: "Evento não encontrado." }, 404);
          }
          return jsonResponse({ status: "success", data: evFoundFast, cached: true });
        }
        if (action === "GET_DATABASE") {
          return jsonResponse({ status: "success", data: JSON.parse(cachedRoot), cached: true });
        }
        return ContentService.createTextOutput(cachedRoot).setMimeType(ContentService.MimeType.JSON);
      }
    }

    var folder = getDataFolderFast();

    // 1. PING / TESTE DE CONEXÃO
    if (action === "ping" || action === "test") {
      var ss = getOrCreateSpreadsheet(folder);
      setupDailyBackupTrigger();

      var exportUrl = "https://docs.google.com/spreadsheets/d/" + ss.getId() + "/export?format=xlsx";
      var scriptSecret = PropertiesService.getScriptProperties().getProperty("API_SECRET") || "";
      var hasDatabase = Boolean(getRootJsonFileFast(folder));

      return jsonResponse({
        status: "success",
        statusCode: 200,
        systemName: "Agenda Ativa",
        hasDatabase: hasDatabase,
        securedWithToken: Boolean(scriptSecret),
        rootFolder: ROOT_FOLDER_NAME,
        folder: ROOT_FOLDER_NAME + "/" + DATA_FOLDER_NAME,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        spreadsheetId: ss.getId(),
        exportXlsxUrl: exportUrl,
        cacheEnabled: true,
        lockEnabled: true,
        engsegEnabled: true,
        version: "2.1-Fast",
        timestamp: new Date().getTime(),
        message: "Conexão ativa! Agenda Ativa Motor v2.1 pronto (" + ss.getName() + ")."
      });
    }

    // 2. LISTAR ARQUIVOS E CHECKPOINTS
    if (action === "list_files") {
      var files = folder.getFiles();
      var list = [];
      while (files.hasNext()) {
        var file = files.next();
        var fileName = file.getName();
        list.push({
          id: file.getId(),
          name: fileName,
          isRoot: fileName === ROOT_FILE_NAME,
          size: file.getSize(),
          lastUpdated: file.getLastUpdated().getTime(),
          url: file.getUrl()
        });
      }
      list.sort(function(a, b) { return b.lastUpdated - a.lastUpdated; });
      return jsonResponse({ status: "success", files: list });
    }

    // 3. BUSCAR ARQUIVO ESPECÍFICO
    if (action === "get_file") {
      var targetFileName = params.fileName || ROOT_FILE_NAME;
      var targetFiles = folder.getFilesByName(targetFileName);
      if (targetFiles.hasNext()) {
        var tFile = targetFiles.next();
        return ContentService.createTextOutput(tFile.getBlob().getDataAsString("UTF-8"))
          .setMimeType(ContentService.MimeType.JSON);
      }
      return jsonResponse({ status: "error", statusCode: 404, message: "Arquivo não encontrado." }, 404);
    }

    // 4. BUSCAR EVENTO PÚBLICO POR SLUG (FALLBACK SEM CACHE)
    if (action === "GET_EVENT_BY_SLUG") {
      var dbCachedOrDisk = loadAuthoritativeDatabaseFast(folder, Boolean(params.nocache));
      var eventos = Array.isArray(dbCachedOrDisk.eventos) ? dbCachedOrDisk.eventos : [];
      var slug = String(params.slug || "").trim();
      var eventoEncontrado = null;
      for (var i = 0; i < eventos.length; i++) {
        if (eventos[i].slug === slug || eventos[i].id_evento === slug) {
          eventoEncontrado = eventos[i];
          break;
        }
      }
      if (!eventoEncontrado) {
        return jsonResponse({ status: "error", statusCode: 404, message: "Evento não encontrado." }, 404);
      }
      return jsonResponse({ status: "success", data: eventoEncontrado });
    }

    // 5. GET PADRÃO / GET_PUBLIC_BOOKING COM POPULAÇÃO DE CACHE
    var dbData = loadAuthoritativeDatabaseFast(folder, Boolean(params.nocache));
    var serializedData = JSON.stringify(dbData);
    putToCache(CACHE_KEY_ROOT, serializedData, CACHE_TTL_SECONDS);

    if (action === "GET_PUBLIC_BOOKING") {
      return jsonResponse({ status: "success", data: buildPublicBookingPayload(dbData), cached: false });
    }

    if (action === "GET_DATABASE") {
      return jsonResponse({ status: "success", data: dbData, cached: false });
    }

    return ContentService.createTextOutput(serializedData).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonResponse({ status: "error", statusCode: 500, message: err.toString() }, 500);
  }
}

// =========================================================================
// DO POST (ESCRITA ATÔMICA COM LOCK SERVICE + BATCH WRITING + 2FA ENGSEG)
// =========================================================================
function doPost(e) {
  var postData = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
  var payload = {};
  try { payload = JSON.parse(postData); } catch (eParse) { payload = {}; }

  var auth = validateSecurityToken(e, payload);
  if (!auth.valid) {
    return jsonResponse({ status: "unauthorized", statusCode: 401, message: auth.error }, 401);
  }

  var action = payload.action || "save";

  // Ações 2FA ENGSEG (não dependem de lock de escrita no banco)
  if (action === "SEND_2FA_CODE") {
    return handleSend2FACode(payload.data || payload.payload || payload);
  }
  if (action === "VERIFY_2FA_CODE") {
    return handleVerify2FACode(payload.data || payload.payload || payload);
  }

  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    hasLock = lock.tryLock(30000);
  } catch (eLock) {
    hasLock = false;
  }

  if (!hasLock) {
    return jsonResponse({
      status: "error",
      statusCode: 429,
      message: "Servidor ocupado processando operações simultâneas. Tente novamente em instantes."
    }, 429);
  }

  try {
    var folder = getDataFolderFast();
    var spreadsheet = getOrCreateSpreadsheet(folder);

    // 1. CONFIGURAR API_SECRET
    if (action === "SET_API_SECRET") {
      var newSecret = String((payload.data && payload.data.newSecret) || payload.newSecret || payload.secret || "").trim();
      if (newSecret) {
        PropertiesService.getScriptProperties().setProperty("API_SECRET", newSecret);
        return jsonResponse({ status: "success", message: "API Secret configurada com sucesso!" });
      } else {
        PropertiesService.getScriptProperties().deleteProperty("API_SECRET");
        return jsonResponse({ status: "success", message: "API Secret removida." });
      }
    }

    // 2. CRIAR CHECKPOINT MANUAL
    if (action === "create_checkpoint") {
      var now = new Date();
      var timestamp = formatDate(now);
      var checkpointName = "Checkpoint-" + timestamp + ".json";
      var cpSource = payload.data || loadAuthoritativeDatabaseFast(folder, false);
      var content = JSON.stringify(cpSource, null, 2);
      folder.createFile(checkpointName, content, MimeType.PLAIN_TEXT);
      return jsonResponse({ status: "success", fileName: checkpointName, message: "Checkpoint criado com sucesso." });
    }

    // 3. RESTAURAR CHECKPOINT COMO RAIZ
    if (action === "set_as_root") {
      var srcFileName = payload.fileName;
      var srcFiles = folder.getFilesByName(srcFileName);
      if (!srcFiles.hasNext()) {
        return jsonResponse({ status: "error", statusCode: 404, message: "Checkpoint não encontrado." }, 404);
      }
      var srcContent = srcFiles.next().getBlob().getDataAsString("UTF-8");
      var parsedContent = JSON.parse(srcContent);
      var compactRestored = JSON.stringify(parsedContent);

      upsertRootJsonFileFast(folder, compactRestored);
      syncDataToGoogleSheets(spreadsheet, parsedContent);
      putToCache(CACHE_KEY_ROOT, compactRestored, CACHE_TTL_SECONDS);

      return jsonResponse({ status: "success", data: parsedContent, content: parsedContent, message: "Checkpoint restaurado como banco principal." });
    }

    // 4. OPERAÇÃO ATÔMICA DE AGENDAMENTO PÚBLICO (ANTI-OVERBOOKING SOB LOCK + IDEMPOTÊNCIA + DELTA RÁPIDO)
    if (action === "CREATE_BOOKING") {
      var bookingInput = payload.data || payload.payload || payload;
      var reqId = String((bookingInput && bookingInput.request_id) || payload.request_id || "").trim();

      // Checagem rápida de idempotência em cache (caso retry após queda de conexão/timeout)
      if (reqId) {
        var cachedIdemp = getBookingIdempotencyCache_(reqId);
        if (cachedIdemp) {
          return jsonResponse({
            status: "success",
            idempotent: true,
            data: cachedIdemp,
            spreadsheetUrl: spreadsheet.getUrl()
          });
        }
      }

      var currentDb = loadAuthoritativeDatabaseFast(folder, true);

      // Checagem de idempotência no banco persistido (sobrevive à expiração do cache)
      if (reqId && Array.isArray(currentDb.agendamentos)) {
        var existingByReq = findBookingByRequestId_(currentDb, reqId);
        if (existingByReq) {
          setBookingIdempotencyCache_(reqId, existingByReq);
          return jsonResponse({
            status: "success",
            idempotent: true,
            data: existingByReq,
            spreadsheetUrl: spreadsheet.getUrl()
          });
        }
      }

      var bookingOutcome = executeAtomicBookingOnDb(currentDb, bookingInput, folder);
      if (!bookingOutcome.success) {
        var errStatusCode = bookingOutcome.code === "MISSING_REQUIRED_FIELDS" ? 400 : 409;
        return jsonResponse({ status: "error", statusCode: errStatusCode, message: bookingOutcome.error }, errStatusCode);
      }

      trimLogsInDb(currentDb);
      var serializedBookingDb = JSON.stringify(currentDb);
      upsertRootJsonFileFast(folder, serializedBookingDb);
      putToCache(CACHE_KEY_ROOT, serializedBookingDb, CACHE_TTL_SECONDS);
      if (reqId) {
        setBookingIdempotencyCache_(reqId, bookingOutcome.data);
      }
      var vaultSaved = false;
      try {
        if (bookingOutcome.protocolCard) {
          upsertProtocolCardInEventVault_(folder, bookingOutcome.evento, bookingOutcome.protocolCard);
          vaultSaved = true;
        }
      } catch (eVaultCreate) {
        Logger.log("Erro ao salvar card no cofre de protocolos: " + eVaultCreate);
      }
      var deltaStatus = syncBookingDeltaToSheets(spreadsheet, bookingOutcome.touched, currentDb);
      setupDailyBackupTrigger();

      return jsonResponse({
        status: "success",
        data: bookingOutcome.data,
        touched: bookingOutcome.touched,
        vaultSaved: vaultSaved,
        sheetsSynced: deltaStatus.ok,
        sheetsWarnings: deltaStatus.warnings,
        spreadsheetUrl: spreadsheet.getUrl()
      });
    }

    // 4B. CANCELAMENTO ATÔMICO PELO CLIENTE OU ADMIN (SOB LOCK)
    if (action === "CANCEL_BOOKING") {
      var dbCancel = loadAuthoritativeDatabaseFast(folder, true);
      var cancelInput = payload.data || payload.payload || payload;
      var cancelOutcome = executeAtomicCancelOnDb(dbCancel, cancelInput);
      if (!cancelOutcome.success) {
        return jsonResponse({ status: "error", statusCode: 400, message: cancelOutcome.error }, 400);
      }

      trimLogsInDb(dbCancel);
      var serializedCancel = JSON.stringify(dbCancel);
      upsertRootJsonFileFast(folder, serializedCancel);
      putToCache(CACHE_KEY_ROOT, serializedCancel, CACHE_TTL_SECONDS);
      try {
        syncSingleBookingToVaultIfExists_(folder, dbCancel, cancelOutcome.data);
      } catch (eVCancel) {
        Logger.log("Aviso vault cancel: " + eVCancel);
      }
      syncBookingStatusDeltaToSheets(spreadsheet, dbCancel);

      return jsonResponse({
        status: "success",
        data: cancelOutcome.data,
        database: dbCancel
      });
    }

    // 4C. REMARCAÇÃO ATÔMICA PELO CLIENTE (SOB LOCK)
    if (action === "RESCHEDULE_BOOKING") {
      var dbResched = loadAuthoritativeDatabaseFast(folder, true);
      var reschedInput = payload.data || payload.payload || payload;
      var reschedOutcome = executeAtomicRescheduleOnDb(dbResched, reschedInput);
      if (!reschedOutcome.success) {
        return jsonResponse({ status: "error", statusCode: 409, message: reschedOutcome.error }, 409);
      }

      trimLogsInDb(dbResched);
      var serializedResched = JSON.stringify(dbResched);
      upsertRootJsonFileFast(folder, serializedResched);
      putToCache(CACHE_KEY_ROOT, serializedResched, CACHE_TTL_SECONDS);
      try {
        syncSingleBookingToVaultIfExists_(folder, dbResched, reschedOutcome.data);
      } catch (eVResched) {
        Logger.log("Aviso vault resched: " + eVResched);
      }
      syncBookingStatusDeltaToSheets(spreadsheet, dbResched);

      return jsonResponse({
        status: "success",
        data: reschedOutcome.data,
        database: dbResched
      });
    }

    // 4F. COFRE DE PROTOCOLOS POR EVENTO (JSON SEPARADO NO DRIVE — PROTEGIDO POR SENHA ADMIN)
    if (action === "GET_EVENT_PROTOCOLS_VAULT") {
      var dbVaultGet = loadAuthoritativeDatabaseFast(folder, false);
      var vGetInput = payload.data || payload.payload || payload;
      var vAuthGet = verifyAdminVaultCredentials_(dbVaultGet, vGetInput);
      if (!vAuthGet.ok) {
        return jsonResponse({ status: "unauthorized", statusCode: 401, message: vAuthGet.error }, 401);
      }
      var vResult = readProtocolsVaultForAdmin_(folder, dbVaultGet, vGetInput.id_evento || "", vGetInput.slug || "");
      return jsonResponse({
        status: "success",
        adminUser: { id_usuario: vAuthGet.user.id_usuario, nome: vAuthGet.user.nome, perfil: vAuthGet.user.perfil },
        vault: vResult
      });
    }

    if (action === "LOOKUP_PROTOCOL_VAULT") {
      var dbVaultLk = loadAuthoritativeDatabaseFast(folder, false);
      var vLkInput = payload.data || payload.payload || payload;
      var vAuthLk = verifyAdminVaultCredentials_(dbVaultLk, vLkInput);
      if (!vAuthLk.ok) {
        return jsonResponse({ status: "unauthorized", statusCode: 401, message: vAuthLk.error }, 401);
      }
      var queryProt = String(vLkInput.protocolo || "").trim().toUpperCase();
      if (!queryProt) {
        return jsonResponse({ status: "error", statusCode: 400, message: "Informe o número do protocolo para consultar." }, 400);
      }
      var lkFound = lookupProtocolInVaultOrDb_(folder, dbVaultLk, queryProt, vLkInput.id_evento || "", vLkInput.slug || "");
      if (!lkFound) {
        return jsonResponse({ status: "error", statusCode: 404, message: "Protocolo \"" + queryProt + "\" não encontrado no cofre de JSON nem no banco principal." }, 404);
      }
      return jsonResponse({
        status: "success",
        adminUser: { id_usuario: vAuthLk.user.id_usuario, nome: vAuthLk.user.nome, perfil: vAuthLk.user.perfil },
        source: lkFound.source,
        existsInMainDb: lkFound.existsInMainDb,
        card: lkFound.card
      });
    }

    if (action === "BACKFILL_EVENT_PROTOCOLS_VAULT") {
      var dbVaultBf = loadAuthoritativeDatabaseFast(folder, true);
      var vBfInput = payload.data || payload.payload || payload;
      var vAuthBf = verifyAdminVaultCredentials_(dbVaultBf, vBfInput);
      if (!vAuthBf.ok) {
        return jsonResponse({ status: "unauthorized", statusCode: 401, message: vAuthBf.error }, 401);
      }
      var bfStats = backfillProtocolsVaultFromDb_(folder, dbVaultBf, vBfInput.id_evento || "", vBfInput.slug || "");
      var vAfter = readProtocolsVaultForAdmin_(folder, dbVaultBf, vBfInput.id_evento || "", vBfInput.slug || "");
      return jsonResponse({
        status: "success",
        added: bfStats.added,
        filesUpdated: bfStats.filesUpdated,
        vault: vAfter
      });
    }

    // 4D. CONTABILIZAR VISITA NO LINK PÚBLICO DO EVENTO (SOB LOCK)
    if (action === "INCREMENT_EVENT_VISIT") {
      var dbVisit = loadAuthoritativeDatabaseFast(folder, false);
      var visitInput = payload.data || payload.payload || payload;
      var targetId = String(visitInput.id_evento || "").trim().toLowerCase();
      var targetSlug = String(visitInput.slug || "").trim().toLowerCase();
      var evListVisit = Array.isArray(dbVisit.eventos) ? dbVisit.eventos : [];
      var updatedEv = null;
      for (var vi = 0; vi < evListVisit.length; vi++) {
        var evItem = evListVisit[vi];
        if (!evItem) continue;
        var evIdNorm = String(evItem.id_evento || "").trim().toLowerCase();
        var evSlugNorm = String(evItem.slug || "").trim().toLowerCase();
        if ((targetId && evIdNorm === targetId) || (targetSlug && evSlugNorm === targetSlug)) {
          evItem.visitas = (Number(evItem.visitas) || 0) + 1;
          updatedEv = evItem;
          break;
        }
      }
      if (!updatedEv) {
        return jsonResponse({ status: "error", statusCode: 404, message: "Evento não encontrado para contabilizar visita." }, 404);
      }
      var serializedVisit = JSON.stringify(dbVisit);
      upsertRootJsonFileFast(folder, serializedVisit);
      putToCache(CACHE_KEY_ROOT, serializedVisit, CACHE_TTL_SECONDS);
      return jsonResponse({
        status: "success",
        id_evento: updatedEv.id_evento,
        visitas: updatedEv.visitas
      });
    }

    // 4E. CADASTRO EM LISTA DE ESPERA QUANDO EVENTO ESTÁ FECHADO / ESGOTADO (SOB LOCK)
    if (action === "REGISTER_WAITLIST") {
      var dbWait = loadAuthoritativeDatabaseFast(folder, true);
      var waitInput = payload.data || payload.payload || payload;
      var waitOutcome = executeAtomicWaitlistOnDb(dbWait, waitInput);
      if (!waitOutcome.success) {
        return jsonResponse({ status: "error", statusCode: 400, message: waitOutcome.error }, 400);
      }

      trimLogsInDb(dbWait);
      var serializedWaitDb = JSON.stringify(dbWait);
      upsertRootJsonFileFast(folder, serializedWaitDb);
      putToCache(CACHE_KEY_ROOT, serializedWaitDb, CACHE_TTL_SECONDS);
      var waitDeltaStatus = syncBookingDeltaToSheets(spreadsheet, waitOutcome.touched, dbWait);

      return jsonResponse({
        status: "success",
        waitlist: true,
        data: waitOutcome.data,
        sheetsSynced: waitDeltaStatus.ok,
        sheetsWarnings: waitDeltaStatus.warnings,
        database: dbWait
      });
    }

    // 5. SALVAR / SINCRONIZAR BANCO GERAL (save)
    var incomingData = payload.data || payload.payload || payload;
    var syncMeta = (payload && payload.syncMeta) || null;
    if (incomingData && typeof incomingData === "object" && incomingData.__syncMeta) {
      if (!syncMeta) syncMeta = incomingData.__syncMeta;
      delete incomingData.__syncMeta;
    }
    var existingData = loadAuthoritativeDatabaseFast(folder, true);
    // Bloqueio de segurança no servidor: nunca aceitar 'save' completo vindo de contexto público (/agendar)
    if (syncMeta && syncMeta.clientContext === "public" && existingData && Array.isArray(existingData.eventos)) {
      return jsonResponse({
        status: "success",
        ignoredPublicSave: true,
        timestamp: new Date().getTime(),
        spreadsheetUrl: spreadsheet.getUrl(),
        spreadsheetName: spreadsheet.getName(),
        exportXlsxUrl: "https://docs.google.com/spreadsheets/d/" + spreadsheet.getId() + "/export?format=xlsx"
      });
    }
    var mergedData = mergeDatabaseObjects(existingData, incomingData, syncMeta);
    ensureNativeUuids(mergedData);
    reconcileDatabaseIntegrityOnServer_(mergedData);
    trimLogsInDb(mergedData);

    var serializedMerged = JSON.stringify(mergedData);
    upsertRootJsonFileFast(folder, serializedMerged);
    var forceFullSheetSync = Boolean(syncMeta && syncMeta.forceReplace === true);
    syncDataToGoogleSheets(spreadsheet, mergedData, forceFullSheetSync ? null : existingData);
    putToCache(CACHE_KEY_ROOT, serializedMerged, CACHE_TTL_SECONDS);
    setupDailyBackupTrigger();

    return jsonResponse({
      status: "success",
      timestamp: new Date().getTime(),
      spreadsheetUrl: spreadsheet.getUrl(),
      spreadsheetName: spreadsheet.getName(),
      exportXlsxUrl: "https://docs.google.com/spreadsheets/d/" + spreadsheet.getId() + "/export?format=xlsx",
      data: mergedData
    });

  } catch (err) {
    return jsonResponse({ status: "error", statusCode: 500, message: err.toString() }, 500);
  } finally {
    if (hasLock) {
      try { lock.releaseLock(); } catch (e) {}
    }
  }
}

// =========================================================================
// MÓDULO ENGSEG — 2FA POR E-MAIL (OTP 6 DÍGITOS VIA CACHE + MAILAPP)
// =========================================================================
function handleSend2FACode(input) {
  try {
    var email = String((input && input.email) || "").trim().toLowerCase();
    if (!email || email.indexOf("@") === -1) {
      return jsonResponse({ status: "error", statusCode: 400, message: "Informe um e-mail válido para enviar o código ENGSEG." }, 400);
    }

    var code = String(Math.floor(100000 + Math.random() * 900000));
    var cacheKey = "ENGSEG_2FA_" + email;
    var otpPayload = JSON.stringify({
      code: code,
      email: email,
      attempts: 0,
      createdAt: new Date().getTime()
    });

    CacheService.getScriptCache().put(cacheKey, otpPayload, 300); // Válido por 5 minutos

    var subject = "[Agenda Ativa · ENGSEG] Código de Verificação 2FA: " + code;
    var htmlBody =
      '<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px;background:#ffffff;">' +
      '<h2 style="margin:0 0 8px;color:#ea580c;">Agenda Ativa — Segurança ENGSEG</h2>' +
      '<p style="color:#4b5563;font-size:14px;line-height:1.5;">Use o código de verificação abaixo para liberar o acesso ao painel administrativo:</p>' +
      '<div style="margin:20px 0;padding:16px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;text-align:center;">' +
      '<span style="font-family:monospace;font-size:32px;font-weight:bold;letter-spacing:6px;color:#9a3412;">' + code + '</span>' +
      '</div>' +
      '<p style="color:#6b7280;font-size:12px;">Este código expira em 5 minutos. Se você não solicitou este acesso, ignore esta mensagem.</p>' +
      '</div>';

    MailApp.sendEmail({
      to: email,
      subject: subject,
      htmlBody: htmlBody,
      body: "Agenda Ativa (ENGSEG) — Seu código de verificação 2FA é: " + code + " (válido por 5 minutos)."
    });

    return jsonResponse({
      status: "success",
      message: "Código 2FA enviado para " + email + " com validade de 5 minutos.",
      expiresInSeconds: 300
    });
  } catch (err) {
    return jsonResponse({ status: "error", statusCode: 500, message: "Erro ao enviar e-mail 2FA: " + err.toString() }, 500);
  }
}

function handleVerify2FACode(input) {
  try {
    var email = String((input && input.email) || "").trim().toLowerCase();
    var code = String((input && input.code) || "").trim();
    if (!email || !code) {
      return jsonResponse({ status: "error", statusCode: 400, message: "E-mail e código são obrigatórios." }, 400);
    }

    var cacheKey = "ENGSEG_2FA_" + email;
    var raw = CacheService.getScriptCache().get(cacheKey);
    if (!raw) {
      return jsonResponse({ status: "error", statusCode: 401, message: "Código expirado ou inexistente. Solicite um novo código." }, 401);
    }

    var otp = JSON.parse(raw);
    if (otp.attempts >= 5) {
      CacheService.getScriptCache().remove(cacheKey);
      return jsonResponse({ status: "error", statusCode: 429, message: "Número máximo de tentativas excedido. Solicite um novo código." }, 429);
    }

    if (otp.code !== code) {
      otp.attempts = (otp.attempts || 0) + 1;
      CacheService.getScriptCache().put(cacheKey, JSON.stringify(otp), 300);
      return jsonResponse({ status: "error", statusCode: 401, message: "Código inválido. Verifique e tente novamente." }, 401);
    }

    CacheService.getScriptCache().remove(cacheKey);
    return jsonResponse({
      status: "success",
      verified: true,
      email: email,
      message: "Autenticação ENGSEG 2FA validada com sucesso."
    });
  } catch (err) {
    return jsonResponse({ status: "error", statusCode: 500, message: err.toString() }, 500);
  }
}

function normalizePhoneBrForCompare_(val) {
  var limpo = String(val || "").replace(/\D/g, "");
  if (!limpo) return "";
  if (limpo.indexOf("55") === 0 && limpo.length >= 12) return limpo;
  if (limpo.length >= 10 && limpo.length <= 11) return "55" + limpo;
  return limpo;
}

function getDiaSemanaAbrev_(isoDate) {
  try {
    var parts = String(isoDate || "").split("-");
    if (parts.length !== 3) return "";
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    var mapa = ["DOM", "SEG", "TER", "QUA", "QUI", "SEX", "SAB"];
    return mapa[d.getDay()] || "";
  } catch (e) {
    return "";
  }
}

function slotAppliesToWeekday_(slot, diaAbrev) {
  if (!slot || slot.ativo === false) return false;
  var dias = slot.dias_aplicaveis;
  if (typeof dias === "string") {
    try {
      dias = JSON.parse(dias);
    } catch (e) {
      dias = dias.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
    }
  }
  if (!Array.isArray(dias)) return true;
  if (!diaAbrev) return dias.length > 0;
  return dias.indexOf(diaAbrev) !== -1;
}

function trimAsterisk_(txt) {
  return String(txt || "").replace(/[\s*]+$/g, "").trim();
}

function isRequiredCustomField_(campo) {
  if (!campo) return false;
  if (campo.obrigatorio === true) return true;
  var rawBool = String(campo.obrigatorio || "").trim().toLowerCase();
  if (rawBool === "true" || rawBool === "verdadeiro" || rawBool === "sim" || rawBool === "1") return true;
  if (/\*\s*$/.test(String(campo.label || ""))) return true;
  if (/\*\s*$/.test(String(campo.nome_campo || ""))) return true;
  return false;
}

function formatBrDateFromIso_(isoDate) {
  var str = String(isoDate || "").trim();
  var parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  return parts ? (parts[3] + "/" + parts[2] + "/" + parts[1]) : str;
}

function pushUniqueNotification_(db, notifObj) {
  if (!db || !notifObj) return;
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];
  db.notificacoes.unshift(notifObj);
  if (db.notificacoes.length > 2000) {
    db.notificacoes = db.notificacoes.slice(0, 2000);
  }
}

function normalizeLabelServer_(txt) {
  var s = String(txt || "").toLowerCase();
  try {
    s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  } catch (eNorm) {
    s = s
      .replace(/[áàâãä]/g, "a")
      .replace(/[éèêë]/g, "e")
      .replace(/[íìîï]/g, "i")
      .replace(/[óòôõö]/g, "o")
      .replace(/[úùûü]/g, "u")
      .replace(/ç/g, "c");
  }
  return s.trim();
}

function classifyAlunoLocalFieldServer_(campoObj) {
  var refTxt = normalizeLabelServer_(campoObj ? (campoObj.nome_campo + " " + campoObj.label) : "");
  if (!refTxt) return { isAlunoNome: false, alunoScore: 0, isLocal: false };
  var isMetaNaoNome = /\b(turma|serie|ano|sala|turno|periodo|classe|nivel|modulo|horario|curso|idade|nascimento|data|cpf|rg|matricula|telefone|whatsapp|celular|email|e-mail|responsavel|pai|mae|escola|colegio|bairro|unidade|local|endereco|cidade)\b/.test(refTxt);
  var hasAlunoKw =
    refTxt.indexOf("ganhador") >= 0 ||
    refTxt.indexOf("aluno") >= 0 ||
    refTxt.indexOf("estudante") >= 0 ||
    refTxt.indexOf("bolsista") >= 0 ||
    refTxt.indexOf("contemplado") >= 0 ||
    refTxt.indexOf("premiado") >= 0;
  var alunoScore = 0;
  if (hasAlunoKw && !isMetaNaoNome) {
    alunoScore = 1;
    if (refTxt.indexOf("nome") >= 0) alunoScore += 3;
    if (refTxt.indexOf("ganhador") >= 0 || refTxt.indexOf("premiado") >= 0) alunoScore += 1;
  }
  var isLocal =
    alunoScore === 0 &&
    (refTxt.indexOf("local") >= 0 ||
      refTxt.indexOf("escola") >= 0 ||
      refTxt.indexOf("bairro") >= 0 ||
      refTxt.indexOf("colegio") >= 0 ||
      refTxt.indexOf("unidade") >= 0);
  return { isAlunoNome: alunoScore > 0, alunoScore: alunoScore, isLocal: isLocal };
}

// =========================================================================
// AGENDAMENTO ATÔMICO NO DOCUMENTO MESTRE (ANTI-OVERBOOKING & ANTI-DUPLICIDADE)
// =========================================================================
function executeAtomicBookingOnDb(db, bookingData, dataFolder) {
  db.eventos = Array.isArray(db.eventos) ? db.eventos : [];
  db.horarios = Array.isArray(db.horarios) ? db.horarios : [];
  db.bloqueios = Array.isArray(db.bloqueios) ? db.bloqueios : [];
  db.agendamentos = Array.isArray(db.agendamentos) ? db.agendamentos : [];
  db.leads = Array.isArray(db.leads) ? db.leads : [];
  db.campos_formulario = Array.isArray(db.campos_formulario) ? db.campos_formulario : [];
  db.respostas = Array.isArray(db.respostas) ? db.respostas : [];
  db.crm = Array.isArray(db.crm) ? db.crm : [];
  db.historico_crm = Array.isArray(db.historico_crm) ? db.historico_crm : [];
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];
  db.logs = Array.isArray(db.logs) ? db.logs : [];

  var evento = null;
  for (var i = 0; i < db.eventos.length; i++) {
    if (db.eventos[i].slug === bookingData.slug_evento || db.eventos[i].id_evento === bookingData.id_evento) {
      evento = db.eventos[i];
      break;
    }
  }

  if (!evento) return { success: false, error: "Evento não localizado." };
  if (evento.status !== "PUBLICADO" || evento.agenda_publica_ativa === false) {
    return { success: false, error: evento.mensagem_indisponivel || "Este evento não está aberto para agendamentos." };
  }

  var nomeTrim = String(bookingData.nome || "").trim();
  var whatsappRawDigits = String(bookingData.whatsapp || "").replace(/\D/g, "");
  var whatsappNorm = normalizePhoneBrForCompare_(bookingData.whatsapp);
  var emailNorm = String(bookingData.email || "").trim().toLowerCase();
  var localCheckTrim = String(bookingData.local || "").trim();
  var respostasCustomMap = (bookingData.respostas_customizadas && typeof bookingData.respostas_customizadas === "object")
    ? bookingData.respostas_customizadas
    : {};

  var missingRequired = [];
  if (nomeTrim.length < 2) missingRequired.push("Nome Completo");
  if (whatsappRawDigits.length < 10) missingRequired.push("WhatsApp com DDD");
  if (emailNorm && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailNorm)) {
    return {
      success: false,
      code: "MISSING_REQUIRED_FIELDS",
      error: "Informe um endereço de e-mail válido."
    };
  }
  if (evento.solicitar_local !== false && !localCheckTrim) {
    missingRequired.push(trimAsterisk_(evento.label_local) || "Local / Unidade");
  }
  for (var reqCf = 0; reqCf < db.campos_formulario.length; reqCf++) {
    var cfRule = db.campos_formulario[reqCf];
    if (!cfRule || cfRule.id_evento !== evento.id_evento || cfRule.ativo === false) continue;
    if (!isRequiredCustomField_(cfRule)) continue;
    var cfVal = respostasCustomMap[cfRule.id_campo];
    var cfStr = Array.isArray(cfVal)
      ? cfVal.map(function (v) { return String(v || "").trim(); }).filter(Boolean).join(", ")
      : String(cfVal !== undefined && cfVal !== null ? cfVal : "").trim();
    if (!cfStr) {
      missingRequired.push(trimAsterisk_(cfRule.label || cfRule.nome_campo) || "Campo obrigatório");
    }
  }
  if (missingRequired.length > 0) {
    return {
      success: false,
      code: "MISSING_REQUIRED_FIELDS",
      error: "Preencha todos os campos obrigatórios (*): " + missingRequired.join(", ")
    };
  }

  var matchingLeadIds = {};
  var matchedContactInfo = {};
  for (var ld = 0; ld < db.leads.length; ld++) {
    var lItem = db.leads[ld];
    if (lItem.excluido === true) continue;
    var itemZap = normalizePhoneBrForCompare_(lItem.whatsapp);
    var itemEmail = String(lItem.email || "").trim().toLowerCase();
    var mZap = Boolean(whatsappNorm && itemZap && itemZap === whatsappNorm);
    var mEmail = Boolean(emailNorm && itemEmail && itemEmail === emailNorm);
    if (mZap || mEmail) {
      matchingLeadIds[lItem.id_lead] = true;
      matchedContactInfo[lItem.id_lead] = mZap && mEmail ? "WhatsApp e e-mail" : (mZap ? "WhatsApp" : "e-mail");
    }
  }

  applyExpiredNoShowTransitions_(db);

  for (var dup = 0; dup < db.agendamentos.length; dup++) {
    var exAgd = db.agendamentos[dup];
    if (exAgd.id_evento === evento.id_evento && matchingLeadIds[exAgd.id_lead] && exAgd.status !== "CANCELADO") {
      if (exAgd.status === "NO_SHOW" && isAgendamentoDiaExpirado_(exAgd, db.horarios)) {
        continue;
      }
      var motivoDup = matchedContactInfo[exAgd.id_lead] || "WhatsApp ou e-mail";
      var dataParts = String(exAgd.data_agendamento || "").split("-");
      var dataBrDup = dataParts.length === 3 ? dataParts[2] + "/" + dataParts[1] + "/" + dataParts[0] : exAgd.data_agendamento;
      db.logs.unshift({
        id_log: "LOG-" + Utilities.getUuid().slice(0, 8),
        nivel: "WARN",
        origem: "PUBLIC_BOOKING",
        acao: "DUPLICATE_BOOKING_PREVENTED",
        detalhes: "Tentativa duplicada bloqueada em " + evento.nome + " (" + motivoDup + ") — Protocolo " + exAgd.protocolo,
        ip_ou_user_agent: "",
        timestamp: new Date().toISOString()
      });
      return {
        success: false,
        code: "DUPLICATE_BOOKING",
        error: "Você já possui um agendamento ativo para este evento (" + dataBrDup + " às " + exAgd.hora_inicio + " · Protocolo " + exAgd.protocolo + ") com este mesmo " + motivoDup + ". Não é permitido realizar mais de um agendamento para o mesmo evento."
      };
    }
  }

  var tzBook = Session.getScriptTimeZone() || "America/Sao_Paulo";
  var bookingDataNorm = formatSheetDate_(bookingData.data, tzBook) || String(bookingData.data || "").trim();
  var bookingHoraIniNorm = formatSheetTime_(bookingData.hora_inicio, tzBook) || String(bookingData.hora_inicio || "").trim();
  var bookingHoraFimNorm = formatSheetTime_(bookingData.hora_fim, tzBook) || String(bookingData.hora_fim || "").trim() || bookingHoraIniNorm;

  var diaAbrev = getDiaSemanaAbrev_(bookingDataNorm);
  var capacidadeSlot = Number(evento.capacidade_padrao) || 1;
  var foundSlotMatch = false;
  for (var h = 0; h < db.horarios.length; h++) {
    var slot = db.horarios[h];
    var slotHoraIni = formatSheetTime_(slot.hora_inicio, tzBook) || slot.hora_inicio;
    if (slot.id_evento === evento.id_evento && slotHoraIni === bookingHoraIniNorm && slotAppliesToWeekday_(slot, diaAbrev)) {
      capacidadeSlot = Number(slot.capacidade) || capacidadeSlot;
      foundSlotMatch = true;
      break;
    }
  }
  if (!foundSlotMatch) {
    for (var h2 = 0; h2 < db.horarios.length; h2++) {
      var slot2 = db.horarios[h2];
      var slot2HoraIni = formatSheetTime_(slot2.hora_inicio, tzBook) || slot2.hora_inicio;
      if (slot2.id_evento === evento.id_evento && slot2HoraIni === bookingHoraIniNorm && slot2.ativo !== false) {
        capacidadeSlot = Number(slot2.capacidade) || capacidadeSlot;
        break;
      }
    }
  }

  for (var b = 0; b < db.bloqueios.length; b++) {
    var blk = db.bloqueios[b];
    var blkData = formatSheetDate_(blk.data, tzBook) || blk.data;
    var blkHora = blk.hora_inicio === "ALL_DAY" ? "ALL_DAY" : (formatSheetTime_(blk.hora_inicio, tzBook) || blk.hora_inicio);
    if ((blk.id_evento === "*" || blk.id_evento === evento.id_evento) && blkData === bookingDataNorm) {
      if (blkHora === "ALL_DAY" || blkHora === bookingHoraIniNorm) {
        return { success: false, error: "Este horário foi bloqueado administrativamente: " + (blk.motivo || "Indisponível") };
      }
    }
  }

  var confirmados = 0;
  for (var a = 0; a < db.agendamentos.length; a++) {
    var agd = db.agendamentos[a];
    var agdDataCmp = formatSheetDate_(agd.data_agendamento, tzBook) || agd.data_agendamento;
    var agdHoraCmp = formatSheetTime_(agd.hora_inicio, tzBook) || agd.hora_inicio;
    if (agd.id_evento === evento.id_evento &&
        agdDataCmp === bookingDataNorm &&
        agdHoraCmp === bookingHoraIniNorm &&
        agd.status === "CONFIRMADO") {
      confirmados++;
    }
  }

  if (confirmados >= capacidadeSlot) {
    db.logs.unshift({
      id_log: "LOG-" + Utilities.getUuid().slice(0, 8),
      nivel: "WARN",
      origem: "PUBLIC_BOOKING",
      acao: "OVERBOOKING_PREVENTED",
      detalhes: "Reserva bloqueada por lotação em " + bookingData.data + " às " + bookingData.hora_inicio,
      ip_ou_user_agent: "",
      timestamp: new Date().toISOString()
    });
    return { success: false, error: "Vagas esgotadas para este horário (" + confirmados + "/" + capacidadeSlot + "). Selecione outro horário." };
  }

  var nowIso = new Date().toISOString();
  var localNorm = localCheckTrim;
  var alunoGanhadorNorm = String(bookingData.aluno_ganhador || "").trim();
  if (respostasCustomMap && Array.isArray(db.campos_formulario)) {
    var bestAlunoScoreBook = alunoGanhadorNorm ? 999 : 0;
    for (var cidKey in respostasCustomMap) {
      var valCustom = respostasCustomMap[cidKey];
      if (!valCustom || !String(valCustom).trim()) continue;
      var campoObj = null;
      for (var cfIdx = 0; cfIdx < db.campos_formulario.length; cfIdx++) {
        if (db.campos_formulario[cfIdx].id_campo === cidKey && db.campos_formulario[cfIdx].id_evento === evento.id_evento) {
          campoObj = db.campos_formulario[cfIdx];
          break;
        }
      }
      var clsBook = classifyAlunoLocalFieldServer_(campoObj);
      if (clsBook.isAlunoNome && clsBook.alunoScore > bestAlunoScoreBook) {
        bestAlunoScoreBook = clsBook.alunoScore;
        alunoGanhadorNorm = String(valCustom).trim();
      }
      if (!localNorm && clsBook.isLocal) {
        localNorm = String(valCustom).trim();
      }
    }
  }

  var leadEncontrado = null;
  for (var l = 0; l < db.leads.length; l++) {
    var lObj = db.leads[l];
    if (lObj.excluido === true) continue;
    var lZap = normalizePhoneBrForCompare_(lObj.whatsapp);
    var lEmail = String(lObj.email || "").trim().toLowerCase();
    if ((whatsappNorm && lZap === whatsappNorm) || (emailNorm && lEmail === emailNorm)) {
      leadEncontrado = lObj;
      break;
    }
  }

  var isNewLead = false;
  var leadRef = null;
  var idLead = "";
  if (leadEncontrado) {
    idLead = leadEncontrado.id_lead;
    leadEncontrado.nome = nomeTrim || leadEncontrado.nome;
    if (localNorm) leadEncontrado.local = localNorm;
    if (alunoGanhadorNorm) leadEncontrado.aluno_ganhador = alunoGanhadorNorm;
    leadEncontrado.total_agendamentos = (Number(leadEncontrado.total_agendamentos) || 0) + 1;
    leadEncontrado.data_ultimo_agendamento = nowIso;
    leadEncontrado.atualizado_em = nowIso;
    leadRef = leadEncontrado;
  } else {
    isNewLead = true;
    idLead = "LED-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    leadRef = {
      id_lead: idLead,
      nome: nomeTrim,
      whatsapp: whatsappNorm,
      email: emailNorm,
      local: localNorm,
      aluno_ganhador: alunoGanhadorNorm,
      status_cliente: "LEAD",
      origem_primeiro_evento: evento.id_evento,
      total_agendamentos: 1,
      data_ultimo_agendamento: nowIso,
      responsavel_id: evento.responsavel_id || "USR-001",
      observacoes: "Lead captado automaticamente pelo evento " + evento.nome,
      criado_em: nowIso,
      atualizado_em: nowIso
    };
    db.leads.unshift(leadRef);
  }

  var dataFmt = String(bookingDataNorm || "").replace(/-/g, "");
  var protMeta = generateSequentialProtocolServer_(dataFolder, db, evento, bookingDataNorm);
  var protocolo = protMeta.protocolo;
  var idAgendamento = "AGD-" + dataFmt + "-" + Utilities.getUuid().slice(0, 6).toUpperCase();

  var reqIdNorm = String(bookingData.request_id || "").trim();
  var newAgendamento = {
    id_agendamento: idAgendamento,
    protocolo: protocolo,
    id_evento: evento.id_evento,
    id_lead: idLead,
    data_agendamento: bookingDataNorm,
    hora_inicio: bookingHoraIniNorm,
    hora_fim: bookingHoraFimNorm,
    status: "CONFIRMADO",
    local: localNorm,
    aluno_ganhador: alunoGanhadorNorm,
    fase_numero: Math.max(1, Number(evento.fase_atual) || 1),
    motivo_cancelamento: "",
    cancelado_em: "",
    criado_em: nowIso
  };
  if (reqIdNorm) {
    newAgendamento.request_id = reqIdNorm;
  }
  db.agendamentos.unshift(newAgendamento);

  var newRespostas = [];
  if (respostasCustomMap) {
    for (var campoId in respostasCustomMap) {
      var val = respostasCustomMap[campoId];
      var valTrim = val !== undefined && val !== null ? String(val).trim() : "";
      if (valTrim !== "") {
        var rspObj = {
          id_resposta: "RSP-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
          id_agendamento: idAgendamento,
          id_lead: idLead,
          id_campo: campoId,
          valor: valTrim,
          criado_em: nowIso
        };
        db.respostas.push(rspObj);
        newRespostas.push(rspObj);
      }
    }
  }

  var idOportunidade = "CRM-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  var valorMensal = Number(evento.produto_valor_mensal) || 0;
  var parcelas = Math.max(1, Number(evento.produto_parcelas) || 1);
  var valorProduto = Number(evento.produto_valor) || (valorMensal > 0 ? valorMensal * parcelas : 0);
  var nomeProduto = String(evento.produto_nome || "").trim();
  var newCrm = {
    id_oportunidade: idOportunidade,
    id_lead: idLead,
    id_agendamento_origem: idAgendamento,
    titulo: nomeTrim,
    produto_nome: nomeProduto,
    produto_valor_mensal: valorMensal > 0 ? valorMensal : 0,
    produto_parcelas: valorMensal > 0 ? parcelas : 1,
    estagio: "ENTRADA",
    sub_status: "FOLLOW",
    valor_estimado: valorProduto,
    valor_fechado: 0,
    responsavel_id: evento.responsavel_id || "USR-001",
    data_proximo_followup: bookingDataNorm,
    motivo_perda: "",
    data_fechamento: "",
    ordem_coluna: 1,
    criado_em: nowIso,
    atualizado_em: nowIso
  };
  db.crm.unshift(newCrm);

  var parcelaInfoTxt = (valorMensal > 0 && parcelas > 1)
    ? parcelas + "x de R$ " + valorMensal.toFixed(2) + " = "
    : "";
  var newHist = {
    id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    id_oportunidade: idOportunidade,
    tipo: "MUDANCA_ESTAGIO",
    estagio_anterior: "",
    estagio_novo: "ENTRADA",
    descricao: "Oportunidade gerada automaticamente a partir do agendamento " + protocolo +
      (nomeProduto || valorProduto > 0 ? " · Produto: " + (nomeProduto || evento.nome) + " (" + parcelaInfoTxt + "R$ " + valorProduto.toFixed(2) + ")" : ""),
    usuario_id: "SISTEMA",
    criado_em: nowIso
  };
  db.historico_crm.unshift(newHist);

  var dataBrNotif = formatBrDateFromIso_(bookingDataNorm);
  var newNotif = {
    id_notificacao: "NTF-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    tipo: "AGENDAMENTO",
    titulo: "Novo Agendamento Confirmado",
    mensagem: nomeTrim + " agendou \"" + evento.nome + "\" para " + dataBrNotif + " às " + bookingHoraIniNorm + " · Protocolo " + protocolo,
    lida: false,
    criado_em: nowIso
  };
  pushUniqueNotification_(db, newNotif);

  var newLog = {
    id_log: "LOG-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    nivel: "INFO",
    origem: "GAS_V2",
    acao: "BOOKING_CONFIRMED",
    detalhes: "Agendamento " + protocolo + " gravado com LockService.",
    ip_ou_user_agent: "",
    timestamp: nowIso
  };
  db.logs.unshift(newLog);

  var campoLblMapBook = buildCampoLabelMap_(db.campos_formulario);
  var respostasDetalhadas = newRespostas.map(function(r) {
    return {
      id_campo: r.id_campo,
      label: campoLblMapBook[String(r.id_campo)] || r.id_campo,
      valor: r.valor
    };
  });

  var protocolCard = {
    protocolo: protocolo,
    id_agendamento: idAgendamento,
    id_evento: evento.id_evento,
    slug_evento: evento.slug || "",
    evento_nome: evento.nome || "",
    ano: protMeta.ano,
    sequencia: protMeta.sequencia,
    data_agendamento: bookingDataNorm,
    hora_inicio: bookingHoraIniNorm,
    hora_fim: bookingHoraFimNorm,
    status: "CONFIRMADO",
    motivo_cancelamento: "",
    cancelado_em: "",
    criado_em: nowIso,
    atualizado_em: nowIso,
    dados_cliente: {
      nome: nomeTrim,
      whatsapp: whatsappNorm,
      email: emailNorm,
      local: localNorm,
      aluno_ganhador: alunoGanhadorNorm
    },
    respostas: respostasDetalhadas
  };

  return {
    success: true,
    evento: evento,
    protocolCard: protocolCard,
    data: {
      protocolo: protocolo,
      id_agendamento: idAgendamento,
      id_lead: idLead,
      id_oportunidade_crm: idOportunidade,
      evento_nome: evento.nome,
      data: bookingDataNorm,
      hora_inicio: bookingHoraIniNorm,
      hora_fim: bookingHoraFimNorm,
      mensagem_confirmacao: evento.mensagem_confirmacao || "Seu agendamento foi confirmado com sucesso!",
      respostas: respostasDetalhadas,
      protocol_card: protocolCard
    },
    touched: {
      lead: leadRef,
      isNewLead: isNewLead,
      agendamento: newAgendamento,
      respostas: newRespostas,
      crm: newCrm,
      historico: newHist,
      notificacao: newNotif,
      log: newLog
    }
  };
}

function executeAtomicCancelOnDb(db, input) {
  db.agendamentos = Array.isArray(db.agendamentos) ? db.agendamentos : [];
  db.eventos = Array.isArray(db.eventos) ? db.eventos : [];
  db.leads = Array.isArray(db.leads) ? db.leads : [];
  db.crm = Array.isArray(db.crm) ? db.crm : [];
  db.historico_crm = Array.isArray(db.historico_crm) ? db.historico_crm : [];
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];
  db.logs = Array.isArray(db.logs) ? db.logs : [];

  var protocolo = String(input.protocolo || "").trim().toUpperCase();
  var contato = String(input.contato || "").trim().toLowerCase();
  var contatoDigits = contato.replace(/\D/g, "");
  var isAdminCancel = input.admin === true || input.bypassDeadline === true || String(input.origem || "").toUpperCase() === "ADMIN";
  var motivo = String(input.motivo || (isAdminCancel ? "Cancelado pelo operador (novo agendamento liberado)" : "Cancelado pelo cliente")).trim();

  var agd = null;
  for (var i = 0; i < db.agendamentos.length; i++) {
    if (String(db.agendamentos[i].protocolo || "").toUpperCase() === protocolo || String(db.agendamentos[i].id_agendamento || "").toUpperCase() === protocolo) {
      agd = db.agendamentos[i];
      break;
    }
  }
  if (!agd) return { success: false, error: "Protocolo não encontrado." };
  if (agd.status === "CANCELADO") return { success: false, error: "Este agendamento já está cancelado." };

  var lead = null;
  for (var l = 0; l < db.leads.length; l++) {
    if (db.leads[l].id_lead === agd.id_lead) {
      lead = db.leads[l];
      break;
    }
  }

  if (!isAdminCancel && contato) {
    var lZap = String((lead && lead.whatsapp) || "").replace(/\D/g, "");
    var lEmail = String((lead && lead.email) || "").trim().toLowerCase();
    var matchZap = contatoDigits && lZap && (lZap === contatoDigits || lZap.slice(-8) === contatoDigits.slice(-8));
    var matchEmail = lEmail && lEmail === contato;
    if (!matchZap && !matchEmail) {
      return { success: false, error: "WhatsApp ou e-mail não confere com o cadastro deste protocolo." };
    }
  }

  var evento = null;
  for (var e = 0; e < db.eventos.length; e++) {
    if (db.eventos[e].id_evento === agd.id_evento) {
      evento = db.eventos[e];
      break;
    }
  }

  if (!isAdminCancel) {
    if (agd.status === "REALIZADO" || agd.status === "NO_SHOW") {
      return { success: false, error: "Este atendimento já foi encerrado e não pode mais ser cancelado online." };
    }

    if (evento && evento.permite_cancelamento === false) {
      return { success: false, error: "Este evento não permite cancelamento online." };
    }

    if (evento && agd.data_agendamento && agd.hora_inicio) {
      try {
        var tz = Session.getScriptTimeZone() || "America/Sao_Paulo";
        var targetDate = Utilities.parseDate(agd.data_agendamento + " " + agd.hora_inicio + ":00", tz, "yyyy-MM-dd HH:mm:ss");
        var diffHours = (targetDate.getTime() - Date.now()) / (1000 * 60 * 60);
        var minHours = Math.max(0, Number(evento.horas_antecedencia_cancelamento) || 0);
        if (diffHours < 0) {
          return { success: false, error: "Não pode mais cancelar: o horário deste atendimento já passou." };
        }
        if (minHours > 0 && diffHours < minHours) {
          return { success: false, error: "Não pode mais cancelar: o prazo limite de " + minHours + "h de antecedência já foi ultrapassado." };
        }
      } catch (eDate) {}
    }
  }

  var nowIso = new Date().toISOString();
  agd.status = "CANCELADO";
  agd.motivo_cancelamento = motivo;
  agd.cancelado_em = nowIso;

  for (var c = 0; c < db.crm.length; c++) {
    if (db.crm[c].id_agendamento_origem === agd.id_agendamento) {
      var prev = db.crm[c].estagio;
      db.crm[c].estagio = "CANCELADO";
      db.crm[c].atualizado_em = nowIso;
      db.historico_crm.unshift({
        id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
        id_oportunidade: db.crm[c].id_oportunidade,
        tipo: "MUDANCA_ESTAGIO",
        estagio_anterior: prev,
        estagio_novo: "CANCELADO",
        descricao: "Agendamento " + agd.protocolo + " cancelado: " + motivo,
        usuario_id: isAdminCancel ? String(input.usuario_id || "ADMIN") : "CLIENTE",
        criado_em: nowIso
      });
    }
  }

  var leadNomeCancel = (lead && lead.nome) ? lead.nome : agd.protocolo;
  var eventoNomeCancel = (evento && evento.nome) ? evento.nome : "Evento";
  var dataBrCancel = formatBrDateFromIso_(agd.data_agendamento);
  pushUniqueNotification_(db, {
    id_notificacao: "NTF-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    tipo: "AGENDAMENTO",
    titulo: isAdminCancel ? "Agendamento Cancelado (Admin)" : "Agendamento Cancelado pelo Cliente",
    mensagem: leadNomeCancel + " cancelou \"" + eventoNomeCancel + "\" (" + dataBrCancel + " às " + (agd.hora_inicio || "") + ") · Protocolo " + agd.protocolo,
    lida: false,
    criado_em: nowIso
  });

  db.logs.unshift({
    id_log: "LOG-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    nivel: "INFO",
    origem: "GAS_V2",
    acao: "BOOKING_CANCELLED",
    detalhes: "Protocolo " + protocolo + " cancelado. Vaga liberada.",
    ip_ou_user_agent: "",
    timestamp: nowIso
  });

  return { success: true, data: agd };
}

function executeAtomicRescheduleOnDb(db, input) {
  db.agendamentos = Array.isArray(db.agendamentos) ? db.agendamentos : [];
  db.eventos = Array.isArray(db.eventos) ? db.eventos : [];
  db.horarios = Array.isArray(db.horarios) ? db.horarios : [];
  db.bloqueios = Array.isArray(db.bloqueios) ? db.bloqueios : [];
  db.leads = Array.isArray(db.leads) ? db.leads : [];
  db.crm = Array.isArray(db.crm) ? db.crm : [];
  db.historico_crm = Array.isArray(db.historico_crm) ? db.historico_crm : [];
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];
  db.logs = Array.isArray(db.logs) ? db.logs : [];

  var tzResch = Session.getScriptTimeZone() || "America/Sao_Paulo";
  var protocolo = String(input.protocolo || "").trim().toUpperCase();
  var contato = String(input.contato || "").trim().toLowerCase();
  var contatoDigits = contato.replace(/\D/g, "");
  var novaData = formatSheetDate_(input.nova_data, tzResch) || String(input.nova_data || "").trim();
  var novaHoraInicio = formatSheetTime_(input.nova_hora_inicio, tzResch) || String(input.nova_hora_inicio || "").trim();
  var novaHoraFim = formatSheetTime_(input.nova_hora_fim, tzResch) || String(input.nova_hora_fim || "").trim() || novaHoraInicio;

  if (!novaData || !novaHoraInicio) {
    return { success: false, error: "Informe a nova data e horário desejados." };
  }

  var agd = null;
  for (var i = 0; i < db.agendamentos.length; i++) {
    if (String(db.agendamentos[i].protocolo || "").toUpperCase() === protocolo) {
      agd = db.agendamentos[i];
      break;
    }
  }
  if (!agd) return { success: false, error: "Protocolo não encontrado." };
  if (agd.status === "CANCELADO") return { success: false, error: "Agendamento já cancelado. Crie um novo agendamento." };

  var lead = null;
  for (var l = 0; l < db.leads.length; l++) {
    if (db.leads[l].id_lead === agd.id_lead) {
      lead = db.leads[l];
      break;
    }
  }

  if (contato) {
    var lZap = String((lead && lead.whatsapp) || "").replace(/\D/g, "");
    var lEmail = String((lead && lead.email) || "").trim().toLowerCase();
    var matchZap = contatoDigits && lZap && (lZap === contatoDigits || lZap.slice(-8) === contatoDigits.slice(-8));
    var matchEmail = lEmail && lEmail === contato;
    if (!matchZap && !matchEmail) {
      return { success: false, error: "WhatsApp ou e-mail não confere com o cadastro deste protocolo." };
    }
  }

  var evento = null;
  for (var e = 0; e < db.eventos.length; e++) {
    if (db.eventos[e].id_evento === agd.id_evento) {
      evento = db.eventos[e];
      break;
    }
  }
  if (!evento) return { success: false, error: "Evento não encontrado." };
  applyExpiredNoShowTransitions_(db);
  if (agd.status === "REALIZADO") {
    return { success: false, error: "Este atendimento já foi realizado e não pode mais ser remarcado online." };
  }
  var isExpiredNoShowRem = agd.status === "NO_SHOW" && isAgendamentoDiaExpirado_(agd, db.horarios);
  if (agd.status === "NO_SHOW" && !isExpiredNoShowRem) {
    return { success: false, error: "Você poderá remarcar após o encerramento do último horário do evento." };
  }
  if (!isExpiredNoShowRem) {
    if (evento.permite_cancelamento === false) {
      return { success: false, error: "Este evento não permite remarcação online." };
    }
    if (agd.data_agendamento && agd.hora_inicio) {
      try {
        var tzRem = "America/Sao_Paulo";
        var targetRemDate = Utilities.parseDate(agd.data_agendamento + " " + agd.hora_inicio + ":00", tzRem, "yyyy-MM-dd HH:mm:ss");
        var diffRemHours = (targetRemDate.getTime() - Date.now()) / (1000 * 60 * 60);
        var minRemHours = Math.max(0, Number(evento.horas_antecedencia_cancelamento) || 0);
        if (diffRemHours < 0 || (minRemHours > 0 && diffRemHours < minRemHours)) {
          return { success: false, error: "O prazo limite de antecedência (" + minRemHours + "h) para alterações já foi ultrapassado. Você poderá remarcar após o encerramento do último horário do evento." };
        }
      } catch (eRemDate) {}
    }
  }

  for (var b = 0; b < db.bloqueios.length; b++) {
    var blk = db.bloqueios[b];
    var blkDataR = formatSheetDate_(blk.data, tzResch) || blk.data;
    var blkHoraR = blk.hora_inicio === "ALL_DAY" ? "ALL_DAY" : (formatSheetTime_(blk.hora_inicio, tzResch) || blk.hora_inicio);
    if ((blk.id_evento === "*" || blk.id_evento === evento.id_evento) && blkDataR === novaData) {
      if (blkHoraR === "ALL_DAY" || blkHoraR === novaHoraInicio) {
        return { success: false, error: "O novo horário selecionado está bloqueado." };
      }
    }
  }

  var diaAbrevRemarcar = getDiaSemanaAbrev_(novaData);
  var capacidadeSlot = Number(evento.capacidade_padrao) || 1;
  var foundRemSlot = false;
  for (var h = 0; h < db.horarios.length; h++) {
    var slot = db.horarios[h];
    var slotHoraR = formatSheetTime_(slot.hora_inicio, tzResch) || slot.hora_inicio;
    if (slot.id_evento === evento.id_evento && slotHoraR === novaHoraInicio && slotAppliesToWeekday_(slot, diaAbrevRemarcar)) {
      capacidadeSlot = Number(slot.capacidade) || capacidadeSlot;
      foundRemSlot = true;
      break;
    }
  }
  if (!foundRemSlot) {
    for (var h2 = 0; h2 < db.horarios.length; h2++) {
      var slot2 = db.horarios[h2];
      var slot2HoraR = formatSheetTime_(slot2.hora_inicio, tzResch) || slot2.hora_inicio;
      if (slot2.id_evento === evento.id_evento && slot2HoraR === novaHoraInicio && slot2.ativo !== false) {
        capacidadeSlot = Number(slot2.capacidade) || capacidadeSlot;
        break;
      }
    }
  }

  var confirmados = 0;
  for (var a = 0; a < db.agendamentos.length; a++) {
    var item = db.agendamentos[a];
    var itemDataR = formatSheetDate_(item.data_agendamento, tzResch) || item.data_agendamento;
    var itemHoraR = formatSheetTime_(item.hora_inicio, tzResch) || item.hora_inicio;
    if (item.id_agendamento !== agd.id_agendamento &&
        item.id_evento === evento.id_evento &&
        itemDataR === novaData &&
        itemHoraR === novaHoraInicio &&
        item.status === "CONFIRMADO") {
      confirmados++;
    }
  }

  if (confirmados >= capacidadeSlot) {
    return { success: false, error: "Vagas esgotadas para o novo horário escolhido." };
  }

  var oldInfo = agd.data_agendamento + " " + agd.hora_inicio;
  agd.data_agendamento = novaData;
  agd.hora_inicio = novaHoraInicio;
  agd.hora_fim = novaHoraFim;
  agd.status = "CONFIRMADO";

  var nowReschedIso = new Date().toISOString();
  var faseEventoResched = Math.max(1, Number(evento.fase_atual) || 1);
  var leadNomeResched = (lead && lead.nome) ? lead.nome : agd.protocolo;
  var dataBrResched = formatBrDateFromIso_(novaData);
  var isRepickResched = Boolean(isExpiredNoShowRem || faseEventoResched > 1);

  for (var ci = 0; ci < db.crm.length; ci++) {
    var crmCard = db.crm[ci];
    if (!crmCard || crmCard.id_agendamento_origem !== agd.id_agendamento) continue;
    var isFollowCard =
      crmCard.estagio === "FOLLOW_UP" ||
      (crmCard.estagio === "FOLLOW_UP_STAND_BY" && crmCard.sub_status !== "STAND");
    if (isFollowCard) {
      var prevEstagioResched = crmCard.estagio;
      crmCard.estagio = "ENTRADA";
      crmCard.sub_status = "";
      crmCard.repick = true;
      crmCard.repick_fase = faseEventoResched;
      crmCard.atualizado_em = nowReschedIso;
      isRepickResched = true;
      db.historico_crm.unshift({
        id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
        id_oportunidade: crmCard.id_oportunidade,
        tipo: "MUDANCA_ESTAGIO",
        estagio_anterior: prevEstagioResched,
        estagio_novo: "ENTRADA",
        descricao: "Cliente remarcou o agendamento " + agd.protocolo + " para " + dataBrResched + " às " + novaHoraInicio + ". Retornou automaticamente de Follow-up para Entrada (" + (faseEventoResched > 1 ? "Repick · Fase " + faseEventoResched : "Repick") + ").",
        usuario_id: "SISTEMA",
        criado_em: nowReschedIso
      });
    } else if (isRepickResched) {
      crmCard.repick = true;
      crmCard.repick_fase = faseEventoResched;
      crmCard.atualizado_em = nowReschedIso;
      db.historico_crm.unshift({
        id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
        id_oportunidade: crmCard.id_oportunidade,
        tipo: "NOTA",
        descricao: "Cliente remarcou o agendamento " + agd.protocolo + " para " + dataBrResched + " às " + novaHoraInicio + " (" + (faseEventoResched > 1 ? "Repick · Fase " + faseEventoResched : "Repick") + ").",
        usuario_id: "SISTEMA",
        criado_em: nowReschedIso
      });
    }
  }

  var repickTagNotif = isRepickResched
    ? " (" + (faseEventoResched > 1 ? "Repick · Fase " + faseEventoResched : "Repick") + ")"
    : "";
  pushUniqueNotification_(db, {
    id_notificacao: "NTF-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    tipo: "AGENDAMENTO",
    titulo: isRepickResched ? "Repick Remarcado pelo Cliente" : "Agendamento Remarcado pelo Cliente",
    mensagem: leadNomeResched + " remarcou \"" + evento.nome + "\"" + repickTagNotif + " para " + dataBrResched + " às " + novaHoraInicio + " · Protocolo " + agd.protocolo,
    lida: false,
    criado_em: nowReschedIso
  });

  db.logs.unshift({
    id_log: "LOG-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    nivel: "INFO",
    origem: "GAS_V2",
    acao: "BOOKING_RESCHEDULED",
    detalhes: "Protocolo " + protocolo + " remarcado de " + oldInfo + " para " + novaData + " " + novaHoraInicio + repickTagNotif,
    ip_ou_user_agent: "",
    timestamp: nowReschedIso
  });

  return { success: true, data: agd };
}

function executeAtomicWaitlistOnDb(db, waitInput) {
  db.eventos = Array.isArray(db.eventos) ? db.eventos : [];
  db.leads = Array.isArray(db.leads) ? db.leads : [];
  db.crm = Array.isArray(db.crm) ? db.crm : [];
  db.historico_crm = Array.isArray(db.historico_crm) ? db.historico_crm : [];
  db.logs = Array.isArray(db.logs) ? db.logs : [];
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];

  var slug = String(waitInput.slug_evento || "").trim();
  var evento = null;
  for (var i = 0; i < db.eventos.length; i++) {
    if (db.eventos[i].slug === slug || db.eventos[i].id_evento === slug) {
      evento = db.eventos[i];
      break;
    }
  }
  if (!evento) {
    return { success: false, error: "Evento não encontrado para cadastro na lista de espera." };
  }

  var nome = String(waitInput.nome || "").trim();
  var whatsappRawDigitsWait = String(waitInput.whatsapp || "").replace(/\D/g, "");
  var whatsappNorm = normalizePhoneBrForCompare_(waitInput.whatsapp) || whatsappRawDigitsWait;
  var emailNorm = String(waitInput.email || "").trim().toLowerCase();
  var localNorm = String(waitInput.local || "").trim();
  var alunoNorm = String(waitInput.aluno_ganhador || "").trim();
  var motivoTxt = String(waitInput.motivo || "Agenda fechada / sem vagas").trim();
  var obsExtra = String(waitInput.observacoes || "").trim();

  if (!nome || whatsappRawDigitsWait.length < 10) {
    return { success: false, error: "Nome completo e WhatsApp válido com DDD são obrigatórios." };
  }

  var nowIso = new Date().toISOString();
  var obsNota = "[Lista de Espera - " + evento.nome + " (" + motivoTxt + ")]" + (obsExtra ? " " + obsExtra : "");

  var lead = null;
  for (var l = 0; l < db.leads.length; l++) {
    var existing = db.leads[l];
    if (!existing || existing.excluido === true) continue;
    var existingZap = normalizePhoneBrForCompare_(existing.whatsapp);
    var existingEmail = String(existing.email || "").trim().toLowerCase();
    if ((whatsappNorm && existingZap && existingZap === whatsappNorm) || (emailNorm && existingEmail === emailNorm)) {
      lead = existing;
      break;
    }
  }

  var idLead = "";
  if (lead) {
    idLead = lead.id_lead;
    lead.nome = nome || lead.nome;
    if (localNorm) lead.local = localNorm;
    if (alunoNorm) lead.aluno_ganhador = alunoNorm;
    lead.observacoes = lead.observacoes ? (lead.observacoes + " | " + obsNota) : obsNota;
    lead.atualizado_em = nowIso;
  } else {
    idLead = "LED-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    lead = {
      id_lead: idLead,
      nome: nome,
      whatsapp: whatsappNorm,
      email: emailNorm,
      local: localNorm,
      aluno_ganhador: alunoNorm,
      status_cliente: "LEAD",
      origem_primeiro_evento: evento.id_evento,
      total_agendamentos: 0,
      data_ultimo_agendamento: "",
      responsavel_id: evento.responsavel_id || "USR-001",
      observacoes: obsNota,
      excluido: false,
      criado_em: nowIso,
      atualizado_em: nowIso
    };
    db.leads.unshift(lead);
  }

  var idOp = "CRM-" + Utilities.getUuid().slice(0, 8).toUpperCase();
  var valorEst = Number(evento.produto_valor) || 0;
  var newCrm = {
    id_oportunidade: idOp,
    id_lead: idLead,
    titulo: nome,
    produto_nome: evento.produto_nome || evento.nome,
    produto_valor_mensal: Number(evento.produto_valor_mensal) || 0,
    produto_parcelas: Number(evento.produto_parcelas) || 1,
    estagio: "FOLLOW_UP_STAND_BY",
    sub_status: "FOLLOW",
    valor_estimado: valorEst,
    valor_fechado: 0,
    responsavel_id: evento.responsavel_id || "USR-001",
    data_proximo_followup: nowIso.slice(0, 10),
    motivo_perda: "",
    data_fechamento: "",
    ordem_coluna: 1,
    criado_em: nowIso,
    atualizado_em: nowIso
  };
  db.crm.unshift(newCrm);

  var newHist = {
    id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    id_oportunidade: idOp,
    tipo: "NOTA",
    estagio_anterior: "",
    estagio_novo: "FOLLOW_UP_STAND_BY",
    descricao: "Interessado cadastrado na Lista de Espera para \"" + evento.nome + "\" (" + motivoTxt + "). Entrar em contato quando a agenda abrir.",
    usuario_id: "SISTEMA",
    criado_em: nowIso
  };
  db.historico_crm.unshift(newHist);

  db.notificacoes.unshift({
    id_notificacao: "NTF-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    tipo: "LEAD",
    titulo: "Novo interessado na Lista de Espera",
    mensagem: nome + " pediu para ser avisado quando a agenda de \"" + evento.nome + "\" abrir.",
    lida: false,
    criado_em: nowIso
  });

  db.logs.unshift({
    id_log: "LOG-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
    nivel: "INFO",
    origem: "GAS_V2_PUBLIC_WAITLIST",
    acao: "WAITLIST_REGISTERED",
    detalhes: nome + " entrou na lista de espera de " + evento.nome,
    ip_ou_user_agent: "",
    timestamp: nowIso
  });

  return {
    success: true,
    data: {
      id_lead: idLead,
      id_oportunidade_crm: idOp,
      evento_nome: evento.nome,
      mensagem: "Cadastro realizado! Nossa equipe entrará em contato assim que novas vagas ou a agenda deste evento reabrir."
    },
    touched: {
      lead: lead,
      agendamento: null,
      respostas: [],
      crm: newCrm,
      historico: newHist
    }
  };
}

// =========================================================================
// HELPERS DE IDEMPOTÊNCIA E RESUMO DE CAMPOS (TURMA / LABEL) PARA O SHEETS
// =========================================================================
function getBookingIdempotencyCache_(reqId) {
  if (!reqId) return null;
  try {
    var raw = CacheService.getScriptCache().get("IDEMP_BOOKING_" + reqId.slice(0, 80));
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setBookingIdempotencyCache_(reqId, resultData) {
  if (!reqId || !resultData) return;
  try {
    CacheService.getScriptCache().put("IDEMP_BOOKING_" + reqId.slice(0, 80), JSON.stringify(resultData), 21600);
  } catch (e) {}
}

function findBookingByRequestId_(db, reqId) {
  if (!db || !reqId || !Array.isArray(db.agendamentos)) return null;
  for (var i = 0; i < db.agendamentos.length; i++) {
    var a = db.agendamentos[i];
    if (a && String(a.request_id || "").trim() === reqId) {
      var ev = null;
      if (Array.isArray(db.eventos)) {
        for (var e = 0; e < db.eventos.length; e++) {
          if (db.eventos[e] && db.eventos[e].id_evento === a.id_evento) {
            ev = db.eventos[e];
            break;
          }
        }
      }
      var crmId = "";
      if (Array.isArray(db.crm)) {
        for (var c = 0; c < db.crm.length; c++) {
          if (db.crm[c] && db.crm[c].id_agendamento_origem === a.id_agendamento) {
            crmId = db.crm[c].id_oportunidade || "";
            break;
          }
        }
      }
      return {
        protocolo: a.protocolo || "",
        id_agendamento: a.id_agendamento || "",
        id_lead: a.id_lead || "",
        id_oportunidade_crm: crmId,
        evento_nome: (ev && ev.nome) || "",
        data: a.data_agendamento || "",
        hora_inicio: a.hora_inicio || "",
        hora_fim: a.hora_fim || "",
        mensagem_confirmacao: (ev && ev.mensagem_confirmacao) || "Seu agendamento foi confirmado com sucesso!"
      };
    }
  }
  return null;
}

function buildCampoLabelMap_(camposList) {
  var map = {};
  if (!Array.isArray(camposList)) return map;
  for (var i = 0; i < camposList.length; i++) {
    var f = camposList[i];
    if (f && f.id_campo) {
      map[String(f.id_campo)] = trimAsterisk_(f.label || f.nome_campo || "");
    }
  }
  return map;
}

function isTurmaCampo_(campoObj) {
  if (!campoObj) return false;
  var raw = String((campoObj.nome_campo || "") + " " + (campoObj.label || "")).toLowerCase();
  var txt = typeof raw.normalize === "function"
    ? raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    : raw;
  return /\b(turma|serie|ano|sala|classe)\b/.test(txt);
}

function buildTurmaByAgendamentoMap_(db) {
  var map = {};
  if (!db || !Array.isArray(db.respostas) || !Array.isArray(db.campos_formulario)) return map;
  var turmaFieldIds = {};
  for (var i = 0; i < db.campos_formulario.length; i++) {
    var cf = db.campos_formulario[i];
    if (cf && cf.id_campo && isTurmaCampo_(cf)) {
      turmaFieldIds[String(cf.id_campo)] = true;
    }
  }
  for (var r = 0; r < db.respostas.length; r++) {
    var rsp = db.respostas[r];
    if (!rsp || !rsp.id_agendamento || !rsp.id_campo) continue;
    if (turmaFieldIds[String(rsp.id_campo)] && String(rsp.valor || "").trim()) {
      map[String(rsp.id_agendamento)] = String(rsp.valor).trim();
    }
  }
  return map;
}

function mapAgendamentoRow_(a, turmaMap, leadsById) {
  var agdId = String(a.id_agendamento || "");
  var leadObj = leadsById && a.id_lead ? leadsById[String(a.id_lead)] : null;
  var localVal = String(a.local || (leadObj && leadObj.local) || "");
  var alunoVal = String(a.aluno_ganhador || (leadObj && leadObj.aluno_ganhador) || "");
  var turmaVal = String((turmaMap && turmaMap[agdId]) || "");
  return [
    a.id_agendamento || Utilities.getUuid(), a.protocolo || "", a.id_evento || "", a.id_lead || "",
    a.data_agendamento || "", a.hora_inicio || "", a.hora_fim || "", a.status || "CONFIRMADO",
    localVal, alunoVal, turmaVal, Math.max(1, Number(a.fase_numero) || 1),
    a.motivo_cancelamento || "", a.cancelado_em || "", a.criado_em || ""
  ];
}

function mapLeadRow_(l) {
  return [
    l.id_lead || Utilities.getUuid(), l.nome || "", l.whatsapp || "", l.email || "",
    l.local || "", l.aluno_ganhador || "", l.status_cliente || "LEAD", l.origem_primeiro_evento || "",
    Number(l.total_agendamentos) || 0, l.data_ultimo_agendamento || "",
    l.responsavel_id || "", l.observacoes || "", Boolean(l.excluido), l.excluido_em || "",
    l.criado_em || "", l.atualizado_em || ""
  ];
}

function mapRespostaRow_(r, campoLabelMap) {
  var lbl = (campoLabelMap && r.id_campo && campoLabelMap[String(r.id_campo)]) || "";
  return [
    r.id_resposta || Utilities.getUuid(), r.id_agendamento || "", r.id_lead || "",
    r.id_campo || "", lbl, r.valor || "", r.criado_em || ""
  ];
}

function mapTarefaRow_(t) {
  return [
    t.id_tarefa || Utilities.getUuid(), t.id_oportunidade || "", t.id_lead || "",
    t.titulo || "", t.descricao || "", t.data_vencimento || "", t.hora || "",
    Boolean(t.concluida), Boolean(t.cancelada),
    t.responsavel_id || "", t.criada_em || "", t.concluida_em || "", t.cancelada_em || ""
  ];
}

function mapNotificacaoRow_(n) {
  return [
    n.id_notificacao || Utilities.getUuid(), n.tipo || "SISTEMA", n.titulo || "",
    n.mensagem || "", Boolean(n.lida), n.criado_em || ""
  ];
}

function mapMetaRow_(m) {
  return [
    m.id_meta || Utilities.getUuid(), m.responsavel_id || "", m.titulo || "",
    m.tipo || "NUMERO", Number(m.meta_alvo) || 0,
    m.valor_manual !== undefined && m.valor_manual !== null ? Number(m.valor_manual) : "",
    m.periodo || "", m.id_evento || "",
    m.meta_visitas !== undefined && m.meta_visitas !== null ? Number(m.meta_visitas) : "",
    m.meta_leads !== undefined && m.meta_leads !== null ? Number(m.meta_leads) : "",
    m.meta_conversao !== undefined && m.meta_conversao !== null ? Number(m.meta_conversao) : "",
    m.criado_em || ""
  ];
}

function sheetCollectionChanged_(ss, sheetName, headers, prevArr, nextArr) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet || !sheetHeadersMatch_(sheet, headers)) return true;
  if (!prevArr) return true;
  try {
    return JSON.stringify(prevArr || []) !== JSON.stringify(nextArr || []);
  } catch (e) {
    return true;
  }
}

// =========================================================================
// ESPELHAMENTO EM BLOCO DAS ABAS NO SHEETS (BATCH PROCESSING INTELIGENTE)
// =========================================================================
function syncDataToGoogleSheets(ss, data, previousData) {
  if (!data || typeof data !== "object") return;

  var prev = (previousData && typeof previousData === "object") ? previousData : null;
  var campoLabelMap = buildCampoLabelMap_(data.campos_formulario);
  var turmaMap = buildTurmaByAgendamentoMap_(data);
  var leadsById = {};
  if (Array.isArray(data.leads)) {
    for (var li = 0; li < data.leads.length; li++) {
      if (data.leads[li] && data.leads[li].id_lead) {
        leadsById[String(data.leads[li].id_lead)] = data.leads[li];
      }
    }
  }

  if (sheetCollectionChanged_(ss, "CONFIG", SHEETS_SCHEMA.CONFIG, prev && prev.config, data.config)) {
    mirrorArrayToSheet(ss, "CONFIG", SHEETS_SCHEMA.CONFIG, data.config, function(c) {
      return [c.chave || "", c.valor || "", c.descricao || "", c.atualizado_em || ""];
    });
  }

  if (sheetCollectionChanged_(ss, "USUARIOS", SHEETS_SCHEMA.USUARIOS, prev && prev.usuarios, data.usuarios)) {
    mirrorArrayToSheet(ss, "USUARIOS", SHEETS_SCHEMA.USUARIOS, data.usuarios, function(u) {
      return [
        u.id_usuario || Utilities.getUuid(), u.nome || "", u.email || "", u.senha || "",
        u.foto_url || "", u.telefone || "", u.cargo || "", u.departamento || "",
        u.observacoes || "", u.perfil || "AGENTE",
        u.permissoes ? JSON.stringify(u.permissoes) : "{}",
        u.ativo !== false, u.criado_em || "", u.atualizado_em || ""
      ];
    });
  }

  if (sheetCollectionChanged_(ss, "EVENTOS", SHEETS_SCHEMA.EVENTOS, prev && prev.eventos, data.eventos)) {
    mirrorArrayToSheet(ss, "EVENTOS", SHEETS_SCHEMA.EVENTOS, data.eventos, function(ev) {
      return [
        ev.id_evento || Utilities.getUuid(), ev.slug || "", ev.nome || "", ev.descricao || "", ev.imagem_url || "",
        ev.produto_nome || "", Number(ev.produto_valor_mensal) || 0, Number(ev.produto_parcelas) || 1,
        Number(ev.produto_valor) || 0, Boolean(ev.exibir_produto_publico),
        Boolean(ev.solicitar_local), ev.label_local || "", JSON.stringify(ev.local_opcoes || []),
        ev.modo_datas || (ev.recorrencia_ativa ? "RECORRENTE" : "PERIODO"),
        Boolean(ev.recorrencia_ativa), JSON.stringify(ev.datas_especificas || []),
        ev.data_inicio || "", ev.data_fim || "", JSON.stringify(ev.dias_semana || []),
        Number(ev.duracao_minutos) || 60, Number(ev.intervalo_minutos) || 0, Number(ev.capacidade_padrao) || 1,
        ev.responsavel_id || "", ev.status || "PUBLICADO",
        ev.agenda_publica_ativa !== false, ev.motivo_indisponivel || "", ev.mensagem_indisponivel || "",
        ev.permitir_lista_espera !== false,
        ev.mensagem_confirmacao || "",
        ev.permite_cancelamento !== false, Number(ev.horas_antecedencia_cancelamento) || 24,
        Number(ev.visitas) || 0,
        ev.id_evento_pai || "", ev.nome_edicao || "", ev.numero_edicao || "",
        Math.max(1, Number(ev.fase_atual) || 1), ev.fase_rotulo || "",
        JSON.stringify(ev.fases_historico || []),
        ev.criado_em || "", ev.atualizado_em || ""
      ];
    });
  }

  if (sheetCollectionChanged_(ss, "HORARIOS", SHEETS_SCHEMA.HORARIOS, prev && prev.horarios, data.horarios)) {
    mirrorArrayToSheet(ss, "HORARIOS", SHEETS_SCHEMA.HORARIOS, data.horarios, function(h) {
      return [
        h.id_horario || Utilities.getUuid(), h.id_evento || "", h.hora_inicio || "", h.hora_fim || "",
        Number(h.capacidade) || 1, JSON.stringify(h.dias_aplicaveis || []), h.ativo !== false
      ];
    });
  }

  if (sheetCollectionChanged_(ss, "BLOQUEIOS", SHEETS_SCHEMA.BLOQUEIOS, prev && prev.bloqueios, data.bloqueios)) {
    mirrorArrayToSheet(ss, "BLOQUEIOS", SHEETS_SCHEMA.BLOQUEIOS, data.bloqueios, function(b) {
      return [
        b.id_bloqueio || Utilities.getUuid(), b.id_evento || "*", b.data || "", b.hora_inicio || "",
        b.hora_fim || "", b.motivo || "", b.criado_por || "", b.criado_em || ""
      ];
    });
  }

  var agdOrDepsChanged =
    sheetCollectionChanged_(ss, "AGENDAMENTOS", SHEETS_SCHEMA.AGENDAMENTOS, prev && prev.agendamentos, data.agendamentos) ||
    sheetCollectionChanged_(ss, "RESPOSTAS", SHEETS_SCHEMA.RESPOSTAS, prev && prev.respostas, data.respostas) ||
    sheetCollectionChanged_(ss, "LEADS", SHEETS_SCHEMA.LEADS, prev && prev.leads, data.leads);

  if (agdOrDepsChanged) {
    mirrorArrayToSheet(ss, "AGENDAMENTOS", SHEETS_SCHEMA.AGENDAMENTOS, data.agendamentos, function(a) {
      return mapAgendamentoRow_(a, turmaMap, leadsById);
    });
  }

  if (sheetCollectionChanged_(ss, "LEADS", SHEETS_SCHEMA.LEADS, prev && prev.leads, data.leads)) {
    mirrorArrayToSheet(ss, "LEADS", SHEETS_SCHEMA.LEADS, data.leads, mapLeadRow_);
  }

  var camposChanged = sheetCollectionChanged_(ss, "CAMPOS_FORMULARIO", SHEETS_SCHEMA.CAMPOS_FORMULARIO, prev && prev.campos_formulario, data.campos_formulario);
  if (camposChanged) {
    mirrorArrayToSheet(ss, "CAMPOS_FORMULARIO", SHEETS_SCHEMA.CAMPOS_FORMULARIO, data.campos_formulario, function(f) {
      return [
        f.id_campo || Utilities.getUuid(), f.id_evento || "", f.nome_campo || "", f.label || "",
        f.tipo || "TEXTO_CURTO", Boolean(f.obrigatorio), f.placeholder || "",
        JSON.stringify(f.opcoes || []), Number(f.ordem) || 1, f.ativo !== false
      ];
    });
  }

  if (camposChanged || sheetCollectionChanged_(ss, "RESPOSTAS", SHEETS_SCHEMA.RESPOSTAS, prev && prev.respostas, data.respostas)) {
    mirrorArrayToSheet(ss, "RESPOSTAS", SHEETS_SCHEMA.RESPOSTAS, data.respostas, function(r) {
      return mapRespostaRow_(r, campoLabelMap);
    });
  }

  if (sheetCollectionChanged_(ss, "CRM", SHEETS_SCHEMA.CRM, prev && prev.crm, data.crm)) {
    mirrorArrayToSheet(ss, "CRM", SHEETS_SCHEMA.CRM, data.crm, function(c) {
      return [
        c.id_oportunidade || Utilities.getUuid(), c.id_lead || "", c.id_agendamento_origem || "",
        c.titulo || "", c.produto_nome || "", Number(c.produto_valor_mensal) || 0, Number(c.produto_parcelas) || 1,
        c.estagio || "ENTRADA", c.sub_status || "FOLLOW",
        Number(c.valor_estimado) || 0, Number(c.valor_fechado) || 0, c.responsavel_id || "",
        c.data_proximo_followup || "", c.motivo_perda || "", c.data_fechamento || "",
        Number(c.ordem_coluna) || 1, c.criado_em || "", c.atualizado_em || "",
        c.repick === true ? true : false, c.repick_fase ? Number(c.repick_fase) : ""
      ];
    });
  }

  if (sheetCollectionChanged_(ss, "HISTORICO_CRM", SHEETS_SCHEMA.HISTORICO_CRM, prev && prev.historico_crm, data.historico_crm)) {
    mirrorArrayToSheet(ss, "HISTORICO_CRM", SHEETS_SCHEMA.HISTORICO_CRM, data.historico_crm, function(hc) {
      return [
        hc.id_historico || Utilities.getUuid(), hc.id_oportunidade || "", hc.tipo || "NOTA",
        hc.estagio_anterior || "", hc.estagio_novo || "", hc.descricao || "",
        hc.usuario_id || "", hc.criado_em || ""
      ];
    });
  }

  if (sheetCollectionChanged_(ss, "TAREFAS", SHEETS_SCHEMA.TAREFAS, prev && prev.tarefas, data.tarefas)) {
    mirrorArrayToSheet(ss, "TAREFAS", SHEETS_SCHEMA.TAREFAS, data.tarefas, mapTarefaRow_);
  }

  if (sheetCollectionChanged_(ss, "NOTIFICACOES", SHEETS_SCHEMA.NOTIFICACOES, prev && prev.notificacoes, data.notificacoes)) {
    mirrorArrayToSheet(ss, "NOTIFICACOES", SHEETS_SCHEMA.NOTIFICACOES, data.notificacoes || [], mapNotificacaoRow_);
  }

  if (sheetCollectionChanged_(ss, "METAS", SHEETS_SCHEMA.METAS, prev && prev.metas, data.metas)) {
    mirrorArrayToSheet(ss, "METAS", SHEETS_SCHEMA.METAS, data.metas || [], mapMetaRow_);
  }

  if (sheetCollectionChanged_(ss, "LOGS", SHEETS_SCHEMA.LOGS, prev && prev.logs, data.logs)) {
    mirrorArrayToSheet(ss, "LOGS", SHEETS_SCHEMA.LOGS, data.logs, function(lg) {
      return [
        lg.id_log || Utilities.getUuid(), lg.nivel || "INFO", lg.origem || "",
        lg.acao || "", lg.detalhes || "", lg.ip_ou_user_agent || "", lg.timestamp || ""
      ];
    });
  }

  try { SpreadsheetApp.flush(); } catch (eFlush) {}
}

// Colunas 1-indexadas que devem permanecer como Texto Simples ("@") no Google Sheets
// para impedir que o Sheets converta "09:00" em 1899-12-30, turmas em datas ou telefones em notação científica.
var SHEET_TEXT_COLS = {
  EVENTOS: [16, 17, 18],              // datas_especificas, data_inicio, data_fim
  HORARIOS: [3, 4],                   // hora_inicio, hora_fim
  BLOQUEIOS: [3, 4, 5],               // data, hora_inicio, hora_fim
  AGENDAMENTOS: [5, 6, 7, 9, 10, 11], // data_agendamento, hora_inicio, hora_fim, local, aluno_ganhador, turma
  LEADS: [3, 5, 6, 10],               // whatsapp, local, aluno_ganhador, data_ultimo_agendamento
  RESPOSTAS: [5, 6],                  // label_campo, valor
  CRM: [13, 15],                      // data_proximo_followup, data_fechamento
  TAREFAS: [6, 7]                     // data_vencimento, hora
};

function applyTextFormatToRange_(sheet, startRow, numRows, textCols) {
  if (!sheet || numRows <= 0 || !Array.isArray(textCols) || textCols.length === 0) return;
  for (var i = 0; i < textCols.length; i++) {
    var colIdx = Number(textCols[i]);
    if (colIdx >= 1) {
      try {
        sheet.getRange(startRow, colIdx, numRows, 1).setNumberFormat("@");
      } catch (eFmt) {}
    }
  }
}

function mirrorArrayToSheet(ss, sheetName, headers, list, mapperFn) {
  var sheet = getOrCreateSheet(ss, sheetName, headers);
  if (!Array.isArray(list)) return;
  var rows = list.map(mapperFn);
  writeRowsToSheet(sheet, rows, headers.length, SHEET_TEXT_COLS[sheetName]);
}

function writeRowsToSheet(sheet, rows, colCount, textCols) {
  var lastRow = sheet.getLastRow();
  var lastCol = Math.max(sheet.getLastColumn() || 1, colCount || 1);
  if (lastRow > 1 && lastCol > 0) {
    sheet.getRange(2, 1, lastRow - 1, lastCol).clearContent();
  }
  if (rows && rows.length > 0 && rows[0] && rows[0].length > 0) {
    applyTextFormatToRange_(sheet, 2, rows.length, textCols);
    sheet.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
  }
}

function appendRowsToSheetFast(ss, sheetName, headers, rows) {
  if (!rows || rows.length === 0) return;
  var sheet = getOrCreateSheet(ss, sheetName, headers);
  var startRow = Math.max(2, sheet.getLastRow() + 1);
  applyTextFormatToRange_(sheet, startRow, rows.length, SHEET_TEXT_COLS[sheetName]);
  sheet.getRange(startRow, 1, rows.length, rows[0].length).setValues(rows);
}

function upsertLeadRowFast(ss, leadRow) {
  var sheet = getOrCreateSheet(ss, "LEADS", SHEETS_SCHEMA.LEADS);
  var lastRow = sheet.getLastRow();
  var leadId = String(leadRow[0] || "");
  if (lastRow >= 2 && leadId) {
    var ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (var i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || "") === leadId) {
        var rowNum = i + 2;
        applyTextFormatToRange_(sheet, rowNum, 1, SHEET_TEXT_COLS.LEADS);
        sheet.getRange(rowNum, 1, 1, leadRow.length).setValues([leadRow]);
        return;
      }
    }
  }
  var appendRowNum = Math.max(2, lastRow + 1);
  applyTextFormatToRange_(sheet, appendRowNum, 1, SHEET_TEXT_COLS.LEADS);
  sheet.getRange(appendRowNum, 1, 1, leadRow.length).setValues([leadRow]);
}

function syncBookingDeltaToSheets(ss, touched, fullDb) {
  var warnings = [];
  if (!touched) return { ok: true, warnings: warnings };

  var campoLabelMap = fullDb ? buildCampoLabelMap_(fullDb.campos_formulario) : {};
  var turmaMap = fullDb ? buildTurmaByAgendamentoMap_(fullDb) : {};
  var leadsById = {};
  if (fullDb && Array.isArray(fullDb.leads)) {
    for (var li = 0; li < fullDb.leads.length; li++) {
      if (fullDb.leads[li] && fullDb.leads[li].id_lead) {
        leadsById[String(fullDb.leads[li].id_lead)] = fullDb.leads[li];
      }
    }
  }

  if (touched.agendamento) {
    try {
      var agdInfo = ensureSheetSchema_(ss, "AGENDAMENTOS", SHEETS_SCHEMA.AGENDAMENTOS);
      if (agdInfo.schemaChanged && fullDb && Array.isArray(fullDb.agendamentos)) {
        writeRowsToSheet(
          agdInfo.sheet,
          fullDb.agendamentos.map(function(a) { return mapAgendamentoRow_(a, turmaMap, leadsById); }),
          SHEETS_SCHEMA.AGENDAMENTOS.length,
          SHEET_TEXT_COLS.AGENDAMENTOS
        );
      } else {
        appendRowsToSheetFast(ss, "AGENDAMENTOS", SHEETS_SCHEMA.AGENDAMENTOS, [
          mapAgendamentoRow_(touched.agendamento, turmaMap, leadsById)
        ]);
      }
    } catch (eAgd) {
      var msgAgd = "AGENDAMENTOS: " + eAgd;
      warnings.push(msgAgd);
      Logger.log("Erro delta " + msgAgd);
    }
  }

  if (touched.lead) {
    try {
      var leadInfo = ensureSheetSchema_(ss, "LEADS", SHEETS_SCHEMA.LEADS);
      if (leadInfo.schemaChanged && fullDb && Array.isArray(fullDb.leads)) {
        writeRowsToSheet(
          leadInfo.sheet,
          fullDb.leads.map(mapLeadRow_),
          SHEETS_SCHEMA.LEADS.length,
          SHEET_TEXT_COLS.LEADS
        );
      } else {
        var leadRow = mapLeadRow_(touched.lead);
        if (touched.isNewLead) {
          appendRowsToSheetFast(ss, "LEADS", SHEETS_SCHEMA.LEADS, [leadRow]);
        } else {
          upsertLeadRowFast(ss, leadRow);
        }
      }
    } catch (eLead) {
      var msgLead = "LEADS: " + eLead;
      warnings.push(msgLead);
      Logger.log("Erro delta " + msgLead);
    }
  }

  if (Array.isArray(touched.respostas) && touched.respostas.length > 0) {
    try {
      var rspInfo = ensureSheetSchema_(ss, "RESPOSTAS", SHEETS_SCHEMA.RESPOSTAS);
      if (rspInfo.schemaChanged && fullDb && Array.isArray(fullDb.respostas)) {
        writeRowsToSheet(
          rspInfo.sheet,
          fullDb.respostas.map(function(r) { return mapRespostaRow_(r, campoLabelMap); }),
          SHEETS_SCHEMA.RESPOSTAS.length,
          SHEET_TEXT_COLS.RESPOSTAS
        );
      } else {
        var rspRows = touched.respostas.map(function(r) {
          return mapRespostaRow_(r, campoLabelMap);
        });
        appendRowsToSheetFast(ss, "RESPOSTAS", SHEETS_SCHEMA.RESPOSTAS, rspRows);
      }
    } catch (eRsp) {
      var msgRsp = "RESPOSTAS: " + eRsp;
      warnings.push(msgRsp);
      Logger.log("Erro delta " + msgRsp);
    }
  }

  if (touched.crm) {
    try {
      var crmInfo = ensureSheetSchema_(ss, "CRM", SHEETS_SCHEMA.CRM);
      var cMapper = function(c) {
        return [
          c.id_oportunidade || Utilities.getUuid(), c.id_lead || "", c.id_agendamento_origem || "",
          c.titulo || "", c.produto_nome || "", Number(c.produto_valor_mensal) || 0, Number(c.produto_parcelas) || 1,
          c.estagio || "ENTRADA", c.sub_status || "FOLLOW",
          Number(c.valor_estimado) || 0, Number(c.valor_fechado) || 0, c.responsavel_id || "",
          c.data_proximo_followup || "", c.motivo_perda || "", c.data_fechamento || "",
          Number(c.ordem_coluna) || 1, c.criado_em || "", c.atualizado_em || "",
          c.repick === true ? true : false, c.repick_fase ? Number(c.repick_fase) : ""
        ];
      };
      if (crmInfo.schemaChanged && fullDb && Array.isArray(fullDb.crm)) {
        writeRowsToSheet(crmInfo.sheet, fullDb.crm.map(cMapper), SHEETS_SCHEMA.CRM.length, SHEET_TEXT_COLS.CRM);
      } else {
        appendRowsToSheetFast(ss, "CRM", SHEETS_SCHEMA.CRM, [cMapper(touched.crm)]);
      }
    } catch (eCrm) {
      var msgCrm = "CRM: " + eCrm;
      warnings.push(msgCrm);
      Logger.log("Erro delta " + msgCrm);
    }
  }

  if (touched.historico) {
    try {
      var histInfo = ensureSheetSchema_(ss, "HISTORICO_CRM", SHEETS_SCHEMA.HISTORICO_CRM);
      var hMapper = function(hc) {
        return [
          hc.id_historico || Utilities.getUuid(), hc.id_oportunidade || "", hc.tipo || "NOTA",
          hc.estagio_anterior || "", hc.estagio_novo || "", hc.descricao || "",
          hc.usuario_id || "", hc.criado_em || ""
        ];
      };
      if (histInfo.schemaChanged && fullDb && Array.isArray(fullDb.historico_crm)) {
        writeRowsToSheet(histInfo.sheet, fullDb.historico_crm.map(hMapper), SHEETS_SCHEMA.HISTORICO_CRM.length, SHEET_TEXT_COLS.HISTORICO_CRM);
      } else {
        appendRowsToSheetFast(ss, "HISTORICO_CRM", SHEETS_SCHEMA.HISTORICO_CRM, [hMapper(touched.historico)]);
      }
    } catch (eHist) {
      var msgHist = "HISTORICO_CRM: " + eHist;
      warnings.push(msgHist);
      Logger.log("Erro delta " + msgHist);
    }
  }

  if (touched.notificacao) {
    try {
      var ntfInfo = ensureSheetSchema_(ss, "NOTIFICACOES", SHEETS_SCHEMA.NOTIFICACOES);
      if (ntfInfo.schemaChanged && fullDb && Array.isArray(fullDb.notificacoes)) {
        writeRowsToSheet(ntfInfo.sheet, fullDb.notificacoes.map(mapNotificacaoRow_), SHEETS_SCHEMA.NOTIFICACOES.length, SHEET_TEXT_COLS.NOTIFICACOES);
      } else {
        appendRowsToSheetFast(ss, "NOTIFICACOES", SHEETS_SCHEMA.NOTIFICACOES, [mapNotificacaoRow_(touched.notificacao)]);
      }
    } catch (eNtf) {
      var msgNtf = "NOTIFICACOES: " + eNtf;
      warnings.push(msgNtf);
      Logger.log("Erro delta " + msgNtf);
    }
  }

  if (touched.log) {
    try {
      var lg = touched.log;
      appendRowsToSheetFast(ss, "LOGS", SHEETS_SCHEMA.LOGS, [[
        lg.id_log || Utilities.getUuid(), lg.nivel || "INFO", lg.origem || "",
        lg.acao || "", lg.detalhes || "", lg.ip_ou_user_agent || "", lg.timestamp || ""
      ]]);
    } catch (eLog) {
      var msgLog = "LOGS: " + eLog;
      warnings.push(msgLog);
      Logger.log("Erro delta " + msgLog);
    }
  }

  try {
    SpreadsheetApp.flush();
  } catch (eFlushDelta) {
    warnings.push("FLUSH: " + eFlushDelta);
  }

  return { ok: warnings.length === 0, warnings: warnings };
}

function syncBookingStatusDeltaToSheets(ss, data) {
  if (!data || typeof data !== "object") return;
  var turmaMap = buildTurmaByAgendamentoMap_(data);
  var leadsById = {};
  if (Array.isArray(data.leads)) {
    for (var li = 0; li < data.leads.length; li++) {
      if (data.leads[li] && data.leads[li].id_lead) {
        leadsById[String(data.leads[li].id_lead)] = data.leads[li];
      }
    }
  }
  mirrorArrayToSheet(ss, "AGENDAMENTOS", SHEETS_SCHEMA.AGENDAMENTOS, data.agendamentos, function(a) {
    return mapAgendamentoRow_(a, turmaMap, leadsById);
  });
  mirrorArrayToSheet(ss, "CRM", SHEETS_SCHEMA.CRM, data.crm, function(c) {
    return [
      c.id_oportunidade || Utilities.getUuid(), c.id_lead || "", c.id_agendamento_origem || "",
      c.titulo || "", c.produto_nome || "", Number(c.produto_valor_mensal) || 0, Number(c.produto_parcelas) || 1,
      c.estagio || "ENTRADA", c.sub_status || "FOLLOW",
      Number(c.valor_estimado) || 0, Number(c.valor_fechado) || 0, c.responsavel_id || "",
      c.data_proximo_followup || "", c.motivo_perda || "", c.data_fechamento || "",
      Number(c.ordem_coluna) || 1, c.criado_em || "", c.atualizado_em || "",
      c.repick === true ? true : false, c.repick_fase ? Number(c.repick_fase) : ""
    ];
  });
  mirrorArrayToSheet(ss, "HISTORICO_CRM", SHEETS_SCHEMA.HISTORICO_CRM, data.historico_crm, function(hc) {
    return [
      hc.id_historico || Utilities.getUuid(), hc.id_oportunidade || "", hc.tipo || "NOTA",
      hc.estagio_anterior || "", hc.estagio_novo || "", hc.descricao || "",
      hc.usuario_id || "", hc.criado_em || ""
    ];
  });
  mirrorArrayToSheet(ss, "NOTIFICACOES", SHEETS_SCHEMA.NOTIFICACOES, data.notificacoes || [], mapNotificacaoRow_);
  mirrorArrayToSheet(ss, "LOGS", SHEETS_SCHEMA.LOGS, data.logs, function(lg) {
    return [
      lg.id_log || Utilities.getUuid(), lg.nivel || "INFO", lg.origem || "",
      lg.acao || "", lg.detalhes || "", lg.ip_ou_user_agent || "", lg.timestamp || ""
    ];
  });
  try { SpreadsheetApp.flush(); } catch (eFlushSt) {}
}

// =========================================================================
// HELPERS DRIVE JSON, CACHE CHUNKED, UUID, SEGURANÇA E BACKUP
// =========================================================================
function pad2_(n) {
  return n < 10 ? "0" + n : String(n);
}

function formatSheetDate_(val, tz) {
  if (val === undefined || val === null || val === "") return "";
  var safeTz = tz || Session.getScriptTimeZone() || "America/Sao_Paulo";
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return "";
    if (val.getFullYear() < 1970) return "";
    try {
      return Utilities.formatDate(val, safeTz, "yyyy-MM-dd");
    } catch (eFmtD) {
      return val.getFullYear() + "-" + pad2_(val.getMonth() + 1) + "-" + pad2_(val.getDate());
    }
  }
  var str = String(val).trim();
  if (!str) return "";
  var isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (isoMatch) {
    if (Number(isoMatch[1]) < 1970) return "";
    return isoMatch[1] + "-" + isoMatch[2] + "-" + isoMatch[3];
  }
  var brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(str);
  if (brMatch) {
    return brMatch[3] + "-" + brMatch[2] + "-" + brMatch[1];
  }
  if (/GMT/i.test(str) || /T\d{2}:\d{2}/.test(str)) {
    var parsed = new Date(str);
    if (!isNaN(parsed.getTime()) && parsed.getFullYear() >= 1970) {
      try {
        return Utilities.formatDate(parsed, safeTz, "yyyy-MM-dd");
      } catch (eFmtD2) {}
    }
    return "";
  }
  return str;
}

function formatSheetTime_(val, tz) {
  if (val === undefined || val === null || val === "") return "";
  var safeTz = tz || Session.getScriptTimeZone() || "America/Sao_Paulo";
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return "";
    try {
      return Utilities.formatDate(val, safeTz, "HH:mm");
    } catch (eFmtT) {
      return pad2_(val.getHours()) + ":" + pad2_(val.getMinutes());
    }
  }
  var str = String(val).trim();
  if (!str) return "";
  if (str.toUpperCase() === "ALL_DAY") return "ALL_DAY";
  var hhmmMatch = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(str);
  if (hhmmMatch) {
    var h = Number(hhmmMatch[1]);
    var m = Number(hhmmMatch[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return pad2_(h) + ":" + pad2_(m);
    }
  }
  var hMatch = /^(\d{1,2})h(\d{2})?$/i.exec(str);
  if (hMatch) {
    var hh = Number(hMatch[1]);
    var mm = Number(hMatch[2] || "0");
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return pad2_(hh) + ":" + pad2_(mm);
    }
  }
  var gmtTimeMatch = /\b(\d{2}):(\d{2}):\d{2}\s+GMT[+-]\d+/i.exec(str);
  if (gmtTimeMatch) {
    return gmtTimeMatch[1] + ":" + gmtTimeMatch[2];
  }
  if (/GMT/i.test(str) || /T\d{2}:\d{2}/.test(str)) {
    var parsedT = new Date(str);
    if (!isNaN(parsedT.getTime())) {
      try {
        return Utilities.formatDate(parsedT, safeTz, "HH:mm");
      } catch (eFmtT2) {}
    }
  }
  return str;
}

function extractDateFromBookingKey_(agd) {
  if (!agd) return "";
  var ref = String(agd.id_agendamento || "") + " " + String(agd.protocolo || "");
  var m = /(?:AGD|PROT)-(\d{4})(\d{2})(\d{2})-/i.exec(ref);
  if (m) return m[1] + "-" + m[2] + "-" + m[3];
  return "";
}

function parseJsonCell(val, fallback) {
  if (val === undefined || val === null || val === "") return fallback;
  if (typeof val !== "string") return val;
  try { return JSON.parse(val); } catch (e) { return fallback; }
}

function readSheetObjects(ss, sheetName) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var list = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var hasAny = false;
    var obj = {};
    for (var c = 0; c < headers.length; c++) {
      var key = String(headers[c] || "").trim();
      if (!key) continue;
      var cellVal = row[c];
      if (cellVal !== "" && cellVal !== null && cellVal !== undefined) hasAny = true;
      obj[key] = cellVal;
    }
    if (hasAny) list.push(obj);
  }
  return list;
}

function readDatabaseFromSheets(folder) {
  try {
    var files = folder.getFilesByName(SPREADSHEET_BASE_NAME);
    if (!files.hasNext()) return null;
    var ss = SpreadsheetApp.openById(files.next().getId());
    var ssTz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone() || "America/Sao_Paulo";

    var eventosRaw = readSheetObjects(ss, "EVENTOS");
    var horariosRaw = readSheetObjects(ss, "HORARIOS");
    var configRaw = readSheetObjects(ss, "CONFIG");
    var usuariosRaw = readSheetObjects(ss, "USUARIOS");
    var bloqueiosRaw = readSheetObjects(ss, "BLOQUEIOS");
    var agendamentosRaw = readSheetObjects(ss, "AGENDAMENTOS");
    var leadsRaw = readSheetObjects(ss, "LEADS");
    var camposRaw = readSheetObjects(ss, "CAMPOS_FORMULARIO");
    var respostasRaw = readSheetObjects(ss, "RESPOSTAS");
    var crmRaw = readSheetObjects(ss, "CRM");
    var histCrmRaw = readSheetObjects(ss, "HISTORICO_CRM");
    var tarefasRaw = readSheetObjects(ss, "TAREFAS");
    var notificacoesRaw = readSheetObjects(ss, "NOTIFICACOES");
    var metasRaw = readSheetObjects(ss, "METAS");
    var logsRaw = readSheetObjects(ss, "LOGS");

    if (
      eventosRaw.length === 0 &&
      leadsRaw.length === 0 &&
      agendamentosRaw.length === 0 &&
      configRaw.length === 0
    ) {
      return null;
    }

    return {
      config: configRaw.map(function(c) {
        return {
          chave: String(c.chave || ""),
          valor: String(c.valor || ""),
          descricao: String(c.descricao || ""),
          atualizado_em: String(c.atualizado_em || "")
        };
      }),
      usuarios: usuariosRaw.map(function(u) {
        return {
          id_usuario: String(u.id_usuario || ""),
          nome: String(u.nome || ""),
          email: String(u.email || ""),
          senha: u.senha ? String(u.senha) : (String(u.id_usuario || "") === "USR-001" ? "admin" : undefined),
          foto_url: u.foto_url ? String(u.foto_url) : undefined,
          telefone: u.telefone ? String(u.telefone) : undefined,
          cargo: u.cargo ? String(u.cargo) : undefined,
          departamento: u.departamento ? String(u.departamento) : undefined,
          observacoes: u.observacoes ? String(u.observacoes) : undefined,
          perfil: String(u.perfil || "ADMIN"),
          permissoes: parseJsonCell(u.permissoes, undefined),
          ativo: u.ativo !== false && String(u.ativo).toLowerCase() !== "false",
          criado_em: String(u.criado_em || ""),
          atualizado_em: u.atualizado_em ? String(u.atualizado_em) : undefined
        };
      }),
      eventos: eventosRaw.map(function(ev) {
        var datasEsp = parseJsonCell(ev.datas_especificas, []);
        var datasEspNorm = Array.isArray(datasEsp)
          ? datasEsp.map(function(d) { return formatSheetDate_(d, ssTz) || String(d || ""); }).filter(Boolean)
          : [];
        return {
          id_evento: String(ev.id_evento || ""),
          slug: String(ev.slug || ""),
          nome: String(ev.nome || ""),
          descricao: String(ev.descricao || ""),
          imagem_url: ev.imagem_url ? String(ev.imagem_url) : undefined,
          produto_nome: ev.produto_nome ? String(ev.produto_nome) : undefined,
          produto_valor_mensal: Number(ev.produto_valor_mensal) || 0,
          produto_parcelas: Number(ev.produto_parcelas) || 1,
          produto_valor: Number(ev.produto_valor) || 0,
          exibir_produto_publico: ev.exibir_produto_publico === true || String(ev.exibir_produto_publico).toLowerCase() === "true",
          solicitar_local: ev.solicitar_local === true || String(ev.solicitar_local).toLowerCase() === "true",
          label_local: ev.label_local ? String(ev.label_local) : undefined,
          local_opcoes: parseJsonCell(ev.local_opcoes, []),
          modo_datas: ev.modo_datas ? String(ev.modo_datas) : undefined,
          recorrencia_ativa: ev.recorrencia_ativa === true || String(ev.recorrencia_ativa).toLowerCase() === "true",
          datas_especificas: datasEspNorm,
          data_inicio: formatSheetDate_(ev.data_inicio, ssTz),
          data_fim: formatSheetDate_(ev.data_fim, ssTz),
          dias_semana: parseJsonCell(ev.dias_semana, []),
          duracao_minutos: Number(ev.duracao_minutos) || 60,
          intervalo_minutos: Number(ev.intervalo_minutos) || 0,
          capacidade_padrao: Number(ev.capacidade_padrao) || 1,
          responsavel_id: String(ev.responsavel_id || "USR-001"),
          status: String(ev.status || "PUBLICADO"),
          agenda_publica_ativa: ev.agenda_publica_ativa !== false && String(ev.agenda_publica_ativa).toLowerCase() !== "false",
          motivo_indisponivel: ev.motivo_indisponivel ? String(ev.motivo_indisponivel) : undefined,
          mensagem_indisponivel: ev.mensagem_indisponivel ? String(ev.mensagem_indisponivel) : undefined,
          permitir_lista_espera: ev.permitir_lista_espera !== false && String(ev.permitir_lista_espera).toLowerCase() !== "false",
          mensagem_confirmacao: String(ev.mensagem_confirmacao || ""),
          permite_cancelamento: ev.permite_cancelamento !== false && String(ev.permite_cancelamento).toLowerCase() !== "false",
          horas_antecedencia_cancelamento: Number(ev.horas_antecedencia_cancelamento) || 24,
          visitas: Number(ev.visitas) || 0,
          id_evento_pai: ev.id_evento_pai ? String(ev.id_evento_pai) : undefined,
          nome_edicao: ev.nome_edicao ? String(ev.nome_edicao) : undefined,
          numero_edicao: ev.numero_edicao ? Number(ev.numero_edicao) : undefined,
          fase_atual: ev.fase_atual ? Number(ev.fase_atual) : 1,
          fase_rotulo: ev.fase_rotulo ? String(ev.fase_rotulo) : undefined,
          fases_historico: parseJsonCell(ev.fases_historico, []),
          criado_em: String(ev.criado_em || ""),
          atualizado_em: String(ev.atualizado_em || "")
        };
      }),
      horarios: horariosRaw.map(function(h) {
        return {
          id_horario: String(h.id_horario || ""),
          id_evento: String(h.id_evento || ""),
          hora_inicio: formatSheetTime_(h.hora_inicio, ssTz),
          hora_fim: formatSheetTime_(h.hora_fim, ssTz),
          capacidade: Number(h.capacidade) || 1,
          dias_aplicaveis: parseJsonCell(h.dias_aplicaveis, []),
          ativo: h.ativo !== false && String(h.ativo).toLowerCase() !== "false"
        };
      }),
      bloqueios: bloqueiosRaw.map(function(b) {
        return {
          id_bloqueio: String(b.id_bloqueio || ""),
          id_evento: String(b.id_evento || "*"),
          data: formatSheetDate_(b.data, ssTz),
          hora_inicio: formatSheetTime_(b.hora_inicio, ssTz),
          hora_fim: formatSheetTime_(b.hora_fim, ssTz),
          motivo: String(b.motivo || ""),
          criado_por: String(b.criado_por || ""),
          criado_em: String(b.criado_em || "")
        };
      }),
      agendamentos: agendamentosRaw.map(function(a) {
        var dAgd = formatSheetDate_(a.data_agendamento, ssTz) || extractDateFromBookingKey_(a);
        return {
          id_agendamento: String(a.id_agendamento || ""),
          protocolo: String(a.protocolo || ""),
          id_evento: String(a.id_evento || ""),
          id_lead: String(a.id_lead || ""),
          data_agendamento: dAgd,
          hora_inicio: formatSheetTime_(a.hora_inicio, ssTz),
          hora_fim: formatSheetTime_(a.hora_fim, ssTz),
          status: String(a.status || "CONFIRMADO"),
          local: a.local ? String(a.local) : undefined,
          aluno_ganhador: a.aluno_ganhador ? String(a.aluno_ganhador) : undefined,
          fase_numero: a.fase_numero ? Number(a.fase_numero) : 1,
          motivo_cancelamento: a.motivo_cancelamento ? String(a.motivo_cancelamento) : undefined,
          cancelado_em: a.cancelado_em ? String(a.cancelado_em) : undefined,
          criado_em: String(a.criado_em || "")
        };
      }),
      leads: leadsRaw.map(function(l) {
        var rawZap = String(l.whatsapp || "");
        var normZap = rawZap && !/e\+/i.test(rawZap) ? (normalizePhoneBrForCompare_(rawZap) || rawZap) : rawZap;
        return {
          id_lead: String(l.id_lead || ""),
          nome: String(l.nome || ""),
          whatsapp: normZap,
          email: String(l.email || ""),
          local: l.local ? String(l.local) : undefined,
          aluno_ganhador: l.aluno_ganhador ? String(l.aluno_ganhador) : undefined,
          status_cliente: String(l.status_cliente || "LEAD"),
          origem_primeiro_evento: String(l.origem_primeiro_evento || ""),
          total_agendamentos: Number(l.total_agendamentos) || 0,
          data_ultimo_agendamento: String(l.data_ultimo_agendamento || ""),
          responsavel_id: String(l.responsavel_id || ""),
          observacoes: l.observacoes ? String(l.observacoes) : "",
          excluido: l.excluido === true || String(l.excluido).toLowerCase() === "true",
          excluido_em: l.excluido_em ? String(l.excluido_em) : undefined,
          criado_em: String(l.criado_em || ""),
          atualizado_em: String(l.atualizado_em || "")
        };
      }),
      campos_formulario: camposRaw.map(function(f) {
        return {
          id_campo: String(f.id_campo || ""),
          id_evento: String(f.id_evento || ""),
          nome_campo: String(f.nome_campo || ""),
          label: String(f.label || ""),
          tipo: String(f.tipo || "TEXTO_CURTO"),
          obrigatorio: isRequiredCustomField_(f),
          placeholder: f.placeholder ? String(f.placeholder) : undefined,
          opcoes: parseJsonCell(f.opcoes, undefined),
          ordem: Number(f.ordem) || 1,
          ativo: f.ativo !== false && String(f.ativo).toLowerCase() !== "false"
        };
      }),
      respostas: respostasRaw.map(function(r) {
        return {
          id_resposta: String(r.id_resposta || ""),
          id_agendamento: String(r.id_agendamento || ""),
          id_lead: String(r.id_lead || ""),
          id_campo: String(r.id_campo || ""),
          valor: String(r.valor || ""),
          criado_em: String(r.criado_em || "")
        };
      }),
      crm: crmRaw.map(function(c) {
        var isRepickRow = c.repick === true || String(c.repick).toLowerCase() === "true";
        var repickFaseNum = Number(c.repick_fase);
        return {
          id_oportunidade: String(c.id_oportunidade || ""),
          id_lead: String(c.id_lead || ""),
          id_agendamento_origem: c.id_agendamento_origem ? String(c.id_agendamento_origem) : undefined,
          titulo: String(c.titulo || ""),
          produto_nome: c.produto_nome ? String(c.produto_nome) : undefined,
          produto_valor_mensal: Number(c.produto_valor_mensal) || 0,
          produto_parcelas: Number(c.produto_parcelas) || 1,
          estagio: String(c.estagio || "ENTRADA"),
          sub_status: c.sub_status ? String(c.sub_status) : "FOLLOW",
          valor_estimado: Number(c.valor_estimado) || 0,
          valor_fechado: Number(c.valor_fechado) || 0,
          responsavel_id: String(c.responsavel_id || "USR-001"),
          data_proximo_followup: c.data_proximo_followup ? formatSheetDate_(c.data_proximo_followup, ssTz) : undefined,
          motivo_perda: c.motivo_perda ? String(c.motivo_perda) : undefined,
          data_fechamento: c.data_fechamento ? formatSheetDate_(c.data_fechamento, ssTz) : undefined,
          ordem_coluna: Number(c.ordem_coluna) || 1,
          criado_em: String(c.criado_em || ""),
          atualizado_em: String(c.atualizado_em || ""),
          repick: isRepickRow ? true : undefined,
          repick_fase: repickFaseNum > 0 ? repickFaseNum : undefined
        };
      }),
      historico_crm: histCrmRaw.map(function(hc) {
        return {
          id_historico: String(hc.id_historico || ""),
          id_oportunidade: String(hc.id_oportunidade || ""),
          tipo: String(hc.tipo || "NOTA"),
          estagio_anterior: hc.estagio_anterior ? String(hc.estagio_anterior) : undefined,
          estagio_novo: hc.estagio_novo ? String(hc.estagio_novo) : undefined,
          descricao: String(hc.descricao || ""),
          usuario_id: String(hc.usuario_id || "USR-001"),
          criado_em: String(hc.criado_em || "")
        };
      }),
      tarefas: tarefasRaw.map(function(t) {
        return {
          id_tarefa: String(t.id_tarefa || ""),
          id_oportunidade: String(t.id_oportunidade || ""),
          id_lead: t.id_lead ? String(t.id_lead) : undefined,
          titulo: String(t.titulo || ""),
          descricao: t.descricao ? String(t.descricao) : undefined,
          data_vencimento: formatSheetDate_(t.data_vencimento, ssTz),
          hora: t.hora ? formatSheetTime_(t.hora, ssTz) : undefined,
          concluida: t.concluida === true || String(t.concluida).toLowerCase() === "true",
          cancelada: t.cancelada === true || String(t.cancelada).toLowerCase() === "true",
          responsavel_id: String(t.responsavel_id || "USR-001"),
          criada_em: String(t.criada_em || ""),
          concluida_em: t.concluida_em ? String(t.concluida_em) : undefined,
          cancelada_em: t.cancelada_em ? String(t.cancelada_em) : undefined
        };
      }),
      notificacoes: notificacoesRaw.map(function(n) {
        return {
          id_notificacao: String(n.id_notificacao || ""),
          tipo: String(n.tipo || "SISTEMA"),
          titulo: String(n.titulo || ""),
          mensagem: String(n.mensagem || ""),
          lida: n.lida === true || String(n.lida).toLowerCase() === "true",
          criado_em: String(n.criado_em || "")
        };
      }),
      metas: metasRaw.map(function(m) {
        return {
          id_meta: String(m.id_meta || ""),
          responsavel_id: String(m.responsavel_id || ""),
          titulo: String(m.titulo || ""),
          tipo: String(m.tipo || "NUMERO"),
          meta_alvo: Number(m.meta_alvo) || 0,
          valor_manual: m.valor_manual !== "" && m.valor_manual !== undefined && m.valor_manual !== null ? Number(m.valor_manual) : undefined,
          periodo: String(m.periodo || ""),
          id_evento: m.id_evento ? String(m.id_evento) : undefined,
          meta_visitas: m.meta_visitas !== "" && m.meta_visitas !== undefined && m.meta_visitas !== null ? Number(m.meta_visitas) : undefined,
          meta_leads: m.meta_leads !== "" && m.meta_leads !== undefined && m.meta_leads !== null ? Number(m.meta_leads) : undefined,
          meta_conversao: m.meta_conversao !== "" && m.meta_conversao !== undefined && m.meta_conversao !== null ? Number(m.meta_conversao) : undefined,
          criado_em: String(m.criado_em || "")
        };
      }),
      logs: logsRaw.map(function(lg) {
        return {
          id_log: String(lg.id_log || ""),
          nivel: String(lg.nivel || "INFO"),
          origem: String(lg.origem || "SHEETS"),
          acao: String(lg.acao || ""),
          detalhes: String(lg.detalhes || ""),
          ip_ou_user_agent: lg.ip_ou_user_agent ? String(lg.ip_ou_user_agent) : undefined,
          timestamp: String(lg.timestamp || "")
        };
      })
    };
  } catch (eSheet) {
    return null;
  }
}

function addMinutesToTimeStr_(hhmm, minutesToAdd) {
  var m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ""));
  if (!m) return hhmm;
  var total = (Number(m[1]) * 60 + Number(m[2]) + (Number(minutesToAdd) || 0)) % (24 * 60);
  if (total < 0) total += 24 * 60;
  return pad2_(Math.floor(total / 60)) + ":" + pad2_(total % 60);
}

function reconcileDatabaseIntegrityOnServer_(db) {
  if (!db || typeof db !== "object") return false;
  var tz = Session.getScriptTimeZone() || "America/Sao_Paulo";
  var mutated = false;

  db.eventos = Array.isArray(db.eventos) ? db.eventos : [];
  db.horarios = Array.isArray(db.horarios) ? db.horarios : [];
  db.bloqueios = Array.isArray(db.bloqueios) ? db.bloqueios : [];
  db.agendamentos = Array.isArray(db.agendamentos) ? db.agendamentos : [];
  db.leads = Array.isArray(db.leads) ? db.leads : [];
  db.crm = Array.isArray(db.crm) ? db.crm : [];
  db.historico_crm = Array.isArray(db.historico_crm) ? db.historico_crm : [];
  db.tarefas = Array.isArray(db.tarefas) ? db.tarefas : [];
  db.notificacoes = Array.isArray(db.notificacoes) ? db.notificacoes : [];
  db.logs = Array.isArray(db.logs) ? db.logs : [];

  var eventoById = {};
  for (var e = 0; e < db.eventos.length; e++) {
    var ev = db.eventos[e];
    if (!ev) continue;
    var di = formatSheetDate_(ev.data_inicio, tz);
    var df = formatSheetDate_(ev.data_fim, tz);
    if (di && di !== ev.data_inicio) { ev.data_inicio = di; mutated = true; }
    if (df && df !== ev.data_fim) { ev.data_fim = df; mutated = true; }
    if (Array.isArray(ev.datas_especificas)) {
      for (var de = 0; de < ev.datas_especificas.length; de++) {
        var dn = formatSheetDate_(ev.datas_especificas[de], tz);
        if (dn && dn !== ev.datas_especificas[de]) {
          ev.datas_especificas[de] = dn;
          mutated = true;
        }
      }
    }
    eventoById[ev.id_evento] = ev;
  }

  for (var h = 0; h < db.horarios.length; h++) {
    var hr = db.horarios[h];
    if (!hr) continue;
    var hiN = formatSheetTime_(hr.hora_inicio, tz);
    var hfN = formatSheetTime_(hr.hora_fim, tz);
    if (hiN && hiN !== hr.hora_inicio) { hr.hora_inicio = hiN; mutated = true; }
    if (hfN && hfN !== hr.hora_fim) { hr.hora_fim = hfN; mutated = true; }
  }

  for (var b = 0; b < db.bloqueios.length; b++) {
    var bl = db.bloqueios[b];
    if (!bl) continue;
    var bdN = formatSheetDate_(bl.data, tz);
    var bhiN = formatSheetTime_(bl.hora_inicio, tz);
    var bhfN = formatSheetTime_(bl.hora_fim, tz);
    if (bdN && bdN !== bl.data) { bl.data = bdN; mutated = true; }
    if (bhiN && bhiN !== bl.hora_inicio) { bl.hora_inicio = bhiN; mutated = true; }
    if (bhfN && bhfN !== bl.hora_fim) { bl.hora_fim = bhfN; mutated = true; }
  }

  var deletedOrigins = {};
  for (var lgIdx = 0; lgIdx < db.logs.length; lgIdx++) {
    var lgItem = db.logs[lgIdx];
    if (lgItem && lgItem.acao === "CRM_CARD_DELETED" && lgItem.detalhes) {
      var mDel = /\[AGD:([^\]]+)\]/.exec(String(lgItem.detalhes));
      if (mDel) deletedOrigins[mDel[1]] = true;
    }
  }

  db.campos_formulario = Array.isArray(db.campos_formulario) ? db.campos_formulario : [];
  db.respostas = Array.isArray(db.respostas) ? db.respostas : [];

  var leadById = {};
  var agdById = {};
  var agdsByLead = {};
  for (var ld = 0; ld < db.leads.length; ld++) {
    if (db.leads[ld]) leadById[db.leads[ld].id_lead] = db.leads[ld];
  }

  for (var a = 0; a < db.agendamentos.length; a++) {
    var agd = db.agendamentos[a];
    if (!agd) continue;
    var agdD = formatSheetDate_(agd.data_agendamento, tz) || extractDateFromBookingKey_(agd);
    var agdHi = formatSheetTime_(agd.hora_inicio, tz);
    var agdHf = formatSheetTime_(agd.hora_fim, tz);
    if (agdD && agdD !== agd.data_agendamento) { agd.data_agendamento = agdD; mutated = true; }
    if (agdHi && agdHi !== agd.hora_inicio) { agd.hora_inicio = agdHi; mutated = true; }
    if (!agdHf && agd.hora_inicio) {
      var evObj = eventoById[agd.id_evento];
      agdHf = addMinutesToTimeStr_(agd.hora_inicio, (evObj && Number(evObj.duracao_minutos)) || 30);
    }
    if (agdHf && agdHf !== agd.hora_fim) { agd.hora_fim = agdHf; mutated = true; }
    if (agd.id_agendamento) agdById[agd.id_agendamento] = agd;
    if (agd.id_lead) {
      if (!agdsByLead[agd.id_lead]) agdsByLead[agd.id_lead] = [];
      agdsByLead[agd.id_lead].push(agd);
    }
  }

  var campoById = {};
  for (var cf = 0; cf < db.campos_formulario.length; cf++) {
    var cfItem = db.campos_formulario[cf];
    if (!cfItem) continue;
    if (isRequiredCustomField_(cfItem) && cfItem.obrigatorio !== true) {
      cfItem.obrigatorio = true;
      mutated = true;
    }
    campoById[cfItem.id_campo] = cfItem;
  }

  var rspByLead = {};
  for (var ri = 0; ri < db.respostas.length; ri++) {
    var rsp = db.respostas[ri];
    if (!rsp) continue;
    if (!rsp.id_lead && rsp.id_agendamento && agdById[rsp.id_agendamento]) {
      rsp.id_lead = agdById[rsp.id_agendamento].id_lead;
      mutated = true;
    }
    var tgtLead = rsp.id_lead || (rsp.id_agendamento && agdById[rsp.id_agendamento] ? agdById[rsp.id_agendamento].id_lead : "");
    if (tgtLead) {
      if (!rspByLead[tgtLead]) rspByLead[tgtLead] = [];
      rspByLead[tgtLead].push(rsp);
    }
  }

  for (var lUpd = 0; lUpd < db.leads.length; lUpd++) {
    var lEnt = db.leads[lUpd];
    if (!lEnt) continue;
    var leadAgds = (agdsByLead[lEnt.id_lead] || []).slice().sort(function(x, y) {
      var kx = String(x.data_agendamento || "") + " " + String(x.hora_inicio || "") + " " + String(x.criado_em || "");
      var ky = String(y.data_agendamento || "") + " " + String(y.hora_inicio || "") + " " + String(y.criado_em || "");
      return kx < ky ? -1 : (kx > ky ? 1 : 0);
    });
    if (lEnt.whatsapp && !/e\+/i.test(String(lEnt.whatsapp))) {
      var wNorm = normalizePhoneBrForCompare_(lEnt.whatsapp);
      if (wNorm && wNorm !== lEnt.whatsapp) { lEnt.whatsapp = wNorm; mutated = true; }
    }
    if (leadAgds.length > 0) {
      var firstAgd = leadAgds[0];
      var lastAgd = leadAgds[leadAgds.length - 1];
      if (Number(lEnt.total_agendamentos) !== leadAgds.length) {
        lEnt.total_agendamentos = leadAgds.length;
        mutated = true;
      }
      if ((!lEnt.origem_primeiro_evento || !eventoById[lEnt.origem_primeiro_evento]) && firstAgd.id_evento) {
        lEnt.origem_primeiro_evento = firstAgd.id_evento;
        mutated = true;
      }
      if (!lEnt.data_ultimo_agendamento) {
        lEnt.data_ultimo_agendamento = lastAgd.criado_em || (lastAgd.data_agendamento ? lastAgd.data_agendamento + "T12:00:00.000Z" : "");
        mutated = true;
      }
      if (!lEnt.criado_em) {
        lEnt.criado_em = firstAgd.criado_em || (firstAgd.data_agendamento ? firstAgd.data_agendamento + "T12:00:00.000Z" : "");
        mutated = true;
      }
      if (!lEnt.atualizado_em) {
        lEnt.atualizado_em = lastAgd.criado_em || lEnt.criado_em || new Date().toISOString();
        mutated = true;
      }
    }
    var evOr = lEnt.origem_primeiro_evento ? eventoById[lEnt.origem_primeiro_evento] : null;
    if (!lEnt.responsavel_id) {
      lEnt.responsavel_id = (evOr && evOr.responsavel_id) ? evOr.responsavel_id : "USR-001";
      mutated = true;
    }
    if (!lEnt.observacoes && evOr && evOr.nome) {
      lEnt.observacoes = "Lead captado automaticamente pelo evento " + evOr.nome;
      mutated = true;
    }
    if (!lEnt.local || !lEnt.aluno_ganhador) {
      for (var la = leadAgds.length - 1; la >= 0; la--) {
        if (!lEnt.local && leadAgds[la].local && String(leadAgds[la].local).trim()) {
          lEnt.local = String(leadAgds[la].local).trim();
          mutated = true;
        }
        if (!lEnt.aluno_ganhador && leadAgds[la].aluno_ganhador && String(leadAgds[la].aluno_ganhador).trim()) {
          lEnt.aluno_ganhador = String(leadAgds[la].aluno_ganhador).trim();
          mutated = true;
        }
      }
    }
    if (!lEnt.local || !lEnt.aluno_ganhador) {
      var lRsps = rspByLead[lEnt.id_lead] || [];
      var bestAlScoreRec = 0;
      var bestAlValRec = "";
      for (var lr = 0; lr < lRsps.length; lr++) {
        var rVal = String(lRsps[lr].valor || "").trim();
        if (!rVal) continue;
        var cmp = campoById[lRsps[lr].id_campo];
        var clsRec = classifyAlunoLocalFieldServer_(cmp);
        if (!lEnt.aluno_ganhador && clsRec.isAlunoNome && clsRec.alunoScore > bestAlScoreRec) {
          bestAlScoreRec = clsRec.alunoScore;
          bestAlValRec = rVal;
        }
        if (!lEnt.local && clsRec.isLocal) { lEnt.local = rVal; mutated = true; }
      }
      if (!lEnt.aluno_ganhador && bestAlValRec) { lEnt.aluno_ganhador = bestAlValRec; mutated = true; }
    }
    for (var ls = 0; ls < leadAgds.length; ls++) {
      if (!leadAgds[ls].local && lEnt.local && String(lEnt.local).trim()) {
        leadAgds[ls].local = String(lEnt.local).trim();
      }
      if (!leadAgds[ls].aluno_ganhador && lEnt.aluno_ganhador && String(lEnt.aluno_ganhador).trim()) {
        leadAgds[ls].aluno_ganhador = String(lEnt.aluno_ganhador).trim();
      }
    }
  }

  var crmByOrigem = {};
  var unlinkedCrmByLead = {};
  for (var c = 0; c < db.crm.length; c++) {
    var card = db.crm[c];
    if (!card) continue;
    if (card.data_proximo_followup) {
      var fp = formatSheetDate_(card.data_proximo_followup, tz);
      if (fp && fp !== card.data_proximo_followup) { card.data_proximo_followup = fp; mutated = true; }
    }
    if (card.data_fechamento) {
      var fc = formatSheetDate_(card.data_fechamento, tz);
      if (fc && fc !== card.data_fechamento) { card.data_fechamento = fc; mutated = true; }
    }
    if (card.id_agendamento_origem) {
      crmByOrigem[card.id_agendamento_origem] = card;
    } else if (card.id_lead && !unlinkedCrmByLead[card.id_lead]) {
      unlinkedCrmByLead[card.id_lead] = card;
    }
  }

  for (var ab = 0; ab < db.agendamentos.length; ab++) {
    var agdItem = db.agendamentos[ab];
    if (!agdItem || deletedOrigins[agdItem.id_agendamento]) continue;
    if (agdItem.status === "CONFIRMADO" && isAgendamentoDiaExpirado_(agdItem, db.horarios)) {
      agdItem.status = "NO_SHOW";
      mutated = true;
    }
    var leadItem = leadById[agdItem.id_lead];
    if (leadItem && leadItem.excluido === true) continue;

    var existingCard = crmByOrigem[agdItem.id_agendamento];
    if (!existingCard && unlinkedCrmByLead[agdItem.id_lead]) {
      existingCard = unlinkedCrmByLead[agdItem.id_lead];
      delete unlinkedCrmByLead[agdItem.id_lead];
      existingCard.id_agendamento_origem = agdItem.id_agendamento;
      crmByOrigem[agdItem.id_agendamento] = existingCard;
      if (!existingCard.data_proximo_followup && agdItem.data_agendamento) {
        existingCard.data_proximo_followup = agdItem.data_agendamento;
      }
      mutated = true;
    }

    if (existingCard) {
      if (agdItem.status === "CANCELADO" && existingCard.estagio !== "CANCELADO") {
        existingCard.estagio = "CANCELADO";
        existingCard.atualizado_em = new Date().toISOString();
        mutated = true;
      }
      continue;
    }

    var evRef = eventoById[agdItem.id_evento];
    var vMensal = evRef ? (Number(evRef.produto_valor_mensal) || 0) : 0;
    var parc = evRef ? Math.max(1, Number(evRef.produto_parcelas) || 1) : 1;
    var vEst = evRef ? (Number(evRef.produto_valor) || (vMensal > 0 ? vMensal * parc : 0)) : 0;
    var nowIsoBackfill = agdItem.criado_em || new Date().toISOString();
    var newOpId = "CRM-" + Utilities.getUuid().slice(0, 8).toUpperCase();
    var estagioInicial = agdItem.status === "CANCELADO" ? "CANCELADO" : "ENTRADA";

    var createdCard = {
      id_oportunidade: newOpId,
      id_lead: agdItem.id_lead,
      id_agendamento_origem: agdItem.id_agendamento,
      titulo: (leadItem && leadItem.nome) ? leadItem.nome : ("Atendimento " + (agdItem.protocolo || agdItem.id_agendamento)),
      produto_nome: (evRef && (evRef.produto_nome || evRef.nome)) ? (evRef.produto_nome || evRef.nome) : "",
      produto_valor_mensal: vMensal,
      produto_parcelas: vMensal > 0 ? parc : 1,
      estagio: estagioInicial,
      sub_status: "FOLLOW",
      valor_estimado: vEst,
      valor_fechado: 0,
      responsavel_id: (leadItem && leadItem.responsavel_id) || (evRef && evRef.responsavel_id) || "USR-001",
      data_proximo_followup: agdItem.data_agendamento || "",
      motivo_perda: "",
      data_fechamento: "",
      ordem_coluna: 1,
      criado_em: nowIsoBackfill,
      atualizado_em: new Date().toISOString()
    };
    db.crm.unshift(createdCard);
    crmByOrigem[agdItem.id_agendamento] = createdCard;
    db.historico_crm.unshift({
      id_historico: "HCRM-" + Utilities.getUuid().slice(0, 8).toUpperCase(),
      id_oportunidade: newOpId,
      tipo: "MUDANCA_ESTAGIO",
      estagio_anterior: "",
      estagio_novo: estagioInicial,
      descricao: "Agendamento " + (agdItem.protocolo || agdItem.id_agendamento) + " (" + (agdItem.data_agendamento || "sem data") + " às " + (agdItem.hora_inicio || "sem horário") + ") sincronizado automaticamente no CRM.",
      usuario_id: "SISTEMA",
      criado_em: nowIsoBackfill
    });
    mutated = true;
  }

  // Passo extra: garantir notificações no sininho para agendamentos ativos existentes
  var notifTextBlob = "";
  var existingNotifIds = {};
  for (var nIdx = 0; nIdx < db.notificacoes.length; nIdx++) {
    var nObj = db.notificacoes[nIdx];
    if (!nObj) continue;
    if (nObj.id_notificacao) existingNotifIds[String(nObj.id_notificacao)] = true;
    notifTextBlob += " " + String(nObj.titulo || "") + " " + String(nObj.mensagem || "");
  }
  var activeBookingsForNotif = db.agendamentos.filter(function(item) {
    return item && item.status !== "CANCELADO";
  }).sort(function(x, y) {
    var tx = String(x.criado_em || x.data_agendamento || "");
    var ty = String(y.criado_em || y.data_agendamento || "");
    return tx > ty ? -1 : (tx < ty ? 1 : 0);
  });
  var addedNotifBackfill = false;
  for (var abn = 0; abn < activeBookingsForNotif.length && db.notificacoes.length < 30; abn++) {
    var bItem = activeBookingsForNotif[abn];
    var bRef = String(bItem.protocolo || bItem.id_agendamento || "").trim();
    if (!bRef || notifTextBlob.indexOf(bRef) !== -1) continue;
    var deterministicId = "NTF-AGD-" + String(bItem.id_agendamento || bRef).replace(/[^A-Z0-9_-]/gi, "");
    if (existingNotifIds[deterministicId]) continue;
    var lBack = leadById[bItem.id_lead];
    var eBack = eventoById[bItem.id_evento];
    var lNomeBack = (lBack && lBack.nome) ? lBack.nome : "Cliente";
    var eNomeBack = (eBack && eBack.nome) ? eBack.nome : "Atendimento";
    var dBrBack = formatBrDateFromIso_(bItem.data_agendamento);
    db.notificacoes.push({
      id_notificacao: deterministicId,
      tipo: "AGENDAMENTO",
      titulo: "Novo Agendamento Confirmado",
      mensagem: lNomeBack + " agendou \"" + eNomeBack + "\" para " + (dBrBack || "data a confirmar") + " às " + (bItem.hora_inicio || "--:--") + " · Protocolo " + bRef,
      lida: false,
      criado_em: bItem.criado_em || (bItem.data_agendamento ? bItem.data_agendamento + "T12:00:00.000Z" : new Date().toISOString())
    });
    existingNotifIds[deterministicId] = true;
    notifTextBlob += " " + bRef;
    addedNotifBackfill = true;
    mutated = true;
  }
  if (addedNotifBackfill) {
    db.notificacoes.sort(function(a, b) {
      var ta = String((a && a.criado_em) || "");
      var tb = String((b && b.criado_em) || "");
      return ta > tb ? -1 : (ta < tb ? 1 : 0);
    });
  }
  if (db.notificacoes.length > 2000) {
    db.notificacoes = db.notificacoes.slice(0, 2000);
    mutated = true;
  }

  return mutated;
}

function getLastEventHourForDate_(idEvento, dataIso, fallbackHora, horarios) {
  var tzBr = "America/Sao_Paulo";
  var maxHora = formatSheetTime_(fallbackHora || "", tzBr) || "";
  if (maxHora === "ALL_DAY") maxHora = "";
  var list = Array.isArray(horarios) ? horarios : [];
  if (idEvento && list.length > 0) {
    var diaAbrev = getDiaSemanaAbrev_(dataIso);
    var ativos = [];
    var doDia = [];
    for (var i = 0; i < list.length; i++) {
      var h = list[i];
      if (!h || h.id_evento !== idEvento || h.ativo === false) continue;
      ativos.push(h);
      if (!diaAbrev || slotAppliesToWeekday_(h, diaAbrev)) {
        doDia.push(h);
      }
    }
    var target = doDia.length > 0 ? doDia : ativos;
    for (var j = 0; j < target.length; j++) {
      var hf = formatSheetTime_(target[j].hora_fim || target[j].hora_inicio || "", tzBr) || "";
      if (hf && hf !== "ALL_DAY" && (!maxHora || hf > maxHora)) {
        maxHora = hf;
      }
    }
  }
  return maxHora || "23:59";
}

function isAgendamentoDiaExpirado_(agd, horarios) {
  if (!agd || !agd.data_agendamento) return false;
  var tzBr = "America/Sao_Paulo";
  var dataNorm = formatSheetDate_(agd.data_agendamento, tzBr) || String(agd.data_agendamento || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataNorm)) return false;
  var now = new Date();
  var todayBr = Utilities.formatDate(now, tzBr, "yyyy-MM-dd");
  if (dataNorm < todayBr) return true;
  if (dataNorm > todayBr) return false;
  var nowTimeBr = Utilities.formatDate(now, tzBr, "HH:mm");
  var lastHour = getLastEventHourForDate_(agd.id_evento, dataNorm, agd.hora_fim || agd.hora_inicio, horarios);
  return nowTimeBr > lastHour;
}

function applyExpiredNoShowTransitions_(db) {
  if (!db || !Array.isArray(db.agendamentos)) return false;
  var mutated = false;
  for (var i = 0; i < db.agendamentos.length; i++) {
    var agd = db.agendamentos[i];
    if (!agd || agd.status !== "CONFIRMADO") continue;
    if (isAgendamentoDiaExpirado_(agd, db.horarios)) {
      agd.status = "NO_SHOW";
      mutated = true;
    }
  }
  return mutated;
}

function getRootJsonFileFast(folder) {
  var props = PropertiesService.getScriptProperties();
  var cachedId = props.getProperty("PROP_ROOT_JSON_ID");
  if (cachedId) {
    try {
      var f = DriveApp.getFileById(cachedId);
      if (f && !f.isTrashed()) return f;
    } catch (e) {}
  }
  var rootFiles = folder.getFilesByName(ROOT_FILE_NAME);
  if (rootFiles.hasNext()) {
    var found = rootFiles.next();
    try { props.setProperty("PROP_ROOT_JSON_ID", found.getId()); } catch (e) {}
    return found;
  }
  return null;
}

function loadAuthoritativeDatabaseFast(folder, bypassCache) {
  if (!bypassCache) {
    var cached = getFromCache(CACHE_KEY_ROOT);
    if (cached) {
      try {
        var parsedCache = JSON.parse(cached);
        if (parsedCache && Array.isArray(parsedCache.eventos)) {
          reconcileDatabaseIntegrityOnServer_(parsedCache);
          return parsedCache;
        }
      } catch (eC) {}
    }
  }
  var rootFile = getRootJsonFileFast(folder);
  if (rootFile) {
    try {
      var parsedFile = JSON.parse(rootFile.getBlob().getDataAsString("UTF-8"));
      if (parsedFile && typeof parsedFile === "object" && Array.isArray(parsedFile.eventos)) {
        var fileRepaired = reconcileDatabaseIntegrityOnServer_(parsedFile);
        if (fileRepaired) {
          try {
            var repairedStr = JSON.stringify(parsedFile);
            upsertRootJsonFileFast(folder, repairedStr);
            putToCache(CACHE_KEY_ROOT, repairedStr, CACHE_TTL_SECONDS);
          } catch (eFixFile) {}
        }
        return parsedFile;
      }
    } catch (eDb) {}
  }
  var fromSheets = readDatabaseFromSheets(folder);
  if (fromSheets) {
    reconcileDatabaseIntegrityOnServer_(fromSheets);
    try {
      var sheetsStr = JSON.stringify(fromSheets);
      upsertRootJsonFileFast(folder, sheetsStr);
      putToCache(CACHE_KEY_ROOT, sheetsStr, CACHE_TTL_SECONDS);
    } catch (eUp) {}
    return fromSheets;
  }
  return {};
}

function loadAuthoritativeDatabase(folder, bypassCache) {
  return loadAuthoritativeDatabaseFast(folder, bypassCache);
}

function upsertRootJsonFileFast(folder, jsonContent) {
  var props = PropertiesService.getScriptProperties();
  var cachedId = props.getProperty("PROP_ROOT_JSON_ID");
  if (cachedId) {
    try {
      var existing = DriveApp.getFileById(cachedId);
      if (existing && !existing.isTrashed()) {
        existing.setContent(jsonContent);
        return existing;
      }
    } catch (e) {}
  }
  var saved = upsertRootJsonFile(folder, jsonContent);
  try { props.setProperty("PROP_ROOT_JSON_ID", saved.getId()); } catch (e) {}
  return saved;
}

function upsertRootJsonFile(folder, jsonContent) {
  var files = folder.getFilesByName(ROOT_FILE_NAME);
  if (files.hasNext()) {
    var primary = files.next();
    primary.setContent(jsonContent);
    while (files.hasNext()) {
      try { files.next().setTrashed(true); } catch (ignore) {}
    }
    return primary;
  }
  return folder.createFile(ROOT_FILE_NAME, jsonContent, MimeType.PLAIN_TEXT);
}

function ensureNativeUuids(db) {
  if (!db || typeof db !== "object") return;
  var idMap = {
    eventos: "id_evento",
    horarios: "id_horario",
    bloqueios: "id_bloqueio",
    agendamentos: "id_agendamento",
    leads: "id_lead",
    campos_formulario: "id_campo",
    respostas: "id_resposta",
    crm: "id_oportunidade",
    historico_crm: "id_historico",
    tarefas: "id_tarefa",
    notificacoes: "id_notificacao",
    logs: "id_log"
  };
  for (var col in idMap) {
    var arr = db[col];
    var idField = idMap[col];
    if (Array.isArray(arr)) {
      for (var i = 0; i < arr.length; i++) {
        if (arr[i] && !arr[i][idField]) {
          arr[i][idField] = Utilities.getUuid();
        }
      }
    }
  }
}

function trimLogsInDb(db) {
  if (db && Array.isArray(db.logs) && db.logs.length > MAX_LOGS_IN_ROOT) {
    db.logs = db.logs.slice(0, MAX_LOGS_IN_ROOT);
  }
}

function validateSecurityToken(e, payload) {
  var scriptSecret = PropertiesService.getScriptProperties().getProperty("API_SECRET") || "";
  if (!scriptSecret) return { valid: true };
  var providedToken =
    (payload && (payload.apiToken || payload.token)) ||
    (e && e.parameter && (e.parameter.apiToken || e.parameter.token)) ||
    "";
  if (String(providedToken).trim() === String(scriptSecret).trim()) {
    return { valid: true };
  }
  return { valid: false, error: "Acesso não autorizado: API Secret inválida ou ausente." };
}

function getFromCache(key) {
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(key + "_META");
    if (metaRaw) {
      var meta = JSON.parse(metaRaw);
      var parts = [];
      for (var i = 0; i < meta.chunks; i++) {
        var chunk = cache.get(key + "_P" + i);
        if (chunk === null) return null;
        parts.push(chunk);
      }
      return parts.join("");
    }
    return cache.get(key);
  } catch (e) {
    return null;
  }
}

function putToCache(key, valueStr, ttl) {
  try {
    if (!valueStr) return;
    var cache = CacheService.getScriptCache();
    var ttlSec = ttl || CACHE_TTL_SECONDS;
    if (valueStr.length <= CACHE_CHUNK_SIZE) {
      cache.remove(key + "_META");
      cache.put(key, valueStr, ttlSec);
      return;
    }
    var chunks = Math.ceil(valueStr.length / CACHE_CHUNK_SIZE);
    if (chunks > 12) {
      cache.remove(key);
      cache.remove(key + "_META");
      return; // Evita servir cache desatualizado ou estourar cota se JSON > ~960KB
    }
    var map = {};
    for (var i = 0; i < chunks; i++) {
      map[key + "_P" + i] = valueStr.slice(i * CACHE_CHUNK_SIZE, (i + 1) * CACHE_CHUNK_SIZE);
    }
    map[key + "_META"] = JSON.stringify({ chunks: chunks });
    cache.remove(key);
    cache.putAll(map, ttlSec);
  } catch (e) {}
}

function invalidateDatabaseCache() {
  try {
    var cache = CacheService.getScriptCache();
    cache.remove(CACHE_KEY_ROOT);
    cache.remove(CACHE_KEY_ROOT + "_META");
  } catch (e) {}
}

function getOrCreateSpreadsheet(folder) {
  var props = PropertiesService.getScriptProperties();
  var cachedSsId = props.getProperty("PROP_SPREADSHEET_ID");
  if (cachedSsId) {
    try {
      var ssCached = SpreadsheetApp.openById(cachedSsId);
      if (ssCached) return ssCached;
    } catch (e) {}
  }
  try {
    var files = folder.getFilesByName(SPREADSHEET_BASE_NAME);
    if (files.hasNext()) {
      var ssFileFound = files.next();
      try { props.setProperty("PROP_SPREADSHEET_ID", ssFileFound.getId()); } catch (e) {}
      return SpreadsheetApp.openById(ssFileFound.getId());
    }
  } catch (e) {}
  var newSs = SpreadsheetApp.create(SPREADSHEET_BASE_NAME);
  var ssFile = DriveApp.getFileById(newSs.getId());
  try { ssFile.moveTo(folder); } catch (e) { folder.addFile(ssFile); }
  try { props.setProperty("PROP_SPREADSHEET_ID", newSs.getId()); } catch (e) {}
  return newSs;
}

function sheetHeadersMatch_(sheet, headers) {
  if (!sheet || !headers || headers.length === 0) return true;
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol !== headers.length) return false;
  var current = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    if (String(current[i] || "").trim() !== String(headers[i] || "").trim()) {
      return false;
    }
  }
  return true;
}

function ensureSheetSchema_(ss, sheetName, headers) {
  var sheet = ss.getSheetByName(sheetName);
  var schemaChanged = false;
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    schemaChanged = true;
    var def = ss.getSheetByName("Página1") || ss.getSheetByName("Sheet1");
    if (def && ss.getSheets().length > 1) {
      try { ss.deleteSheet(def); } catch (e) {}
    }
  }
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (headers && !sheetHeadersMatch_(sheet, headers)) {
    schemaChanged = true;
    if (lastCol > headers.length) {
      sheet.getRange(1, headers.length + 1, Math.max(1, lastRow), lastCol - headers.length).clearContent();
    }
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#0F172A").setFontColor("#FFFFFF");
    sheet.setFrozenRows(1);
  }
  return { sheet: sheet, schemaChanged: schemaChanged };
}

function getOrCreateSheet(ss, sheetName, headers) {
  return ensureSheetSchema_(ss, sheetName, headers).sheet;
}

function toIdLookupMap_(arr) {
  var map = {};
  if (!Array.isArray(arr)) return map;
  for (var i = 0; i < arr.length; i++) {
    if (arr[i] !== undefined && arr[i] !== null) map[String(arr[i])] = true;
  }
  return map;
}

function mergeArrayPreservingConcurrent_(existingArr, incomingArr, idKey, knownSet, deletedSet) {
  var result = Array.isArray(incomingArr) ? incomingArr.slice() : [];
  if (!Array.isArray(existingArr) || existingArr.length === 0) return result;
  var incomingIds = {};
  for (var i = 0; i < result.length; i++) {
    if (result[i] && result[i][idKey]) incomingIds[String(result[i][idKey])] = true;
  }
  for (var j = 0; j < existingArr.length; j++) {
    var item = existingArr[j];
    if (!item || !item[idKey]) continue;
    var itemId = String(item[idKey]);
    if (incomingIds[itemId]) continue;
    if (knownSet[itemId] || deletedSet[itemId]) continue;
    result.push(item);
    incomingIds[itemId] = true;
  }
  return result;
}

function hasNonEmptyStr_(v) {
  return v !== undefined && v !== null && String(v).trim() !== "";
}

function isSlimPublicLead_(leadObj) {
  if (!leadObj || typeof leadObj !== "object") return false;
  return (
    !hasNonEmptyStr_(leadObj.origem_primeiro_evento) &&
    !hasNonEmptyStr_(leadObj.criado_em) &&
    !hasNonEmptyStr_(leadObj.atualizado_em) &&
    !hasNonEmptyStr_(leadObj.responsavel_id) &&
    !hasNonEmptyStr_(leadObj.observacoes) &&
    !hasNonEmptyStr_(leadObj.local) &&
    !hasNonEmptyStr_(leadObj.aluno_ganhador)
  );
}

function looksLikeStrippedPublicPayload_(existing, incoming) {
  if (!existing || !incoming) return false;
  var exUsers = Array.isArray(existing.usuarios) ? existing.usuarios.length : 0;
  var inUsers = Array.isArray(incoming.usuarios) ? incoming.usuarios.length : 0;
  if (exUsers > 0 && inUsers === 0) return true;

  var exLeads = Array.isArray(existing.leads) ? existing.leads : [];
  var inLeads = Array.isArray(incoming.leads) ? incoming.leads : [];
  if (exLeads.length >= 2 && inLeads.length >= 2) {
    var slimCount = 0;
    var existingRichCount = 0;
    var exById = {};
    for (var i = 0; i < exLeads.length; i++) {
      if (exLeads[i] && exLeads[i].id_lead) exById[String(exLeads[i].id_lead)] = exLeads[i];
    }
    for (var j = 0; j < inLeads.length; j++) {
      var il = inLeads[j];
      if (!il || !il.id_lead) continue;
      var el = exById[String(il.id_lead)];
      if (el && (hasNonEmptyStr_(el.local) || hasNonEmptyStr_(el.aluno_ganhador) || hasNonEmptyStr_(el.criado_em))) {
        existingRichCount++;
        if (isSlimPublicLead_(il)) slimCount++;
      }
    }
    if (existingRichCount >= 1 && slimCount >= existingRichCount) return true;
  }
  return false;
}

function mergeLeadsPreservingFields_(existingArr, incomingArr, knownSet, deletedSet) {
  var result = Array.isArray(incomingArr) ? incomingArr.slice() : [];
  if (!Array.isArray(existingArr) || existingArr.length === 0) return result;
  var existingById = {};
  for (var e = 0; e < existingArr.length; e++) {
    var ex = existingArr[e];
    if (ex && ex.id_lead) existingById[String(ex.id_lead)] = ex;
  }
  var incomingIds = {};
  for (var i = 0; i < result.length; i++) {
    var inc = result[i];
    if (!inc || !inc.id_lead) continue;
    var id = String(inc.id_lead);
    incomingIds[id] = true;
    var prev = existingById[id];
    if (!prev) continue;

    // Nunca permitir que um slimLead público ou snapshot desatualizado apague campos ricos já salvos
    var isSlim = isSlimPublicLead_(inc);
    var incTs = String(inc.atualizado_em || "");
    var prevTs = String(prev.atualizado_em || "");
    var isStrictlyNewer = hasNonEmptyStr_(incTs) && (!hasNonEmptyStr_(prevTs) || incTs > prevTs);

    if (isSlim) {
      result[i] = Object.assign({}, prev, {
        nome: hasNonEmptyStr_(inc.nome) ? inc.nome : prev.nome,
        whatsapp: hasNonEmptyStr_(inc.whatsapp) ? inc.whatsapp : prev.whatsapp,
        email: hasNonEmptyStr_(inc.email) ? inc.email : prev.email
      });
      continue;
    }

    var mergedLead = Object.assign({}, prev, inc);
    if (!hasNonEmptyStr_(inc.local) && hasNonEmptyStr_(prev.local) && !isStrictlyNewer) {
      mergedLead.local = prev.local;
    }
    if (!hasNonEmptyStr_(inc.aluno_ganhador) && hasNonEmptyStr_(prev.aluno_ganhador) && !isStrictlyNewer) {
      mergedLead.aluno_ganhador = prev.aluno_ganhador;
    }
    if (!hasNonEmptyStr_(inc.origem_primeiro_evento) && hasNonEmptyStr_(prev.origem_primeiro_evento)) {
      mergedLead.origem_primeiro_evento = prev.origem_primeiro_evento;
    }
    if (!hasNonEmptyStr_(inc.responsavel_id) && hasNonEmptyStr_(prev.responsavel_id)) {
      mergedLead.responsavel_id = prev.responsavel_id;
    }
    if (!hasNonEmptyStr_(inc.criado_em) && hasNonEmptyStr_(prev.criado_em)) {
      mergedLead.criado_em = prev.criado_em;
    }
    if (!hasNonEmptyStr_(inc.data_ultimo_agendamento) && hasNonEmptyStr_(prev.data_ultimo_agendamento)) {
      mergedLead.data_ultimo_agendamento = prev.data_ultimo_agendamento;
    }
    if (!hasNonEmptyStr_(inc.observacoes) && hasNonEmptyStr_(prev.observacoes) && !isStrictlyNewer) {
      mergedLead.observacoes = prev.observacoes;
    }
    if ((Number(inc.total_agendamentos) || 0) === 0 && (Number(prev.total_agendamentos) || 0) > 0 && !isStrictlyNewer) {
      mergedLead.total_agendamentos = prev.total_agendamentos;
    }
    if (!hasNonEmptyStr_(inc.status_cliente) && hasNonEmptyStr_(prev.status_cliente)) {
      mergedLead.status_cliente = prev.status_cliente;
    }
    result[i] = mergedLead;
  }

  for (var j = 0; j < existingArr.length; j++) {
    var item = existingArr[j];
    if (!item || !item.id_lead) continue;
    var itemId = String(item.id_lead);
    if (incomingIds[itemId]) continue;
    if (knownSet[itemId] || deletedSet[itemId]) continue;
    result.push(item);
    incomingIds[itemId] = true;
  }
  return result;
}

function mergeAgendamentosPreservingFields_(existingArr, incomingArr, knownSet, deletedSet) {
  var merged = mergeArrayPreservingConcurrent_(existingArr, incomingArr, "id_agendamento", knownSet, deletedSet);
  if (!Array.isArray(existingArr) || existingArr.length === 0) return merged;
  var exById = {};
  for (var i = 0; i < existingArr.length; i++) {
    if (existingArr[i] && existingArr[i].id_agendamento) {
      exById[String(existingArr[i].id_agendamento)] = existingArr[i];
    }
  }
  for (var j = 0; j < merged.length; j++) {
    var item = merged[j];
    if (!item || !item.id_agendamento) continue;
    var prev = exById[String(item.id_agendamento)];
    if (!prev) continue;
    if (!hasNonEmptyStr_(item.local) && hasNonEmptyStr_(prev.local)) {
      item.local = prev.local;
    }
    if (!hasNonEmptyStr_(item.aluno_ganhador) && hasNonEmptyStr_(prev.aluno_ganhador)) {
      item.aluno_ganhador = prev.aluno_ganhador;
    }
  }
  return merged;
}

function mergeDatabaseObjects(existing, incoming, syncMeta) {
  if (!existing) return incoming;
  if (!incoming) return existing;
  var result = Object.assign({}, incoming);
  for (var key in existing) {
    if (incoming[key] === undefined) result[key] = existing[key];
  }
  if (syncMeta && syncMeta.forceReplace === true) {
    return result;
  }

  // Proteção crítica: se payload parece ter vindo de rota pública (GET_PUBLIC_BOOKING), preserva todas as coleções completas existentes
  var isStripped = looksLikeStrippedPublicPayload_(existing, incoming);
  if (isStripped) {
    if (Array.isArray(existing.usuarios) && existing.usuarios.length > 0 && (!Array.isArray(result.usuarios) || result.usuarios.length === 0)) {
      result.usuarios = existing.usuarios;
    }
    if (Array.isArray(existing.tarefas) && existing.tarefas.length > 0 && (!Array.isArray(result.tarefas) || result.tarefas.length === 0)) {
      result.tarefas = existing.tarefas;
    }
    if (Array.isArray(existing.metas) && existing.metas.length > 0 && (!Array.isArray(result.metas) || result.metas.length === 0)) {
      result.metas = existing.metas;
    }
    if (Array.isArray(existing.logs) && existing.logs.length > 0 && (!Array.isArray(result.logs) || result.logs.length === 0)) {
      result.logs = existing.logs;
    }
  }

  var meta = syncMeta || {};
  var knownAgd = isStripped ? {} : toIdLookupMap_(meta.knownAgendamentoIds);
  var deletedAgd = isStripped ? {} : toIdLookupMap_(meta.deletedAgendamentoIds);
  var knownLeads = isStripped ? {} : toIdLookupMap_(meta.knownLeadIds);
  var deletedLeads = isStripped ? {} : toIdLookupMap_(meta.deletedLeadIds);
  var knownCrm = isStripped ? {} : toIdLookupMap_(meta.knownCrmIds);
  var deletedCrm = isStripped ? {} : toIdLookupMap_(meta.deletedCrmIds);
  var knownRsp = isStripped ? {} : toIdLookupMap_(meta.knownRespostaIds);
  var knownNotif = isStripped ? {} : toIdLookupMap_(meta.knownNotificacaoIds);

  result.agendamentos = mergeAgendamentosPreservingFields_(existing.agendamentos, result.agendamentos, knownAgd, deletedAgd);
  result.leads = mergeLeadsPreservingFields_(existing.leads, result.leads, knownLeads, deletedLeads);
  result.crm = mergeArrayPreservingConcurrent_(existing.crm, result.crm, "id_oportunidade", knownCrm, deletedCrm);
  result.respostas = mergeArrayPreservingConcurrent_(existing.respostas, result.respostas, "id_resposta", knownRsp, {});
  result.historico_crm = mergeArrayPreservingConcurrent_(existing.historico_crm, result.historico_crm, "id_historico", {}, {});
  result.notificacoes = mergeArrayPreservingConcurrent_(existing.notificacoes, result.notificacoes, "id_notificacao", knownNotif, {}).slice(0, 2000);
  return result;
}

function getCachedDriveFolder(propKey, folderName, parentFolder) {
  var props = PropertiesService.getScriptProperties();
  var cachedId = props.getProperty(propKey);
  if (cachedId) {
    try {
      var fCached = DriveApp.getFolderById(cachedId);
      if (fCached && !fCached.isTrashed()) return fCached;
    } catch (e) {}
  }
  var resolved = getOrCreateFolder(folderName, parentFolder);
  try { props.setProperty(propKey, resolved.getId()); } catch (e) {}
  return resolved;
}

function getDataFolderFast() {
  var rootFolder = getCachedDriveFolder("PROP_ROOT_FOLDER_ID", ROOT_FOLDER_NAME, null);
  return getCachedDriveFolder("PROP_DATA_FOLDER_ID", DATA_FOLDER_NAME, rootFolder);
}

function getAgendaAtivaFolders() {
  var rootFolder = getCachedDriveFolder("PROP_ROOT_FOLDER_ID", ROOT_FOLDER_NAME, null);
  return {
    root: rootFolder,
    data: getCachedDriveFolder("PROP_DATA_FOLDER_ID", DATA_FOLDER_NAME, rootFolder),
    backup: getCachedDriveFolder("PROP_BACKUP_FOLDER_ID", BACKUP_FOLDER_NAME, rootFolder),
    media: getCachedDriveFolder("PROP_MEDIA_FOLDER_ID", MEDIA_FOLDER_NAME, rootFolder)
  };
}

function getOrCreateFolder(folderName, parentFolder) {
  var target = parentFolder ? parentFolder : DriveApp;
  var folders = target.getFoldersByName(folderName);
  if (folders.hasNext()) return folders.next();
  return parentFolder ? parentFolder.createFolder(folderName) : DriveApp.createFolder(folderName);
}

function setupDailyBackupTrigger() {
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty("PROP_DAILY_TRIGGER_OK") === "1") return;
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === "runDailyBackup") {
        props.setProperty("PROP_DAILY_TRIGGER_OK", "1");
        return;
      }
    }
    ScriptApp.newTrigger("runDailyBackup").timeBased().everyDays(1).atHour(0).create();
    props.setProperty("PROP_DAILY_TRIGGER_OK", "1");
  } catch (e) {}
}

function runDailyBackup() {
  try {
    var folders = getAgendaAtivaFolders();
    var ss = getOrCreateSpreadsheet(folders.data);
    var timestamp = formatDate(new Date());
    DriveApp.getFileById(ss.getId()).makeCopy("BACKUP_SHEETS_" + timestamp, folders.backup);

    var rootFiles = folders.data.getFilesByName(ROOT_FILE_NAME);
    if (rootFiles.hasNext()) {
      rootFiles.next().makeCopy("BACKUP_JSON_" + timestamp + ".json", folders.backup);
    }
  } catch (e) {}
}

function jsonResponse(obj, statusCode) {
  var isErr = obj && (obj.status === "error" || obj.status === "unauthorized");
  var response = Object.assign({
    success: !isErr,
    status: isErr ? (obj.status || "error") : "success",
    statusCode: statusCode || (isErr ? 400 : 200),
    timestamp: new Date().toISOString()
  }, obj);
  return ContentService.createTextOutput(JSON.stringify(response)).setMimeType(ContentService.MimeType.JSON);
}

function formatDate(date) {
  var pad = function(n) { return n < 10 ? "0" + n : n; };
  return pad(date.getDate()) + "-" + pad(date.getMonth() + 1) + "-" + date.getFullYear() + "-" + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

// =========================================================================
// COFRE INDEPENDENTE DE PROTOCOLOS POR EVENTO (JSON SEPARADO NO DRIVE)
// Pasta: Agenda Ativa/AppDatabase_Data/Protocolos_Eventos/Protocolos_<slug>.json
// Padrão de Protocolo: <INICIAIS_EVENTO>-<SEQUENCIA_4_DIGITOS>/<ANO> (ex: AN10-0001/2026)
// =========================================================================
var PROTOCOLS_VAULT_FOLDER_NAME = "Protocolos_Eventos";

function buildEventProtocolPrefixServer_(eventName) {
  var raw = String(eventName || "");
  var norm = typeof raw.normalize === "function"
    ? raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    : raw;
  var cleaned = norm.replace(/[^a-zA-Z0-9\s]/g, " ").trim();
  if (!cleaned) return "EVT";

  var stopwords = {
    de: 1, da: 1, do: 1, das: 1, dos: 1, e: 1, em: 1,
    no: 1, na: 1, nos: 1, nas: 1, para: 1, por: 1, com: 1,
    a: 1, o: 1, as: 1, os: 1, um: 1, uma: 1, ao: 1, aos: 1
  };
  var rawTokens = cleaned.split(/\s+/).filter(Boolean);
  var meaningful = rawTokens.filter(function(t) {
    return /^\d+$/.test(t) || !stopwords[t.toLowerCase()];
  });
  var tokens = meaningful.length > 0 ? meaningful : rawTokens;
  var prefix = "";
  for (var i = 0; i < tokens.length; i++) {
    var tok = tokens[i];
    if (/^\d+$/.test(tok)) {
      prefix += tok;
    } else {
      prefix += tok.charAt(0).toUpperCase();
    }
  }
  prefix = prefix.replace(/[^A-Z0-9]/g, "").slice(0, 10);
  return prefix || "EVT";
}

function extractYearFromDateIsoServer_(dateIso) {
  var m = /^(\d{4})/.exec(String(dateIso || "").trim());
  if (m) {
    var y = Number(m[1]);
    if (y >= 2000 && y <= 2100) return y;
  }
  return new Date().getFullYear();
}

function extractSeqFromProtocolServer_(prot, expectedYear) {
  var s = String(prot || "").trim().toUpperCase();
  var m = /^([A-Z0-9]+)-(\d{1,6})\/(\d{4})$/.exec(s);
  if (!m) return 0;
  var yr = Number(m[3]);
  if (expectedYear && yr !== expectedYear) return 0;
  return Number(m[2]) || 0;
}

function getProtocolsVaultFolder_(dataFolder) {
  if (!dataFolder) return null;
  var existing = dataFolder.getFoldersByName(PROTOCOLS_VAULT_FOLDER_NAME);
  if (existing.hasNext()) return existing.next();
  return dataFolder.createFolder(PROTOCOLS_VAULT_FOLDER_NAME);
}

function buildVaultFileNameForEvent_(evento) {
  var base = String((evento && (evento.slug || evento.id_evento)) || "evento")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60) || "evento";
  return "Protocolos_" + base + ".json";
}

function readEventVaultJson_(vaultFolder, fileName) {
  if (!vaultFolder || !fileName) return null;
  var files = vaultFolder.getFilesByName(fileName);
  if (!files.hasNext()) return null;
  var f = files.next();
  try {
    var parsed = JSON.parse(f.getBlob().getDataAsString("UTF-8"));
    return { file: f, data: parsed };
  } catch (e) {
    return { file: f, data: null };
  }
}

function writeEventVaultJson_(vaultFolder, fileName, vaultObj) {
  var content = JSON.stringify(vaultObj, null, 2);
  var files = vaultFolder.getFilesByName(fileName);
  if (files.hasNext()) {
    var f = files.next();
    f.setContent(content);
    return f;
  }
  return vaultFolder.createFile(fileName, content, MimeType.PLAIN_TEXT);
}

function generateSequentialProtocolServer_(dataFolder, db, evento, bookingDataNorm) {
  var prefixo = buildEventProtocolPrefixServer_(evento && evento.nome);
  var ano = extractYearFromDateIsoServer_(bookingDataNorm);
  var maxSeq = 0;

  if (db && Array.isArray(db.agendamentos) && evento) {
    for (var i = 0; i < db.agendamentos.length; i++) {
      var a = db.agendamentos[i];
      if (!a || a.id_evento !== evento.id_evento) continue;
      var s1 = extractSeqFromProtocolServer_(a.protocolo, ano);
      if (s1 > maxSeq) maxSeq = s1;
    }
  }

  // Também consulta o JSON separado do evento para nunca repetir um número mesmo se um agendamento for excluído
  if (dataFolder && evento) {
    try {
      var vFolder = getProtocolsVaultFolder_(dataFolder);
      var fName = buildVaultFileNameForEvent_(evento);
      var existingVault = readEventVaultJson_(vFolder, fName);
      var vList = existingVault && existingVault.data && Array.isArray(existingVault.data.protocolos)
        ? existingVault.data.protocolos
        : [];
      for (var j = 0; j < vList.length; j++) {
        var s2 = extractSeqFromProtocolServer_(vList[j] && vList[j].protocolo, ano);
        if (s2 > maxSeq) maxSeq = s2;
      }
    } catch (eSeqVault) {}
  }

  var nextSeq = maxSeq + 1;
  var seqStr = String(nextSeq);
  while (seqStr.length < 4) seqStr = "0" + seqStr;
  return {
    protocolo: prefixo + "-" + seqStr + "/" + ano,
    prefixo: prefixo,
    ano: ano,
    sequencia: nextSeq
  };
}

function upsertProtocolCardInEventVault_(dataFolder, evento, card) {
  if (!dataFolder || !evento || !card || !card.protocolo) return null;
  var vFolder = getProtocolsVaultFolder_(dataFolder);
  var fileName = buildVaultFileNameForEvent_(evento);
  var found = readEventVaultJson_(vFolder, fileName);
  var nowIso = new Date().toISOString();
  var vaultObj = (found && found.data && typeof found.data === "object")
    ? found.data
    : {
        versao: "1.0",
        id_evento: evento.id_evento || "",
        slug_evento: evento.slug || "",
        evento_nome: evento.nome || "",
        prefixo: buildEventProtocolPrefixServer_(evento.nome),
        criado_em: nowIso,
        atualizado_em: nowIso,
        total_protocolos: 0,
        protocolos: []
      };

  if (!Array.isArray(vaultObj.protocolos)) vaultObj.protocolos = [];
  vaultObj.evento_nome = evento.nome || vaultObj.evento_nome || "";
  vaultObj.slug_evento = evento.slug || vaultObj.slug_evento || "";
  vaultObj.id_evento = evento.id_evento || vaultObj.id_evento || "";
  vaultObj.prefixo = buildEventProtocolPrefixServer_(evento.nome || vaultObj.evento_nome);

  var protKey = String(card.protocolo || "").trim().toUpperCase();
  var updatedIdx = -1;
  for (var i = 0; i < vaultObj.protocolos.length; i++) {
    if (String((vaultObj.protocolos[i] && vaultObj.protocolos[i].protocolo) || "").trim().toUpperCase() === protKey) {
      updatedIdx = i;
      break;
    }
  }
  if (updatedIdx >= 0) {
    var prev = vaultObj.protocolos[updatedIdx];
    vaultObj.protocolos[updatedIdx] = Object.assign({}, prev, card, {
      dados_cliente: Object.assign({}, prev.dados_cliente || {}, card.dados_cliente || {}),
      respostas: (Array.isArray(card.respostas) && card.respostas.length > 0) ? card.respostas : (prev.respostas || []),
      atualizado_em: nowIso
    });
  } else {
    vaultObj.protocolos.unshift(card);
  }
  vaultObj.total_protocolos = vaultObj.protocolos.length;
  vaultObj.atualizado_em = nowIso;

  return writeEventVaultJson_(vFolder, fileName, vaultObj);
}

function buildProtocolCardFromDbRecord_(db, agd) {
  if (!db || !agd) return null;
  var evento = null;
  if (Array.isArray(db.eventos)) {
    for (var e = 0; e < db.eventos.length; e++) {
      if (db.eventos[e] && db.eventos[e].id_evento === agd.id_evento) {
        evento = db.eventos[e];
        break;
      }
    }
  }
  var lead = null;
  if (Array.isArray(db.leads)) {
    for (var l = 0; l < db.leads.length; l++) {
      if (db.leads[l] && db.leads[l].id_lead === agd.id_lead) {
        lead = db.leads[l];
        break;
      }
    }
  }
  var lblMap = buildCampoLabelMap_(db.campos_formulario);
  var resps = [];
  if (Array.isArray(db.respostas)) {
    for (var r = 0; r < db.respostas.length; r++) {
      var item = db.respostas[r];
      if (!item || item.id_agendamento !== agd.id_agendamento) continue;
      resps.push({
        id_campo: item.id_campo || "",
        label: lblMap[String(item.id_campo || "")] || item.id_campo || "",
        valor: String(item.valor || "")
      });
    }
  }
  var ano = extractYearFromDateIsoServer_(agd.data_agendamento || agd.criado_em);
  var seq = extractSeqFromProtocolServer_(agd.protocolo, ano);
  return {
    evento: evento,
    card: {
      protocolo: String(agd.protocolo || ""),
      id_agendamento: String(agd.id_agendamento || ""),
      id_evento: String(agd.id_evento || ""),
      slug_evento: String((evento && evento.slug) || ""),
      evento_nome: String((evento && evento.nome) || "Evento"),
      ano: ano,
      sequencia: seq,
      data_agendamento: String(agd.data_agendamento || ""),
      hora_inicio: String(agd.hora_inicio || ""),
      hora_fim: String(agd.hora_fim || ""),
      status: String(agd.status || "CONFIRMADO"),
      motivo_cancelamento: String(agd.motivo_cancelamento || ""),
      cancelado_em: String(agd.cancelado_em || ""),
      criado_em: String(agd.criado_em || ""),
      atualizado_em: new Date().toISOString(),
      dados_cliente: {
        nome: String((lead && lead.nome) || ""),
        whatsapp: String((lead && lead.whatsapp) || ""),
        email: String((lead && lead.email) || ""),
        local: String(agd.local || (lead && lead.local) || ""),
        aluno_ganhador: String(agd.aluno_ganhador || (lead && lead.aluno_ganhador) || "")
      },
      respostas: resps
    }
  };
}

function syncSingleBookingToVaultIfExists_(dataFolder, db, agd) {
  if (!dataFolder || !db || !agd) return;
  var built = buildProtocolCardFromDbRecord_(db, agd);
  if (!built || !built.evento) return;
  upsertProtocolCardInEventVault_(dataFolder, built.evento, built.card);
}

function verifyAdminVaultCredentials_(db, input) {
  var pwd = String((input && (input.adminPassword || input.senha || input.password)) || "").trim();
  var email = String((input && (input.adminEmail || input.email)) || "").trim().toLowerCase();
  if (!pwd) {
    return { ok: false, error: "Informe a senha de administrador para acessar o cofre de protocolos." };
  }
  var users = (db && Array.isArray(db.usuarios)) ? db.usuarios.slice() : [];
  var hasDefaultAdmin = false;
  for (var d = 0; d < users.length; d++) {
    if (users[d] && (users[d].id_usuario === "USR-001" || String(users[d].email || "").trim().toLowerCase() === "admin")) {
      hasDefaultAdmin = true;
      break;
    }
  }
  if (!hasDefaultAdmin) {
    users.push({ id_usuario: "USR-001", nome: "Administrador", email: "admin", senha: "admin", perfil: "ADMIN", ativo: true });
  }

  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    if (!u || u.ativo === false) continue;
    var perfil = String(u.perfil || "").toUpperCase();
    var isAllowedRole = perfil === "ADMIN" || perfil === "GESTOR" || perfil === "COMERCIAL";
    if (!isAllowedRole) continue;
    var uEmail = String(u.email || "").trim().toLowerCase();
    var uSenha = String(u.senha || "").trim();
    if (email && uEmail !== email) continue;
    if (uSenha && uSenha === pwd) {
      return { ok: true, user: u };
    }
  }
  return { ok: false, error: "Credenciais inválidas ou sem permissão de administrador/gestor." };
}

function readProtocolsVaultForAdmin_(dataFolder, db, idEventoFilter, slugFilter) {
  var vFolder = getProtocolsVaultFolder_(dataFolder);
  var idNorm = String(idEventoFilter || "").trim();
  var slugNorm = String(slugFilter || "").trim().toLowerCase();

  var mainProtSet = {};
  if (db && Array.isArray(db.agendamentos)) {
    for (var a = 0; a < db.agendamentos.length; a++) {
      if (db.agendamentos[a] && db.agendamentos[a].protocolo) {
        mainProtSet[String(db.agendamentos[a].protocolo).trim().toUpperCase()] = true;
      }
    }
  }

  var filesInfo = [];
  var allCards = [];
  var filesIter = vFolder.getFiles();
  while (filesIter.hasNext()) {
    var f = filesIter.next();
    var name = f.getName();
    if (name.indexOf("Protocolos_") !== 0 || name.slice(-5) !== ".json") continue;
    try {
      var parsed = JSON.parse(f.getBlob().getDataAsString("UTF-8"));
      if (!parsed || typeof parsed !== "object") continue;
      var evId = String(parsed.id_evento || "");
      var evSlug = String(parsed.slug_evento || "").toLowerCase();
      if (idNorm && evId && evId !== idNorm && (!slugNorm || evSlug !== slugNorm)) continue;
      if (!idNorm && slugNorm && evSlug && evSlug !== slugNorm) continue;

      var list = Array.isArray(parsed.protocolos) ? parsed.protocolos : [];
      filesInfo.push({
        fileName: name,
        fileUrl: f.getUrl(),
        id_evento: evId,
        slug_evento: parsed.slug_evento || "",
        evento_nome: parsed.evento_nome || "",
        prefixo: parsed.prefixo || "",
        total_protocolos: list.length,
        atualizado_em: parsed.atualizado_em || ""
      });
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c || !c.protocolo) continue;
        var pKey = String(c.protocolo).trim().toUpperCase();
        allCards.push(Object.assign({}, c, { existsInMainDb: Boolean(mainProtSet[pKey]) }));
      }
    } catch (eReadV) {}
  }

  allCards.sort(function(x, y) {
    return String(y.criado_em || "").localeCompare(String(x.criado_em || ""));
  });

  return {
    folderName: PROTOCOLS_VAULT_FOLDER_NAME,
    folderUrl: vFolder.getUrl(),
    files: filesInfo,
    total: allCards.length,
    protocolos: allCards
  };
}

function lookupProtocolInVaultOrDb_(dataFolder, db, queryProtUpper, idEventoFilter, slugFilter) {
  var vaultData = readProtocolsVaultForAdmin_(dataFolder, db, idEventoFilter, slugFilter);
  for (var i = 0; i < vaultData.protocolos.length; i++) {
    var c = vaultData.protocolos[i];
    if (String(c.protocolo || "").trim().toUpperCase() === queryProtUpper) {
      return { source: "vault_json", existsInMainDb: Boolean(c.existsInMainDb), card: c };
    }
  }
  // Se filtrou por evento e não achou, busca em todos os arquivos do cofre
  if (idEventoFilter || slugFilter) {
    var allVault = readProtocolsVaultForAdmin_(dataFolder, db, "", "");
    for (var j = 0; j < allVault.protocolos.length; j++) {
      var c2 = allVault.protocolos[j];
      if (String(c2.protocolo || "").trim().toUpperCase() === queryProtUpper) {
        return { source: "vault_json", existsInMainDb: Boolean(c2.existsInMainDb), card: c2 };
      }
    }
  }
  // Fallback: busca no banco principal caso seja um protocolo anterior ao cofre
  if (db && Array.isArray(db.agendamentos)) {
    for (var a = 0; a < db.agendamentos.length; a++) {
      var agd = db.agendamentos[a];
      if (agd && String(agd.protocolo || "").trim().toUpperCase() === queryProtUpper) {
        var built = buildProtocolCardFromDbRecord_(db, agd);
        if (built && built.card) {
          return { source: "main_db", existsInMainDb: true, card: built.card };
        }
      }
    }
  }
  return null;
}

function backfillProtocolsVaultFromDb_(dataFolder, db, idEventoFilter, slugFilter) {
  var idNorm = String(idEventoFilter || "").trim();
  var slugNorm = String(slugFilter || "").trim().toLowerCase();
  var eventos = (db && Array.isArray(db.eventos)) ? db.eventos : [];
  var agds = (db && Array.isArray(db.agendamentos)) ? db.agendamentos : [];
  var vFolder = getProtocolsVaultFolder_(dataFolder);
  var added = 0;
  var filesUpdated = 0;

  for (var e = 0; e < eventos.length; e++) {
    var ev = eventos[e];
    if (!ev) continue;
    if (idNorm && ev.id_evento !== idNorm && (!slugNorm || String(ev.slug || "").toLowerCase() !== slugNorm)) continue;
    if (!idNorm && slugNorm && String(ev.slug || "").toLowerCase() !== slugNorm) continue;

    var fileName = buildVaultFileNameForEvent_(ev);
    var found = readEventVaultJson_(vFolder, fileName);
    var nowIso = new Date().toISOString();
    var vaultObj = (found && found.data && typeof found.data === "object")
      ? found.data
      : {
          versao: "1.0",
          id_evento: ev.id_evento || "",
          slug_evento: ev.slug || "",
          evento_nome: ev.nome || "",
          prefixo: buildEventProtocolPrefixServer_(ev.nome),
          criado_em: nowIso,
          atualizado_em: nowIso,
          total_protocolos: 0,
          protocolos: []
        };
    if (!Array.isArray(vaultObj.protocolos)) vaultObj.protocolos = [];

    var existingSet = {};
    for (var p = 0; p < vaultObj.protocolos.length; p++) {
      var pk = String((vaultObj.protocolos[p] && vaultObj.protocolos[p].protocolo) || "").trim().toUpperCase();
      if (pk) existingSet[pk] = true;
    }

    var changed = !found;
    for (var a = 0; a < agds.length; a++) {
      var agd = agds[a];
      if (!agd || agd.id_evento !== ev.id_evento || !agd.protocolo) continue;
      var key = String(agd.protocolo).trim().toUpperCase();
      if (existingSet[key]) continue; // Nunca sobrescreve um card já preservado no cofre
      var built = buildProtocolCardFromDbRecord_(db, agd);
      if (built && built.card) {
        vaultObj.protocolos.push(built.card);
        existingSet[key] = true;
        added++;
        changed = true;
      }
    }

    if (changed) {
      vaultObj.protocolos.sort(function(x, y) {
        return String(y.criado_em || "").localeCompare(String(x.criado_em || ""));
      });
      vaultObj.total_protocolos = vaultObj.protocolos.length;
      vaultObj.atualizado_em = nowIso;
      writeEventVaultJson_(vFolder, fileName, vaultObj);
      filesUpdated++;
    }
  }

  return { added: added, filesUpdated: filesUpdated };
}

