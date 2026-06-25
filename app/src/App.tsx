import { useState, useCallback, useEffect } from 'react';
import type { Template, TemplateSummary, User } from '@/types';
import { FileUpload } from '@/components/FileUpload';
import { TemplateEditor } from '@/components/TemplateEditor';
import { LoginPage } from '@/components/LoginPage';
import {
  uploadTemplate, getTemplates, getTemplate, deleteTemplate,
  getCurrentUser, logout as apiLogout, getAuthToken
} from '@/services/api';
import { FileText, Upload, Sparkles, Shield, X, AlertCircle, Clock, Hash, Table2, BarChart3, History, Search, RotateCcw, Trash2, LogOut } from 'lucide-react';
import './App.css';

type Page = 'home' | 'editor';

interface ToastMessage {
  id: number;
  text: string;
  type: 'error' | 'success' | 'info';
}

let toastIdCounter = 0;

function App() {
  // ===== 认证状态 =====
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const [page, setPage] = useState<Page>('home');
  const [currentTemplate, setCurrentTemplate] = useState<Template | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [homeTemplates, setHomeTemplates] = useState<TemplateSummary[]>([]);
  const [homeLoading, setHomeLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null);

  // ===== 启动时检查认证状态 =====
  useEffect(() => {
    const checkAuth = async () => {
      const token = getAuthToken();
      if (!token) {
        setAuthLoading(false);
        return;
      }
      try {
        const user = await getCurrentUser();
        if (user) {
          setAuthUser(user);
        }
      } catch {
        // token 无效，忽略
      } finally {
        setAuthLoading(false);
      }
    };
    checkAuth();
  }, []);

  const handleLoginSuccess = useCallback(() => {
    // 重新检查认证状态
    getCurrentUser().then(user => {
      if (user) setAuthUser(user);
      setRefreshKey(k => k + 1);
    });
  }, []);

  const handleLogout = useCallback(() => {
    apiLogout();
    setAuthUser(null);
    setHomeTemplates([]);
    setCurrentTemplate(null);
    setPage('home');
    setSearchTerm('');
  }, []);

  /** 获取首页模板列表 */
  const loadHomeTemplates = useCallback(async () => {
    setHomeLoading(true);
    try {
      const list = await getTemplates({ sort: 'uploadTime', order: 'desc' });
      setHomeTemplates(list);
    } catch (e) {
      console.error('加载模板列表失败:', e);
    } finally {
      setHomeLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authUser) {
      loadHomeTemplates();
    }
  }, [loadHomeTemplates, refreshKey, authUser]);

  const navigateTo = useCallback((newPage: Page) => {
    setPage(newPage);
  }, []);

  const showToast = useCallback((text: string, type: ToastMessage['type'] = 'error') => {
    const id = ++toastIdCounter;
    setToasts(prev => [...prev.slice(-2), { id, text, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  }, []);

  // 监听上传事件
  useEffect(() => {
    const handleUpload = async (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.file) {
        setLoading(true);
        setError(null);
        try {
          const template = await uploadTemplate(detail.file, detail.name);
          setCurrentTemplate(template);
          navigateTo('editor');
          setRefreshKey(k => k + 1);
          showToast('模板上传成功！', 'success');
        } catch (err: any) {
          const msg = err.message || '上传失败';
          setError(msg);
          showToast(msg, 'error');
        } finally {
          setLoading(false);
        }
      }
    };
    window.addEventListener('template-upload', handleUpload);
    return () => window.removeEventListener('template-upload', handleUpload);
  }, [showToast, navigateTo]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleSelectTemplate = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const template = await getTemplate(id);
      setCurrentTemplate(template);
      navigateTo('editor');
    } catch (err: any) {
      const msg = err.message || '加载模板失败';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast, navigateTo]);

  const triggerFileUpload = useCallback(() => {
    window.dispatchEvent(new CustomEvent('trigger-file-upload'));
  }, []);

  const handleDeleteTemplate = useCallback(async (id: string) => {
    try {
      await deleteTemplate(id);
      setHomeTemplates(prev => prev.filter(t => t.id !== id));
      setDeleteConfirm(null);
      showToast('模板已删除', 'success');
    } catch (err: any) {
      const msg = err.message || '删除失败';
      showToast(msg, 'error');
      setDeleteConfirm(null);
    }
  }, [showToast]);

  // ===== 加载中（检查认证） =====
  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">加载中...</p>
        </div>
      </div>
    );
  }

  // ===== 未登录 → 显示登录页 =====
  if (!authUser) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  // ===== 通用导航栏 =====
  const NavBar = () => (
    <nav className="border-b bg-white/80 backdrop-blur-sm sticky top-0 z-50">
      <div className="max-w-screen-xl mx-auto px-6 h-16 flex items-center justify-between">
        <button
          onClick={() => navigateTo('home')}
          className="flex items-center gap-2 hover:opacity-80 transition-opacity"
        >
          <FileText className="w-7 h-7 text-blue-600" />
          <span className="text-xl font-bold text-gray-900">模板填写助手</span>
        </button>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500">{authUser.username}</span>
          <button
            onClick={triggerFileUpload}
            className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 text-white rounded-lg
              hover:bg-blue-700 text-sm font-medium transition-all active:scale-95"
          >
            <Upload className="w-4 h-4" />
            上传模板
          </button>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1.5 px-3 py-2 text-gray-500 hover:text-red-600
              hover:bg-red-50 rounded-lg text-sm transition-all"
            title="退出登录"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </nav>
  );

  const ToastContainer = () => (
    <div className="fixed top-20 right-6 z-[100] flex flex-col gap-2">
      {toasts.map(toast => (
        <div
          key={toast.id}
          className={`flex items-center gap-2 px-4 py-3 rounded-lg shadow-lg text-sm font-medium
            animate-slide-in-right max-w-sm
            ${toast.type === 'error' ? 'bg-red-50 text-red-800 border border-red-200' : ''}
            ${toast.type === 'success' ? 'bg-green-50 text-green-800 border border-green-200' : ''}
            ${toast.type === 'info' ? 'bg-blue-50 text-blue-800 border border-blue-200' : ''}`}
        >
          {toast.type === 'error' && <AlertCircle className="w-4 h-4 flex-shrink-0" />}
          <span className="flex-1">{toast.text}</span>
          <button
            onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))}
            className="flex-shrink-0 hover:opacity-70"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );

  const GlobalLoader = () => (
    loading ? (
      <div className="fixed inset-0 z-[90] flex items-center justify-center bg-white/60 backdrop-blur-sm">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
          <p className="text-sm text-gray-500">处理中...</p>
        </div>
      </div>
    ) : null
  );

  // 首页
  if (page === 'home') {
    const sortedTemplates = [...homeTemplates]
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0))
      .filter(t => !searchTerm || t.name.toLowerCase().includes(searchTerm.toLowerCase()));

    return (
      <div className="min-h-screen bg-gradient-to-b from-gray-50 to-white" onDragOver={handleDragOver}>
        <NavBar />
        <ToastContainer />
        <GlobalLoader />

        <div className="max-w-screen-xl mx-auto px-6 pt-8 pb-12">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">我的模板</h1>
              <p className="text-sm text-gray-500 mt-1">
                共 {homeTemplates.length} 个模板，点击开始填写
              </p>
            </div>
            {homeTemplates.length > 0 && (
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={e => setSearchTerm(e.target.value)}
                    placeholder="搜索模板..."
                    className="pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm
                      focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none w-48 sm:w-64"
                  />
                </div>
                <button
                  onClick={loadHomeTemplates}
                  className="p-2 border border-gray-300 rounded-lg text-gray-500 hover:bg-gray-100
                    hover:text-gray-700 transition-colors"
                  title="刷新列表"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {homeLoading ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 border-3 border-blue-200 border-t-blue-600 rounded-full animate-spin" />
            </div>
          ) : homeTemplates.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              <FileUpload
                onUpload={() => {}}
                loading={loading}
                error={null}
                variant="card"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {sortedTemplates.map(template => (
                <div
                  key={template.id}
                  className={`bg-white rounded-xl border p-5 cursor-pointer transition-all group relative
                    ${template.pinned
                      ? 'border-blue-300 ring-1 ring-blue-200 shadow-sm'
                      : 'border-gray-200 hover:border-blue-300 hover:shadow-md'
                    }`}
                >
                  <div onClick={() => deleteConfirm !== template.id && handleSelectTemplate(template.id)}>
                    {template.pinned && (
                      <span className="absolute -top-2 -right-2 px-2 py-0.5 bg-blue-600 text-white rounded-full text-xs font-medium shadow-sm z-10">
                        置顶
                      </span>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConfirm(deleteConfirm === template.id ? null : template.id);
                      }}
                      className="absolute top-3 right-3 p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50
                        rounded-lg transition-all opacity-0 group-hover:opacity-100 z-10"
                      title="删除模板"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <div className="flex items-start gap-3 mb-3">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0
                        ${template.pinned ? 'bg-blue-100' : 'bg-gray-100'}`}>
                        <FileText className={`w-5 h-5 ${template.pinned ? 'text-blue-600' : 'text-gray-500'}`} />
                      </div>
                      <div className="flex-1 min-w-0 pr-8">
                        <h3 className="font-semibold text-gray-900 truncate group-hover:text-blue-600 transition-colors">
                          {template.name}
                        </h3>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-gray-100 rounded text-xs text-gray-500">
                            <Hash className="w-2.5 h-2.5" />
                            {template.placeholderCount}
                          </span>
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-gray-100 rounded text-xs text-gray-500">
                            <Table2 className="w-2.5 h-2.5" />
                            {template.tableCount}
                          </span>
                          {template.useCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-green-50 text-green-700 rounded text-xs font-medium">
                              <BarChart3 className="w-2.5 h-2.5" />
                              {template.useCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-gray-400 pt-3 border-t">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {template.uploadTime
                          ? new Date(template.uploadTime).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })
                          : '—'}
                      </span>
                      {template.lastUsedTime && (
                        <span className="flex items-center gap-1">
                          <History className="w-3 h-3" />
                          {new Date(template.lastUsedTime).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' })}
                        </span>
                      )}
                    </div>
                  </div>

                  {deleteConfirm === template.id && (
                    <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-lg" onClick={(e) => e.stopPropagation()}>
                      <p className="text-xs text-red-700 mb-2">确定要删除此模板吗？此操作不可撤销。</p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleDeleteTemplate(template.id)}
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
                </div>
              ))}

              {!searchTerm && (
                <FileUpload
                  onUpload={() => {}}
                  loading={loading}
                  error={null}
                  variant="card"
                />
              )}
            </div>
          )}

          {!homeLoading && searchTerm && sortedTemplates.length === 0 && (
            <div className="text-center py-12">
              <Search className="w-10 h-10 mx-auto text-gray-300 mb-3" />
              <p className="text-gray-500">未找到包含 "{searchTerm}" 的模板</p>
              <button
                onClick={() => setSearchTerm('')}
                className="text-sm text-blue-600 hover:text-blue-700 mt-2"
              >
                清除搜索
              </button>
            </div>
          )}

          {error && (
            <div className="mt-6 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 max-w-lg mx-auto">
              <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-red-700 font-medium">上传失败</p>
                <p className="text-red-600 text-sm mt-0.5">{error}</p>
              </div>
            </div>
          )}
        </div>

        <div className="max-w-screen-xl mx-auto px-6 py-16">
          <div className="text-center mb-12">
            <h2 className="text-2xl font-bold text-gray-900">三大核心能力</h2>
            <p className="text-gray-500 mt-2">专为重复文档填写场景打造</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl border p-6 hover:shadow-md transition-all">
              <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center mb-4">
                <Sparkles className="w-5 h-5 text-blue-600" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-2">智能识别占位符</h3>
              <p className="text-sm text-gray-500">
                支持 {'{{双花括号}}'}、{'${变量}'}、【中文方括号】、__下划线__ 等多种格式，自动识别并生成填写表单。
              </p>
            </div>
            <div className="bg-white rounded-xl border p-6 hover:shadow-md transition-all">
              <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center mb-4">
                <FileText className="w-5 h-5 text-green-600" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-2">嵌套表格动态行</h3>
              <p className="text-sm text-gray-500">
                支持 Word 文档中嵌套表格的动态增减行，子表行数变化后外层表格结构保持不变，格式不丢失。
              </p>
            </div>
            <div className="bg-white rounded-xl border p-6 hover:shadow-md transition-all">
              <div className="w-10 h-10 rounded-lg bg-purple-100 flex items-center justify-center mb-4">
                <Shield className="w-5 h-5 text-purple-600" />
              </div>
              <h3 className="font-semibold text-gray-900 mb-2">格式 100% 保真</h3>
              <p className="text-sm text-gray-500">
                仅替换占位符内容，保留所有字体、颜色、边框、间距等格式属性。导出的 Word 文档可在 WPS、Office 中完美打开。
              </p>
            </div>
          </div>
        </div>

        <footer className="border-t py-8 text-center text-sm text-gray-400">
          模板填写助手 — 让文档填写更高效
        </footer>
      </div>
    );
  }

  // 编辑器页
  if (page === 'editor' && currentTemplate) {
    return (
      <div className="min-h-screen bg-gray-50" onDragOver={handleDragOver}>
        <ToastContainer />
        <GlobalLoader />
        <TemplateEditor
          template={currentTemplate}
          onBack={() => { setPage('home'); setCurrentTemplate(null); }}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <p className="text-gray-500 mb-4">页面加载中...</p>
        <button
          onClick={() => navigateTo('home')}
          className="text-blue-600 hover:text-blue-700 text-sm"
        >
          返回首页
        </button>
      </div>
    </div>
  );
}

export default App;
