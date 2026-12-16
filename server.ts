import express from 'express';
import type { Request, Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GLOBAL_GAS_CONFIG } from './src/config/gasConfig';
import { handleWhatsAppRequest } from './server/whatsappHandler';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_FILE_PATH = path.join(__dirname, 'server-config.json');

function loadServerConfig(): { webappUrl?: string; apiToken?: string } {
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf-8');
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn('Erro ao ler server-config.json:', e);
  }
  return {};
}

function saveServerConfig(cfg: { webappUrl?: string; apiToken?: string }) {
  try {
    const current = loadServerConfig();
    const next = { ...current, ...cfg };
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(next, null, 2), 'utf-8');
  } catch (e) {
    console.error('Erro ao salvar server-config.json:', e);
  }
}

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const LOCAL_BACKUP_DIR = path.resolve(__dirname, 'local_backups');

function sanitizeBackupFileName(rawName: unknown): string | null {
  if (typeof rawName !== 'string') return null;
  const trimmed = rawName.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return null;
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) return null;
  return trimmed;
}

function resolveConfinedBackupPath(scope: 'root' | 'checkpoints' | 'planilhas', rawFileName: unknown): string | null {
  const safeName = sanitizeBackupFileName(rawFileName);
  if (!safeName) return null;
  const baseDir = scope === 'root' ? LOCAL_BACKUP_DIR : path.resolve(LOCAL_BACKUP_DIR, scope);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

function ensureLocalBackupDirs() {
  fs.mkdirSync(LOCAL_BACKUP_DIR, { recursive: true });
  fs.mkdirSync(path.join(LOCAL_BACKUP_DIR, 'checkpoints'), { recursive: true });
  fs.mkdirSync(path.join(LOCAL_BACKUP_DIR, 'planilhas'), { recursive: true });
}

const GET_ACTIONS = new Set([
  'ping',
  'test',
  'get',
  'GET_DATABASE',
  'GET_PUBLIC_BOOKING',
  'GET_EVENT_BY_SLUG',
  'list_files',
  'get_file'
]);

function normalizeGasUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  // Normaliza URLs multi-conta do Google (/macros/u/1/s/... -> /macros/s/...)
  return trimmed.replace(/^(https:\/\/script\.google\.com\/macros)\/u\/\d+(\/s\/)/i, '$1$2');
}

