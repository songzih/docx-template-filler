// docx-xml-processor.js - 直接操作 docx XML 实现格式保真
// 原理：docx 是 ZIP 包，解压后修改 word/document.xml 中的文本，再重新打包
// 这样所有字体、颜色、边框、间距等格式完全保留

const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const outputsDir = path.join(__dirname, 'outputs');
if (!fs.existsSync(outputsDir)) fs.mkdirSync(outputsDir, { recursive: true });

/**
 * 在 XML 文本中替换占位符（处理可能跨 run 的占位符）
 * 策略：先合并同一 <w:r> 内的所有 <w:t>，替换后再拆分
 */
function replacePlaceholdersInXml(xmlContent, fields) {
  let result = xmlContent;

  // 对 fields 按占位符长度降序排序，避免短占位符误匹配长占位符的子串
  const sortedFields = Object.entries(fields)
    .filter(([_, v]) => v !== null && v !== undefined)
    .sort((a, b) => b[0].length - a[0].length);

  for (const [key, value] of sortedFields) {
    const val = String(value);

    // 匹配各种占位符格式（使用字符串拼接，避免模板字符串中 ${ 的冲突）
    const patterns = [
      '{{' + key + '}}',
      '${' + key + '}',
      '【' + key + '】',
      '__' + key + '__',
      '<<' + key + '>>',
    ];

    for (const pattern of patterns) {
      if (result.includes(pattern)) {
        result = result.split(pattern).join(val);
      }
    }
  }

  // ===== 处理 {} 空白占位符 — 按顺序逐个替换 =====
  const emptyFields = Object.entries(fields)
    .filter(([k]) => k.startsWith('empty_field_'))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([_, v]) => String(v));

  if (emptyFields.length > 0) {
    let idx = 0;
    // 替换 <w:t>{}< 中的 {}，按出现顺序对应 empty_field_001、empty_field_002...
    result = result.replace(/(<w:t[^>]*>)(\{\})(<\/w:t>)/g, (match, open, brace, close) => {
      if (idx < emptyFields.length) {
        const replaced = open + emptyFields[idx] + close;
        idx++;
        return replaced;
      }
      return match;
    });
  }

  return result;
}

/**
 * 在 XML 中找到指定 tableKey 对应的表格起始/结束位置
 * tableKey 如 "0"（顶层第0个）、"0.0"（第0个表格内的第0个嵌套表）
 * @returns {{ start: number, end: number } | null}
 */
function findTablePosition(xmlContent, tableKey, tableInfo) {
  // 找到 tableInfo 中该 key 的索引位置
  const tiIdx = tableInfo.findIndex(t => t.key === tableKey);
  if (tiIdx < 0) return null;

  // 使用 findAllTables 获取所有表格位置
  const allTbls = findAllTablesXml(xmlContent);
  if (tiIdx >= allTbls.length) return null;

  return { start: allTbls[tiIdx].start, end: allTbls[tiIdx].end };
}

/**
 * 在 XML 中查找所有 <w:tbl> 标签的起止位置（含嵌套），返回排序后的数组
 */
function findAllTablesXml(xmlContent) {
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
  const stack = [];
  for (const evt of events) {
    if (evt.type === 'open') {
      stack.push(evt.pos);
    } else if (stack.length > 0) {
      const start = stack.pop();
      results.push({ start, end: evt.pos });
    }
  }
  return results;
}

/**
 * 处理嵌套表格数据（支持 path-based key 如 "0"、"0.0"、"1.0"）
 * 在 docx XML 中定位到正确的嵌套表格，克隆模板行并插入新行
 */
