// 占位符字段工具 - 类型推断和分组

export type FieldType = 'text' | 'number' | 'date' | 'email' | 'phone' | 'money';

export interface FieldMeta {
  name: string;
  type: string;
  inputType: FieldType;
  group: string;    // 分组名（基于上下文推测）
  placeholder: string;
  hint?: string;
}

// 类型推断规则
export function inferFieldType(name: string): FieldType {
  const lower = name.toLowerCase();
  const cn = name;

  // 日期
  if (/date|日期|时间|年.*月.*日|created_at|updated_at|生日/.test(cn + lower)) return 'date';
  
  // 金额
  if (/金额|价格|费用|cost|price|amount|money|fee|工资|薪资|收入|支出|报销|单价|总计|合计/.test(cn + lower)) return 'money';
  
  // 数字
  if (/数量|编号|count|number|num|数量|份数|件数|人数|天数|次数|序号|百分比|比例/.test(cn + lower)) return 'number';
  
  // 邮箱
  if (/email|邮箱|mail|e-mail/.test(cn + lower)) return 'email';
  
  // 电话
  if (/phone|电话|手机|tel|mobile|fax|传真|联系方式/.test(cn + lower)) return 'phone';
  
  return 'text';
}

// 获取输入占位符提示文字
export function getFieldPlaceholder(name: string, fieldType: FieldType): string {
  switch (fieldType) {
    case 'date': return '例：2026-06-12';
    case 'email': return '例：name@example.com';
    case 'phone': return '例：13800138000';
    case 'money': return '例：10000.00';
    case 'number': return '请输入数字';
    default: return `请输入 ${name}`;
  }
}

// 获取输入类型图标字符
export function getFieldIcon(fieldType: FieldType): string {
  switch (fieldType) {
    case 'date': return '📅';
    case 'email': return '📧';
    case 'phone': return '📞';
    case 'money': return '💰';
    case 'number': return '🔢';
    default: return '📝';
  }
}

// 从占位符名称推测分组
export function inferGroup(name: string, tableInfo: { placeholders: string[] }[]): string {
  const lower = name.toLowerCase();
  
  // 检查是否属于某个表格
  for (let i = 0; i < tableInfo.length; i++) {
    if (tableInfo[i].placeholders.includes(name)) {
      return `表格 ${i + 1}：相关字段`;
    }
  }
  
  // 按含义分组
  if (/name|姓名|名字|名称|公司|单位|title|职称|职位|职务/.test(lower)) return '基本信息';
  if (/date|日期|时间|year|年|month|月|day|日/.test(lower)) return '日期信息';
  if (/金额|价格|费用|cost|price|amount|money|fee|工资|薪资/.test(lower)) return '金额信息';
  if (/phone|电话|手机|tel|mobile|email|邮箱|mail|地址|address|联系|contact/.test(lower)) return '联系方式';
  if (/status|状态|备注|remark|note|说明|description|comment|原因/.test(lower)) return '备注说明';
  if (/project|项目|task|任务|编号|id|code/.test(lower)) return '项目信息';
  
  return '其他';
}

// 对字段进行分组排序
export function groupFields(placeholders: { name: string; type: string }[], tableInfo: { placeholders: string[] }[]): Map<string, FieldMeta[]> {
  const groups = new Map<string, FieldMeta[]>();
  
  for (const ph of placeholders) {
    const inputType = inferFieldType(ph.name);
    const group = inferGroup(ph.name, tableInfo);
    const meta: FieldMeta = {
      name: ph.name,
      type: ph.type,
      inputType,
      group,
      placeholder: getFieldPlaceholder(ph.name, inputType),
    };
    
    if (!groups.has(group)) {
      groups.set(group, []);
    }
    groups.get(group)!.push(meta);
  }
  
  return groups;
}

// 获取 input type 属性
export function getInputType(fieldType: FieldType): string {
  switch (fieldType) {
    case 'date': return 'date';
    case 'email': return 'email';
    case 'phone': return 'tel';
    case 'number':
    case 'money': return 'number';
    default: return 'text';
  }
}
