import { useState, useEffect, useCallback, useRef } from 'react';
import type { TemplateSummary, TemplateSortBy, SortOrder } from '@/types';
import { getTemplates, deleteTemplate, updateTemplate, getTemplate } from '@/services/api';
import { useDocxPreview } from '@/lib/useDocxPreview';
import {
  FileText, Trash2, Clock, Table2, Hash, Search, Loader2,
  Plus, Pin, PinOff, ArrowUpDown, RotateCcw, History, BarChart3,
  X, ZoomIn, ZoomOut, Maximize2, Pencil, Check,
} from 'lucide-react';

interface TemplateListProps {
  onSelectTemplate: (id: string) => void;
  onNewTemplate: () => void;
  refreshKey: number;
}

export function TemplateList({ onSelectTemplate, onNewTemplate, refreshKey }: TemplateListProps) {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<TemplateSortBy>('uploadTime');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [togglingPin, setTogglingPin] = useState<string | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<null | { id: string; name: string }>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const editInputRef = useRef<HTMLInputElement>(null);

  // 编辑模式开启时自动聚焦并全选
  useEffect(() => {
    if (editingId && editInputRef.current) {
      const timer = setTimeout(() => {
        editInputRef.current?.select();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [editingId]);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getTemplates({
        sort: sortBy,
        order: sortOrder,
        search: searchTerm,
      });
      setTemplates(list);
    } catch (e) {
      console.error('加载模板失败:', e);
    } finally {
      setLoading(false);
    }
  }, [sortBy, sortOrder, searchTerm]);

  useEffect(() => {
    loadTemplates();
  }, [loadTemplates, refreshKey]);

  const handleDelete = async (id: string) => {
    try {
      await deleteTemplate(id);
      setTemplates(prev => prev.filter(t => t.id !== id));
      setDeleteConfirm(null);
    } catch (e) {
      console.error('删除失败:', e);
    }
  };

  const handleTogglePin = async (id: string, currentPinned: boolean) => {
    setTogglingPin(id);
    try {
      const updated = await updateTemplate(id, { pinned: !currentPinned });
      // 更新并立即重新排序：置顶模板优先
      setTemplates(prev => {
        const updatedList = prev.map(t =>
          t.id === id ? { ...t, pinned: updated.pinned } : t
        );
        // 置顶模板排前面，其余保持原顺序
        return [
          ...updatedList.filter(t => t.pinned),
          ...updatedList.filter(t => !t.pinned),
        ];
      });
    } catch (e) {
      console.error('更新置顶失败:', e);
    } finally {
      setTogglingPin(null);
    }
  };

  // 开始编辑模板名称
  const handleStartEdit = (id: string, currentName: string) => {
    setEditingId(id);
    setEditingName(currentName);
  };

  // 保存编辑后的名称
  const handleSaveName = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    const currentName = templates.find(t => t.id === id)?.name || '';
    if (trimmed === currentName) {
      setEditingId(null);
      return;
    }
    setSavingName(true);
    try {
      await updateTemplate(id, { name: trimmed });
      setTemplates(prev => prev.map(t => t.id === id ? { ...t, name: trimmed } : t));
      setEditingId(null);
    } catch (e) {
      console.error('重命名失败:', e);
    } finally {
      setSavingName(false);
    }
  };

  // 取消编辑
  const handleCancelEdit = () => {
    setEditingId(null);
    setEditingName('');
  };

  // 打开预览弹窗（只需模板 id 和名称，docx-preview 直接渲染原始文件）
  const handlePreview = async (id: string) => {
    try {
      const tmpl = await getTemplate(id);
      setPreviewTemplate({ id: tmpl.id, name: tmpl.name });
    } catch (e) {
      console.error('加载模板预览失败:', e);
    }
  };

  // ===== docx-preview 高保真预览 =====
  const {
    containerRef: listPreviewContainerRef,
    loading: listPreviewLoading,
    error: listPreviewError,
    zoom: previewZoom,
    setZoom: setPreviewZoom,
  } = useDocxPreview({
    templateId: previewTemplate?.id || '',
    fillData: {},
    disabled: !previewTemplate,
  });

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);

    if (diffHours < 1) return '刚刚';
    if (diffHours < 24) return `${diffHours} 小时前`;
    if (diffDays < 7) return `${diffDays} 天前`;
    if (diffDays < 30) return `${Math.floor(diffDays / 7)} 周前`;

    return d.toLocaleDateString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
    });
  };

  const formatFullDate = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleDateString('zh-CN', {
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    });
  };

  const formatSize = (bytes: number) => {
    if (!bytes) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const sortOptions: { value: TemplateSortBy; label: string }[] = [
    { value: 'uploadTime', label: '上传时间' },
    { value: 'lastUsedTime', label: '最近使用' },
    { value: 'useCount', label: '使用次数' },
    { value: 'name', label: '名称' },
  ];

  return (
    <div className="max-w-screen-xl mx-auto p-6">
      {/* 页面标题 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">模板库</h1>
          <p className="text-sm text-gray-500 mt-1">
            管理 {templates.length} 个模板，快速开始填写
          </p>
        </div>
        <button
          onClick={onNewTemplate}
          className="flex items-center gap-2 px-4 py-2.5 bg-blue-600 text-white rounded-lg
            hover:bg-blue-700 font-medium text-sm transition-all active:scale-95 shadow-sm"
        >
          <Plus className="w-4 h-4" />
          上传新模板
        </button>
      </div>

      {/* 搜索 + 排序栏 */}
      <div className="mb-6 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="搜索模板名称..."
            className="w-full pl-9 pr-4 py-2.5 border border-gray-300 rounded-lg text-sm
              focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
          />
        </div>

        <div className="flex items-center gap-2">
          {/* 排序字段 */}
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as TemplateSortBy)}
            className="px-3 py-2.5 border border-gray-300 rounded-lg text-sm bg-white
              focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none cursor-pointer"
          >
            {sortOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>

          {/* 排序方向 */}
          <button
            onClick={() => setSortOrder(o => o === 'asc' ? 'desc' : 'asc')}
            className="p-2.5 border border-gray-300 rounded-lg text-gray-600 hover:bg-gray-100
              hover:text-gray-900 transition-colors"
            title={sortOrder === 'asc' ? '升序' : '降序'}
          >
            <ArrowUpDown className={`w-4 h-4 transition-transform ${sortOrder === 'asc' ? 'rotate-180' : ''}`} />
          </button>

          {/* 刷新 */}
          <button
            onClick={loadTemplates}
            className="p-2.5 border border-gray-300 rounded-lg text-gray-500 hover:bg-gray-100
              hover:text-gray-700 transition-colors"
            title="刷新列表"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 加载状态 */}
      {loading && (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
        </div>
      )}

      {/* 空状态 */}
      {!loading && templates.length === 0 && !searchTerm && (
        <div className="text-center py-20">
          <FileText className="w-16 h-16 mx-auto text-gray-300 mb-4" />
          <h2 className="text-lg font-semibold text-gray-600 mb-1">还没有模板</h2>
          <p className="text-sm text-gray-400 mb-6">
            上传你的第一个 Word 模板，开始智能填写
          </p>
          <button
            onClick={onNewTemplate}
            className="px-5 py-2.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700
              font-medium text-sm transition-all active:scale-95"
          >
            上传模板
          </button>
        </div>
      )}

      {/* 模板卡片网格 */}
      {!loading && templates.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map(template => (
            <div
              key={template.id}
              className={`bg-white rounded-xl border transition-all group relative
                ${template.pinned
                  ? 'border-blue-300 ring-1 ring-blue-200 shadow-md'
                  : 'hover:border-blue-300 hover:shadow-md'
                }
                cursor-pointer`}
              onClick={() => handlePreview(template.id)}
            >
              {/* 置顶标记 */}
              {template.pinned && (
                <div className="absolute -top-2 -right-2 z-10">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-600 text-white
                    rounded-full text-xs font-medium shadow-sm">
                    <Pin className="w-3 h-3" />
                    置顶
                  </span>
                </div>
              )}

              <div className="p-5">
                <div className="flex items-start gap-3">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0
                    ${template.pinned ? 'bg-blue-100' : 'bg-gray-100'}`}>
                    <FileText className={`w-5 h-5 ${template.pinned ? 'text-blue-600' : 'text-gray-600'}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    {editingId === template.id ? (
                      // 编辑模式：显示输入框
                      <div className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                        <input
                          ref={editInputRef}
                          type="text"
                          value={editingName}
                          maxLength={30}
                          onChange={e => setEditingName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleSaveName(template.id);
                            if (e.key === 'Escape') handleCancelEdit();
                          }}
                          onBlur={() => handleSaveName(template.id)}
                          disabled={savingName}
                          className="flex-1 px-2 py-0.5 text-sm font-semibold border border-blue-400 rounded
                            focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none
                            bg-white"
                          autoFocus
                        />
                        <span className={`text-xs flex-shrink-0 ${editingName.length > 25 ? 'text-amber-500' : 'text-gray-400'}`}>
                          {editingName.length}/30
                        </span>
                        {savingName ? (
                          <Loader2 className="w-4 h-4 animate-spin text-blue-500 flex-shrink-0" />
                        ) : (
                          <button
                            onClick={() => handleSaveName(template.id)}
                            className="p-0.5 text-green-600 hover:bg-green-50 rounded transition-colors flex-shrink-0"
                            title="确认"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ) : (
                      // 显示模式
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3
                          className="font-semibold text-gray-900 truncate group-hover:text-blue-600 transition-colors"
                          title="双击编辑名称"
                          onDoubleClick={e => {
                            e.stopPropagation();
                            handleStartEdit(template.id, template.name);
                          }}
                        >
                          {template.name}
                        </h3>
                        <button
                          onClick={e => {
                            e.stopPropagation();
                            handleStartEdit(template.id, template.name);
                          }}
                          className="p-0.5 text-gray-400 hover:text-blue-500 hover:bg-blue-50 rounded
                            transition-colors opacity-0 group-hover:opacity-100 flex-shrink-0"
                          title="编辑名称"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 rounded text-xs text-gray-600">
                        <Hash className="w-3 h-3" />
                        {template.placeholderCount} 占位符
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 rounded text-xs text-gray-600">
                        <Table2 className="w-3 h-3" />
                        {template.tableCount} 表格
                      </span>
                      {template.useCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-green-50 text-green-700 rounded text-xs font-medium">
                          <BarChart3 className="w-3 h-3" />
                          使用 {template.useCount} 次
                        </span>
                      )}
                    </div>
                  </div>

                  {/* 操作按钮组 */}
                  <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                    {/* 置顶/取消置顶 */}
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        handleTogglePin(template.id, template.pinned);
                      }}
                      disabled={togglingPin === template.id}
                      className={`p-1.5 rounded-lg transition-colors
                        ${template.pinned
                          ? 'text-blue-600 hover:bg-blue-50'
                          : 'text-gray-400 hover:text-blue-500 hover:bg-blue-50'
                        }`}
                      title={template.pinned ? '取消置顶' : '置顶'}
                    >
                      {togglingPin === template.id
                        ? <Loader2 className="w-4 h-4 animate-spin" />
                        : template.pinned
                          ? <PinOff className="w-4 h-4" />
                          : <Pin className="w-4 h-4" />
                      }
                    </button>
                    {/* 删除 */}
                    <button
                      onClick={e => {
                        e.stopPropagation();
                        setDeleteConfirm(deleteConfirm === template.id ? null : template.id);
                      }}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      title="删除模板"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 删除确认 */}
                {deleteConfirm === template.id && (
                  <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg" onClick={e => e.stopPropagation()}>
                    <p className="text-xs text-red-700 mb-2">确定要删除此模板吗？此操作不可撤销。</p>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleDelete(template.id)}
                        className="px-3 py-1 bg-red-600 text-white rounded text-xs font-medium
                          hover:bg-red-700 transition-colors"
                      >
                        确认删除
                      </button>
                      <button
                        onClick={() => setDeleteConfirm(null)}
                        className="px-3 py-1 bg-gray-200 text-gray-700 rounded text-xs
                          hover:bg-gray-300 transition-colors"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}

                {/* 底部信息栏 */}
                <div className="flex items-center justify-between mt-3 pt-3 border-t text-xs text-gray-400">
                  <span className="flex items-center gap-1" title={template.uploadTime ? formatFullDate(template.uploadTime) : ''}>
                    <Clock className="w-3 h-3" />
                    {formatDate(template.uploadTime)}
                  </span>
                  <div className="flex items-center gap-3">
                    {template.lastUsedTime && (
                      <span className="flex items-center gap-1" title={`最近使用: ${formatFullDate(template.lastUsedTime)}`}>
                        <History className="w-3 h-3" />
                        {formatDate(template.lastUsedTime)}
                      </span>
                    )}
                    <span>{formatSize(template.size)}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 搜索无结果 */}
      {!loading && searchTerm && templates.length === 0 && (
        <div className="text-center py-16">
          <Search className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p className="text-gray-500 mb-1">未找到包含 "{searchTerm}" 的模板</p>
          <button
            onClick={() => setSearchTerm('')}
            className="text-sm text-blue-600 hover:text-blue-700 mt-2"
          >
            清除搜索
          </button>
        </div>
      )}

      {/* ========== A4 预览弹窗 ========== */}
      {previewTemplate && (
        <div className="fixed inset-0 z-[100] flex flex-col bg-black/60 backdrop-blur-sm">
          {/* 顶部工具栏 */}
          <div className="flex items-center justify-between px-4 py-2 bg-gray-900/90 text-white shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setPreviewTemplate(null)}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors"
                title="关闭预览"
              >
                <X className="w-5 h-5" />
              </button>
              <span className="text-sm font-medium truncate">{previewTemplate.name}</span>
              <span className="text-xs text-gray-400 hidden sm:inline">A4 预览</span>
            </div>

            <div className="flex items-center gap-1">
              {/* 缩放控制 */}
              <button
                onClick={() => setPreviewZoom((z: number) => Math.max(0.2, +(z - 0.1).toFixed(2)))}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors"
                title="缩小"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span
                className="text-xs tabular-nums w-16 text-center cursor-pointer hover:text-blue-400"
                onClick={() => setPreviewZoom(0.6)}
                title="点击重置为适应窗口"
              >
                {Math.round(previewZoom * 100)}%
              </span>
              <button
                onClick={() => setPreviewZoom((z: number) => Math.min(2, +(z + 0.1).toFixed(2)))}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors"
                title="放大"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPreviewZoom(1)}
                className="p-1.5 hover:bg-white/10 rounded-lg transition-colors ml-1"
                title="实际尺寸 (100%)"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            </div>

            <button
              onClick={() => { setPreviewTemplate(null); onSelectTemplate(previewTemplate.id); }}
              className="px-4 py-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700
                text-sm font-medium transition-all active:scale-95"
            >
              开始填写
            </button>
          </div>

          {/* A4 预览区域（docx-preview 高保真渲染） */}
          <div className="flex-1 overflow-auto flex items-start justify-center p-4 sm:p-8">
            {listPreviewLoading && (
              <div className="flex items-center gap-2 text-gray-400 py-20">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span className="text-sm">正在渲染文档预览...</span>
              </div>
            )}
            {listPreviewError && (
              <div className="text-red-400 text-sm py-20 text-center">
                <p>预览加载失败: {listPreviewError}</p>
              </div>
            )}
            <div
              ref={listPreviewContainerRef}
              className="shadow-2xl origin-top"
              style={{
                width: 794,
                minHeight: 1123,
                transform: `scale(${previewZoom})`,
                transformOrigin: 'top center',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
