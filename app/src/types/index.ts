// 模板相关类型定义

export interface Placeholder {
  name: string;
  type: string;
  count: number;
}

/** 合并占位符组：多个空白单元格合并为一个填写字段 */
export interface MergeGroup {
  id: string;            // 唯一标识
  name: string;          // 显示名称
  members: string[];     // 成员占位符名称列表（cell_001, cell_002, ...）
}

export interface TableInfo {
  key: string;              // 路径键: "0", "0.0", "1", "1.0"
  index: number;            // 显示索引（从1开始）
  depth: number;            // 嵌套深度 0=顶层 1=一层嵌套
  parentKey: string | null; // 父表格 key
  childKeys: string[];      // 子表格 key 列表
  hasNested: boolean;
  placeholderCount: number;
  placeholders: string[];
  columns: string[];        // 推断的列名
  rowCount: number;         // 检测到的行数
}

export interface Template {
  id: string;
  name: string;
  fileName?: string;
  html?: string;  // 已废弃，前端改用 docx-preview
  placeholders: Placeholder[];
  tableInfo: TableInfo[];
  uploadTime: string;
  warnings?: string[];
  size?: number;
  placeholdersConfirmed?: boolean;  // 是否已确认占位符
  mergeGroups?: MergeGroup[];       // 合并占位符组
}

export interface TemplateSummary {
  id: string;
  name: string;
  placeholderCount: number;
  tableCount: number;
  uploadTime: string;
  lastUsedTime: string | null;
  useCount: number;
  pinned: boolean;
  size: number;
}

/** 模板列表排序方式 */
export type TemplateSortBy = 'uploadTime' | 'name' | 'useCount' | 'lastUsedTime';

/** 排序方向 */
export type SortOrder = 'asc' | 'desc';

export interface FillData {
  [key: string]: string;
}

export interface TableRowData {
  [column: string]: string;
}

export interface TableFillData {
  [tableKey: string]: TableRowData[];
}

export interface ExportResult {
  success: boolean;
  downloadUrl?: string;
  filledHtml?: string;
  outputPath?: string;
  error?: string;
  validation?: {
    valid: boolean;
    warnings: string[];
    errors: string[];
  };
  exportHistory?: {
    time: string;
    fileName: string;
    fieldCount: number;
    tableRowCount: number;
  }[];
}

// 应用路由页面
export type AppPage = 'home' | 'upload' | 'editor' | 'library';

// ===== 认证相关类型 =====

export interface User {
  id: string;
  username: string;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  loading: boolean;
  error: string | null;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  success: boolean;
  token: string;
  user: User;
}
