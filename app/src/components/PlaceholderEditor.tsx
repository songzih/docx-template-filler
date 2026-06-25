import { useState, useCallback, useEffect, useMemo } from 'react';
import type { Placeholder, MergeGroup } from '@/types';
import { Plus, X, Search, Hash, Type, Sparkles, BookmarkPlus, BookmarkX, Grid3X3, Combine, Layers, Info } from 'lucide-react';
import { useDocxPreview } from '@/lib/useDocxPreview';

interface PlaceholderEditorProps {
  placeholders: Placeholder[];
  onAdd: (name: string) => void;
  onDelete: (name: string) => void;
  templateId: string;
  mergeGroups: MergeGroup[];
  onMerge: (cellNames: string[]) => void;
  onUnmerge: (groupId: string) => void;
}

export function PlaceholderEditor({ placeholders, onAdd, onDelete, templateId, mergeGroups, onMerge, onUnmerge }: PlaceholderEditorProps) {
  const [newName, setNewName] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedText, setSelectedText] = useState<string | null>(null);
  const [selectionPos, setSelectionPos] = useState<{ x: number; y: number } | null>(null);
  const [highlightedPh, setHighlightedPh] = useState<string | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ text: string; rect: DOMRect } | null>(null);
  const [selectedCells, setSelectedCells] = useState<Set<string>>(new Set());

  // 所有已合并的 cell 名称集合
  const mergedCellNames = useMemo(() => {
    const set = new Set<string>();
    mergeGroups.forEach(g => g.members.forEach(m => set.add(m)));
    return set;
  }, [mergeGroups]);

  // docx-preview 高保真渲染
  const {
    containerRef,
    loading,
    error,
    rerender,
  } = useDocxPreview({
    templateId,
    fillData: {},
    activeField: null,
    validationErrors: [],
    disabled: !templateId,
    placeholders: placeholders.map(p => p.name),
  });

  // 占位符列表变化时，重新渲染文档以更新高亮
  useEffect(() => {
    if (templateId) {
      const t = setTimeout(() => rerender(), 50);
      return () => clearTimeout(t);
    }
  }, [placeholders, templateId]);

  // 鼠标松开时检测选区
  const handleMouseUp = useCallback(() => {
    setTimeout(() => {
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || selection.isCollapsed) {
        setSelectedText(null);
        setSelectionPos(null);
        return;
      }

      const text = selection.toString().trim();
      if (!text || text.length > 100) {
        setSelectedText(null);
        setSelectionPos(null);
        return;
      }

      const range = selection.getRangeAt(0);
      if (!containerRef.current?.contains(range.commonAncestorContainer)) {
        setSelectedText(null);
        setSelectionPos(null);
        return;
      }

      const isMarked = placeholders.some(p => p.name === text);
      if (isMarked) {
        setSelectedText(null);
        setSelectionPos(null);
        return;
      }

      const rect = range.getBoundingClientRect();
      const previewRect = containerRef.current!.getBoundingClientRect();
      setSelectionPos({
        x: rect.left + rect.width / 2 - previewRect.left,
        y: rect.top - previewRect.top - 40,
      });
      setSelectedText(text);
      setSelectedCell(null); // 清除单元格选择
    }, 10);
  }, [placeholders]);

  // 处理预览中的点击（标记/取消占位符 + 检测表格单元格）
  const handlePreviewClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const phSpan = target.closest('.dp-ph');
    if (phSpan) {
      const phName = phSpan.getAttribute('data-ph-name');
      if (phName) {
        setHighlightedPh(phName);
        setSelectedText(null);
        setSelectedCell(null);
        const rect = phSpan.getBoundingClientRect();
        const previewRect = containerRef.current?.getBoundingClientRect();
        if (previewRect) {
          setSelectionPos({
            x: rect.left + rect.width / 2 - previewRect.left,
            y: rect.top - previewRect.top - 40,
          });
        }
      }
    } else {
      setHighlightedPh(null);
      // 检查是否点击了表格单元格
      const td = target.closest('td, th');
      if (td) {
        const text = (td.textContent || '').trim();
        if (text && text.length <= 100 && !placeholders.some(p => p.name === text)) {
          const rect = td.getBoundingClientRect();
          setSelectedCell({ text, rect });
          setSelectedText(null);
          window.getSelection()?.removeAllRanges();
        } else {
          setSelectedCell(null);
        }
      } else {
        setSelectedCell(null);
      }
    }
  }, [placeholders]);

  const handleMarkAsPlaceholder = () => {
    if (selectedText) {
      // 立即在 DOM 中包裹选中的文本为占位符标记
      wrapSelectionAsPlaceholder(selectedText);
      onAdd(selectedText);
      setSelectedText(null);
      setSelectionPos(null);
      window.getSelection()?.removeAllRanges();
    }
  };

  // 将当前选区包裹为 dp-ph span（立即反馈，不等重渲染）
  const wrapSelectionAsPlaceholder = (phName: string) => {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return;

    try {
      const range = selection.getRangeAt(0);
      const span = document.createElement('span');
      span.className = 'dp-ph dp-unfilled';
      span.setAttribute('data-ph-name', phName);
      span.textContent = `[${phName}]`;
      range.deleteContents();
      range.insertNode(span);
    } catch {
      // 静默失败（某些 DOM 结构可能不支持）
    }
  };

  const handleMarkCellAsPlaceholder = () => {
    if (selectedCell) {
      onAdd(selectedCell.text);
      setSelectedCell(null);
      setSelectionPos(null);
    }
  };

  const handleCancelSelection = () => {
    setSelectedText(null);
    setSelectionPos(null);
    setSelectedCell(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleUnmarkPlaceholder = () => {
    if (highlightedPh) {
      onDelete(highlightedPh);
      setHighlightedPh(null);
      setSelectionPos(null);
    }
  };

  const handleAdd = () => {
    const name = newName.trim();
    if (name && name.length <= 50) {
      onAdd(name);
      setNewName('');
    }
  };

  // 切换单元格选中状态
  const toggleCellSelection = (name: string) => {
    setSelectedCells(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  // 合并选中的单元格
  const handleMergeSelected = () => {
    const cells = Array.from(selectedCells).sort();
    if (cells.length >= 2) {
      onMerge(cells);
      setSelectedCells(new Set());
    }
  };

  // 全选未合并的单元格
  const handleSelectAllCells = (allCellNames: string[]) => {
    setSelectedCells(prev => {
      // 如果当前已全选，则取消全选
      const allSelected = allCellNames.every(n => prev.has(n));
      if (allSelected) return new Set();
      return new Set(allCellNames);
    });
  };

  const filtered = placeholders.filter(p =>
    p.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // 筛选可合并的空白单元格占位符（未被合并的 cell_XXX）
  const availableCellPlaceholders = filtered.filter(
    p => /^cell_\d{3}$/.test(p.name) && !mergedCellNames.has(p.name)
  );

  const typeIcon = (type: string) => {
    switch (type) {
      case 'double-brace': return <Hash className="w-3.5 h-3.5" />;
      case 'dollar-brace': return <Hash className="w-3.5 h-3.5" />;
      case 'chinese-bracket': return <Type className="w-3.5 h-3.5" />;
      case 'underscore': return <Type className="w-3.5 h-3.5" />;
      default: return <Sparkles className="w-3.5 h-3.5" />;
    }
  };

  const typeLabel = (type: string) => {
    switch (type) {
      case 'double-brace': return '{{ }}';
      case 'dollar-brace': return '${ }';
      case 'chinese-bracket': return '【 】';
      case 'underscore': return '__ __';
      case 'angle-brace': return '<< >>';
      case 'custom': return '自定义';
      case 'empty-brace': return '空白字段';
      case 'empty-cell': return '空白单元格';
      default: return type;
    }
  };

  const typeColor = (type: string) => {
    switch (type) {
      case 'double-brace': return 'bg-blue-100 text-blue-700';
      case 'dollar-brace': return 'bg-green-100 text-green-700';
      case 'chinese-bracket': return 'bg-purple-100 text-purple-700';
      case 'underscore': return 'bg-orange-100 text-orange-700';
      case 'angle-brace': return 'bg-cyan-100 text-cyan-700';
      case 'custom': return 'bg-pink-100 text-pink-700';
      case 'empty-brace': return 'bg-gray-100 text-gray-700';
      case 'empty-cell': return 'bg-amber-100 text-amber-700';
      default: return 'bg-gray-100 text-gray-600';
    }
  };

  return (
    <div className="flex gap-6">
      {/* 文档预览 */}
      <div className="flex-1 relative">
        <div className="bg-white rounded-xl border shadow-sm">
          <div className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">文档结构预览</span>
            <span className="text-xs text-gray-400">
              选中文本可标记为占位符 · 点击表格单元格可标记 · 点击高亮文字可取消
            </span>
          </div>
          {/* 预览容器：loading/error 为兄弟节点，避免 React DOM 冲突 */}
          <div className="relative" style={{ minHeight: '300px' }}>
            {/* loading 遮罩 */}
            {loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/80 z-10">
                <span className="text-sm text-gray-400">正在渲染文档预览...</span>
              </div>
            )}
            {/* error 提示 */}
            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-white/90 z-10">
                <p className="text-red-500 text-sm">预览加载失败: {error}</p>
              </div>
            )}
            {/* docx-preview 渲染容器（完全由 docx-preview 管理，React 不管理其子元素） */}
            <div
              ref={containerRef}
              className="p-6 max-h-[calc(100vh-220px)] overflow-auto"
              onMouseUp={handleMouseUp}
              onClick={handlePreviewClick}
            />
          </div>
        </div>
      </div>

      {/* 选中文本浮动操作按钮 */}
      {selectedText && selectionPos && (
        <div
          className="fixed z-50 flex items-center gap-1.5 bg-white rounded-lg shadow-lg border px-2 py-1.5 animate-in fade-in zoom-in-95"
          style={{
            left: Math.max(0, Math.min(selectionPos.x - 80, window.innerWidth - 200)),
            top: Math.max(0, selectionPos.y + 120),
          }}
        >
          <span className="text-xs text-gray-500 max-w-[120px] truncate" title={selectedText}>
            选中: &quot;{selectedText}&quot;
          </span>
          <button
            onClick={handleMarkAsPlaceholder}
            className="flex items-center gap-1 px-2 py-1 bg-blue-600 text-white text-xs rounded-md
              hover:bg-blue-700 transition-colors whitespace-nowrap"
          >
            <BookmarkPlus className="w-3 h-3" />
            标记为占位符
          </button>
          <button
            onClick={handleCancelSelection}
            className="p-1 text-gray-400 hover:text-gray-600 rounded"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 已标记占位符的取消按钮 */}
      {highlightedPh && selectionPos && (
        <div
          className="fixed z-50 flex items-center gap-1.5 bg-white rounded-lg shadow-lg border px-2 py-1.5 animate-in fade-in zoom-in-95"
          style={{
            left: Math.max(0, Math.min(selectionPos.x - 60, window.innerWidth - 180)),
            top: Math.max(0, selectionPos.y + 120),
          }}
        >
          <span className="text-xs text-gray-500 max-w-[100px] truncate">
            占位符: &quot;{highlightedPh}&quot;
          </span>
          <button
            onClick={handleUnmarkPlaceholder}
            className="flex items-center gap-1 px-2 py-1 bg-red-500 text-white text-xs rounded-md
              hover:bg-red-600 transition-colors whitespace-nowrap"
          >
            <BookmarkX className="w-3 h-3" />
            取消标记
          </button>
          <button
            onClick={() => { setHighlightedPh(null); setSelectionPos(null); }}
            className="p-1 text-gray-400 hover:text-gray-600 rounded"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 选中单元格浮动操作按钮 */}
      {selectedCell && (
        <div
          className="fixed z-50 flex items-center gap-1.5 bg-white rounded-lg shadow-lg border px-2 py-1.5 animate-in fade-in zoom-in-95"
          style={{
            left: Math.max(8, Math.min(selectedCell.rect.left + selectedCell.rect.width / 2 - 80, window.innerWidth - 200)),
            top: Math.max(8, selectedCell.rect.bottom + 8),
          }}
        >
          <Grid3X3 className="w-3.5 h-3.5 text-purple-500" />
          <span className="text-xs text-gray-500 max-w-[120px] truncate" title={selectedCell.text}>
            单元格: &quot;{selectedCell.text}&quot;
          </span>
          <button
            onClick={handleMarkCellAsPlaceholder}
            className="flex items-center gap-1 px-2 py-1 bg-purple-600 text-white text-xs rounded-md
              hover:bg-purple-700 transition-colors whitespace-nowrap"
          >
            <BookmarkPlus className="w-3 h-3" />
            标记为占位符
          </button>
          <button
            onClick={() => setSelectedCell(null)}
            className="p-1 text-gray-400 hover:text-gray-600 rounded"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* 占位符管理面板 */}
      <div className="w-[420px] flex-shrink-0">
        <div className="bg-white rounded-xl border shadow-sm sticky top-24">
          <div className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl">
            <h3 className="text-sm font-semibold text-gray-800">识别到的占位符</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              共识别 {placeholders.length} 个占位符
              {mergeGroups.length > 0 && ` · ${mergeGroups.length} 个合并组`}
            </p>
          </div>

          {/* 搜索 */}
          <div className="px-4 pt-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                placeholder="搜索占位符..."
                className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm
                  focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
          </div>

          {/* 合并操作工具栏 */}
          {availableCellPlaceholders.length > 0 && (
            <div className="px-4 pt-2 pb-1 flex items-center gap-2">
              <button
                onClick={() => handleSelectAllCells(availableCellPlaceholders.map(p => p.name))}
                className="text-xs text-blue-600 hover:text-blue-700 font-medium"
              >
                {availableCellPlaceholders.every(p => selectedCells.has(p.name)) ? '取消全选' : '全选空白单元格'}
              </button>
              {selectedCells.size >= 2 && (
                <button
                  onClick={handleMergeSelected}
                  className="flex items-center gap-1 px-2.5 py-1 bg-indigo-600 text-white text-xs rounded-md
                    hover:bg-indigo-700 transition-colors font-medium"
                >
                  <Combine className="w-3 h-3" />
                  合并选中 ({selectedCells.size})
                </button>
              )}
              {selectedCells.size > 0 && selectedCells.size < 2 && (
                <span className="text-xs text-gray-400">至少选择 2 个才能合并</span>
              )}
            </div>
          )}

          {/* 占位符列表 */}
          <div className="p-4 space-y-1.5 max-h-[350px] overflow-auto">
            {filtered.map(ph => {
              const isCell = /^cell_\d{3}$/.test(ph.name);
              const isMerged = mergedCellNames.has(ph.name);
              const isSelected = selectedCells.has(ph.name);

              return (
                <div
                  key={ph.name}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-all group
                    ${isMerged
                      ? 'border-indigo-200 bg-indigo-50/30'
                      : isSelected
                        ? 'border-indigo-400 bg-indigo-50/50'
                        : 'border-gray-200 hover:border-blue-300 hover:bg-blue-50/30'
                    }`}
                >
                  {/* 空白单元格的勾选框 */}
                  {isCell && !isMerged && (
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleCellSelection(ph.name)}
                      className="w-4 h-4 rounded border-gray-300 text-indigo-600
                        focus:ring-indigo-500 cursor-pointer flex-shrink-0"
                    />
                  )}
                  {/* 已合并的图标 */}
                  {isCell && isMerged && (
                    <Layers className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                  )}
                  {/* 非单元格的类型图标 */}
                  {!isCell && <span className="text-gray-500 flex-shrink-0">{typeIcon(ph.type)}</span>}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className={`text-sm font-medium truncate ${isMerged ? 'text-indigo-700' : 'text-gray-800'}`}>
                        {ph.name}
                      </p>
                      {ph.type === 'custom' && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${typeColor(ph.type)}`}>
                          手动
                        </span>
                      )}
                      {ph.type === 'empty-brace' && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${typeColor(ph.type)}`}>
                          空白
                        </span>
                      )}
                      {ph.type === 'empty-cell' && (
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${typeColor(ph.type)}`}>
                          {isMerged ? '已合并' : '单元格'}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400">{typeLabel(ph.type)} · 出现 {ph.count} 次</p>
                  </div>
                  {!isMerged && (
                    <button
                      onClick={() => onDelete(ph.name)}
                      className="p-1 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-md
                        opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                      title="删除此占位符"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className="text-center py-8 text-gray-400">
                <Hash className="w-8 h-8 mx-auto mb-2 opacity-30" />
                {searchTerm ? (
                  <p className="text-sm">未找到匹配的占位符</p>
                ) : (
                  <div>
                    <p className="text-sm">暂无占位符</p>
                    <p className="text-xs mt-1">在文档预览中选中文本可标记为占位符</p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 合并字段列表 */}
          {mergeGroups.length > 0 && (
            <div className="px-4 pb-2">
              <div className="text-xs font-semibold text-indigo-600 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                合并字段 ({mergeGroups.length})
              </div>
              <div className="space-y-2 max-h-[150px] overflow-auto">
                {mergeGroups.map(group => (
                  <div
                    key={group.id}
                    className="p-2.5 rounded-lg border border-indigo-200 bg-indigo-50/30"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-indigo-700">{group.name}</span>
                      <button
                        onClick={() => onUnmerge(group.id)}
                        className="text-xs text-gray-400 hover:text-red-500 transition-colors"
                      >
                        取消合并
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {group.members.map(m => (
                        <span key={m} className="text-[10px] px-1.5 py-0.5 bg-white rounded border border-indigo-100 text-indigo-600">
                          {m}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 合并说明 */}
          {availableCellPlaceholders.length >= 2 && mergeGroups.length === 0 && (
            <div className="px-4 pb-2">
              <div className="flex items-start gap-1.5 text-xs text-gray-400 bg-gray-50 rounded-lg p-2">
                <Info className="w-3 h-3 flex-shrink-0 mt-0.5" />
                <span>勾选多个空白单元格后可合并为一个填写字段，填写时用换行区分各单元格内容</span>
              </div>
            </div>
          )}

          {/* 手动添加 */}
          <div className="px-4 pb-4 pt-2 border-t">
            <p className="text-xs text-gray-500 mb-2">手动添加占位符</p>
            <div className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
                placeholder="输入占位符名称"
                className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm
                  focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
              <button
                onClick={handleAdd}
                disabled={!newName.trim()}
                className="px-3 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium
                  hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all
                  flex items-center gap-1.5 active:scale-95"
              >
                <Plus className="w-4 h-4" />
                添加
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
