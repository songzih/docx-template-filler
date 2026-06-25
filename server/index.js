const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const cookieParser = require('cookie-parser');
const { v4: uuidv4 } = require('uuid');
const AdmZip = require('adm-zip');
const { detectPlaceholdersFromXml, detectTablesFromXml } = require('./placeholder-detector');
const db = require('./db');
const { generateDocxWithFidelity } = require('./docx-xml-processor');

const app = express();
const PORT = process.env.PORT || 3001;

// JWT 密钥（生产环境应使用环境变量）
const JWT_SECRET = process.env.JWT_SECRET || 'template-fill-app-secret-key-2026';
const JWT_EXPIRES_IN = '7d';

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cookieParser());

// ===== 生产环境：服务前端静态文件 =====
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction) {
  const frontendDist = path.join(__dirname, '..', 'app', 'dist');
  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    console.log('Serving frontend from:', frontendDist);
  }
}

// ===== 初始化数据库 =====
db.initDatabase();

// ===== 文件上传配置 =====
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (ext === '.docx') {
      cb(null, true);
    } else {
      cb(new Error('仅支持 .docx 格式文件'));
    }
  },
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

// ===== 认证中间件 =====

/**
 * JWT 认证中间件 — 从 Authorization Header 提取 token，验证后挂载 userId 到 req
 * 如果 token 无效或过期，返回 401
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: '未登录，请先登录' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    req.username = decoded.username;
    next();
  } catch (err) {
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
}

// ===== Auth 路由（无需认证） =====

// 登录
app.post('/api/auth/login', (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: '请输入用户名和密码' });
    }

    const user = db.findUserByUsername(username.trim());
    if (!user) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }

    if (!db.verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: '用户名或密码错误' });
    }

    const token = jwt.sign(
      { userId: user.id, username: user.username },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
      }
    });
  } catch (err) {
    console.error('登录失败:', err);
    res.status(500).json({ error: '登录失败: ' + err.message });
  }
});

// 获取当前用户信息
app.get('/api/auth/me', requireAuth, (req, res) => {
  const user = db.findUserById(req.userId);
  if (!user) {
    return res.status(404).json({ error: '用户不存在' });
  }
  res.json({ user });
});

// ===================== 模板 API 路由（以下均需认证） =====================

// 上传 .docx 模板文件
app.post('/api/templates/upload', requireAuth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: '请上传 .docx 文件' });
    }

    const filePath = req.file.path;
    const originalName = req.file.originalname.replace(/\.docx$/i, '');
    // 自定义名称优先，否则使用文件名
    const templateName = (req.body.name || originalName).trim();

    // 从 docx XML 中识别占位符
    let allPlaceholderList = [];
    try {
      const zip = new AdmZip(filePath);
      const zipEntries = zip.getEntries();
      let documentXml = '';
      for (const entry of zipEntries) {
        if (entry.entryName === 'word/document.xml') {
          documentXml = entry.getData().toString('utf8');
          break;
        }
      }
      if (documentXml) {
        allPlaceholderList = detectPlaceholdersFromXml(documentXml);
      }
    } catch (xmlErr) {
      console.warn('XML 占位符识别失败:', xmlErr.message);
      return res.status(500).json({ error: '无法识别文档中的占位符，请检查文档格式' });
    }

    // 从 docx XML 中识别表格结构
    let tableInfo = [];
    try {
      const zip = new AdmZip(filePath);
      const zipEntries = zip.getEntries();
      let documentXml = '';
      for (const entry of zipEntries) {
        if (entry.entryName === 'word/document.xml') {
          documentXml = entry.getData().toString('utf8');
          break;
        }
      }
      if (documentXml) {
        tableInfo = detectTablesFromXml(documentXml);
      }
    } catch (tblErr) {
      console.warn('XML 表格识别失败:', tblErr.message);
    }

    const templateId = uuidv4();
    const template = {
      id: templateId,
      userId: req.userId,
      name: templateName,
      fileName: req.file.originalname,
      filePath,
      placeholderCount: allPlaceholderList.length,
      tableCount: tableInfo.length,
      uploadTime: new Date().toISOString(),
      lastUsedTime: null,
      useCount: 0,
      pinned: false,
      size: req.file.size,
      placeholders: allPlaceholderList,
      tableInfo,
      mergeGroups: [],
      warnings: [],
      exportHistory: [],
      placeholdersConfirmed: false,
    };

    db.insertTemplate(template);

    res.json({
      success: true,
      template: {
        id: templateId,
        name: template.name,
        placeholders: allPlaceholderList,
        tableInfo,
        warnings: [],
        size: template.size,
      }
    });
  } catch (error) {
    console.error('上传处理失败:', error);
    res.status(500).json({ error: '文件处理失败: ' + error.message });
  }
});

// 获取模板列表
app.get('/api/templates', requireAuth, (req, res) => {
  const { sort = 'uploadTime', order = 'desc', search = '' } = req.query;
  const templates = db.getTemplatesByUser(req.userId, { sort, order, search });

  const list = templates.map(t => ({
    id: t.id,
    name: t.name,
    placeholderCount: t.placeholders.length,
    tableCount: t.tableInfo.length,
    uploadTime: t.uploadTime,
    lastUsedTime: t.lastUsedTime || null,
    useCount: t.useCount || 0,
    pinned: t.pinned || false,
    size: t.size || 0,
  }));

  // 排序：置顶优先
  list.sort((a, b) => {
    if (a.pinned && !b.pinned) return -1;
    if (!a.pinned && b.pinned) return 1;
    return 0;
  });

  // 非置顶项按 sort 字段排序
  const pinnedItems = list.filter(t => t.pinned);
  const normalItems = list.filter(t => !t.pinned);
  normalItems.sort((a, b) => {
    let valA, valB;
    switch (sort) {
      case 'name':
        valA = a.name.toLowerCase();
        valB = b.name.toLowerCase();
        return order === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      case 'useCount':
        valA = a.useCount || 0;
        valB = b.useCount || 0;
        break;
      case 'lastUsedTime':
        valA = a.lastUsedTime ? new Date(a.lastUsedTime).getTime() : 0;
        valB = b.lastUsedTime ? new Date(b.lastUsedTime).getTime() : 0;
        break;
      case 'uploadTime':
      default:
        valA = new Date(a.uploadTime).getTime();
        valB = new Date(b.uploadTime).getTime();
        break;
    }
    return order === 'asc' ? valA - valB : valB - valA;
  });

  res.json({ templates: [...pinnedItems, ...normalItems] });
});

// 获取模板原始 .docx 文件（用于预览）
app.get('/api/templates/:id/file', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }
  if (!template.filePath || !fs.existsSync(template.filePath)) {
    return res.status(404).json({ error: '原始文件不存在' });
  }
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(template.fileName)}"`);
  fs.createReadStream(template.filePath).pipe(res);
});

// 获取单个模板详情
app.get('/api/templates/:id', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }

  const normalizedTableInfo = normalizeTableInfo(template.tableInfo || []);
  
  res.json({
    template: {
      ...template,
      tableInfo: normalizedTableInfo,
      placeholdersConfirmed: template.placeholdersConfirmed || false,
      mergeGroups: template.mergeGroups || [],
    }
  });
});

// 删除模板
app.delete('/api/templates/:id', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }

  // 删除上传的文件
  try {
    if (fs.existsSync(template.filePath)) {
      fs.unlinkSync(template.filePath);
    }
  } catch (e) { /* ignore */ }

  db.deleteTemplate(req.params.id, req.userId);
  res.json({ success: true });
});

