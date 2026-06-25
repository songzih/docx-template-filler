// placeholder-detector.js - 从 docx XML 中准确识别占位符
// 处理占位符被 Word 拆分到多个 <w:t> 标签的情况

const fs = require('fs');
const path = require('path');

/**
 * 从 docx 文件的 word/document.xml 中识别所有占位符
 * 处理跨 <w:t> 标签的占位符（Word 常见行为）
 * 
 * @param {string} xmlContent - word/document.xml 的内容
 * @returns {Array} 占位符列表 [{ name, type, count }]
 */
function detectPlaceholdersFromXml(xmlContent) {
  const placeholderMap = new Map();

  // 占位符模式定义
  const patterns = [
    { prefix: '{{', suffix: '}}', type: 'double-brace' },
    { prefix: '${', suffix: '}', type: 'dollar-brace' },
    { prefix: '【', suffix: '】', type: 'chinese-bracket' },
    { prefix: '__', suffix: '__', type: 'underscore' },
    { prefix: '<<', suffix: '>>', type: 'angle-brace' },
  ];

  // 策略：在 XML 中查找连续的 <w:t> 标签，拼接其文本，然后匹配占位符
  // 先收集所有 <w:t> 标签的文本内容和位置
  const tTagRegex = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g;
  const tTags = [];
  let match;
  while ((match = tTagRegex.exec(xmlContent)) !== null) {
    tTags.push({
      text: match[1] || '',
      start: match.index,
      end: match.index + match[0].length,
      fullMatch: match[0],
    });
  }

  // 拼接所有 <w:t> 文本，用于整体匹配
  const fullText = tTags.map(t => t.text).join('');

  // 用每种模式在完整文本中查找
  for (const { prefix, suffix, type } of patterns) {
    const regex = new RegExp(escapeRegex(prefix) + '([^' + escapeRegex(suffix[0]) + ']*?)' + escapeRegex(suffix), 'g');
    let m;
    while ((m = regex.exec(fullText)) !== null) {
      const name = m[1].trim();
      if (name && name.length <= 100) {
        if (!placeholderMap.has(name)) {
          placeholderMap.set(name, { name, type, count: 1 });
        } else {
          placeholderMap.get(name).count++;
        }
      }
    }
  }

  // 同时也在原始 XML 中直接查找（处理占位符未被拆分的情况）
  for (const { prefix, suffix, type } of patterns) {
    const directPattern = escapeRegex(prefix) + '[^<]{0,100}?' + escapeRegex(suffix);
    const regex = new RegExp(directPattern, 'g');
    let m;
    while ((m = regex.exec(xmlContent)) !== null) {
      const matched = m[0];
      const name = matched.substring(prefix.length, matched.length - suffix.length).trim();
      if (name && name.length <= 100 && !placeholderMap.has(name)) {
        placeholderMap.set(name, { name, type, count: 1 });
      }
    }
  }

  // 同时检测 {} 空占位符（常见于真实业务模板的空白填写位）
  const emptyBraces = detectEmptyBraces(xmlContent);

  // 检测文档中所有空白单元格（不区分表格层级，直接扫描整个文档）
  const emptyCells = detectEmptyCellsInDocument(xmlContent);

  // 合并所有结果，优先保留有名字的占位符
  const result = Array.from(placeholderMap.values());

  // 添加空白字段（去重：如果已有同名 placeholder 则跳过）
  for (const eb of emptyBraces) {
    if (!placeholderMap.has(eb.name)) {
      result.push(eb);
      placeholderMap.set(eb.name, eb); // 标记避免空白单元格重复
    }
  }

  // 添加空白单元格占位符
  for (const ec of emptyCells) {
    if (!placeholderMap.has(ec.name)) {
      result.push(ec);
      placeholderMap.set(ec.name, ec);
    }
  }

  return result;
}

/**
 * 检测 XML 中的 {} 空白填写字段
 * 为每个 {} 生成唯一占位符名称
 */
function detectEmptyBraces(xmlContent) {
  const results = [];
  const regex = /<w:t[^>]*>\{\}<\/w:t>/g;
  let match;
  let count = 1;
  while ((match = regex.exec(xmlContent)) !== null) {
    results.push({
      name: `empty_field_${String(count).padStart(3, '0')}`,
      type: 'empty-brace',
      count: 1,
    });
    count++;
  }
  return results;
}

/**
 * 从 docx XML 中识别表格结构（包括嵌套表格），构建完整层级树
 * @param {string} xmlContent - word/document.xml 的内容
 * @returns {Array} 表格信息列表（包含嵌套子表）
 */