function validateGasUrl(rawUrl: string): { valid: boolean; normalizedUrl?: string; error?: string } {
  try {
    const normalized = normalizeGasUrl(rawUrl);
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: 'A URL deve usar HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isGasHost =
      host === 'script.google.com' ||
      host.endsWith('.script.google.com') ||
      host === 'script.googleusercontent.com' ||
      host.endsWith('.googleusercontent.com');

    if (!isGasHost) {
      return {
        valid: false,
        error: 'URL inválida. Informe uma URL oficial do Google Apps Script (script.google.com).'
      };
    }

    const urlPath = parsed.pathname.toLowerCase();
    if (urlPath.includes('/library/')) {
      return {
        valid: false,
        error:
          'Atenção: A URL informada é uma Biblioteca (/macros/library/...). Para conectar, use a "URL do aplicativo da Web" obtida em Implantar > Gerenciar implantações, que termina com "/exec" (exemplo: https://script.google.com/macros/s/AKfycb.../exec).'
      };
    }
    if (urlPath.includes('/edit')) {
      return {
        valid: false,
        error:
          'Atenção: A URL informada é do editor (/edit). No Apps Script, clique em "Implantar" > "Gerenciar implantações" e copie a "URL do aplicativo da Web", que termina com "/exec".'
      };
    }
    if (urlPath.endsWith('/dev')) {
      return {
        valid: false,
        error:
          'Atenção: A URL informada é de teste (/dev), que só funciona logado no editor. Em "Implantar > Gerenciar implantações", copie a URL de produção terminada em "/exec".'
      };
    }

    return { valid: true, normalizedUrl: normalized };
  } catch {
    return { valid: false, error: 'URL malformada.' };
  }
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Healthcheck
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'Agenda Ativa — Motor DADOS DRIVE v2.0',
      timestamp: new Date().toISOString()
    });
  });

  // Módulo WhatsApp (proxy autenticado + webhook + fila offline + Agente de IA Gemini)
  app.use('/api/whatsapp', (req: Request, res: Response) => {
    handleWhatsAppRequest(req, res, req.path).catch((err: any) => {
      res.status(500).json({
        ok: false,
        error: err?.message || 'Erro interno no módulo WhatsApp.'
      });
    });
  });

  // Endpoints de Pasta Local de Backup (JSON + Checkpoints + Planilhas)
  app.post('/api/local-backup/save', (req: Request, res: Response) => {
    try {
      const { checkpointName, database, spreadsheets } = req.body || {};
      if (!database || typeof database !== 'object') {
        return res.status(400).json({ status: 'error', message: 'Dados do banco ausentes para backup local.' });
      }

      const rawCkName =
        typeof checkpointName === 'string' && checkpointName.trim()
          ? checkpointName.trim()
          : `Checkpoint-${Date.now()}.json`;
      const safeCkPath = resolveConfinedBackupPath('checkpoints', rawCkName.endsWith('.json') ? rawCkName : `${rawCkName}.json`);
      const safeRootPath = resolveConfinedBackupPath('root', 'database_root.json');

      if (!safeCkPath || !safeRootPath) {
        return res.status(400).json({ status: 'error', message: 'Nome de arquivo de backup inválido.' });
      }

      ensureLocalBackupDirs();
      const jsonContent = JSON.stringify(database, null, 2);
      fs.writeFileSync(safeRootPath, jsonContent, 'utf-8');
      fs.writeFileSync(safeCkPath, jsonContent, 'utf-8');

      const savedFiles: string[] = ['database_root.json', `checkpoints/${path.basename(safeCkPath)}`];

      if (spreadsheets && typeof spreadsheets === 'object') {
        for (const [sheetName, content] of Object.entries(spreadsheets)) {
          if (typeof content !== 'string') continue;
          const safeSheetPath = resolveConfinedBackupPath('planilhas', sheetName);
          if (!safeSheetPath) continue;
          fs.writeFileSync(safeSheetPath, content, 'utf-8');
          savedFiles.push(`planilhas/${path.basename(safeSheetPath)}`);
        }
      }

      res.json({
        success: true,
        backupDir: 'local_backups',
        checkpointName: path.basename(safeCkPath),
        files: savedFiles
      });
    } catch (err: any) {
      res.status(500).json({
        status: 'error',
        message: err?.message || 'Erro ao gravar backup local.'
      });
    }
  });

  app.get('/api/local-backup/list', (_req: Request, res: Response) => {
    try {
      ensureLocalBackupDirs();
      const checkpoints: Array<{
        name: string;
        isRoot: boolean;
        size: number;
        lastUpdated: number;
        downloadUrl: string;
      }> = [];

      const rootPath = resolveConfinedBackupPath('root', 'database_root.json');
      if (rootPath && fs.existsSync(rootPath)) {
        const st = fs.statSync(rootPath);
        checkpoints.push({
          name: 'database_root.json',
          isRoot: true,
          size: st.size,
          lastUpdated: st.mtimeMs,
          downloadUrl: '/api/local-backup/download/root/database_root.json'
        });
      }

      const ckDir = path.join(LOCAL_BACKUP_DIR, 'checkpoints');
      if (fs.existsSync(ckDir)) {
        for (const entry of fs.readdirSync(ckDir)) {
          if (!entry.toLowerCase().endsWith('.json')) continue;
          const filePath = resolveConfinedBackupPath('checkpoints', entry);
          if (!filePath || !fs.existsSync(filePath)) continue;
          const st = fs.statSync(filePath);
          if (st.isFile()) {
            checkpoints.push({
              name: entry,
              isRoot: false,
              size: st.size,
              lastUpdated: st.mtimeMs,
              downloadUrl: `/api/local-backup/download/checkpoints/${encodeURIComponent(entry)}`
            });
          }
        }
      }

      checkpoints.sort((a, b) => b.lastUpdated - a.lastUpdated);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        backupDir: 'local_backups',
        checkpoints
      });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Erro ao listar checkpoints locais.' });
    }
  });

  app.get('/api/local-backup/restore/:scope/:fileName', (req: Request, res: Response) => {
    const scope = req.params.scope === 'root' ? 'root' : req.params.scope === 'checkpoints' ? 'checkpoints' : null;
    if (!scope) {
      return res.status(400).json({ status: 'error', message: 'Escopo de backup inválido.' });
    }
    const targetPath = resolveConfinedBackupPath(scope, req.params.fileName);
    if (!targetPath || !fs.existsSync(targetPath)) {
      return res.status(404).json({ status: 'error', message: 'Checkpoint local não encontrado.' });
    }
    try {
      const raw = fs.readFileSync(targetPath, 'utf-8');
      const parsed = JSON.parse(raw);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        success: true,
        fileName: path.basename(targetPath),
        database: parsed?.data && parsed.data.eventos ? parsed.data : parsed
      });
    } catch (err: any) {
      res.status(500).json({ status: 'error', message: err?.message || 'Erro ao ler checkpoint local.' });
    }
  });

  app.get('/api/local-backup/download/:scope/:fileName', (req: Request, res: Response) => {
    const scope =
      req.params.scope === 'root' || req.params.scope === 'checkpoints' || req.params.scope === 'planilhas'
        ? req.params.scope
        : null;
    if (!scope) {
      return res.status(400).json({ status: 'error', message: 'Escopo de download inválido.' });
    }
    const targetPath = resolveConfinedBackupPath(scope, req.params.fileName);
    if (!targetPath || !fs.existsSync(targetPath)) {
      return res.status(404).json({ status: 'error', message: 'Arquivo local não encontrado.' });
    }
    res.download(targetPath, path.basename(targetPath));
  });

  // Configuração segura de runtime
  app.get('/api/runtime-config', (_req: Request, res: Response) => {
    const serverCfg = loadServerConfig();
    const rawCandidate = (
      serverCfg.webappUrl ||
      process.env.GAS_WEBAPP_URL ||
      process.env.VITE_GAS_WEBAPP_URL ||
      GLOBAL_GAS_CONFIG.WEBAPP_URL ||
      ''
    ).trim();

    const checked = rawCandidate ? validateGasUrl(rawCandidate) : { valid: false };
    const effectiveUrl = checked.valid ? (checked.normalizedUrl || rawCandidate) : '';
    const hasServerGasUrl = Boolean(effectiveUrl);

    const engsegRequired =
      String(process.env.ENGSEG_REQUIRED || process.env.VITE_ENGSEG_REQUIRED || '').toLowerCase() === 'true';
    const engsegEmail = (process.env.ENGSEG_ADMIN_EMAIL || '').trim();

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      cloudConfigured: hasServerGasUrl,
      webappUrl: effectiveUrl,
      apiToken: serverCfg.apiToken || process.env.DRIVE_API_SECRET || GLOBAL_GAS_CONFIG.API_TOKEN || '',
      engsegRequired,
      engsegEmail
    });
  });

  // Endpoints de persistência compartilhada da URL do Apps Script
  app.get('/api/server-config', (_req: Request, res: Response) => {
    const cfg = loadServerConfig();
    const candidate = (cfg.webappUrl || GLOBAL_GAS_CONFIG.WEBAPP_URL || '').trim();
    const checked = candidate ? validateGasUrl(candidate) : { valid: false };
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      webappUrl: checked.valid ? (checked.normalizedUrl || candidate) : '',
      apiToken: cfg.apiToken || GLOBAL_GAS_CONFIG.API_TOKEN || ''
    });
  });

  app.post('/api/server-config', (req: Request, res: Response) => {
    const { webappUrl, apiToken } = req.body || {};
    let cleanUrl = webappUrl !== undefined ? String(webappUrl).trim() : undefined;
    const cleanToken = apiToken !== undefined ? String(apiToken).trim() : undefined;

    if (cleanUrl !== undefined && cleanUrl !== '') {
      const check = validateGasUrl(cleanUrl);
      if (!check.valid) {
        return res.status(400).json({
          status: 'error',
          message: check.error || 'URL do Web App inválida.'
        });
      }
      cleanUrl = check.normalizedUrl || cleanUrl;
    }

    saveServerConfig({
      ...(cleanUrl !== undefined ? { webappUrl: cleanUrl } : {}),
      ...(cleanToken !== undefined ? { apiToken: cleanToken } : {})
    });

    try {
      const currentCfg = loadServerConfig();
      const finalUrl = currentCfg.webappUrl || '';
      const finalToken = currentCfg.apiToken || '';
      const gasConfigContent = `/**
 * Configuração Global do Google Apps Script (DADOS DRIVE v2.0)
 * Atualizado automaticamente pelo sistema ao salvar ou testar conexão (Ping).
 */
export const GLOBAL_GAS_CONFIG = {
  WEBAPP_URL: '${finalUrl}',
  API_TOKEN: '${finalToken}'
};
`;
      const configFilePath = path.join(__dirname, 'src', 'config', 'gasConfig.ts');
      fs.writeFileSync(configFilePath, gasConfigContent, 'utf-8');
    } catch (e) {
      console.warn('Não foi possível atualizar gasConfig.ts automaticamente:', e);
    }

    res.json({ status: 'success', message: 'Configuração salva e embutida no sistema com sucesso.' });
  });

  // Proxy Anti-CORS / Anti-Iframe para Google Apps Script (DADOS DRIVE v2.0)
  app.all('/api/drive-proxy', async (req: Request, res: Response) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55000);

    try {
      const queryParams = (req.query || {}) as Record<string, unknown>;
      const bodyParams = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const params = { ...queryParams, ...bodyParams };

      const serverCfg = loadServerConfig();
      const envTargetUrl = (
        serverCfg.webappUrl ||
        process.env.GAS_WEBAPP_URL ||
        process.env.VITE_GAS_WEBAPP_URL ||
        GLOBAL_GAS_CONFIG.WEBAPP_URL ||
        ''
      ).trim();
      const rawTargetUrl = String(params.targetUrl || envTargetUrl || '').trim();
      const action = typeof params.action === 'string' && params.action.trim()
        ? params.action.trim()
        : 'save';

      if (!rawTargetUrl) {
        clearTimeout(timeout);
        return res.status(400).json({
          status: 'error',
          statusCode: 400,
          message: 'URL do Web App ausente.'
        });
      }

      const gasValidation = validateGasUrl(rawTargetUrl);
      if (!gasValidation.valid) {
        clearTimeout(timeout);
        return res.status(400).json({
          status: 'error',
          statusCode: 400,
          message: gasValidation.error
        });
      }
      const targetUrl = gasValidation.normalizedUrl || rawTargetUrl;

      const authHeader = typeof req.headers.authorization === 'string'
        ? req.headers.authorization.replace(/^Bearer\s+/i, '').trim()
        : '';

      const effectiveToken = String(
        params.apiToken ||
        params.token ||
        authHeader ||
        process.env.DRIVE_API_SECRET ||
        GLOBAL_GAS_CONFIG.API_TOKEN ||
        ''
      ).trim();

      let fetchUrl = targetUrl;
      const fetchOptions: RequestInit = {
        redirect: 'follow',
        signal: controller.signal
      };

      if (GET_ACTIONS.has(action)) {
        const urlObj = new URL(targetUrl);
        urlObj.searchParams.set('action', action);
        if (effectiveToken) {
          urlObj.searchParams.set('token', effectiveToken);
        }
        if (typeof params.fileName === 'string' && params.fileName) {
          urlObj.searchParams.set('fileName', params.fileName);
        }
        if (typeof params.slug === 'string' && params.slug) {
          urlObj.searchParams.set('slug', params.slug);
        }
        if (params.nocache) {
          urlObj.searchParams.set('nocache', '1');
        }
        urlObj.searchParams.set('t', Date.now().toString());

        fetchUrl = urlObj.toString();
        fetchOptions.method = 'GET';
        fetchOptions.headers = {
          Accept: 'application/json, text/plain, */*'
        };
      } else {
        fetchOptions.method = 'POST';
        fetchOptions.headers = {
          'Content-Type': 'text/plain;charset=utf-8',
          Accept: 'application/json, text/plain, */*'
        };

        const forwardPayload: Record<string, unknown> = {
          ...bodyParams,
          action
        };
        delete forwardPayload.targetUrl;
        delete forwardPayload.apiToken;
        if (effectiveToken && !forwardPayload.token) {
          forwardPayload.token = effectiveToken;
        }

        fetchOptions.body = JSON.stringify(forwardPayload);
      }

      const response = await fetch(fetchUrl, fetchOptions);
      clearTimeout(timeout);

      const text = await response.text();
      const trimmed = text.trim();

      // Detecta resposta HTML (comum quando o Web App não está publicado como "Qualquer pessoa")
      if (trimmed.startsWith('<!DOCTYPE') || trimmed.startsWith('<html') || trimmed.startsWith('<HTML')) {
        return res.status(502).json({
          status: 'error',
          statusCode: 502,
          message: 'O Google Apps Script retornou uma página HTML em vez de JSON. Verifique em "Implantar > Gerenciar implantações" se está publicado como "App da Web", Executar como: "Eu" e Quem tem acesso: "Qualquer pessoa".'
        });
      }

      if (trimmed.includes('A server error has occurred') || trimmed.includes('server error')) {
        return res.status(502).json({
          status: 'error',
          statusCode: 502,
          message:
            'O Google Apps Script retornou "A server error has occurred". Causas mais comuns: (1) Após colar/editar o Code.gs, você precisa publicar uma NOVA VERSÃO em Implantar > Gerenciar implantações > Editar > Versão: Nova versão > Implantar; (2) Confirme "Executar como: Eu" e "Quem tem acesso: Qualquer pessoa"; (3) Confirme se a URL termina em "/exec" e não possui "/u/1/" ou "/dev".'
        });
      }

      try {
        const parsed = JSON.parse(text);
        const httpStatus =
          typeof parsed.statusCode === 'number' && parsed.statusCode >= 400 && parsed.statusCode < 600
            ? parsed.statusCode
            : response.ok
              ? 200
              : response.status;

        return res.status(httpStatus).json(parsed);
      } catch {
        return res.status(response.ok ? 200 : response.status).json({
          status: response.ok ? 'success' : 'error',
          raw: text
        });
      }
    } catch (err: any) {
      clearTimeout(timeout);
      const isTimeout = err?.name === 'AbortError';
      return res.status(isTimeout ? 504 : 500).json({
        status: 'error',
        statusCode: isTimeout ? 504 : 500,
        message: isTimeout
          ? 'Tempo limite excedido (35s) ao aguardar resposta do Google Apps Script.'
          : err?.message || 'Erro interno no proxy do Google Drive.'
      });
    }
  });

  app.use((req: Request, res: Response, next) => {
    const reqPath = (req.path || '/').toLowerCase();
    const isControlFile =
      reqPath === '/' ||
      reqPath === '/index.html' ||
      reqPath === '/sw.js' ||
      reqPath === '/registersw.js' ||
      reqPath === '/manifest.webmanifest' ||
      reqPath === '/version.json' ||
      /^\/workbox-[^/]+\.js$/.test(reqPath);
    const isHtmlRoute =
      req.method === 'GET' &&
      !reqPath.startsWith('/api/') &&
      !reqPath.startsWith('/assets/') &&
      !reqPath.startsWith('/@') &&
      !/\.[a-z0-9]{1,10}$/i.test(reqPath);

    if (isControlFile || isHtmlRoute) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer }
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath).toLowerCase();
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registersw.js' ||
            base === 'manifest.webmanifest' ||
            base === 'version.json' ||
            base.startsWith('workbox-')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        }
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[Agenda Ativa] Servidor ativo em http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Falha ao iniciar o servidor Agenda Ativa:', err);
  process.exit(1);
});