// 更新模板属性
app.patch('/api/templates/:id', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }

  const updates = {};
  if (typeof req.body.pinned === 'boolean') updates.pinned = req.body.pinned;
  if (typeof req.body.name === 'string' && req.body.name.trim().length > 0) {
    updates.name = req.body.name.trim();
  }

  const updated = db.updateTemplate(req.params.id, req.userId, updates);
  if (!updated) {
    return res.status(404).json({ error: '模板不存在' });
  }

  res.json({
    success: true,
    template: {
      id: updated.id,
      name: updated.name,
      pinned: updated.pinned,
      useCount: updated.useCount || 0,
      lastUsedTime: updated.lastUsedTime || null,
    }
  });
});

// 确认占位符
app.post('/api/templates/:id/confirm', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }

  const updates = {};
  if (Array.isArray(req.body.placeholders)) {
    updates.placeholders = req.body.placeholders;
  }
  updates.mergeGroups = Array.isArray(req.body.mergeGroups) ? req.body.mergeGroups : [];
  updates.placeholdersConfirmed = true;

  const updated = db.updateTemplate(req.params.id, req.userId, updates);
  if (!updated) {
    return res.status(404).json({ error: '模板不存在' });
  }

  res.json({
    success: true,
    template: {
      id: updated.id,
      name: updated.name,
      placeholders: updated.placeholders,
      tableInfo: normalizeTableInfo(updated.tableInfo || []),
      mergeGroups: updated.mergeGroups,
      placeholdersConfirmed: true,
      warnings: updated.warnings || [],
      size: updated.size || 0,
    }
  });
});