function detectTablesFromXml(xmlContent) {
  const allTables = findAllTables(xmlContent);

  // 构建层级树：使用栈追踪父子关系
  const parentStack = []; // stack of { key, depth, ... }
  const result = [];
  let topLevelIdx = 0;

  for (const tblPos of allTables) {
    const tblXml = xmlContent.substring(tblPos.start, tblPos.end);

    // 弹栈：当前表格深度 <= 栈顶深度时弹出
    while (parentStack.length > 0 && parentStack[parentStack.length - 1].depth >= tblPos.depth) {
      parentStack.pop();
    }

    const parentInfo = parentStack.length > 0 ? parentStack[parentStack.length - 1] : null;

    // 生成 key
    let key;
    if (parentInfo) {
      // 嵌套表格：父key + "." + 子索引
      const siblingCount = parentInfo.children.length;
      key = parentInfo.key + '.' + siblingCount;
    } else {
      // 顶层表格
      key = String(topLevelIdx);
      topLevelIdx++;
    }

    // 提取占位符
    const placeholdersInTable = extractPlaceholdersFromXml(tblXml);

    // 提取列名（来自第一行）
    const columns = extractTableColumns(tblXml);

    // 统计行数
    const rowCount = countTableRows(tblXml);

    // 检查是否包含嵌套表格（跳过自身开标签）
    const firstTagEnd = tblXml.indexOf('>');
    const bodyXml = firstTagEnd > 0 ? tblXml.substring(firstTagEnd + 1) : tblXml;
    const hasNested = /<w:tbl[\s>]/.test(bodyXml);

    const tableEntry = {
      key,
      index: 0,  // 稍后统一编号
      depth: tblPos.depth,
      parentKey: parentInfo ? parentInfo.key : null,
      childKeys: [],
      hasNested,
      placeholderCount: placeholdersInTable.length,
      placeholders: placeholdersInTable,
      columns,
      rowCount,
    };

    // 更新父表子引用
    if (parentInfo) {
      parentInfo.children.push(tableEntry);
      parentInfo.entry.childKeys.push(key);
    }

    // 入栈
    parentStack.push({ key, depth: tblPos.depth, children: [], entry: tableEntry });

    result.push(tableEntry);
  }

  // 统一编号（按顺序 1-based）
  result.forEach((t, i) => { t.index = i + 1; });

  return result;
}

/**
 * 从表格 XML 片段中提取占位符
 */
function extractPlaceholdersFromXml(tblXml) {
  const placeholders = [];
  const phRegex = /\{\{([^}]+)\}\}|\$\{([^}]+)\}|【([^】]+)】|__([^_]+)__/g;
  let m;
  while ((m = phRegex.exec(tblXml)) !== null) {
    const name = m[1] || m[2] || m[3] || m[4];
    if (name && !placeholders.includes(name)) {
      placeholders.push(name);
    }
  }
  // {} 空占位符
  const emptyRegex = /<w:t[^>]*>\{\}<\/w:t>/g;
  let emptyMatch;
  let emptyCount = 1;
  while ((emptyMatch = emptyRegex.exec(tblXml)) !== null) {
    const name = 'empty_field_' + String(emptyCount).padStart(3, '0');
    if (!placeholders.includes(name)) {
      placeholders.push(name);
    }
    emptyCount++;
  }
  // 注意：空白单元格(cell_XXX)由 detectEmptyCellsInDocument 全局检测，不在此处重复检测
  return placeholders;
}

/**
 * 从表格 XML 中提取列名（第一行 <w:tr> 的 <w:t> 文本）
 */
function extractTableColumns(tblXml) {
  const columns = [];
  // 找到第一个 <w:tr>
  const firstRowMatch = tblXml.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/);
  if (firstRowMatch) {
    const rowXml = firstRowMatch[0];
    const cellRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
    let m;
    while ((m = cellRegex.exec(rowXml)) !== null) {
      const text = m[1].trim();
      if (text) {
        columns.push(text);
      }
    }
  }
  // 如果列名少于 2 列，用 position-based 列名
  if (columns.length < 2) {
    // 用占位符作为列名
    const phs = extractPlaceholdersFromXml(tblXml);
    if (phs.length > 0) return phs;
    // 回退：数 <w:tc>
    const tcCount = (tblXml.match(/<w:tc[\s>]/g) || []).length;
    const rowCount = countTableRows(tblXml);
    const colsPerRow = rowCount > 0 ? Math.max(1, Math.floor(tcCount / rowCount)) : 1;
    for (let i = 0; i < colsPerRow; i++) {
      columns.push('列' + (i + 1));
    }
  }
  return columns;
}

/**
 * 统计表格中的行数
 */
function countTableRows(tblXml) {
  const matches = tblXml.match(/<w:tr[\s>]/g);
  return matches ? matches.length : 0;
}

/**
 * 手动解析 XML 找出所有表格的起始和结束位置（支持嵌套）
 * 返回所有层级表格（depth 0 = 顶层，depth 1+ = 嵌套）
 */
