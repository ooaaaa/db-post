/**
 * localStorage 存储层
 * 所有连接配置、查询历史等都存在浏览器本地
 */

import type { DbType, SafeMode } from './adapters/types'

// 连接配置（name 作为唯一标识）
export interface Connection {
  id: string;        // 唯一标识，使用 name
  name: string;      // 连接名称，限制 30 字符
  dbType: DbType;    // 数据库类型
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  color?: string;
  createdAt: number;
  folderId?: string; // 所属目录 ID，undefined 表示根级
  sortOrder?: number; // 排序序号
  safeMode?: SafeMode; // 安全模式
  // MySQL 特有
  charset?: string;
  // SQLite 特有
  path?: string;
  mode?: 'readonly' | 'readwrite' | 'memory';
  // MSSQL 特有
  encrypt?: boolean;
  trustServerCertificate?: boolean;
  instanceName?: string;
  // Oracle 特有
  sid?: string;
  serviceName?: string;
  connectString?: string;
}

// 目录（文件夹）
export interface Folder {
  id: string;
  name: string;
  parentId?: string; // 父目录 ID，undefined 表示根级
  sortOrder: number;
  collapsed?: boolean;
  createdAt: number;
}

// 查询历史
export interface QueryHistory {
  id: string;
  connId: string;
  sql: string;
  duration: number;
  rowCount: number;
  error?: string;
  timestamp: number;
}

// 收藏的 SQL
export interface FavoriteSql {
  id: string;
  name: string;      // 收藏名称
  sql: string;       // SQL 内容
  connId?: string;   // 关联连接（可选）
  createdAt: number;
}

const KEYS = {
  connections: 'dbx:connections',
  folders: 'dbx:folders',
  history: 'dbx:history',
  favorites: 'dbx:favorites',
  sidebarPrefs: 'dbx:sidebar-prefs',
  editorPrefix: 'dbx:editor:',
  queryTabs: 'dbx:query-tabs',
} as const;

// 生成唯一 ID
function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// 连接名称最大长度
export const MAX_CONNECTION_NAME_LENGTH = 30;

// 校验连接名称
export function validateConnectionName(name: string, excludeId?: string): { valid: boolean; error?: string } {
  const trimmed = name.trim();
  
  if (!trimmed) {
    return { valid: false, error: '连接名称不能为空' };
  }
  
  if (trimmed.length > MAX_CONNECTION_NAME_LENGTH) {
    return { valid: false, error: `连接名称不能超过 ${MAX_CONNECTION_NAME_LENGTH} 个字符` };
  }
  
  // 检查名称唯一性
  const conns = getConnections();
  const exists = conns.some((c) => c.name === trimmed && c.id !== excludeId);
  if (exists) {
    return { valid: false, error: '连接名称已存在' };
  }
  
  return { valid: true };
}

// ===== 连接管理 =====

export function getConnections(): Connection[] {
  const raw = localStorage.getItem(KEYS.connections);
  return raw ? JSON.parse(raw) : [];
}

export function saveConnections(conns: Connection[]): void {
  localStorage.setItem(KEYS.connections, JSON.stringify(conns));
}

export function addConnection(data: Omit<Connection, 'id' | 'createdAt'>): Connection | null {
  const validation = validateConnectionName(data.name);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  
  const name = data.name.trim();
  // 使用 name 作为 id
  const conn: Connection = { ...data, name, id: name, createdAt: Date.now() };
  const conns = getConnections();
  conns.push(conn);
  saveConnections(conns);
  return conn;
}

export function updateConnection(id: string, data: Partial<Connection>): void {
  const conns = getConnections();
  const idx = conns.findIndex((c) => c.id === id);
  if (idx >= 0) {
    // 如果更新了 name，需要同步更新 id
    if (data.name) {
      const validation = validateConnectionName(data.name, id);
      if (!validation.valid) {
        throw new Error(validation.error);
      }
      data.name = data.name.trim();
      data.id = data.name;  // id 跟随 name
    }
    conns[idx] = { ...conns[idx], ...data };
    saveConnections(conns);
  }
}

export function deleteConnection(id: string): void {
  const conns = getConnections().filter((c) => c.id !== id);
  saveConnections(conns);
}

// ===== 目录管理 =====

export const MAX_FOLDER_NAME_LENGTH = 30;

export function getFolders(): Folder[] {
  const raw = localStorage.getItem(KEYS.folders);
  return raw ? JSON.parse(raw) : [];
}

export function saveFolders(folders: Folder[]): void {
  localStorage.setItem(KEYS.folders, JSON.stringify(folders));
}

export function addFolder(name: string, parentId?: string): Folder {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('目录名称不能为空');
  if (trimmed.length > MAX_FOLDER_NAME_LENGTH) {
    throw new Error(`目录名称不能超过 ${MAX_FOLDER_NAME_LENGTH} 个字符`);
  }

  const folders = getFolders();
  // 同级目录名称不能重复
  const siblings = folders.filter((f) => f.parentId === parentId);
  if (siblings.some((f) => f.name === trimmed)) {
    throw new Error('同级目录下已存在同名目录');
  }

  const maxOrder = siblings.reduce((max, f) => Math.max(max, f.sortOrder), -1);
  const folder: Folder = {
    id: generateId(),
    name: trimmed,
    parentId,
    sortOrder: maxOrder + 1,
    createdAt: Date.now(),
  };
  folders.push(folder);
  saveFolders(folders);
  return folder;
}

