// db.js — SQLite 数据库模块
// 提供用户和模板的持久化存储

const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

const DB_PATH = path.join(__dirname, 'data.db');

let db;

/** 初始化数据库：创建表 + 种子默认用户 + 迁移模板数据 */
function initDatabase() {
  db = new Database(DB_PATH);

  // WAL 模式提升并发性能
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // 创建用户表
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // 创建模板表
  db.exec(`
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      placeholder_count INTEGER DEFAULT 0,
      table_count INTEGER DEFAULT 0,
      upload_time TEXT,
      last_used_time TEXT,
      use_count INTEGER DEFAULT 0,
      pinned INTEGER DEFAULT 0,
      size INTEGER DEFAULT 0,
      placeholders TEXT DEFAULT '[]',
      table_info TEXT DEFAULT '[]',
      merge_groups TEXT DEFAULT '[]',
      warnings TEXT DEFAULT '[]',
      export_history TEXT DEFAULT '[]',
      placeholders_confirmed INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  // 索引
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_templates_user_id ON templates(user_id);
    CREATE INDEX IF NOT EXISTS idx_templates_upload_time ON templates(upload_time);
  `);

  // 种子默认管理员账户
  seedDefaultUser();

  // 迁移旧 JSON 数据
  migrateFromJson();

  console.log('[db] 数据库初始化完成');
  return db;
}

/** 种子默认用户（仅当用户表为空时） */
function seedDefaultUser() {
  const count = db.prepare('SELECT COUNT(*) as cnt FROM users').get();
  if (count.cnt > 0) return;

  const id = uuidv4();
  const username = 'admin';
  const password = 'admin123';
  const hash = bcrypt.hashSync(password, 10);

  db.prepare('INSERT INTO users (id, username, password_hash) VALUES (?, ?, ?)').run(id, username, hash);
  console.log('[db] 默认管理员账户已创建: admin / admin123');
}