// 导出填充后的文档
app.post('/api/templates/:id/export', requireAuth, async (req, res) => {
  try {
    const template = db.getTemplateById(req.params.id, req.userId);
    if (!template) {
      return res.status(404).json({ error: '模板不存在' });
    }

    const { fields, tableData } = req.body;

    // 导出前校验
    const validation = validateExport(template, fields, tableData);

    // 规范化表格数据
    const normalizedTableInfo = normalizeTableInfo(template.tableInfo || []);
    const normalizedTableData = normalizeTableDataKeys(tableData || {}, normalizedTableInfo);

    // 使用 XML 直接替换（格式保真）
    const outputPath = generateDocxWithFidelity(
      template.filePath,
      fields || {},
      normalizedTableData,
      normalizedTableInfo
    );

    // 记录导出历史与使用统计
    const exportHistory = template.exportHistory || [];
    exportHistory.push({
      time: new Date().toISOString(),
      fileName: path.basename(outputPath),
      fieldCount: Object.keys(fields || {}).length,
      tableRowCount: Object.values(normalizedTableData).reduce((sum, rows) => sum + rows.length, 0),
    });

    db.updateTemplate(req.params.id, req.userId, {
      exportHistory,
      lastUsedTime: new Date().toISOString(),
      useCount: (template.useCount || 0) + 1,
    });

    res.json({
      success: true,
      downloadUrl: `/api/download/${path.basename(outputPath)}`,
      filledHtml: '',
      outputPath,
      validation: validation || { valid: true, warnings: [], errors: [] },
      exportHistory: exportHistory.slice(-10),
    });
  } catch (error) {
    console.error('导出失败:', error);
    res.status(500).json({ error: '导出失败: ' + error.message });
  }
});

// 文件下载
app.get('/api/download/:filename', (req, res) => {
  const filePath = path.join(__dirname, 'outputs', req.params.filename);
  if (fs.existsSync(filePath)) {
    res.download(filePath);
  } else {
    res.status(404).json({ error: '文件不存在' });
  }
});

// 获取模板导出历史
app.get('/api/templates/:id/export-history', requireAuth, (req, res) => {
  const template = db.getTemplateById(req.params.id, req.userId);
  if (!template) {
    return res.status(404).json({ error: '模板不存在' });
  }
  res.json({
    success: true,
    history: template.exportHistory || [],
  });
});

// 静态文件服务（生产环境）
app.use(express.static(path.join(__dirname, '..', 'app', 'dist')));

// SPA fallback
app.get('*', (req, res) => {
  if (!req.path.startsWith('/api')) {
    res.sendFile(path.join(__dirname, '..', 'app', 'dist', 'index.html'));
  }
});

// ===== 工具函数 =====

/**
 * 将旧格式 tableInfo 迁移到新格式
 */
function normalizeTableInfo(tableInfo) {
  if (!tableInfo || tableInfo.length === 0) return [];
  if (tableInfo[0].key !== undefined) return tableInfo;

  return tableInfo.map((t, i) => ({
    key: String(i),
    index: t.index || (i + 1),
    depth: 0,
    parentKey: null,
    childKeys: [],
    hasNested: t.hasNested || false,
    placeholderCount: t.placeholderCount || 0,
    placeholders: t.placeholders || [],
    columns: t.placeholders || [],
    rowCount: 2,
  }));
}

/**
 * 转换 tableData 中的旧格式 key
 */
