// create-test-docx.js - 创建带占位符的测试 .docx 文件
const AdmZip = require('adm-zip');
const fs = require('fs');
const path = require('path');

const zip = new AdmZip();

// 辅助：把 XML 字符串中的 ${ 转义（在模板字符串中安全使用）
function xml(str) {
  return str;
}

// [Content_Types].xml
const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n' +
  '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n' +
  '  <Default Extension="xml" ContentType="application/xml"/>\n' +
  '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n' +
  '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n' +
  '</Types>';

zip.addFile('[Content_Types].xml', Buffer.from(contentTypes, 'utf8'));

// _rels/.rels
const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
  '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>\n' +
  '</Relationships>';

zip.addFile('_rels/.rels', Buffer.from(rels, 'utf8'));

// word/_rels/document.xml.rels
const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
  '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>\n' +
  '</Relationships>';

zip.addFile('word/_rels/document.xml.rels', Buffer.from(docRels, 'utf8'));

// word/styles.xml (minimal)
const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n' +
  '  <w:docDefaults>\n' +
  '    <w:rPrDefault>\n' +
  '      <w:rPr>\n' +
  '        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/>\n' +
  '        <w:sz w:val="22"/>\n' +
  '        <w:szCs w:val="22"/>\n' +
  '        <w:color w:val="000000"/>\n' +
  '      </w:rPr>\n' +
  '    </w:rPrDefault>\n' +
  '  </w:docDefaults>\n' +
  '</w:styles>';

zip.addFile('word/styles.xml', Buffer.from(styles, 'utf8'));

// word/document.xml - 带占位符和表格（使用普通字符串拼接，避免 ${ 问题）
const D = 'w:'; // 前缀缩写
const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n' +
  '  <w:body>\n' +
  '    <!-- 标题 -->\n' +
  '    <w:p>\n' +
  '      <w:pPr><w:jc w:val="center"/></w:pPr>\n' +
  '      <w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>项目报告</w:t></w:r>\n' +
  '    </w:p>\n' +
  '    <!-- 基本信息占位符 -->\n' +
  '    <w:p><w:r><w:t>项目名称：</w:t></w:r><w:r><w:rPr><w:color w:val="FF0000"/></w:rPr><w:t>{{project_name}}</w:t></w:r></w:p>\n' +
  '    <w:p><w:r><w:t>负责人：</w:t></w:r><w:r><w:t>{{manager}}</w:t></w:r></w:p>\n' +
  '    <w:p><w:r><w:t>日期：</w:t></w:r><w:r><w:t>【report_date】</w:t></w:r></w:p>\n' +
  '    <!-- 简单表格 -->\n' +
  '    <w:tbl>\n' +
  '      <w:tblPr><w:tblBorders>\n' +
  '        <w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '      </w:tblBorders></w:tblPr>\n' +
  '      <w:tblGrid><w:gridCol w:w="4536"/><w:gridCol w:w="4536"/></w:tblGrid>\n' +
  '      <w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="CCCCCC"/></w:tcPr><w:p><w:r><w:t>成员姓名</w:t></w:r></w:p></w:tc>\n' +
  '             <w:tc><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="CCCCCC"/></w:tcPr><w:p><w:r><w:t>角色</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '      <w:tr><w:tc><w:p><w:r><w:t>{{member1_name}}</w:t></w:r></w:p></w:tc>\n' +
  '             <w:tc><w:p><w:r><w:t>{{member1_role}}</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '      <w:tr><w:tc><w:p><w:r><w:t>{{member2_name}}</w:t></w:r></w:p></w:tc>\n' +
  '             <w:tc><w:p><w:r><w:t>{{member2_role}}</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '    </w:tbl>\n' +
  '    <!-- 嵌套表格示例 -->\n' +
  '    <w:p><w:r><w:t>任务清单（嵌套表格）：</w:t></w:r></w:p>\n' +
  '    <w:tbl>\n' +
  '      <w:tblPr><w:tblBorders>\n' +
  '        <w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:left w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:right w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:insideH w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '        <w:insideV w:val="single" w:sz="4" w:space="0" w:color="000000"/>\n' +
  '      </w:tblBorders></w:tblPr>\n' +
  '      <w:tblGrid><w:gridCol w:w="3024"/><w:gridCol w:w="3024"/><w:gridCol w:w="3024"/></w:tblGrid>\n' +
  '      <w:tr><w:tc><w:p><w:r><w:t>任务名称</w:t></w:r></w:p></w:tc>\n' +
  '             <w:tc><w:p><w:r><w:t>状态</w:t></w:r></w:p></w:tc>\n' +
  '             <w:tc><w:p><w:r><w:t>子任务</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '      <w:tr>\n' +
  '        <w:tc><w:p><w:r><w:t>{{task_name}}</w:t></w:r></w:p></w:tc>\n' +
  '        <w:tc><w:p><w:r><w:t>{{task_status}}</w:t></w:r></w:p></w:tc>\n' +
  '        <w:tc>\n' +
  '          <!-- 嵌套表格 -->\n' +
  '          <w:tbl>\n' +
  '            <w:tblPr><w:tblBorders>\n' +
  '              <w:top w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '              <w:left w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '              <w:bottom w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '              <w:right w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '              <w:insideH w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '              <w:insideV w:val="single" w:sz="2" w:space="0" w:color="666666"/>\n' +
  '            </w:tblBorders></w:tblPr>\n' +
  '            <w:tblGrid><w:gridCol w:w="1512"/><w:gridCol w:w="1512"/></w:tblGrid>\n' +
  '            <w:tr><w:tc><w:p><w:r><w:t>子任务名</w:t></w:r></w:p></w:tc>\n' +
  '                   <w:tc><w:p><w:r><w:t>进度</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '            <w:tr><w:tc><w:p><w:r><w:t>__subtask1__</w:t></w:r></w:p></w:tc>\n' +
  '                   <w:tc><w:p><w:r><w:t>__progress1__</w:t></w:r></w:p></w:tc></w:tr>\n' +
  '          </w:tbl>\n' +
  '        </w:tc>\n' +
  '      </w:tr>\n' +
  '    </w:tbl>\n' +
  '    <!-- 结尾 -->\n' +
  '    <w:p><w:r><w:t>备注：</w:t></w:r><w:r><w:t>${remarks}</w:t></w:r></w:p>\n' +
  '    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>\n' +
  '  </w:body>\n' +
  '</w:document>';

zip.addFile('word/document.xml', Buffer.from(documentXml, 'utf8'));

const outputPath = path.join(__dirname, 'test-template.docx');
zip.writeZip(outputPath);
console.log('测试文件已创建：' + outputPath);
console.log('占位符：{{project_name}}, {{manager}}, 【report_date】, {{member1_name}}, {{member1_role}}, {{member2_name}}, {{member2_role}}, {{task_name}}, {{task_status}}, __subtask1__, __progress1__, ${remarks}');
console.log('包含：2个顶层表格，其中第2个表格包含嵌套表格');