function processTableData(xmlContent, tableData, tableInfo) {
  let result = xmlContent;

  // 按文档反向顺序处理（从后往前），避免插入行后位置偏移
  const tableEntries = Object.entries(tableData)
    .filter(([_, rows]) => rows && rows.length > 0)
    .map(([key, rows]) => {
      const tiIdx = tableInfo.findIndex(t => t.key === key);
      return { key, rows, tiIdx };
    })
    .filter(e => e.tiIdx >= 0)
    .sort((a, b) => b.tiIdx - a.tiIdx); // 反向：先处理文档末尾的表格

  for (const { key, rows } of tableEntries) {
    const pos = findTablePosition(result, key, tableInfo);
    if (!pos) continue;

    const tblXml = result.substring(pos.start, pos.end);

    // 找到该表格内所有 <w:tr> 行
    const trRegex = /<w:tr[\s>][\s\S]*?<\/w:tr>/g;
    const trMatches = [];
    let trM;
    while ((trM = trRegex.exec(tblXml)) !== null) {
      trMatches.push({
        start: pos.start + trM.index,
        xml: trM[0],
      });
    }

    if (trMatches.length < 2) continue; // 需要至少表头+数据行

    // 使用最后一个 <w:tr> 作为模板行
    const templateRowXml = trMatches[trMatches.length - 1].xml;

    // 为每行数据生成 XML（替换行内占位符）
    const newRowsXml = rows.map(rowData => {
      let rowXml = templateRowXml;

      // 替换命名占位符
      for (const [cellKey, cellValue] of Object.entries(rowData)) {
        if (cellValue === null || cellValue === undefined) continue;
        const val = String(cellValue);
        for (const p of [
          '{{' + cellKey + '}}',
          '${' + cellKey + '}',
          '【' + cellKey + '】',
          '__' + cellKey + '__',
        ]) {
          if (rowXml.includes(p)) {
            rowXml = rowXml.split(p).join(val);
          }
        }
      }

      // 处理 {} 空占位符 — 按顺序用 rowData 的值替换
      const values = Object.values(rowData).filter(v => v !== null && v !== undefined);
      let valIdx = 0;
      rowXml = rowXml.replace(/<w:t[^>]*>\{\}<\/w:t>/g, (match) => {
        if (valIdx < values.length) {
          return '<w:t xml:space="preserve">' + String(values[valIdx++]) + '</w:t>';
        }
        return match;
      });

      return rowXml;
    }).join('');

    // 在最后一个 <w:tr> 结束后插入新行
    const lastTrEnd = trMatches[trMatches.length - 1].start + templateRowXml.length;
    result = result.substring(0, lastTrEnd) + newRowsXml + result.substring(lastTrEnd);
  }

  return result;
}

/**
 * 转义 XML 特殊字符
 */
function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * 将文本注入到单元格的第一个 <w:p> 段落中
 * - 如果段落中已有 <w:t>，替换其内容
 * - 如果没有 <w:t>，在 </w:p> 前插入 <w:r><w:t>value</w:t></w:r>
 *
 * @param {string} cellXml - 单个 <w:tc>...</w:tc> 的 XML
 * @param {string} value - 要填入的文本
 * @returns {string} 修改后的 cell XML
 */
function injectTextIntoCell(cellXml, value) {
  // 找到单元格内第一个 <w:p>...</w:p>
  const pMatch = cellXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/);
  if (!pMatch) return cellXml;

  const pXml = pMatch[0];
  const pStart = pMatch.index;
  const pEnd = pStart + pXml.length;

  // 检查段落中是否已有 <w:t> 标签
  const tMatch = pXml.match(/<w:t([^>]*)>([^<]*)<\/w:t>/);
  if (tMatch) {
    // 替换第一个 <w:t> 的内容
    const newT = '<w:t xml:space="preserve">' + escapeXml(value) + '</w:t>';
    const newP = pXml.replace(/<w:t[^>]*>[^<]*<\/w:t>/, newT);
    return cellXml.substring(0, pStart) + newP + cellXml.substring(pEnd);
  }

  // 没有 <w:t>，在 </w:p> 前插入新 run
  const newRun = '<w:r><w:t xml:space="preserve">' + escapeXml(value) + '</w:t></w:r>';
  const newP = pXml.replace(/<\/w:p>/, newRun + '</w:p>');
  return cellXml.substring(0, pStart) + newP + cellXml.substring(pEnd);
}

/**
 * 填充空白单元格（cell_XXX 占位符）
 * 使用与 detectEmptyCellsInDocument（placeholder-detector.js）相同的栈扫描逻辑，
 * 按文档顺序找到空白单元格，依次填入 cell_001、cell_002... 的值。
 *
 * 判定规则（与检测阶段完全一致）：
 * - 单元格内无文本内容（所有 <w:t> 拼接后 trim 为空）
 * - 单元格内没有嵌套表格（不包含 <w:tbl>）
 * - 跳过垂直合并的延续单元格（vMerge continue）
 *
 * @param {string} xmlContent - word/document.xml 的内容
 * @param {object} fields - 占位符键值对，包含 cell_XXX 条目
 * @returns {string} 填充后的 XML
 */
