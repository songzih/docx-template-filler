import { useState, useCallback } from 'react';
import type { Template, FillData, TableFillData } from '@/types';
import { uploadTemplate, getTemplate, deleteTemplate, exportDocument, getDownloadUrl } from '@/services/api';

export function useTemplateManager() {
  const [currentTemplate, setCurrentTemplate] = useState<Template | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = useCallback(async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const template = await uploadTemplate(file);
      setCurrentTemplate(template);
      return template;
    } catch (e: any) {
      setError(e.message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTemplate = useCallback(async (id: string) => {
    setLoading(true);
    setError(null);
    try {
      const template = await getTemplate(id);
      setCurrentTemplate(template);
      return template;
    } catch (e: any) {
      setError(e.message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, []);

  const remove = useCallback(async (id: string) => {
    setError(null);
    try {
      await deleteTemplate(id);
      if (currentTemplate?.id === id) setCurrentTemplate(null);
    } catch (e: any) {
      setError(e.message);
    }
  }, [currentTemplate]);

  const exportDoc = useCallback(async (
    fields: FillData,
    tableData: TableFillData
  ) => {
    if (!currentTemplate) throw new Error('请先选择模板');
    setLoading(true);
    setError(null);
    try {
      const result = await exportDocument(currentTemplate.id, fields, tableData);
      // 触发下载
      if (result.downloadUrl) {
        const link = document.createElement('a');
        link.href = getDownloadUrl(result.downloadUrl.split('/').pop()!);
        link.download = `${currentTemplate.name}_已填写.docx`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
      return result;
    } catch (e: any) {
      setError(e.message);
      throw e;
    } finally {
      setLoading(false);
    }
  }, [currentTemplate]);

  return {
    currentTemplate,
    setCurrentTemplate,
    loading,
    error,
    setError,
    upload,
    loadTemplate,
    remove,
    exportDoc,
  };
}
