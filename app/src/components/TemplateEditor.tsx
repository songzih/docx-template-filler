import { useState, useEffect, useRef, useMemo } from 'react';
import type { Template, FillData, TableFillData, MergeGroup } from '@/types';
import { PlaceholderEditor } from './PlaceholderEditor';
import { exportDocument, getDownloadUrl, getExportHistory, confirmPlaceholders, type ExportHistoryEntry } from '@/services/api';
import { groupFields, getInputType, getFieldIcon, type FieldMeta } from '@/lib/field-utils';
import { useDocxPreview } from '@/lib/useDocxPreview';
import {
  ArrowLeft, Download, AlertTriangle, CheckCircle2,
  Eye, PenLine, Loader2, Sparkles, Search, ChevronDown, ChevronRight,
  Info, Clock, FileText, ZoomIn, ZoomOut, Maximize2, Lock, ArrowRight, Layers
} from 'lucide-react';

interface TemplateEditorProps {
  template: Template;
  onBack: () => void;
}

type EditorStep = 'placeholders' | 'fill' | 'preview';

export function TemplateEditor({ template, onBack }: TemplateEditorProps) {
  const [step, setStep] = useState<EditorStep>(template.placeholdersConfirmed ? 'fill' : 'placeholders');
  const [placeholdersConfirmed, setPlaceholdersConfirmed] = useState(template.placeholdersConfirmed || false);
  const [fillData, setFillData] = useState<FillData>({});
  const [tableData] = useState<TableFillData>({});
  const [customPlaceholders, setCustomPlaceholders] = useState(template.placeholders);
  const [mergeGroups, setMergeGroups] = useState<MergeGroup[]>(template.mergeGroups || []);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [activeField, setActiveField] = useState<string | null>(null);
  const [emptyWarningOpen, setEmptyWarningOpen] = useState(false);
  const [fillSearch, setFillSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportHistory, setExportHistory] = useState<ExportHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const fieldRefs = useRef<Map<string, HTMLInputElement | HTMLTextAreaElement>>(new Map());

  // 已确认的模板直接跳到填写步骤
  useEffect(() => {
    if (template.placeholdersConfirmed) {
      setStep('fill');
    }
  }, [template.placeholdersConfirmed]);

  // 已合并的 cell 名称集合
  const mergedCellNames = useMemo(() => {
    const set = new Set<string>();
    mergeGroups.forEach(g => g.members.forEach(m => set.add(m)));
    return set;
  }, [mergeGroups]);

  // 展开合并组：将合并字段的多行文本拆分为各单元格的值
  const expandedFillData = useMemo(() => {
    const expanded: FillData = {};
    for (const [key, value] of Object.entries(fillData)) {
      // 跳过合并组的 key（以 merge_ 开头），单独处理
      if (key.startsWith('merge_')) continue;
      expanded[key] = value;
    }
    for (const group of mergeGroups) {
      const rawValue = fillData[group.id] || '';
      const lines = rawValue.split('\n');
      group.members.forEach((cellName, idx) => {
        expanded[cellName] = (lines[idx] || '').trim();
      });
    }
    return expanded;
  }, [fillData, mergeGroups]);

  // 当聚焦合并组时，高亮组内所有单元格
  const activeFields = useMemo(() => {
    if (!activeField) return [];
    const group = mergeGroups.find(g => g.id === activeField);
    return group ? group.members : [];
  }, [activeField, mergeGroups]);

  // ===== docx-preview 高保真预览（保留 Word 原格式） =====
  // 必须在所有 useEffect 之前调用 Hook
  const fillPreview = useDocxPreview({
    templateId: template.id,
    fillData: expandedFillData,
    activeField,
    activeFields,
    validationErrors,
    disabled: step !== 'fill',
    placeholders: customPlaceholders.map(p => p.name),
  });

  const previewOnly = useDocxPreview({
    templateId: template.id,
    fillData: expandedFillData,
    activeField,
    activeFields,
    validationErrors,
    disabled: step !== 'preview',
    placeholders: customPlaceholders.map(p => p.name),
  });

  // 加载导出历史
  const loadExportHistory = async () => {
    setHistoryLoading(true);
    try {
      const history = await getExportHistory(template.id);
      setExportHistory(history);
    } catch {
      // 静默失败
    } finally {
      setHistoryLoading(false);
    }
  };

  // 初始化填充数据
  useEffect(() => {
    const initData: FillData = {};
    // 普通占位符（不含合并组成员）
    customPlaceholders.forEach(p => {
      if (!mergedCellNames.has(p.name)) {
        initData[p.name] = '';
      }
    });
    // 合并组字段
    mergeGroups.forEach(g => {
      initData[g.id] = '';
    });
    setFillData(initData);
  }, [customPlaceholders, mergeGroups, mergedCellNames]);

  // 字段分组（排除合并组成员）
  const fieldGroups = useMemo(() => {
    const formPlaceholders = customPlaceholders.filter(p => !mergedCellNames.has(p.name));
    return groupFields(formPlaceholders, template.tableInfo);
  }, [customPlaceholders, template.tableInfo, mergedCellNames]);

  // 所有字段的扁平列表（用于键盘导航）
  const flatFields = useMemo(() => {
    const result: FieldMeta[] = [];
    fieldGroups.forEach(fields => result.push(...fields));
    return result;
  }, [fieldGroups]);

  // 搜索过滤后的分组
  const filteredGroups = useMemo(() => {
    if (!fillSearch.trim()) return fieldGroups;
    const q = fillSearch.toLowerCase();
    const filtered = new Map<string, FieldMeta[]>();
    fieldGroups.forEach((fields, group) => {
      const matched = fields.filter(f => f.name.toLowerCase().includes(q));
      if (matched.length > 0) filtered.set(group, matched);
    });
    return filtered;
  }, [fieldGroups, fillSearch]);

  // ===== 实时预览：fillData 变化时手动触发更新 =====
  useEffect(() => {
    // 触发 fillPreview 和 previewOnly 的更新
    if (fillPreview.requestUpdate) fillPreview.requestUpdate();
    if (previewOnly.requestUpdate) previewOnly.requestUpdate();
  }, [fillData, activeField, validationErrors]);

  // 校验
  const validate = (): string[] => {
    const errors: string[] = [];
    // 校验普通占位符（不含合并组成员）
    customPlaceholders.forEach(p => {
      if (mergedCellNames.has(p.name)) return;
      if (!fillData[p.name] || fillData[p.name].trim() === '') {
        errors.push(p.name);
      }
    });
    // 校验合并组
    mergeGroups.forEach(g => {
      if (!fillData[g.id] || fillData[g.id].trim() === '') {
        errors.push(g.id);
      }
    });
    setValidationErrors(errors);
    return errors;
  };

  // 导出文档
  const handleExport = async (skipValidation = false) => {
    setShowExportDialog(false);

    setExporting(true);
    try {
      const result = await exportDocument(template.id, expandedFillData, tableData);
      if (result.success && result.downloadUrl) {
        // 展示后端校验警告（如果有）
        if (result.validation?.warnings && result.validation.warnings.length > 0 && !skipValidation) {
          setValidationErrors(result.validation.warnings);
          setEmptyWarningOpen(true);
          setExporting(false);
          return;
        }

        const filename = result.downloadUrl.split('/').pop()!;
        const link = document.createElement('a');
        link.href = getDownloadUrl(filename);
        link.download = `${template.name}_已填写.docx`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // 刷新导出历史
        loadExportHistory();
      }
    } catch (e: any) {
      alert('导出失败: ' + e.message);
    } finally {
      setExporting(false);
    }
  };

  // 导出前确认弹窗
  const handleExportClick = () => {
    const errors = validate();
    if (errors.length > 0) {
      setShowExportDialog(true);
    } else {
      handleExport(true);
    }
  };

  // 键盘导航
  const handleFieldKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, currentIndex: number) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const nextIndex = currentIndex + 1;
      if (nextIndex < flatFields.length) {
        const nextField = flatFields[nextIndex];
        const el = fieldRefs.current.get(nextField.name);
        el?.focus();
        setActiveField(nextField.name);
      }
    } else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      const prevIndex = currentIndex - 1;
      if (prevIndex >= 0) {
        const prevField = flatFields[prevIndex];
        const el = fieldRefs.current.get(prevField.name);
        el?.focus();
        setActiveField(prevField.name);
      }
    }
  };

  // 字段值变化
  const handleFieldChange = (key: string, value: string) => {
    setFillData(prev => ({ ...prev, [key]: value }));
    if (validationErrors.includes(key) && value.trim()) {
      setValidationErrors(prev => prev.filter(e => e !== key));
    }
  };

  // 添加自定义占位符
  const handleAddPlaceholder = (name: string) => {
    if (customPlaceholders.some(p => p.name === name)) return;
    const newPh = { name, type: 'custom', count: 1 };
    setCustomPlaceholders([...customPlaceholders, newPh]);
    setFillData(prev => ({ ...prev, [name]: '' }));
  };

  const handleDeletePlaceholder = (name: string) => {
    setCustomPlaceholders(prev => prev.filter(p => p.name !== name));
    setFillData(prev => {
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  // 确认占位符，进入填写步骤（保存到服务器，后续不再需要确认）
  const handleConfirmPlaceholders = async () => {
    try {
      await confirmPlaceholders(template.id, customPlaceholders, mergeGroups);
    } catch {
      // 保存失败时仍然允许本地继续（降级处理）
    }
    setPlaceholdersConfirmed(true);
    setStep('fill');
  };

  // 合并选中的空白单元格
  const handleMergeCells = (cellNames: string[]) => {
    const groupId = `merge_${Date.now()}`;
    const groupName = `合并字段${mergeGroups.length + 1}`;
    setMergeGroups(prev => [...prev, { id: groupId, name: groupName, members: cellNames }]);
  };

  // 取消合并
  const handleUnmerge = (groupId: string) => {
    setMergeGroups(prev => prev.filter(g => g.id !== groupId));
  };

  // 分组折叠切换
  const toggleGroup = (group: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  // 获取字段的显示名称（合并组显示组名）
  const getDisplayName = (key: string): string => {
    const group = mergeGroups.find(g => g.id === key);
    return group ? group.name : key;
  };

  const filledCount = useMemo(() => {
    let count = 0;
    // 普通占位符
    customPlaceholders.forEach(p => {
      if (mergedCellNames.has(p.name)) return;
      if (fillData[p.name]?.trim()) count++;
    });
    // 合并组
    mergeGroups.forEach(g => {
      if (fillData[g.id]?.trim()) count++;
    });
    return count;
  }, [fillData, customPlaceholders, mergeGroups, mergedCellNames]);

  const totalCount = useMemo(() => {
    let count = 0;
    customPlaceholders.forEach(p => {
      if (!mergedCellNames.has(p.name)) count++;
    });
    count += mergeGroups.length;
    return count;
  }, [customPlaceholders, mergeGroups, mergedCellNames]);

  const completionPercent = totalCount > 0 ? Math.round((filledCount / totalCount) * 100) : 100;

  // 填入所有空字段
  const handleFillAllEmpty = () => {
    const updates: FillData = {};
    let emptyIdx = 0;
    // 普通占位符
    customPlaceholders.forEach(p => {
      if (mergedCellNames.has(p.name)) return;
      if (!fillData[p.name] || !fillData[p.name].trim()) {
        emptyIdx++;
        updates[p.name] = `[待填写-${emptyIdx}]`;
      }
    });
    // 合并组
    mergeGroups.forEach(g => {
      if (!fillData[g.id] || !fillData[g.id].trim()) {
        emptyIdx++;
        updates[g.id] = g.members.map(() => `[待填写-${emptyIdx}]`).join('\n');
      }
    });
    setFillData(prev => ({ ...prev, ...updates }));
    setValidationErrors([]);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* ========== 顶部导航 ========== */}
      <header className="bg-white border-b sticky top-0 z-50">
        <div className="max-w-screen-2xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
              title="返回模板库"
            >
              <ArrowLeft className="w-5 h-5 text-gray-600" />
            </button>
            <div>
              <h1 className="text-lg font-semibold text-gray-900">{template.name}</h1>
              <p className="text-xs text-gray-500">
                {customPlaceholders.length} 个占位符 · {template.tableInfo.length} 个表格
                {mergeGroups.length > 0 && ` · ${mergeGroups.length} 个合并字段`}
                {template.warnings && template.warnings.length > 0 && (
                  <span className="text-amber-500 ml-2" title={template.warnings.join('\n')}>
                    ({template.warnings.length} 个警告)
                  </span>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* 进度条 */}
            <div className="hidden sm:flex items-center gap-2 mr-2">
              <div className="w-28 h-2 bg-gray-200 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    completionPercent >= 100 ? 'bg-green-500' :
                    completionPercent >= 50 ? 'bg-blue-500' : 'bg-amber-400'
                  }`}
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
              <span className="text-xs text-gray-500 whitespace-nowrap">
                {filledCount}/{totalCount}
              </span>
            </div>

            {/* 步骤指示器 */}
            <div className="flex bg-gray-100 rounded-lg p-1">
              <button
                onClick={() => !placeholdersConfirmed && setStep('placeholders')}
                disabled={placeholdersConfirmed}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all flex items-center gap-1 ${
                  step === 'placeholders'
                    ? 'bg-white shadow text-blue-600'
                    : placeholdersConfirmed
                      ? 'text-gray-300 cursor-not-allowed'
                      : 'text-gray-600 hover:text-gray-800'
                }`}
              >
                {placeholdersConfirmed ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                占位符
              </button>
              <button
                onClick={() => placeholdersConfirmed && setStep('fill')}
                disabled={!placeholdersConfirmed}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                  step === 'fill' ? 'bg-white shadow text-blue-600' : placeholdersConfirmed ? 'text-gray-600 hover:text-gray-800' : 'text-gray-300 cursor-not-allowed'
                }`}
              >
                <PenLine className="w-4 h-4 inline mr-1" />
                填写
              </button>
              <button
                onClick={() => placeholdersConfirmed && setStep('preview')}
                disabled={!placeholdersConfirmed}
                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-all ${
                  step === 'preview' ? 'bg-white shadow text-blue-600' : placeholdersConfirmed ? 'text-gray-600 hover:text-gray-800' : 'text-gray-300 cursor-not-allowed'
                }`}
              >
                <Eye className="w-4 h-4 inline mr-1" />
                预览
              </button>
            </div>

            {/* 导出按钮 */}
            <button
              onClick={handleExportClick}
              disabled={exporting || filledCount === 0}
              className="flex items-center gap-2 px-5 py-2.5 bg-blue-600 text-white rounded-lg
                hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed
                font-medium text-sm transition-all active:scale-95 shadow-sm"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {exporting ? '生成中...' : '导出 Word'}
            </button>
          </div>
        </div>
      </header>

      {/* ========== 主内容区 ========== */}
      <div className="max-w-screen-2xl mx-auto p-6">
        {/* 步骤1：占位符管理 */}
        {step === 'placeholders' && (
          <div>
            <PlaceholderEditor
              placeholders={customPlaceholders}
              onAdd={handleAddPlaceholder}
              onDelete={handleDeletePlaceholder}
              templateId={template.id}
              mergeGroups={mergeGroups}
              onMerge={handleMergeCells}
              onUnmerge={handleUnmerge}
            />
            {/* 确认占位符按钮 */}
            <div className="mt-6 flex items-center justify-between bg-white rounded-xl border shadow-sm p-5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800">
                    已识别 {customPlaceholders.length} 个占位符
                    {mergeGroups.length > 0 && (
                      <span className="text-indigo-600 ml-1">· {mergeGroups.length} 个合并字段</span>
                    )}
                  </p>
                  <p className="text-xs text-gray-500">
                    确认后即可开始填写，确认后将无法再编辑占位符
                  </p>
                </div>
              </div>
              <button
                onClick={handleConfirmPlaceholders}
                disabled={totalCount === 0}
                className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-xl
                  hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed
                  font-medium text-sm transition-all active:scale-95 shadow-sm"
              >
                确认占位符，开始填写
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* 步骤2：填写表单 */}
        {step === 'fill' && (
          <div className="flex gap-6">
            {/* 左侧：实时预览（A4 比例） */}
            <div className="flex-1">
              <div className="bg-white rounded-xl border shadow-sm sticky top-24 flex flex-col">
                {/* 预览工具栏 */}
                <div className="px-4 py-2 border-b bg-gray-50/50 flex items-center gap-2 rounded-t-xl shrink-0">
                  <Eye className="w-4 h-4 text-gray-500" />
                  <span className="text-sm font-medium text-gray-700">实时预览</span>
                  <div className="ml-auto flex items-center gap-1">
                    <button
                      onClick={() => fillPreview.setZoom(z => Math.max(0.2, +(z - 0.1).toFixed(2)))}
                      className="p-1 hover:bg-gray-200 rounded transition-colors"
                      title="缩小"
                    >
                      <ZoomOut className="w-3.5 h-3.5 text-gray-500" />
                    </button>
                    <span
                      className="text-xs tabular-nums w-12 text-center cursor-pointer hover:text-blue-600"
                      onClick={() => fillPreview.setZoom(0.6)}
                      title="点击重置为适应"
                    >
                      {Math.round(fillPreview.zoom * 100)}%
                    </span>
                    <button
                      onClick={() => fillPreview.setZoom(z => Math.min(1.5, +(z + 0.1).toFixed(2)))}
                      className="p-1 hover:bg-gray-200 rounded transition-colors"
                      title="放大"
                    >
                      <ZoomIn className="w-3.5 h-3.5 text-gray-500" />
                    </button>
                    <button
                      onClick={() => fillPreview.setZoom(1)}
                      className="p-1 hover:bg-gray-200 rounded transition-colors ml-1"
                      title="实际尺寸 (100%)"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-gray-500" />
                    </button>
                  </div>
                  {validationErrors.length > 0 && (
                    <span className="text-xs text-amber-600 flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      {validationErrors.length} 项未填写
                    </span>
                  )}
                  {filledCount === totalCount && totalCount > 0 && !validationErrors.length && (
                    <span className="text-xs text-green-600 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      全部完成
                    </span>
                  )}
                </div>
                {/* A4 预览内容（docx-preview 高保真渲染） */}
                <div className="overflow-auto p-4 flex-1 flex items-start justify-center">
                  {fillPreview.loading && (
                    <div className="flex items-center gap-2 text-gray-400 py-20">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span className="text-sm">正在渲染文档预览...</span>
                    </div>
                  )}
                  {fillPreview.error && (
                    <div className="text-red-500 text-sm py-20 text-center">
                      <p>预览加载失败: {fillPreview.error}</p>
                      <button onClick={() => fillPreview.rerender()} className="mt-2 underline">刷新重试</button>
                    </div>
                  )}
                  <div
                    ref={fillPreview.containerRef}
                    className="shadow-lg origin-top"
                    style={{
                      width: 794,
                      minHeight: 1123,
                      transform: `scale(${fillPreview.zoom})`,
                      transformOrigin: 'top center',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* 右侧：填写表单 */}
            <div className="w-[440px] flex-shrink-0 space-y-4">
              <div className="bg-white rounded-xl border shadow-sm sticky top-24">
                <div className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl">
                  <h3 className="text-sm font-semibold text-gray-800">填写内容</h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    已填 {filledCount} / {totalCount} 项
                    {filledCount < totalCount && (
                      <button
                        onClick={handleFillAllEmpty}
                        className="ml-2 text-blue-600 hover:text-blue-700 underline"
                      >
                        一键填充空字段
                      </button>
                    )}
                  </p>
                </div>

                {/* 搜索框 */}
                <div className="px-4 pt-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      type="text"
                      value={fillSearch}
                      onChange={e => setFillSearch(e.target.value)}
                      placeholder="搜索字段..."
                      className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm
                        focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* 分组表单区域 */}
                <div className="p-4 max-h-[calc(100vh-300px)] overflow-auto">
                  {/* 合并字段区域 */}
                  {mergeGroups.length > 0 && (
                    <div className="mb-4">
                      <div className="flex items-center gap-2 mb-2 px-1">
                        <Layers className="w-3.5 h-3.5 text-indigo-500" />
                        <span className="text-xs font-semibold text-indigo-600 uppercase tracking-wider">
                          合并字段
                        </span>
                        <span className="text-xs text-gray-400">({mergeGroups.length})</span>
                      </div>
                      <div className="space-y-3">
                        {mergeGroups
                          .filter(g => !fillSearch.trim() || g.name.toLowerCase().includes(fillSearch.toLowerCase()))
                          .map(group => {
                            const isError = validationErrors.includes(group.id);
                            const isEmpty = !fillData[group.id]?.trim();
                            const value = fillData[group.id] || '';
                            const lineCount = value.split('\n').length;
                            const maxLines = group.members.length;

                            return (
                              <div key={group.id} className="space-y-1">
                                {/* 标签行 */}
                                <div className="flex items-center gap-1.5">
                                  <label
                                    className={`text-sm font-medium cursor-pointer select-none flex-1 truncate ${
                                      isError ? 'text-red-600' :
                                      isEmpty ? 'text-gray-700' : 'text-gray-900'
                                    }`}
                                    onClick={() => {
                                      const el = fieldRefs.current.get(group.id);
                                      el?.focus();
                                    }}
                                  >
                                    <span className="inline-flex items-center gap-1.5">
                                      <Layers className="w-3 h-3 text-indigo-500" />
                                      {group.name}
                                    </span>
                                  </label>
                                  <span className="text-[10px] text-gray-400 whitespace-nowrap">
                                    {group.members.length} 个单元格
                                  </span>
                                  {isError && (
                                    <span className="text-red-500 text-[10px] font-medium whitespace-nowrap bg-red-50 px-1.5 py-0.5 rounded">
                                      *必填
                                    </span>
                                  )}
                                  {!isEmpty && !isError && (
                                    <CheckCircle2 className="w-3 h-3 text-green-500 flex-shrink-0" />
                                  )}
                                </div>

                                {/* 文本框 */}
                                <textarea
                                  ref={el => {
                                    if (el) fieldRefs.current.set(group.id, el);
                                    else fieldRefs.current.delete(group.id);
                                  }}
                                  value={value}
                                  onChange={e => handleFieldChange(group.id, e.target.value)}
                                  onFocus={() => setActiveField(group.id)}
                                  onBlur={() => setActiveField(null)}
                                  onKeyDown={e => {
                                    // 限制行数不超过成员数量
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      if (lineCount >= maxLines) {
                                        e.preventDefault();
                                      }
                                    }
                                  }}
                                  placeholder={`每行一个内容，最多 ${maxLines} 行`}
                                  rows={Math.min(maxLines, 6)}
                                  className={`w-full px-3 py-2 border rounded-lg text-sm resize-y min-h-[60px]
                                    focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none
                                    transition-all ${
                                    isError
                                      ? 'border-red-300 bg-red-50/50'
                                      : !isEmpty
                                      ? 'border-green-200 bg-green-50/30'
                                      : 'border-gray-300'
                                  }`}
                                />

                                {/* 行数提示 */}
                                <div className="flex items-center justify-between text-[10px]">
                                  <span className="text-gray-400">
                                    第 {Math.min(lineCount, maxLines)} / {maxLines} 行
                                  </span>
                                  <span className="text-gray-400 truncate ml-2" title={group.members.join(', ')}>
                                    {group.members.join(' · ')}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  {Array.from(filteredGroups.entries()).map(([group, fields]) => {
                    const isCollapsed = collapsedGroups.has(group);
                    return (
                      <div key={group} className="mb-4 last:mb-0">
                        {/* 分组标题 */}
                        <button
                          onClick={() => toggleGroup(group)}
                          className="w-full flex items-center gap-2 mb-2 px-1 text-left group"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5 text-gray-400" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
                          )}
                          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                            {group}
                          </span>
                          <span className="text-xs text-gray-400">
                            ({fields.length})
                          </span>
                        </button>

                        {!isCollapsed && (
                          <div className="space-y-3">
                            {fields.map(field => {
                              const flatIdx = flatFields.findIndex(f => f.name === field.name);
                              const isError = validationErrors.includes(field.name);
                              const isEmpty = !fillData[field.name]?.trim();
                              const inputType = getInputType(field.inputType);

                              return (
                                <div key={field.name} className="space-y-1 group">
                                  {/* 标签行 */}
                                  <div className="flex items-center gap-1.5">
                                    <label
                                      className={`text-sm font-medium cursor-pointer select-none flex-1 truncate ${
                                        isError ? 'text-red-600' : 
                                        isEmpty ? 'text-gray-700' : 'text-gray-900'
                                      }`}
                                      onClick={() => {
                                        const el = fieldRefs.current.get(field.name);
                                        el?.focus();
                                      }}
                                      title={field.name}
                                    >
                                      <span className="inline-flex items-center gap-1.5">
                                        <span className="text-xs">{getFieldIcon(field.inputType)}</span>
                                        {field.name}
                                      </span>
                                    </label>
                                    {isError && (
                                      <span className="text-red-500 text-[10px] font-medium whitespace-nowrap bg-red-50 px-1.5 py-0.5 rounded">
                                        *必填
                                      </span>
                                    )}
                                    {!isEmpty && !isError && (
                                      <CheckCircle2 className="w-3 h-3 text-green-500 flex-shrink-0" />
                                    )}
                                  </div>

                                  {/* 输入框 */}
                                  <input
                                    ref={el => {
                                      if (el) fieldRefs.current.set(field.name, el);
                                      else fieldRefs.current.delete(field.name);
                                    }}
                                    type={inputType}
                                    value={fillData[field.name] || ''}
                                    onChange={e => handleFieldChange(field.name, e.target.value)}
                                    onFocus={() => setActiveField(field.name)}
                                    onBlur={() => setActiveField(null)}
                                    onKeyDown={e => {
                                      if (inputType === 'date' || inputType === 'number') return;
                                      handleFieldKeyDown(e, flatIdx);
                                    }}
                                    placeholder={field.placeholder}
                                    className={`w-full px-3 py-2 border rounded-lg text-sm 
                                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none
                                      transition-all group-hover:border-blue-300 ${
                                      isError 
                                        ? 'border-red-300 bg-red-50/50'
                                        : !isEmpty
                                        ? 'border-green-200 bg-green-50/30'
                                        : 'border-gray-300'
                                    }`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {flatFields.length === 0 && mergeGroups.length === 0 && (
                    <div className="text-center py-8 text-gray-400">
                      <p className="text-sm">暂无占位符</p>
                      <p className="text-xs mt-1">请先在"占位符"步骤中添加</p>
                    </div>
                  )}

                  {flatFields.length > 0 && filteredGroups.size === 0 && mergeGroups.filter(g => g.name.toLowerCase().includes(fillSearch.toLowerCase())).length === 0 && fillSearch.trim() && (
                    <div className="text-center py-8 text-gray-400">
                      <Search className="w-6 h-6 mx-auto mb-2 opacity-30" />
                      <p className="text-sm">未找到匹配 " {fillSearch}" 的字段</p>
                    </div>
                  )}
                </div>
              </div>

              {/* 填写提示 */}
              <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 flex items-start gap-2">
                <Info className="w-4 h-4 text-blue-500 flex-shrink-0 mt-0.5" />
                <p className="text-xs text-blue-700">
                  按 <kbd className="px-1.5 py-0.5 bg-blue-100 rounded text-[10px] font-mono">Enter</kbd> 跳转到下一字段，
                  <kbd className="px-1.5 py-0.5 bg-blue-100 rounded text-[10px] font-mono mx-0.5">Shift+Enter</kbd> 返回上一字段。
                  {mergeGroups.length > 0 && '合并字段中每行对应一个单元格，行数不超过单元格数量。'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 步骤3：完整预览（A4 比例，docx-preview 高保真） */}
        {step === 'preview' && (
          <div className="flex justify-center">
            <div className="w-[794px] shrink-0">
              <div className="bg-white rounded-xl border shadow-sm">
                <div className="px-5 py-3 border-b bg-gray-50/50 flex items-center justify-between rounded-t-xl">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-gray-500" />
                    <span className="text-sm font-medium text-gray-700">文档预览</span>
                  </div>
                  <span className="text-xs text-gray-400">
                    {template.name} · {filledCount}/{totalCount} 已填写
                  </span>
                </div>
                <div className="p-8 flex justify-center">
                  {previewOnly.loading && (
                    <div className="flex items-center gap-2 text-gray-400 py-20">
                      <Loader2 className="w-5 h-5 animate-spin" />
                      <span className="text-sm">正在渲染文档预览...</span>
                    </div>
                  )}
                  {previewOnly.error && (
                    <div className="text-red-500 text-sm py-20 text-center">
                      <p>预览加载失败: {previewOnly.error}</p>
                      <button onClick={() => previewOnly.rerender()} className="mt-2 underline">刷新重试</button>
                    </div>
                  )}
                  <div
                    ref={previewOnly.containerRef}
                    className="shadow-lg"
                    style={{ width: 794, minHeight: 1123 }}
                  />
                </div>
              </div>

            {/* 未填写字段提醒 */}
            {validationErrors.length > 0 && (
              <div className="mt-4 p-4 bg-amber-50 border border-amber-200 rounded-xl">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-amber-800">
                      以下 {validationErrors.length} 个字段尚未填写
                    </p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      {validationErrors.map(name => (
                        <button
                          key={name}
                          onClick={() => setStep('fill')}
                          className="px-2.5 py-1 bg-amber-100 text-amber-700 rounded-md text-xs font-medium
                            hover:bg-amber-200 transition-colors"
                        >
                          {getDisplayName(name)}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex gap-2">
                      <button
                        onClick={() => setStep('fill')}
                        className="px-3 py-1.5 bg-amber-600 text-white rounded-md text-xs
                          hover:bg-amber-700 transition-colors"
                      >
                        返回填写
                      </button>
                      <button
                        onClick={() => handleExport(true)}
                        disabled={exporting}
                        className="px-3 py-1.5 border border-amber-300 text-amber-700 rounded-md text-xs
                          hover:bg-amber-100 transition-colors"
                      >
                        忽略并导出
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 导出历史面板 */}
            <div className="mt-4 bg-white rounded-xl border shadow-sm">
              <div
                className="px-5 py-3 border-b bg-gray-50/50 rounded-t-xl flex items-center justify-between cursor-pointer hover:bg-gray-100 transition-colors"
                onClick={loadExportHistory}
              >
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-gray-500" />
                  <span className="text-sm font-medium text-gray-700">导出历史</span>
                  {exportHistory.length > 0 && (
                    <span className="px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded text-xs font-medium">
                      {exportHistory.length}
                    </span>
                  )}
                </div>
                {historyLoading && (
                  <Loader2 className="w-4 h-4 text-gray-400 animate-spin" />
                )}
              </div>
              {exportHistory.length > 0 && (
                <div className="divide-y max-h-48 overflow-auto">
                  {exportHistory.slice().reverse().map((entry, i) => (
                    <div key={i} className="px-5 py-2.5 flex items-center justify-between group hover:bg-gray-50">
                      <div className="flex items-center gap-3 min-w-0">
                        <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" />
                        <div>
                          <p className="text-sm text-gray-700 truncate">{entry.fileName}</p>
                          <p className="text-xs text-gray-400">
                            {new Date(entry.time).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {entry.fieldCount} 字段 · {entry.tableRowCount} 表行
                          </p>
                        </div>
                      </div>
                      <a
                        href={getDownloadUrl(entry.fileName)}
                        download
                        className="opacity-0 group-hover:opacity-100 transition-opacity px-2 py-1 bg-blue-50 text-blue-600 rounded text-xs hover:bg-blue-100"
                      >
                        下载
                      </a>
                    </div>
                  ))}
                </div>
              )}
              {!historyLoading && exportHistory.length === 0 && (
                <div className="px-5 py-6 text-center text-sm text-gray-400">
                  暂无导出记录，点击上方「导出文档」按钮开始
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* ========== 导出确认弹窗 ========== */}
      {showExportDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 bg-amber-100 rounded-lg">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">确认导出</h3>
                <p className="text-sm text-gray-500 mt-1">
                  有 <strong className="text-amber-600">{validationErrors.length}</strong> 个字段尚未填写，导出的文档中将保留占位符。
                </p>
              </div>
            </div>

            <div className="mb-4 p-3 bg-gray-50 rounded-lg max-h-40 overflow-auto">
              <div className="flex flex-wrap gap-1.5">
                {validationErrors.map(name => (
                  <span key={name} className="px-2 py-1 bg-amber-100 text-amber-700 rounded text-xs">
                    {getDisplayName(name)}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setShowExportDialog(false)}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium
                  hover:bg-gray-50 transition-colors"
              >
                返回继续填写
              </button>
              <button
                onClick={() => handleExport(true)}
                className="flex-1 px-4 py-2.5 bg-amber-600 text-white rounded-lg text-sm font-medium
                  hover:bg-amber-700 transition-colors"
              >
                仍要导出
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 未填写提醒（从预览步骤点导出时） */}
      {emptyWarningOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 p-6 animate-in fade-in zoom-in-95">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 bg-red-100 rounded-lg">
                <AlertTriangle className="w-6 h-6 text-red-600" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">存在未填写字段</h3>
                <p className="text-sm text-gray-500 mt-1">
                  有 <strong className="text-red-600">{validationErrors.length}</strong> 个字段尚未填写。
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => setEmptyWarningOpen(false)}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg text-sm font-medium
                  hover:bg-gray-50 transition-colors"
              >
                返回填写
              </button>
              <button
                onClick={() => handleExport(true)}
                className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg text-sm font-medium
                  hover:bg-blue-700 transition-colors"
              >
                忽略并导出
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