export function updateFolder(id: string, data: Partial<Pick<Folder, 'name' | 'parentId' | 'sortOrder' | 'collapsed'>>): void {
  const folders = getFolders();
  const idx = folders.findIndex((f) => f.id === id);
  if (idx < 0) return;

  if (data.name !== undefined) {
    const trimmed = data.name.trim();
    if (!trimmed) throw new Error('目录名称不能为空');
    if (trimmed.length > MAX_FOLDER_NAME_LENGTH) {
      throw new Error(`目录名称不能超过 ${MAX_FOLDER_NAME_LENGTH} 个字符`);
    }
    const parentId = data.parentId ?? folders[idx].parentId;
    const siblings = folders.filter((f) => f.parentId === parentId && f.id !== id);
    if (siblings.some((f) => f.name === trimmed)) {
      throw new Error('同级目录下已存在同名目录');
    }
    data.name = trimmed;
  }

  // 防止循环引用：不能将目录移动到自己的子目录下
  if (data.parentId !== undefined && data.parentId !== folders[idx].parentId) {
    if (isDescendant(folders, id, data.parentId)) {
      throw new Error('不能将目录移动到自己的子目录下');
    }
  }

  folders[idx] = { ...folders[idx], ...data };
  saveFolders(folders);
}

export function deleteFolder(id: string, recursive = true): void {
  const folders = getFolders();
  const conns = getConnections();

  if (recursive) {
    // 递归删除：目录、所有子目录、所有连接全部删除
    const toDelete = new Set<string>();
    const collect = (folderId: string) => {
      toDelete.add(folderId);
      folders.filter((f) => f.parentId === folderId).forEach((f) => collect(f.id));
    };
    collect(id);

    // 删除目录下所有连接
    const updatedConns = conns.filter((c) => !c.folderId || !toDelete.has(c.folderId));
    saveConnections(updatedConns);
    saveFolders(folders.filter((f) => !toDelete.has(f.id)));
  } else {
    // 仅删除当前目录，子目录和连接上移到父级
    const folder = folders.find((f) => f.id === id);
    if (!folder) return;

    const updatedFolders = folders
      .filter((f) => f.id !== id)
      .map((f) => f.parentId === id ? { ...f, parentId: folder.parentId } : f);
    const updatedConns = conns.map((c) =>
      c.folderId === id ? { ...c, folderId: folder.parentId } : c
    );
    saveFolders(updatedFolders);
    saveConnections(updatedConns);
  }
}

// 判断 targetId 是否是 folderId 的后代
function isDescendant(folders: Folder[], folderId: string, targetId: string | undefined): boolean {
  if (!targetId) return false;
  if (targetId === folderId) return true;
  const parent = folders.find((f) => f.id === targetId);
  if (!parent) return false;
  return isDescendant(folders, folderId, parent.parentId);
}

// 移动连接到目录
export function moveConnectionToFolder(connId: string, folderId: string | undefined): void {
  const conns = getConnections();
  const idx = conns.findIndex((c) => c.id === connId);
  if (idx < 0) return;
  conns[idx] = { ...conns[idx], folderId };
  saveConnections(conns);
}

// 更新排序
export function updateSortOrders(items: { id: string; type: 'folder' | 'connection'; sortOrder: number; parentId?: string }[]): void {
  const folders = getFolders();
  const conns = getConnections();

  for (const item of items) {
    if (item.type === 'folder') {
      const idx = folders.findIndex((f) => f.id === item.id);
      if (idx >= 0) {
        folders[idx] = { ...folders[idx], sortOrder: item.sortOrder, parentId: item.parentId };
      }
    } else {
      const idx = conns.findIndex((c) => c.id === item.id);
      if (idx >= 0) {
        conns[idx] = { ...conns[idx], sortOrder: item.sortOrder, folderId: item.parentId };
      }
    }
  }

  saveFolders(folders);
  saveConnections(conns);
}

// ===== 查询历史 =====

const MAX_HISTORY = 500;

export function getHistory(): QueryHistory[] {
  const raw = localStorage.getItem(KEYS.history);
  return raw ? JSON.parse(raw) : [];
}

export function addHistory(entry: Omit<QueryHistory, 'id' | 'timestamp'>): void {
  const history = getHistory();
  history.unshift({ ...entry, id: generateId(), timestamp: Date.now() });
  // 保留最近 200 条
  if (history.length > MAX_HISTORY) history.length = MAX_HISTORY;
  localStorage.setItem(KEYS.history, JSON.stringify(history));
}

export function clearHistory(): void {
  localStorage.removeItem(KEYS.history);
}