function fillEmptyCellsInXml(xmlContent, fields) {
  // 收集所有 cell_XXX 字段，按编号排序
  const cellFields = Object.entries(fields)
    .filter(([k]) => /^cell_\d{3}$/.test(k))
    .filter(([_, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .sort(([a], [b]) => a.localeCompare(b));

  if (cellFields.length === 0) return xmlContent;

  // 使用栈匹配 <w:tc> 开闭标签，找到所有空白单元格的位置
  // 逻辑与 detectEmptyCellsInDocument 完全一致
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
  // 排序：按位置升序；同一位置时 close 排在 open 前面（确保栈正确配对）
  events.sort((a, b) => {
    if (a.pos !== b.pos) return a.pos - b.pos;
    if (a.type === 'close' && b.type === 'open') return -1;
    if (a.type === 'open' && b.type === 'close') return 1;
    return 0;
  });

  const stack = [];
  const emptyCellPositions = []; // { start, end } — end 包含 </w:tc>
  for (const evt of events) {
    if (evt.type === 'open') {
      stack.push(evt.pos);
    } else {
      if (stack.length === 0) continue;
      const startPos = stack.pop();
      // evt.pos 是 </w:tc> 的起始位置，+7 包含完整的闭合标签
      const endPos = evt.pos + '</w:tc>'.length;
      const cellXml = xmlContent.substring(startPos, endPos);

      // 跳过包含嵌套表格的单元格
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
        emptyCellPositions.push({ start: startPos, end: endPos });
      }
    }
  }

  console.log('[fillEmptyCellsInXml] Found', emptyCellPositions.length, 'empty cells,', cellFields.length, 'values to fill');

  // 从后往前处理，避免位置偏移
  // emptyCellPositions 按文档顺序排列，cellFields 按编号排序
  // cell_001 对应第 1 个空白单元格，cell_002 对应第 2 个，以此类推
  let result = xmlContent;
  for (let i = emptyCellPositions.length - 1; i >= 0; i--) {
    const cellField = cellFields[i];
    if (!cellField) continue;

    const [, value] = cellField;
    const val = String(value);

    const { start, end } = emptyCellPositions[i];
    const cellXml = result.substring(start, end);

    // 将文本注入到单元格的第一个段落
    const modifiedCellXml = injectTextIntoCell(cellXml, val);

    result = result.substring(0, start) + modifiedCellXml + result.substring(end);
  }

  return result;
}

/**
 * 生成填充后的 .docx 文件（格式保真）
 * @param {string} originalFilePath - 原始 .docx 文件路径
 * @param {object} fields - 简单占位符键值对
 * @param {object} tableData - 嵌套表格数据
 * @param {Array} tableInfo - 表格结构信息
 * @returns {string} 生成的文件路径
 */
function generateDocxWithFidelity(originalFilePath, fields, tableData, tableInfo) {
  // 1. 解压原始 .docx
  const zip = new AdmZip(originalFilePath);
  const zipEntries = zip.getEntries();

  // 2. 读取主文档 XML
  let documentXml = '';
  for (const entry of zipEntries) {
    if (entry.entryName === 'word/document.xml') {
      documentXml = entry.getData().toString('utf8');
      break;
    }
  }

  if (!documentXml) {
    throw new Error('无法读取 word/document.xml');
  }

  // 3. 替换简单占位符
  let processedXml = replacePlaceholdersInXml(documentXml, fields);

  // 4. 填充空白单元格（cell_XXX 占位符）
  processedXml = fillEmptyCellsInXml(processedXml, fields);

  // 5. 处理嵌套表格动态行
  processedXml = processTableData(processedXml, tableData, tableInfo);

  // 6. 更新 ZIP 中的 document.xml
  zip.updateFile('word/document.xml', Buffer.from(processedXml, 'utf8'));

  // 7. 写入新文件
  const filename = `filled_${path.basename(originalFilePath, '.docx')}_${Date.now()}.docx`;
  const outputPath = path.join(outputsDir, filename);
  zip.writeZip(outputPath);

  return outputPath;
}

module.exports = { generateDocxWithFidelity, replacePlaceholdersInXml, processTableData, fillEmptyCellsInXml };
