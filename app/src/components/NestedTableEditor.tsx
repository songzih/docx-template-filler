import { useState, useMemo } from 'react';
import type { TableInfo, TableFillData, TableRowData } from '@/types';
import { Plus, Trash2, Table2, ChevronDown, ChevronRight, Layers, CornerDownRight } from 'lucide-react';

interface NestedTableEditorProps {
  tables: TableInfo[];
  tableData: TableFillData;
  onTableDataChange: (tableKey: string, rows: TableRowData[]) => void;
}

export function NestedTableEditor({
  tables,
  tableData,
  onTableDataChange,
}: NestedTableEditorProps) {
  const [expandedTables, setExpandedTables] = useState<Set<string>>(new Set());

  const toggleTable = (key: string) => {
    setExpandedTables(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleAddRow = (tableKey: string, columns: string[]) => {
    const currentRows = tableData[tableKey] || [];
    const newRow: TableRowData = {};
    columns.forEach((col, i) => {
      const key = (col && col.trim()) ? col.trim() : '列' + (i + 1);
      newRow[key] = '';
    });
    onTableDataChange(tableKey, [...currentRows, newRow]);
  };

  const handleDeleteRow = (tableKey: string, rowIndex: number) => {
    const currentRows = tableData[tableKey] || [];
    onTableDataChange(tableKey, currentRows.filter((_, i) => i !== rowIndex));
  };

  const handleCellChange = (tableKey: string, rowIndex: number, col: string, value: string) => {
    const currentRows = tableData[tableKey] || [];
    const newRows = [...currentRows];
    if (newRows[rowIndex]) {
      newRows[rowIndex] = { ...newRows[rowIndex], [col]: value };
    }
    onTableDataChange(tableKey, newRows);
  };

  // 按 depth 分组：顶层表格和嵌套子表
  const { topTables } = useMemo(() => {
    const top: TableInfo[] = [];
    const keyToParent = new Map<string, string | null>();
    for (const t of tables) {
      keyToParent.set(t.key, t.parentKey);
      if (!t.parentKey) top.push(t);
    }
    return { topTables: top, keyToParent };
  }, [tables]);

  // 获取子表
  const getChildren = (parentKey: string): TableInfo[] => {
    return tables.filter(t => t.parentKey === parentKey);
  };

  if (tables.length === 0) return null;

  // 递归渲染表格树
  const renderTable = (table: TableInfo, depth: number) => {
    const tableKey = table.key;
    const rows = tableData[tableKey] || [];
    const isExpanded = expandedTables.has(tableKey);
    const children = getChildren(tableKey);
    const columns = table.columns && table.columns.length > 0
      ? table.columns
      : (table.placeholders.length > 0 ? table.placeholders : ['列1', '列2', '列3']);

    const hasChildren = children.length > 0;

    return (
      <div
        key={tableKey}
        className="border-b border-gray-100 last:border-b-0"
        style={{ background: depth > 0 ? '#F8FAFC' : 'transparent' }}
      >
        <div
          className="flex items-center gap-2 px-4 py-3 cursor-pointer hover:bg-gray-50/50 transition-colors"
          style={{ paddingLeft: 16 + depth * 20 + 'px' }}
          onClick={() => toggleTable(tableKey)}
        >
          {depth > 0 && <CornerDownRight className="w-3.5 h-3.5 text-gray-300" />}
          {isExpanded ? (
            <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />
          )}
          {depth > 0 ? (
            <Layers className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
          ) : (
            <Table2 className="w-3.5 h-3.5 text-blue-500 flex-shrink-0" />
          )}
          <span className="text-sm font-medium text-gray-700">
            {depth === 0 ? '表格' : '嵌套表'} {table.index}
          </span>
          {table.hasNested && depth === 0 && (
            <span className="px-1.5 py-0.5 bg-amber-100 text-amber-700 rounded text-xs font-medium">
              含嵌套表
            </span>
          )}
          {depth > 0 && (
            <span className="px-1.5 py-0.5 bg-amber-50 text-amber-600 rounded text-xs">
              嵌套
            </span>
          )}
          <span className="text-xs text-gray-400 ml-auto">
            {rows.length > 0 ? `${rows.length} 行` : `列名: ${columns.slice(0, 3).join(' · ')}${columns.length > 3 ? '…' : ''}`}
          </span>
        </div>

        {/* 展开的表格编辑区 */}
        {isExpanded && (
          <div
            className="px-4 pb-4"
            style={{ paddingLeft: 36 + depth * 20 + 'px', paddingRight: '16px' }}
          >
            {/* 表头 */}
            {columns.length > 0 && (
              <div
                className="grid gap-1.5 mb-2"
                style={{ gridTemplateColumns: `repeat(${Math.min(columns.length, 6)}, 1fr) minmax(40px, auto)` }}
              >
                {columns.slice(0, 6).map(col => (
                  <div key={col} className="px-2 py-1.5 bg-gray-100 rounded text-xs font-semibold text-gray-600 truncate">
                    {col}
                  </div>
                ))}
                <div className="px-1 py-1.5 text-xs text-gray-400 text-center">操作</div>
              </div>
            )}

            {/* 数据行 */}
            {rows.length > 0 && (
              <div className="space-y-1.5 mb-2">
                {rows.map((row, rowIdx) => (
                  <div
                    key={rowIdx}
                    className="grid gap-1.5 items-center"
                    style={{ gridTemplateColumns: `repeat(${Math.min(columns.length, 6)}, 1fr) minmax(40px, auto)` }}
                  >
                    {columns.slice(0, 6).map(col => (
                      <input
                        key={col}
                        type="text"
                        value={row[col] || ''}
                        onChange={e => handleCellChange(tableKey, rowIdx, col, e.target.value)}
                        placeholder={col}
                        className="w-full px-2 py-1.5 border border-gray-300 rounded text-xs
                          focus:ring-1 focus:ring-blue-500 focus:border-blue-500 outline-none
                          bg-white transition-colors"
                      />
                    ))}
                    <button
                      onClick={() => handleDeleteRow(tableKey, rowIdx)}
                      className="flex items-center justify-center p-1.5 text-gray-400 hover:text-red-500
                        hover:bg-red-50 rounded transition-colors"
                      title="删除此行"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {rows.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-3 mb-1">
                暂无数据行，点击下方按钮添加
              </p>
            )}

            {/* 添加行按钮 */}
            <button
              onClick={() => handleAddRow(tableKey, columns)}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2
                border-2 border-dashed border-gray-200 rounded-lg text-xs text-gray-500
                hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50/30
                transition-all"
            >
              <Plus className="w-3.5 h-3.5" />
              添加一行数据
            </button>

            {/* 嵌套子表（渲染在父表展开区内） */}
            {hasChildren && (
              <div className="mt-2 border border-dashed border-amber-200 rounded-lg bg-amber-50/30">
                <div className="px-3 py-2 text-xs text-amber-700 font-medium flex items-center gap-1.5">
                  <Layers className="w-3 h-3" />
                  包含 {children.length} 个嵌套子表：
                </div>
                <div>
                  {children.map(child => renderTable(child, depth + 1))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white rounded-xl border shadow-sm">
      <div className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl flex items-center gap-2">
        <Table2 className="w-4 h-4 text-gray-500" />
        <span className="text-sm font-semibold text-gray-800">嵌套表格编辑</span>
        <span className="text-xs text-gray-400 ml-auto">{tables.length} 个表格</span>
      </div>
      <div>
        {topTables.map(table => renderTable(table, 0))}
      </div>
    </div>
  );
}
