// docx-generator.js - .docx 文档生成器
// 使用 docx npm 包生成格式化的 Word 文档

const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, AlignmentType, BorderStyle, HeadingLevel,
  TableLayoutType, ShadingType
} = require('docx');

const outputsDir = path.join(__dirname, 'outputs');
if (!fs.existsSync(outputsDir)) fs.mkdirSync(outputsDir, { recursive: true });

/**
 * 解析 HTML 表格并提取数据结构
 */
function parseHtmlTables(html) {
  const tables = [];
  const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;

  let match;
  while ((match = tableRegex.exec(html)) !== null) {
    const tableHtml = match[1];
    const rows = [];

    const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
      const cells = [];
      const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
        let cellContent = cellMatch[1]
          .replace(/<[^>]+>/g, '')
          .replace(/&nbsp;/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .trim();
        cells.push(cellContent);
      }
      if (cells.length > 0) rows.push(cells);
    }
    if (rows.length > 0) tables.push({ rows, isNested: false });
  }

  return tables;
}

/**
 * 生成填充后的 HTML（用于实时预览）
 */
function generateFilledHtml(templateHtml, fields, tableData) {
  let filled = templateHtml;

  // 替换简单占位符
  for (const [key, value] of Object.entries(fields)) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`\\{\\{${escapedKey}\\}\\}`, 'g'),
      new RegExp(`\\$\\{${escapedKey}\\}`, 'g'),
      new RegExp(`【${escapedKey}】`, 'g'),
      new RegExp(`__${escapedKey}__`, 'g'),
      new RegExp(`<<${escapedKey}>>`, 'g'),
    ];

    for (const pattern of patterns) {
      const displayValue = value || `<span style="color:#999;font-style:italic">[未填写]</span>`;
      filled = filled.replace(pattern, displayValue);
    }
  }

  return filled;
}

/**
 * 生成 .docx 文档文件
 */
async function generateDocx(template, fields, tableData) {
  const children = [];

  // 解析模板 HTML 中的内容，构建段落和表格
  const tables = parseHtmlTables(template.html);

  // 提取非表格文本段落
  let textOnly = template.html;
  const tableRegex = /<table[^>]*>[\s\S]*?<\/table>/gi;
  textOnly = textOnly.replace(tableRegex, '{{TABLE_PLACEHOLDER}}');

  const textBlocks = textOnly.split('{{TABLE_PLACEHOLDER}}');

  let tableIndex = 0;

  for (const block of textBlocks) {
    // 处理文本段落
    const cleanBlock = block
      .replace(/<p[^>]*>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '');

    const paragraphs = cleanBlock
      .split('\n')
      .map(p => p.trim())
      .filter(p => p.length > 0);

    for (const para of paragraphs) {
      // 替换占位符
      let content = para;
      for (const [key, value] of Object.entries(fields)) {
        const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const patterns = [
          `{{${key}}}`,
          `\$\{${key}\}`,
          `【${key}】`,
          `__${key}__`,
          `<<${key}>>`,
        ];
        for (const p of patterns) {
          content = content.replace(new RegExp(escapedKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), value || '');
        }
      }

      // 检查是否仍是占位符
      const remainingPH = content.match(/\{\{[^}]+\}\}|\$\{[^}]+\}|【[^】]+】|__[^_]+__|<<[^>]+>>/g);
      const displayText = remainingPH ? content : content;

      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: displayText || ' ',
              size: 24, // 12pt
            }),
          ],
          spacing: { after: 120 },
        })
      );
    }

    // 处理表格
    if (tableIndex < tables.length) {
      const table = tables[tableIndex];
      const tableKey = `table_${tableIndex}`;
      const extraRows = tableData[tableKey] || [];

      const allRows = [...table.rows, ...extraRows];

      if (allRows.length > 0) {
        const tableRows = allRows.map((row, rowIdx) =>
          new TableRow({
            children: row.map((cell, cellIdx) =>
              new TableCell({
                children: [
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: cell,
                        size: 22,
                        bold: rowIdx === 0,
                      }),
                    ],
                  }),
                ],
                width: { size: Math.floor(9000 / row.length), type: WidthType.DXA },
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 1 },
                  bottom: { style: BorderStyle.SINGLE, size: 1 },
                  left: { style: BorderStyle.SINGLE, size: 1 },
                  right: { style: BorderStyle.SINGLE, size: 1 },
                },
                shading: rowIdx === 0 ? { type: ShadingType.SOLID, fill: 'F0F0F0' } : undefined,
              })
            ),
          })
        );

        children.push(
          new Table({
            rows: tableRows,
            width: { size: 100, type: WidthType.PERCENTAGE },
            layout: TableLayoutType.FIXED,
          })
        );

        // 表格后添加空行
        children.push(new Paragraph({ children: [new TextRun({ text: '' })] }));
      }
      tableIndex++;
    }
  }

  // 如果没有任何内容，添加默认段落
  if (children.length === 0) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: '文档内容', size: 24 })],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  const filename = `filled_${template.id.substring(0, 8)}_${Date.now()}.docx`;
  const outputPath = path.join(outputsDir, filename);

  fs.writeFileSync(outputPath, buffer);

  return outputPath;
}

module.exports = { generateDocx, generateFilledHtml, parseHtmlTables };
