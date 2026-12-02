import { SheetDatabase } from '../types/database';

const LOCAL_BACKUP_PATH_KEY = 'AGENDA_ATIVA_LOCAL_BACKUP_PATH_V1';
const DEFAULT_WINDOWS_BACKUP_PATH = 'C:\\AgendaAtiva_Backup';
const IDB_NAME = 'agenda_ativa_local_fs_v1';
const IDB_STORE = 'handles';
const IDB_DIR_KEY = 'backup_dir_handle';

export type CheckpointSource = 'drive' | 'local_folder' | 'local_server';

export interface LocalCheckpointEntry {
  id: string;
  name: string;
  source: 'local_folder' | 'local_server';
  locationLabel: string;
  size: number;
  lastUpdated: number;
  isRoot?: boolean;
  downloadUrl?: string;
}

export interface LocalBackupSaveResult {
  checkpointName: string;
  folderSaved: boolean;
  folderName?: string;
  serverSaved: boolean;
  serverFolder?: string;
  filesWritten: string[];
  spreadsheetFileName: string;
  warning?: string;
}

export function getConfiguredLocalBackupPath(): string {
  if (typeof window === 'undefined') return DEFAULT_WINDOWS_BACKUP_PATH;
  try {
    return localStorage.getItem(LOCAL_BACKUP_PATH_KEY) || DEFAULT_WINDOWS_BACKUP_PATH;
  } catch {
    return DEFAULT_WINDOWS_BACKUP_PATH;
  }
}

export function setConfiguredLocalBackupPath(nextPath: string): string {
  const cleaned = (nextPath || '').trim() || DEFAULT_WINDOWS_BACKUP_PATH;
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(LOCAL_BACKUP_PATH_KEY, cleaned);
    } catch {
      // ignore
    }
  }
  return cleaned;
}

export function isFileSystemPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

// --- IndexedDB para persistir permissão da pasta C:\ selecionada no navegador ---
function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB.'));
  });
}

async function saveDirHandle(handle: any): Promise<void> {
  const db = await openHandleDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, IDB_DIR_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Erro ao salvar handle da pasta.'));
  });
}

