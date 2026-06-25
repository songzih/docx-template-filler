import type { Template, TemplateSummary, ExportResult, TemplateSortBy, SortOrder, Placeholder, MergeGroup, User, LoginResponse } from '@/types';

const API_BASE = '/api';

// ===== 认证 Token 管理 =====

const TOKEN_KEY = 'template_fill_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}

// ===== 内部 fetch 包装：自动附加 Authorization Header =====

export async function authFetch(url: string, options: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return fetch(url, { ...options, headers });
}

// ===== 认证 API =====

export async function login(username: string, password: string): Promise<LoginResponse> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: '登录失败' }));
    throw new Error(err.error || '登录失败');
  }

  const data: LoginResponse = await res.json();
  setAuthToken(data.token);
  return data;
}

export async function getCurrentUser(): Promise<User | null> {
  const token = getAuthToken();
  if (!token) return null;

  try {
    const res = await authFetch(`${API_BASE}/auth/me`);
    if (!res.ok) {
      clearAuthToken();
      return null;
    }
    const data = await res.json();
    return data.user;
  } catch {
    clearAuthToken();
    return null;
  }
}

export function logout(): void {
  clearAuthToken();
}

// ===== 模板 API（所有请求通过 authFetch 自动附加 token） =====

export async function uploadTemplate(file: File, name?: string): Promise<Template> {
  const formData = new FormData();
  formData.append('file', file);
  if (name) {
    formData.append('name', name);
  }

  const res = await authFetch(`${API_BASE}/templates/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: '上传失败' }));
    throw new Error(err.error || '上传失败');
  }

  const data = await res.json();
  return data.template;
}

export interface GetTemplatesParams {
  sort?: TemplateSortBy;
  order?: SortOrder;
  search?: string;
}

export async function getTemplates(params: GetTemplatesParams = {}): Promise<TemplateSummary[]> {
  const searchParams = new URLSearchParams();
  if (params.sort) searchParams.set('sort', params.sort);
  if (params.order) searchParams.set('order', params.order);
  if (params.search) searchParams.set('search', params.search);
  const qs = searchParams.toString();
  const res = await authFetch(`${API_BASE}/templates${qs ? '?' + qs : ''}`);
  if (!res.ok) throw new Error('获取模板列表失败');
  const data = await res.json();
  return data.templates;
}

export async function getTemplate(id: string): Promise<Template> {
  const res = await authFetch(`${API_BASE}/templates/${id}`);
  if (!res.ok) throw new Error('获取模板失败');
  const data = await res.json();
  return data.template;
}

export async function deleteTemplate(id: string): Promise<void> {
  const res = await authFetch(`${API_BASE}/templates/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('删除模板失败');
}

export async function updateTemplate(
  id: string,
  data: { pinned?: boolean; name?: string }
): Promise<{ id: string; name: string; pinned: boolean; useCount: number; lastUsedTime: string | null }> {
  const res = await authFetch(`${API_BASE}/templates/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error('更新模板失败');
  return res.json().then(d => d.template);
}

export async function confirmPlaceholders(
  templateId: string,
  placeholders: Placeholder[],
  mergeGroups: MergeGroup[]
): Promise<Template> {
  const res = await authFetch(`${API_BASE}/templates/${templateId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ placeholders, mergeGroups }),
  });
  if (!res.ok) throw new Error('确认占位符失败');
  const data = await res.json();
  return data.template;
}

export async function exportDocument(
  templateId: string,
  fields: Record<string, string>,
  tableData: Record<string, Record<string, string>[]>
): Promise<ExportResult> {
  const res = await authFetch(`${API_BASE}/templates/${templateId}/export`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields, tableData }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: '导出失败' }));
    throw new Error(err.error || '导出失败');
  }

  return res.json();
}

export function getDownloadUrl(filename: string): string {
  return `${API_BASE}/download/${filename}`;
}

export interface ExportHistoryEntry {
  time: string;
  fileName: string;
  fieldCount: number;
  tableRowCount: number;
}

export async function getExportHistory(templateId: string): Promise<ExportHistoryEntry[]> {
  const res = await authFetch(`${API_BASE}/templates/${templateId}/export-history`);
  if (!res.ok) throw new Error('获取导出历史失败');
  const data = await res.json();
  return data.history || [];
}