/** 从 templates.json 迁移旧数据到 SQLite */
function migrateFromJson() {
  const fs = require('fs');
  const jsonPath = path.join(__dirname, 'templates.json');

  if (!fs.existsSync(jsonPath)) return;

  // 检查是否已迁移（如果模板表已有数据则跳过）
  const existingCount = db.prepare('SELECT COUNT(*) as cnt FROM templates').get();
  if (existingCount.cnt > 0) return;

  try {
    const raw = fs.readFileSync(jsonPath, 'utf8');
    const templates = JSON.parse(raw);
    if (!Array.isArray(templates) || templates.length === 0) return;

    // 获取默认用户 ID
    const user = db.prepare('SELECT id FROM users LIMIT 1').get();
    if (!user) return;

    const insert = db.prepare(`
      INSERT INTO templates (id, user_id, name, file_name, file_path,
        placeholder_count, table_count, upload_time, last_used_time, use_count,
        pinned, size, placeholders, table_info, merge_groups, warnings,
        export_history, placeholders_confirmed)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertMany = db.transaction((items) => {
      for (const t of items) {
        insert.run(
          t.id,
          user.id,
          t.name || '未命名模板',
          t.fileName || '',
          t.filePath || '',
          t.placeholderCount || (t.placeholders ? t.placeholders.length : 0),
          t.tableCount || (t.tableInfo ? t.tableInfo.length : 0),
          t.uploadTime || null,
          t.lastUsedTime || null,
          t.useCount || 0,
          t.pinned ? 1 : 0,
          t.size || 0,
          JSON.stringify(t.placeholders || []),
          JSON.stringify(t.tableInfo || []),
          JSON.stringify(t.mergeGroups || []),
          JSON.stringify(t.warnings || []),
          JSON.stringify(t.exportHistory || []),
          t.placeholdersConfirmed ? 1 : 0
        );
      }
    });

    insertMany(templates);
    console.log(`[db] 已从 templates.json 迁移 ${templates.length} 条模板数据`);
  } catch (err) {
    console.error('[db] 迁移模板数据失败:', err.message);
  }
}

// ===== 用户操作 =====

/** 根据用户名查找用户 */
function findUserByUsername(username) {
  return db.prepare('SELECT * FROM users WHERE username = ?').get(username);
}

/** 根据 ID 查找用户 */
function findUserById(id) {
  return db.prepare('SELECT id, username, created_at FROM users WHERE id = ?').get(id);
}

/** 验证密码 */
function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

// ===== 模板操作 =====

/** 插入新模板 */
function insertTemplate(template) {
  const stmt = db.prepare(`
    INSERT INTO templates (id, user_id, name, file_name, file_path,
      placeholder_count, table_count, upload_time, last_used_time, use_count,
      pinned, size, placeholders, table_info, merge_groups, warnings,
      export_history, placeholders_confirmed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    template.id,
    template.userId,
    template.name,
    template.fileName || '',
    template.filePath || '',
    template.placeholderCount || 0,
    template.tableCount || 0,
    template.uploadTime || null,
    template.lastUsedTime || null,
    template.useCount || 0,
    template.pinned ? 1 : 0,
    template.size || 0,
    JSON.stringify(template.placeholders || []),
    JSON.stringify(template.tableInfo || []),
    JSON.stringify(template.mergeGroups || []),
    JSON.stringify(template.warnings || []),
    JSON.stringify(template.exportHistory || []),
    template.placeholdersConfirmed ? 1 : 0
  );
}

/** 获取用户的所有模板（支持排序和搜索） */
function getTemplatesByUser(userId, { sort = 'uploadTime', order = 'DESC', search = '' } = {}) {
  // 将前端排序参数映射到数据库列名
  const sortColumnMap = {
    'name': 'name',
    'uploadTime': 'upload_time',
    'useCount': 'use_count',
    'placeholderCount': 'placeholder_count',
  };
  const sortCol = sortColumnMap[sort] || 'upload_time';
  const sortDir = order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  let sql = `SELECT * FROM templates WHERE user_id = ?`;
  const params = [userId];

  if (search) {
    sql += ` AND name LIKE ?`;
    params.push(`%${search}%`);
  }

  sql += ` ORDER BY ${sortCol} ${sortDir}`;

  const rows = db.prepare(sql).all(...params);
  return rows.map(formatTemplate);
}

/** 根据 ID 获取模板（仅当属于指定用户） */
function getTemplateById(id, userId) {
  const row = db.prepare('SELECT * FROM templates WHERE id = ? AND user_id = ?').get(id, userId);
  return row ? formatTemplate(row) : null;
}

/** 根据 ID 无条件获取模板（用于下载文件等不需要用户过滤的场景） */
function getTemplateByIdAny(id) {
  const row = db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  return row ? formatTemplate(row) : null;
}

/** 更新模板 */
function updateTemplate(id, userId, updates) {
  // 只构建需要更新的字段
  const setClauses = [];
  const params = [];

  if (updates.name !== undefined) { setClauses.push('name = ?'); params.push(updates.name); }
  if (updates.pinned !== undefined) { setClauses.push('pinned = ?'); params.push(updates.pinned ? 1 : 0); }
  if (updates.useCount !== undefined) { setClauses.push('use_count = ?'); params.push(updates.useCount); }
  if (updates.lastUsedTime !== undefined) { setClauses.push('last_used_time = ?'); params.push(updates.lastUsedTime); }
  if (updates.placeholders !== undefined) { setClauses.push('placeholders = ?'); params.push(JSON.stringify(updates.placeholders)); }
  if (updates.tableInfo !== undefined) { setClauses.push('table_info = ?'); params.push(JSON.stringify(updates.tableInfo)); }
  if (updates.mergeGroups !== undefined) { setClauses.push('merge_groups = ?'); params.push(JSON.stringify(updates.mergeGroups)); }
  if (updates.warnings !== undefined) { setClauses.push('warnings = ?'); params.push(JSON.stringify(updates.warnings)); }
  if (updates.exportHistory !== undefined) { setClauses.push('export_history = ?'); params.push(JSON.stringify(updates.exportHistory)); }
  if (updates.placeholdersConfirmed !== undefined) { setClauses.push('placeholders_confirmed = ?'); params.push(updates.placeholdersConfirmed ? 1 : 0); }
  if (updates.filePath !== undefined) { setClauses.push('file_path = ?'); params.push(updates.filePath); }
  if (updates.fileName !== undefined) { setClauses.push('file_name = ?'); params.push(updates.fileName); }
  if (updates.placeholderCount !== undefined) { setClauses.push('placeholder_count = ?'); params.push(updates.placeholderCount); }
  if (updates.tableCount !== undefined) { setClauses.push('table_count = ?'); params.push(updates.tableCount); }
  if (updates.size !== undefined) { setClauses.push('size = ?'); params.push(updates.size); }

  if (setClauses.length === 0) return null;

  params.push(id);
  params.push(userId);

  db.prepare(`UPDATE templates SET ${setClauses.join(', ')} WHERE id = ? AND user_id = ?`).run(...params);
  return getTemplateById(id, userId);
}

/** 删除模板 */
function deleteTemplate(id, userId) {
  const result = db.prepare('DELETE FROM templates WHERE id = ? AND user_id = ?').run(id, userId);
  return result.changes > 0;
}

/** 将数据库行格式化为 API 响应对象（还原 JSON 字段） */
function formatTemplate(row) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    fileName: row.file_name,
    filePath: row.file_path,
    placeholderCount: row.placeholder_count,
    tableCount: row.table_count,
    uploadTime: row.upload_time,
    lastUsedTime: row.last_used_time,
    useCount: row.use_count,
    pinned: row.pinned === 1,
    size: row.size,
    placeholders: safeJsonParse(row.placeholders, []),
    tableInfo: safeJsonParse(row.table_info, []),
    mergeGroups: safeJsonParse(row.merge_groups, []),
    warnings: safeJsonParse(row.warnings, []),
    exportHistory: safeJsonParse(row.export_history, []),
    placeholdersConfirmed: row.placeholders_confirmed === 1,
  };
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

module.exports = {
  initDatabase,
  findUserByUsername,
  findUserById,
  verifyPassword,
  insertTemplate,
  getTemplatesByUser,
  getTemplateById,
  getTemplateByIdAny,
  updateTemplate,
  deleteTemplate,
};