export async function getSavedDirHandle(): Promise<any | null> {
  try {
    const db = await openHandleDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_DIR_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearSavedDirHandle(): Promise<void> {
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

async function ensureDirPermission(handle: any, promptIfNeeded: boolean): Promise<boolean> {
  if (!handle) return false;
  try {
    if (typeof handle.queryPermission === 'function') {
      const status = await handle.queryPermission({ mode: 'readwrite' });
      if (status === 'granted') return true;
    }
    if (promptIfNeeded && typeof handle.requestPermission === 'function') {
      const req = await handle.requestPermission({ mode: 'readwrite' });
      return req === 'granted';
    }
  } catch {
    return false;
  }
  return false;
}

export async function connectLocalDirectoryPicker(): Promise<{
  connected: boolean;
  directoryName?: string;
  error?: string;
  iframeBlocked?: boolean;
}> {
  if (!isFileSystemPickerSupported()) {
    return {
      connected: false,
      error: 'Seu navegador não suporta seleção direta de pasta local. Os backups continuarão sendo salvos automaticamente na pasta local do servidor.'
    };
  }

  try {
    const handle = await (window as any).showDirectoryPicker({
      id: 'agenda_ativa_backup',
      mode: 'readwrite',
      startIn: 'documents'
    });
    if (!handle) {
      return { connected: false, error: 'Nenhuma pasta selecionada.' };
    }
    await saveDirHandle(handle);
    return {
      connected: true,
      directoryName: handle.name || getConfiguredLocalBackupPath()
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return { connected: false, error: 'Seleção de pasta cancelada.' };
    }
    const isIframeBlock =
      err?.name === 'SecurityError' ||
      String(err?.message || '').toLowerCase().includes('cross origin') ||
      String(err?.message || '').toLowerCase().includes('sub frame');
    return {
      connected: false,
      iframeBlocked: isIframeBlock,
      error: isIframeBlock
        ? 'O navegador bloqueou o seletor de pasta dentro do iframe integrado. Os backups e planilhas continuam sendo salvos na pasta local do servidor (/api/local-backup) e podem ser baixados em 1 clique.'
        : err?.message || 'Não foi possível conectar a pasta local.'
    };
  }
}

export async function getConnectedDirectoryInfo(): Promise<{ connected: boolean; name?: string }> {
  const handle = await getSavedDirHandle();
  if (!handle) return { connected: false };
  const ok = await ensureDirPermission(handle, false);
  if (!ok) {
    return { connected: false, name: handle.name };
  }
  return { connected: true, name: handle.name };
}

// --- Serialização de Planilhas (.CSV e .XLS SpreadsheetML Multi-Abas) ---
function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '""';
  const raw = Array.isArray(val) || typeof val === 'object' ? JSON.stringify(val) : String(val);
  return `"${raw.replace(/"/g, '""')}"`;
}

function arrayToCsv(headers: string[], rows: Record<string, any>[]): string {
  const lines = [headers.map(h => escapeCsvCell(h)).join(';')];
  for (const row of rows) {
    lines.push(headers.map(h => escapeCsvCell(row?.[h] ?? '')).join(';'));
  }
  return '\uFEFF' + lines.join('\r\n');
}

function escapeXml(str: unknown): string {
  const s = str === null || str === undefined
    ? ''
    : Array.isArray(str) || typeof str === 'object'
      ? JSON.stringify(str)
      : String(str);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeDbForSpreadsheet(db: SheetDatabase) {
  const safeUsers = (db.usuarios || []).map(({ senha: _omit, ...rest }) => rest);
  return {
    CONFIG: db.config || [],
    USUARIOS: safeUsers,
    EVENTOS: db.eventos || [],
    HORARIOS: db.horarios || [],
    BLOQUEIOS: db.bloqueios || [],
    AGENDAMENTOS: db.agendamentos || [],
    LEADS: db.leads || [],
    CAMPOS_FORMULARIO: db.campos_formulario || [],
    RESPOSTAS: db.respostas || [],
    CRM: db.crm || [],
    HISTORICO_CRM: db.historico_crm || [],
    TAREFAS: db.tarefas || [],
    METAS: db.metas || [],
    LOGS: (db.logs || []).slice(0, 500)
  };
}

export function buildSpreadsheetXmlWorkbook(db: SheetDatabase): string {
  const sheets = sanitizeDbForSpreadsheet(db);
  const worksheetsXml = Object.entries(sheets)
    .map(([sheetName, rows]) => {
      const list = Array.isArray(rows) ? rows : [];
      const keySet = new Set<string>();
      for (const r of list) {
        if (r && typeof r === 'object') {
          Object.keys(r).forEach((k) => keySet.add(k));
        }
      }
      const headers = Array.from(keySet);
      const headerRow = headers.length > 0
        ? `<Row>${headers.map(h => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`).join('')}</Row>`
        : '<Row><Cell><Data ss:Type="String">Vazio</Data></Cell></Row>';

      const dataRows = list
        .map((row: any) => {
          const cells = headers
            .map((h) => {
              const v = row?.[h];
              if (typeof v === 'number' && Number.isFinite(v)) {
                return `<Cell><Data ss:Type="Number">${v}</Data></Cell>`;
              }
              return `<Cell><Data ss:Type="String">${escapeXml(v)}</Data></Cell>`;
            })
            .join('');
          return `<Row>${cells}</Row>`;
        })
        .join('');

      return `<Worksheet ss:Name="${escapeXml(sheetName.slice(0, 31))}"><Table>${headerRow}${dataRows}</Table></Worksheet>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header">
   <Font ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#EA580C" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 ${worksheetsXml}
</Workbook>`;
}

export function buildSpreadsheetsBundle(db: SheetDatabase): Record<string, string> {
  const safe = sanitizeDbForSpreadsheet(db);
  return {
    'AGENDA_ATIVA_COMPLETO.xls': buildSpreadsheetXmlWorkbook(db),
    'leads.csv': arrayToCsv(
      ['id_lead', 'nome', 'whatsapp', 'email', 'local', 'empresa', 'cargo', 'status_cliente', 'origem_primeiro_evento', 'total_agendamentos', 'data_ultimo_agendamento', 'observacoes', 'excluido', 'criado_em'],
      safe.LEADS as any[]
    ),
    'agendamentos.csv': arrayToCsv(
      ['id_agendamento', 'protocolo', 'id_evento', 'id_lead', 'data_agendamento', 'hora_inicio', 'hora_fim', 'status', 'motivo_cancelamento', 'cancelado_em', 'criado_em'],
      safe.AGENDAMENTOS as any[]
    ),
    'eventos.csv': arrayToCsv(
      ['id_evento', 'slug', 'nome', 'produto_nome', 'produto_valor', 'capacidade_padrao', 'duracao_minutos', 'status', 'criado_em'],
      safe.EVENTOS as any[]
    ),
    'crm.csv': arrayToCsv(
      ['id_oportunidade', 'id_lead', 'id_agendamento_origem', 'titulo', 'estagio', 'sub_status', 'valor_estimado', 'valor_fechado', 'data_proximo_followup', 'criado_em'],
      safe.CRM as any[]
    ),
    'metas.csv': arrayToCsv(
      ['id_meta', 'responsavel_id', 'titulo', 'tipo', 'meta_alvo', 'valor_manual', 'periodo', 'criado_em'],
      safe.METAS as any[]
    )
  };
}

export function formatCheckpointTimestampFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = pad(date.getDate());
  const m = pad(date.getMonth() + 1);
  const y = date.getFullYear();
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `Checkpoint-${d}-${m}-${y}_${hh}-${mm}-${ss}.json`;
}

async function writeTextFileToDir(dirHandle: any, fileName: string, content: string): Promise<void> {
  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

export async function saveLocalBackupCheckpoint(
  db: SheetDatabase,
  options?: { checkpointName?: string; promptFolderPermission?: boolean }
): Promise<LocalBackupSaveResult> {
  const checkpointName = options?.checkpointName || formatCheckpointTimestampFileName();
  const rootJson = JSON.stringify(db, null, 2);
  const spreadsheets = buildSpreadsheetsBundle(db);
  const filesWritten: string[] = [];

  let folderSaved = false;
  let folderName: string | undefined;
  let warning: string | undefined;

  // 1. Tenta salvar diretamente na pasta C:\... conectada via File System Access API
  try {
    const dirHandle = await getSavedDirHandle();
    if (dirHandle) {
      const granted = await ensureDirPermission(dirHandle, Boolean(options?.promptFolderPermission));
      if (granted) {
        folderName = dirHandle.name;
        await writeTextFileToDir(dirHandle, 'database_root.json', rootJson);
        filesWritten.push('database_root.json');

        const ckDir = await dirHandle.getDirectoryHandle('Checkpoints', { create: true });
        await writeTextFileToDir(ckDir, checkpointName, rootJson);
        filesWritten.push(`Checkpoints/${checkpointName}`);

        const sheetsDir = await dirHandle.getDirectoryHandle('Planilhas', { create: true });
        for (const [sName, sContent] of Object.entries(spreadsheets)) {
          await writeTextFileToDir(sheetsDir, sName, sContent);
          filesWritten.push(`Planilhas/${sName}`);
        }
        folderSaved = true;
      } else {
        warning = 'Permissão pendente na pasta local selecionada; backup gravado na pasta do servidor.';
      }
    }
  } catch (err: any) {
    warning = err?.message || 'Não foi possível gravar na pasta do computador; backup mantido no servidor local.';
  }

  // 2. Sempre grava também na pasta local do servidor (/api/local-backup/save)
  let serverSaved = false;
  let serverFolder: string | undefined;
  try {
    const res = await fetch('/api/local-backup/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        checkpointName,
        database: db,
        spreadsheets
      })
    });
    if (res.ok) {
      const json = await res.json();
      serverSaved = Boolean(json.success);
      serverFolder = json.backupDir;
      if (Array.isArray(json.files) && filesWritten.length === 0) {
        filesWritten.push(...json.files);
      }
    }
  } catch (err: any) {
    warning = warning || err?.message || 'Erro ao salvar backup local no servidor.';
  }

  return {
    checkpointName,
    folderSaved,
    folderName,
    serverSaved,
    serverFolder,
    filesWritten,
    spreadsheetFileName: 'AGENDA_ATIVA_COMPLETO.xls',
    warning
  };
}

export async function listLocalCheckpoints(): Promise<{
  entries: LocalCheckpointEntry[];
  serverDir?: string;
  connectedDirName?: string;
}> {
  const entries: LocalCheckpointEntry[] = [];
  let serverDir: string | undefined;
  let connectedDirName: string | undefined;

  // 1. Checkpoints da pasta local conectada no Windows (C:\...)
  try {
    const dirHandle = await getSavedDirHandle();
    if (dirHandle && (await ensureDirPermission(dirHandle, false))) {
      connectedDirName = dirHandle.name;
      try {
        const rootHandle = await dirHandle.getFileHandle('database_root.json');
        const file = await rootHandle.getFile();
        entries.push({
          id: `folder::root::${file.name}`,
          name: file.name,
          source: 'local_folder',
          locationLabel: `${connectedDirName}`,
          size: file.size,
          lastUpdated: file.lastModified,
          isRoot: true
        });
      } catch {
        // sem root na pasta
      }

      try {
        const ckDir = await dirHandle.getDirectoryHandle('Checkpoints');
        for await (const [name, handle] of (ckDir as any).entries()) {
          if (handle.kind === 'file' && name.toLowerCase().endsWith('.json')) {
            const file = await handle.getFile();
            entries.push({
              id: `folder::ck::${name}`,
              name,
              source: 'local_folder',
              locationLabel: `${connectedDirName}\\Checkpoints`,
              size: file.size,
              lastUpdated: file.lastModified,
              isRoot: false
            });
          }
        }
      } catch {
        // pasta Checkpoints ainda não criada
      }
    }
  } catch {
    // ignore
  }

  // 2. Checkpoints da pasta local do servidor (/api/local-backup/list)
  try {
    const res = await fetch('/api/local-backup/list', { cache: 'no-store' });
    if (res.ok) {
      const json = await res.json();
      serverDir = json.backupDir;
      const list = Array.isArray(json.checkpoints) ? json.checkpoints : [];
      for (const item of list) {
        entries.push({
          id: `server::${item.isRoot ? 'root' : 'ck'}::${item.name}`,
          name: item.name,
          source: 'local_server',
          locationLabel: 'Pasta Local (Servidor)',
          size: Number(item.size) || 0,
          lastUpdated: Number(item.lastUpdated) || Date.now(),
          isRoot: Boolean(item.isRoot),
          downloadUrl: item.downloadUrl
        });
      }
    }
  } catch {
    // ignore
  }

  entries.sort((a, b) => b.lastUpdated - a.lastUpdated);
  return { entries, serverDir, connectedDirName };
}

export async function readLocalCheckpointDatabase(entry: LocalCheckpointEntry): Promise<SheetDatabase> {
  if (entry.source === 'local_folder') {
    const dirHandle = await getSavedDirHandle();
    if (!dirHandle || !(await ensureDirPermission(dirHandle, true))) {
      throw new Error('Pasta local no computador não autorizada ou desconectada.');
    }
    let fileHandle: any;
    if (entry.isRoot) {
      fileHandle = await dirHandle.getFileHandle(entry.name);
    } else {
      const ckDir = await dirHandle.getDirectoryHandle('Checkpoints');
      fileHandle = await ckDir.getFileHandle(entry.name);
    }
    const file = await fileHandle.getFile();
    const raw = await file.text();
    const parsed = JSON.parse(raw);
    return (parsed?.data && parsed.data.eventos ? parsed.data : parsed) as SheetDatabase;
  }

  const scope = entry.isRoot ? 'root' : 'checkpoints';
  const res = await fetch(`/api/local-backup/restore/${encodeURIComponent(scope)}/${encodeURIComponent(entry.name)}`, {
    cache: 'no-store'
  });
  const json = await res.json();
  if (!res.ok || !json.database) {
    throw new Error(json.message || 'Falha ao ler checkpoint local.');
  }
  return json.database as SheetDatabase;
}

export function triggerFileDownload(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