function normalizeTableDataKeys(tableData, tableInfo) {
  if (!tableData) return {};
  const lookup = {};
  for (const ti of tableInfo) {
    lookup[ti.key] = ti;
    lookup['table_' + ti.key] = ti;
  }
  const result = {};
  for (const [key, rows] of Object.entries(tableData)) {
    const ti = lookup[key];
    if (ti) {
      result[ti.key] = rows;
    } else {
      const oldMatch = key.match(/^table_(\d+)$/);
      if (oldMatch && lookup[oldMatch[1]]) {
        result[oldMatch[1]] = rows;
      } else {
        result[key] = rows;
      }
    }
  }
  return result;
}

const FORMAT_VALIDATORS = {
  date: /^(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?|\d{4}-\d{2}-\d{2}|\d{4}\/\d{2}\/\d{2})$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  phone: /^1[3-9]\d{9}$|^(\d{3,4}-)?\d{7,8}$/,
  number: /^-?\d+(\.\d+)?$/,
  money: /^-?\d+(\.\d{1,2})?$/,
};

function validateExport(template, fields, tableData) {
  const warnings = [];
  const errors = [];

  const placeholders = template.placeholders || [];
  const emptyFields = [];
  placeholders.forEach(p => {
    const val = fields?.[p.name];
    if (!val || val.trim() === '') {
      emptyFields.push(p.name);
    }
  });
  if (emptyFields.length > 0) {
    warnings.push(`有 ${emptyFields.length} 个字段未填写：${emptyFields.slice(0, 5).join('、')}${emptyFields.length > 5 ? '...' : ''}`);
  }

  const tableInfo = normalizeTableInfo(template.tableInfo || []);
  const normalizedTableData = normalizeTableDataKeys(tableData || {}, tableInfo);
  const emptyTables = [];
  tableInfo.forEach(t => {
    const rows = normalizedTableData[t.key] || [];
    if (t.depth === 0 && rows.length === 0) {
      emptyTables.push(`表格 ${t.index}（${t.key}）`);
    }
  });
  if (emptyTables.length > 0) {
    warnings.push(`有 ${emptyTables.length} 个表格未添加数据：${emptyTables.join('、')}`);
  }

  const formatWarnings = [];
  placeholders.forEach(p => {
    const val = fields?.[p.name];
    if (!val || val.trim() === '') return;
    const fieldType = inferFieldType(p.name);
    const regex = FORMAT_VALIDATORS[fieldType];
    if (regex && !regex.test(val.trim())) {
      formatWarnings.push(`「${p.name}」格式可能不正确（期望：${fieldType}）`);
    }
  });
  if (formatWarnings.length > 0) {
    warnings.push(...formatWarnings.slice(0, 5));
    if (formatWarnings.length > 5) {
      warnings.push(`还有 ${formatWarnings.length - 5} 个字段格式需确认`);
    }
  }

  return { valid: errors.length === 0, warnings, errors };
}

function inferFieldType(name) {
  const lower = name.toLowerCase();
  const cn = name;
  if (/date|日期|时间|年.*月.*日|生日/.test(cn + lower)) return 'date';
  if (/金额|价格|费用|cost|price|amount|money|fee|工资|薪资|收入|支出|报销|单价|总计|合计/.test(cn + lower)) return 'money';
  if (/数量|编号|count|number|num|份数|件数|人数|天数|次数|序号|百分比|比例/.test(cn + lower)) return 'number';
  if (/email|邮箱|mail|e-mail/.test(cn + lower)) return 'email';
  if (/phone|电话|手机|tel|mobile|fax|传真|联系方式/.test(cn + lower)) return 'phone';
  return 'text';
}

// ===== SPA 回退（生产环境，必须在 app.listen 之前注册）=====
if (isProduction) {
  const frontendDist = path.join(__dirname, '..', 'app', 'dist', 'index.html');
  if (fs.existsSync(frontendDist)) {
    // 所有非 API 路由返回 index.html（支持前端路由）
    app.use((req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
        return next();
      }
      // 如果请求的是静态文件且存在，express.static 会处理
      // 这里只处理页面路由
      res.sendFile(frontendDist, (err) => {
        if (err) next();
      });
    });
    console.log('SPA fallback enabled for production');
  }
}

app.listen(PORT, () => {
  console.log(`模板填写服务已启动: http://localhost:${PORT}`);
});
