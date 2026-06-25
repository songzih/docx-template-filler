import { useState, useRef, useCallback, useEffect } from 'react';
import { Upload, FileText, Loader2, AlertCircle, Check, X, Plus } from 'lucide-react';
import type { Template } from '@/types';

interface FileUploadProps {
  onUpload: (template: Template) => void;
  loading: boolean;
  error: string | null;
  variant?: 'full' | 'card';
}

export function FileUpload({ onUpload, loading, error, variant = 'full' }: FileUploadProps) {
  const [dragOver, setDragOver] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [templateName, setTemplateName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const openConfirmDialog = useCallback((file: File) => {
    const defaultName = file.name.replace(/\.docx$/i, '');
    setSelectedFile(file);
    setTemplateName(defaultName);
    setShowConfirm(true);
    setTimeout(() => {
      if (nameInputRef.current) {
        nameInputRef.current.focus();
        nameInputRef.current.select();
      }
    }, 100);
  }, []);

  const handleConfirmUpload = useCallback(() => {
    if (!selectedFile || !templateName.trim()) return;
    setShowConfirm(false);
    const event = new CustomEvent('template-upload', {
      detail: { file: selectedFile, name: templateName.trim() }
    });
    window.dispatchEvent(event);
  }, [selectedFile, templateName]);

  const handleCancelUpload = useCallback(() => {
    setShowConfirm(false);
    setSelectedFile(null);
    setTemplateName('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const handleFile = useCallback(async (file: File) => {
    if (!file.name.endsWith('.docx')) {
      onUpload(null as any);
      return;
    }
    openConfirmDialog(file);
  }, [openConfirmDialog]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  // 监听外部触发上传的事件（如导航栏按钮）
  useEffect(() => {
    const triggerUpload = () => {
      fileInputRef.current?.click();
    };
    window.addEventListener('trigger-file-upload', triggerUpload);
    return () => window.removeEventListener('trigger-file-upload', triggerUpload);
  }, []);

  const triggerFileInput = () => fileInputRef.current?.click();

  // ===== 卡片变体（放在模板网格末尾） =====
  if (variant === 'card') {
    return (
      <>
        <div
          className={`bg-white rounded-xl border-2 border-dashed p-5 cursor-pointer transition-all duration-300
            flex flex-col items-center justify-center min-h-[180px] text-center
            ${dragOver
              ? 'border-blue-500 bg-blue-50 scale-[1.02]'
              : 'border-gray-300 hover:border-blue-400 hover:bg-blue-50/50'
            }
            ${loading ? 'pointer-events-none opacity-60' : ''}
          `}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          onClick={triggerFileInput}
        >
          {loading ? (
            <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
          ) : (
            <>
              <div className="w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center mb-2">
                <Plus className="w-6 h-6 text-blue-600" />
              </div>
              <p className="text-sm font-medium text-gray-700">上传新模板</p>
              <p className="text-xs text-gray-400 mt-1">拖拽或点击</p>
            </>
          )}
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx"
          className="hidden"
          onChange={handleChange}
        />

        {/* 确认上传对话框 */}
        {showConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6 animate-scale-in">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-semibold text-gray-900">确认上传</h3>
                <button
                  onClick={handleCancelUpload}
                  className="p-1 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5 text-gray-400" />
                </button>
              </div>
              <div className="mb-4">
                <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg mb-4">
                  <FileText className="w-8 h-8 text-blue-600 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      {selectedFile?.name}
                    </p>
                    <p className="text-xs text-gray-500">
                      {(selectedFile && (selectedFile.size / 1024 / 1024).toFixed(2)) || 0} MB
                    </p>
                  </div>
                </div>
                <label className="block text-sm font-medium text-gray-700 mb-1.5">
                  模板名称
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  value={templateName}
                  onChange={e => setTemplateName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleConfirmUpload();
                    if (e.key === 'Escape') handleCancelUpload();
                  }}
                  maxLength={100}
                  className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm
                    focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                  placeholder="请输入模板名称"
                />
                <p className="text-xs text-gray-400 mt-1">
                  默认为文件名（不含 .docx 扩展名）
                </p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  onClick={handleCancelUpload}
                  className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg
                    hover:bg-gray-50 font-medium text-sm transition-all"
                >
                  取消
                </button>
                <button
                  onClick={handleConfirmUpload}
                  disabled={!templateName.trim()}
                  className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg
                    hover:bg-blue-700 font-medium text-sm transition-all active:scale-95
                    disabled:opacity-50 disabled:cursor-not-allowed
                    flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  确认上传
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // ===== 完整变体（独立上传页） =====
  return (
    <div className="w-full">
      <div
        className={`relative border-2 border-dashed rounded-2xl p-12 text-center transition-all duration-300 cursor-pointer
          ${dragOver
            ? 'border-blue-500 bg-blue-50 scale-[1.02]'
            : 'border-gray-300 bg-gray-50/50 hover:border-blue-400 hover:bg-blue-50/50'
          }
          ${loading ? 'pointer-events-none opacity-60' : ''}
        `}
        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={triggerFileInput}
      >
        {loading ? (
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-12 h-12 text-blue-500 animate-spin" />
            <p className="text-gray-600 font-medium">正在解析模板文件...</p>
            <p className="text-sm text-gray-400">识别占位符和表格结构中</p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <div className="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center">
              <Upload className="w-8 h-8 text-blue-600" />
            </div>
            <div>
              <p className="text-lg font-semibold text-gray-800">
                拖拽 Word 模板到此处
              </p>
              <p className="text-sm text-gray-500 mt-1">
                或点击此处选择 .docx 文件
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs text-gray-400 mt-2">
              <FileText className="w-4 h-4" />
              <span>支持 .docx 格式，最大 10MB</span>
            </div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".docx"
          className="hidden"
          onChange={handleChange}
        />
      </div>

      {/* 确认上传对话框 */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 p-6 animate-scale-in">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">确认上传</h3>
              <button
                onClick={handleCancelUpload}
                className="p-1 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-gray-400" />
              </button>
            </div>
            <div className="mb-4">
              <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg mb-4">
                <FileText className="w-8 h-8 text-blue-600 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {selectedFile?.name}
                  </p>
                  <p className="text-xs text-gray-500">
                    {(selectedFile && (selectedFile.size / 1024 / 1024).toFixed(2)) || 0} MB
                  </p>
                </div>
              </div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                模板名称
              </label>
              <input
                ref={nameInputRef}
                type="text"
                value={templateName}
                onChange={e => setTemplateName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleConfirmUpload();
                  if (e.key === 'Escape') handleCancelUpload();
                }}
                maxLength={100}
                className="w-full px-3 py-2.5 border border-gray-300 rounded-lg text-sm
                  focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all"
                placeholder="请输入模板名称"
              />
              <p className="text-xs text-gray-400 mt-1">
                默认为文件名（不含 .docx 扩展名）
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handleCancelUpload}
                className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 rounded-lg
                  hover:bg-gray-50 font-medium text-sm transition-all"
              >
                取消
              </button>
              <button
                onClick={handleConfirmUpload}
                disabled={!templateName.trim()}
                className="flex-1 px-4 py-2.5 bg-blue-600 text-white rounded-lg
                  hover:bg-blue-700 font-medium text-sm transition-all active:scale-95
                  disabled:opacity-50 disabled:cursor-not-allowed
                  flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                确认上传
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 错误提示 */}
      {error && (
        <div className="mt-4 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-red-700 font-medium">上传失败</p>
            <p className="text-red-600 text-sm mt-0.5">{error}</p>
          </div>
        </div>
      )}
    </div>
  );
}