function findAllTables(xmlContent) {
  const results = [];

  const openRegex = /<w:tbl[\s>]/g;
  const closeRegex = /<\/w:tbl>/g;

  const events = [];
  let m;

  while ((m = openRegex.exec(xmlContent)) !== null) {
    events.push({ pos: m.index, type: 'open' });
  }
  while ((m = closeRegex.exec(xmlContent)) !== null) {
    events.push({ pos: m.index + m[0].length, type: 'close' });
  }

  events.sort((a, b) => a.pos - b.pos);

  // 用栈匹配开闭标签，记录所有层级表格
  const stack = []; // stack of { startPos, depth }
  let currentDepth = 0;

  for (const evt of events) {
    if (evt.type === 'open') {
      stack.push({ startPos: evt.pos, depth: currentDepth });
      currentDepth++;
    } else {
      currentDepth--;
      if (stack.length > 0) {
        const opened = stack.pop();
        results.push({
          start: opened.startPos,
          end: evt.pos,
          depth: opened.depth,
        });
      }
    }
  }

  return results;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 检测文档中所有空白单元格
 * 使用栈匹配 <w:tc> 开闭标签，确保每个单元格只计数一次
 * 不区分表格层级，直接扫描整个文档
 *
 * 判定规则（与前端 markEmptyCellsInPreview 保持一致）：
 * - 单元格内无文本内容（所有 <w:t> 拼接后 trim 为空）
 * - 单元格内没有嵌套表格（不包含 <w:tbl>）
 * - 跳过垂直合并的延续单元格（vMerge continue）
 *
 * @param {string} xmlContent - word/document.xml 的内容
 * @returns {Array} [{ name, type: 'empty-cell', count: 1 }]
 */
function detectEmptyCellsInDocument(xmlContent) {
  const results = [];
  let counter = 1;

  // 使用栈匹配 <w:tc> 开闭标签，正确处理嵌套
  const openRegex = /<w:tc[\s>]/g;
  const closeRegex = /<\/w:tc>/g;
  const events = [];
  let m;

  while ((m = openRegex.exec(xmlContent)) !== null) {
    events.push({ pos: m.index, type: 'open' });
  }
  while ((m = closeRegex.exec(xmlContent)) !== null) {
    events.push({ pos: m.index, type: 'close' });
  }
  // 排序：按位置升序；同一位置时 close 排在 open 前面
  // （因为 </w:tc> 的起始位置可能等于下一个 <w:tc> 的起始位置减去 0，
  //   但更常见的是 </w:tc> 紧接 <w:tc>，close 的 m.index < open 的 m.index）
  events.sort((a, b) => {
    if (a.pos !== b.pos) return a.pos - b.pos;
    // 同位置：close 优先于 open，确保栈正确配对
    if (a.type === 'close' && b.type === 'open') return -1;
    if (a.type === 'open' && b.type === 'close') return 1;
    return 0;
  });

  const stack = [];
  for (const evt of events) {
    if (evt.type === 'open') {
      stack.push(evt.pos);
    } else {
      if (stack.length === 0) continue;
      const startPos = stack.pop();
      const cellXml = xmlContent.substring(startPos, evt.pos);

      // 跳过包含嵌套表格的单元格（与前端一致：td.querySelector('table') 跳过）
      if (/<w:tbl[\s>]/.test(cellXml)) continue;

      // 跳过垂直合并的延续单元格（vMerge continue）
      if (/<w:vMerge[^>]*\/>/.test(cellXml)) {
        const vmMatch = cellXml.match(/<w:vMerge([^>]*)\/>/);
        if (vmMatch) {
          const attrs = vmMatch[1] || '';
          const isRestart = /w:val\s*=\s*"restart"/i.test(attrs) || /val\s*=\s*"restart"/i.test(attrs);
          if (!isRestart) continue;
        }
      }

      // 提取单元格内所有 <w:t> 的文本
      const tRegex = /<w:t[^>]*>([^<]*)<\/w:t>/g;
      let tMatch;
      let cellText = '';
      while ((tMatch = tRegex.exec(cellXml)) !== null) {
        cellText += (tMatch[1] || '');
      }

      // 空白单元格（无文本或仅空格）
      if (!cellText.trim()) {
        results.push({
          name: 'cell_' + String(counter).padStart(3, '0'),
          type: 'empty-cell',
          count: 1,
        });
        counter++;
      }
    }
  }

  console.log('[detectEmptyCellsInDocument] Found', results.length, 'empty cells');
  return results;
}

module.exports = {
  detectPlaceholdersFromXml,
  detectTablesFromXml,
  extractTableColumns,
  countTableRows,
  extractPlaceholdersFromXml,
  detectEmptyCellsInDocument,
};