// ===== 收藏 SQL =====

export function getFavorites(): FavoriteSql[] {
  const raw = localStorage.getItem(KEYS.favorites);
  return raw ? JSON.parse(raw) : [];
}

export function addFavorite(data: Omit<FavoriteSql, 'id' | 'createdAt'>): FavoriteSql {
  const name = data.name.trim();
  if (!name) throw new Error('收藏名称不能为空');
  if (!data.sql.trim()) throw new Error('SQL 内容不能为空');

  const favorites = getFavorites();
  const favorite: FavoriteSql = { ...data, name, id: generateId(), createdAt: Date.now() };
  favorites.unshift(favorite);
  localStorage.setItem(KEYS.favorites, JSON.stringify(favorites));
  return favorite;
}

export function updateFavorite(id: string, data: Partial<Pick<FavoriteSql, 'name' | 'sql'>>): void {
  const favorites = getFavorites();
  const idx = favorites.findIndex((f) => f.id === id);
  if (idx >= 0) {
    favorites[idx] = { ...favorites[idx], ...data };
    localStorage.setItem(KEYS.favorites, JSON.stringify(favorites));
  }
}

export function deleteFavorite(id: string): void {
  const favorites = getFavorites().filter((f) => f.id !== id);
  localStorage.setItem(KEYS.favorites, JSON.stringify(favorites));
}

// ===== 编辑器状态持久化 =====

export interface EditorSaveData {
  content: string;
  savedAt: number;
  connectionId?: string;
}

export function saveEditorContent(tabId: string, content: string, connectionId?: string): void {
  const data: EditorSaveData = { content, savedAt: Date.now(), connectionId };
  localStorage.setItem(KEYS.editorPrefix + tabId, JSON.stringify(data));
}

export function getEditorContent(tabId: string): EditorSaveData | null {
  const raw = localStorage.getItem(KEYS.editorPrefix + tabId);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function removeEditorContent(tabId: string): void {
  localStorage.removeItem(KEYS.editorPrefix + tabId);
}

// 查询 Tab 状态持久化
export interface QueryTabState {
  tabs: { id: string; title: string; createdAt: number }[];
  activeTabId: string;
}

export function saveQueryTabs(state: QueryTabState): void {
  localStorage.setItem(KEYS.queryTabs, JSON.stringify(state));
}

export function getQueryTabs(): QueryTabState | null {
  const raw = localStorage.getItem(KEYS.queryTabs);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// ===== 侧边栏偏好 =====

import type { ViewMode, SortBy, ObjectType } from './postgres/object-types'

export interface SidebarPrefs {
  viewMode: ViewMode
  sortBy: SortBy
  filterTypes: ObjectType[]
  autoRefresh: boolean
  refreshInterval: number
  expandedPaths: string[]  // 展开的路径
}

const DEFAULT_SIDEBAR_PREFS: SidebarPrefs = {
  viewMode: 'layered',
  sortBy: 'name-asc',
  filterTypes: [],
  autoRefresh: true,
  refreshInterval: 30,
  expandedPaths: [],
}

export function getSidebarPrefs(): SidebarPrefs {
  const raw = localStorage.getItem(KEYS.sidebarPrefs)
  if (!raw) return { ...DEFAULT_SIDEBAR_PREFS }
  try {
    return { ...DEFAULT_SIDEBAR_PREFS, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_SIDEBAR_PREFS }
  }
}

export function saveSidebarPrefs(prefs: Partial<SidebarPrefs>): void {
  const current = getSidebarPrefs()
  localStorage.setItem(KEYS.sidebarPrefs, JSON.stringify({ ...current, ...prefs }))
}


// 工作台窗格布局偏好
export interface WorkspaceLayoutPrefs {
  sidebarSize: number
  sidebarCollapsed: boolean
  editorSize: number
  editorCollapsed: boolean
  resultCollapsed: boolean
}

const WORKSPACE_LAYOUT_KEY = 'dbx-workspace-layout'
const DEFAULT_WORKSPACE_LAYOUT: WorkspaceLayoutPrefs = {
  sidebarSize: 240,
  sidebarCollapsed: false,
  editorSize: 192,
  editorCollapsed: false,
  resultCollapsed: false,
}

export function getWorkspaceLayoutPrefs(): WorkspaceLayoutPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_WORKSPACE_LAYOUT }
  const raw = localStorage.getItem(WORKSPACE_LAYOUT_KEY)
  if (!raw) return { ...DEFAULT_WORKSPACE_LAYOUT }
  try {
    return { ...DEFAULT_WORKSPACE_LAYOUT, ...JSON.parse(raw) }
  } catch {
    return { ...DEFAULT_WORKSPACE_LAYOUT }
  }
}

export function saveWorkspaceLayoutPrefs(prefs: Partial<WorkspaceLayoutPrefs>): void {
  if (typeof window === 'undefined') return
  const current = getWorkspaceLayoutPrefs()
  localStorage.setItem(WORKSPACE_LAYOUT_KEY, JSON.stringify({ ...current, ...prefs }))
}
