/**
 * docx-preview 高保真预览 Hook
 *
 * 使用 docx-preview 渲染原始 .docx 文件，保留 Word 原生格式（表格、字体、排版等），
 * 并支持占位符高亮 + 实时填充值更新。
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { renderAsync } from 'docx-preview';
import type { FillData } from '@/types';
import { authFetch } from '@/services/api';

/** 占位符匹配模式列表（与后端保持一致） */
const PLACEHOLDER_PATTERNS = [
  /\{\{([^}]+)\}\}/g,
  /\$\{([^}]+)\}/g,
  /【([^】]+)】/g,
  /__([^_]+)__/g,
  /<<([^>]+)>>/g,
  // {} 空占位符（需要特殊处理，因为无法从文本本身区分不同实例）
];

/**
 * 从文本中提取所有占位符名称
 */
export function extractPlaceholderNames(text: string): string[] {
  const names: string[] = [];
  for (const pattern of PLACEHOLDER_PATTERNS) {
    let m;
    const regex = new RegExp(pattern.source, 'g');
    while ((m = regex.exec(text)) !== null) {
      const name = m[1].trim();
      if (name && !names.includes(name)) names.push(name);
    }
  }
  return names;
}

interface UseDocxPreviewOptions {
  /** 模板 ID */
  templateId: string;
  /** 填充数据 */
  fillData: FillData;
  /** 当前聚焦的字段名 */
  activeField?: string | null;
  /** 当前聚焦的多个字段名（合并组场景：高亮组内所有单元格） */
  activeFields?: string[];
  /** 未填写的字段名列表 */
  validationErrors?: string[];
  /** 容器额外 className */
  containerClassName?: string;
  /** docx-preview 渲染配置（可选） */
  renderOptions?: any;
  /** 是否禁用渲染（默认 false） */
  disabled?: boolean;
  /** 占位符名称列表（用于标记未匹配模式的自定义占位符） */
  placeholders?: string[];
}

interface UseDocxPreviewReturn {
  /** 绑定到预览容器 div 的 ref */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** 加载状态 */
  loading: boolean;
  /** 错误信息 */
  error: string | null;
  /** 强制重新渲染（如模板变化时） */
  rerender: () => void;
  /** 当前缩放比例 */
  zoom: number;
  /** 设置缩放比例（支持函数形式） */
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  /** 手动触发预览更新（用于 fillData 变化后手动调用） */
  requestUpdate: () => void;
}

/**
 * docx-preview 预览 Hook
 */
export function useDocxPreview({
  templateId,
  fillData,
  activeField = null,
  activeFields = [],
  validationErrors = [],
  containerClassName = '',
  renderOptions,
  disabled = false,
  placeholders,
}: UseDocxPreviewOptions): UseDocxPreviewReturn {
  const containerRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.6);
  // renderKey 用于强制重新渲染（state 才能触发 useEffect）
  const [renderKey, setRenderKey] = useState(0);
  // 是否正在渲染中（防止重复触发）
  const isRenderingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  
  // 用 ref 持有最新值，避免 renderDocx 依赖频繁变化
  const fillDataRef = useRef(fillData);
  const activeFieldRef = useRef(activeField);
  const activeFieldsRef = useRef(activeFields);
  const errorsRef = useRef(validationErrors);
  const placeholdersRef = useRef(placeholders);
  // 待处理的更新请求
  const pendingUpdateRef = useRef(false);
  
  // 更新 ref 中的最新值
  useEffect(() => { fillDataRef.current = fillData; }, [fillData]);
  useEffect(() => { activeFieldRef.current = activeField; }, [activeField]);
  useEffect(() => { activeFieldsRef.current = activeFields; }, [activeFields]);
  useEffect(() => { errorsRef.current = validationErrors; }, [validationErrors]);
  useEffect(() => { placeholdersRef.current = placeholders; }, [placeholders]);

  // 核心渲染函数
  const renderDocx = useCallback(async (signal?: AbortSignal) => {
    const container = containerRef.current;
    if (!container || !templateId || disabled) return;

    isRenderingRef.current = true;

    const currentFillData = fillDataRef.current;
    const currentActiveField = activeFieldRef.current;
    const currentErrors = errorsRef.current;

    setLoading(true);
    setError(null);

    try {
      // 1. 获取原始 .docx 文件（带认证 token）
      const res = await authFetch(`/api/templates/${templateId}/file`, { signal });
      if (!res.ok) throw new Error(`获取文件失败 (${res.status})`);
      const arrayBuffer = await res.arrayBuffer();
      if (signal?.aborted) return;

      // 2. 清空容器并设置样式
      container.innerHTML = '';
      container.className = containerClassName;

      // 3. 用 docx-preview 渲染
      await renderAsync(arrayBuffer, container, undefined, {
        className: 'docx-renderer',
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        ignoreLastRenderedPageBreak: true,
        experimental: false,
        trimXmlDeclaration: true,
        useBase64URL: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        renderEndnotes: true,
        ...renderOptions,
      });
      if (signal?.aborted) return;

      // 4. 后处理：标记和替换占位符
      processPlaceholders(container, currentFillData, currentActiveField, activeFieldsRef.current, currentErrors, placeholdersRef.current);

      isRenderingRef.current = false;
      setLoading(false);

      // 5. 如果有待处理的更新请求，立即执行
      if (pendingUpdateRef.current) {
        pendingUpdateRef.current = false;
        // 使用最新的 fillData 更新占位符值
        updateFillValues(
          container,
          fillDataRef.current,
          activeFieldRef.current,
          errorsRef.current,
          activeFieldsRef.current
        );
      }
    } catch (e: any) {
      if (e?.name === 'AbortError') return;
      isRenderingRef.current = false;
      const msg = e instanceof Error ? e.message : String(e || '未知错误');
      console.error('[useDocxPreview] 渲染失败:', msg);
      setError(msg);
      setLoading(false);
    }
  }, [templateId, containerClassName, disabled]);

  // 初始渲染 + 模板切换时重新渲染
  useEffect(() => {
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;

    renderDocx(controller.signal);

    return () => controller.abort();
  }, [templateId, renderKey, renderDocx]);

  // disabled 变化时，如果是从禁用变为启用，需要重新渲染
  const prevDisabledRef = useRef(disabled);
  useEffect(() => {
    if (prevDisabledRef.current && !disabled) {
      // 从禁用变为启用，重新渲染
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      renderDocx(controller.signal);
    }
    prevDisabledRef.current = disabled;
  }, [disabled]);

  // 手动触发更新（由父组件调用）
  const requestUpdate = useCallback(() => {
    const container = containerRef.current;
    
    // 场景 1：容器还没有准备好
    if (!container) {
      console.warn('[useDocxPreview] requestUpdate: container not ready, queuing update');
      pendingUpdateRef.current = true;
      return;
    }
    
    // 场景 2：正在渲染中，排队等待
    if (isRenderingRef.current) {
      console.warn('[useDocxPreview] requestUpdate: still rendering, queuing update');
      pendingUpdateRef.current = true;
      return;
    }
    
    // 场景 3：直接更新占位符值
    const phSpans = container.querySelectorAll('.dp-ph');
    if (phSpans.length > 0) {
      // 有占位符标记，直接更新值
      console.log(`[useDocxPreview] requestUpdate: updating ${phSpans.length} placeholders`);
      updateFillValues(container, fillDataRef.current, activeFieldRef.current, errorsRef.current, activeFieldsRef.current);
    } else {
      // 没有占位符标记，需要完整重新渲染
      console.warn('[useDocxPreview] requestUpdate: no .dp-ph spans, triggering full re-render');
      pendingUpdateRef.current = true;
      setRenderKey(k => k + 1);
    }
  }, []);

  const rerender = useCallback(() => {
    setRenderKey(k => k + 1);
  }, []);

  return { containerRef, loading, error, rerender, zoom, setZoom, requestUpdate };
}

// ==================== DOM 操作函数 ====================

/**
 * 遍历所有文本节点，处理占位符
 */
function processPlaceholders(
  container: HTMLElement,
  fillData: FillData,
  activeField: string | null,
  activeFields: string[],
  errors: string[],
  placeholders?: string[]
) {
  // 标记占位符节点
  markPlaceholderNodes(container);

  // 额外：匹配用户手动添加的占位符名称（不在模式中的）
  if (placeholders && placeholders.length > 0) {
    // 找出尚未被标记的占位符名称
    const existingNames = new Set<string>();
    container.querySelectorAll('.dp-ph').forEach(el => {
      const name = el.getAttribute('data-ph-name');
      if (name) existingNames.add(name);
    });
    const missing = placeholders.filter(p => !existingNames.has(p));

    // 分类处理：cell_XXX 走空单元格标记逻辑，其余走文本匹配
    const cellPlaceholders = missing.filter(p => /^cell_\d{3}$/.test(p));
    const textPlaceholders = missing.filter(p => !/^cell_\d{3}$/.test(p));

    if (cellPlaceholders.length > 0) {
      console.log(`[useDocxPreview] Marking ${cellPlaceholders.length} empty table cells as placeholders`);
      markEmptyCellsInPreview(container, cellPlaceholders);
    }

    if (textPlaceholders.length > 0) {
      console.log(`[useDocxPreview] Marking ${textPlaceholders.length} user-defined placeholders:`, textPlaceholders);
      markUserPlaceholders(container, textPlaceholders);
    }
  }

  // 用填充数据替换
  updateFillValues(container, fillData, activeField, errors, activeFields);
}

/**
 * 在渲染后的 DOM 中查找并标记所有包含占位符的文本节点
 * 将它们包裹在 <span class="dp-ph"> 中以便后续更新
 */
function markPlaceholderNodes(root: Node) {
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
    null as unknown as NodeFilter
  );

  const textNodes: Text[] = [];
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    if (node.textContent && hasPlaceholder(node.textContent)) {
      textNodes.push(node);
    }
  }

  console.log(`[useDocxPreview] markPlaceholderNodes: found ${textNodes.length} text nodes with placeholders`);

  // 用于 {} 空占位符的计数器（跨所有文本节点递增）
  let emptyBraceCounter = 1;

  for (const textNode of textNodes) {
    emptyBraceCounter = wrapPlaceholderText(textNode, emptyBraceCounter);
  }

  // 验证标记结果
  const markedCount = (root as HTMLElement).querySelectorAll('.dp-ph').length;
  console.log(`[useDocxPreview] markPlaceholderNodes: ${markedCount} placeholders marked in total`);
  
  // 调试：输出容器中的前几个文本节点内容
  if (markedCount === 0) {
    console.warn('[useDocxPreview] No placeholders marked! Dumping container text content:');
    const allTexts = (root as HTMLElement).innerText;
    console.warn('[useDocxPreview] Container innerText (first 500 chars):', allTexts.substring(0, 500));
    
    // 输出原始 HTML 片段
    const htmlSnippet = (root as HTMLElement).innerHTML.substring(0, 1000);
    console.warn('[useDocxPreview] Container HTML snippet:', htmlSnippet);
  }
}

/** 检查文本是否包含占位符 */
function hasPlaceholder(text: string): boolean {
  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (pattern instanceof RegExp) {
      pattern.lastIndex = 0;
      if (pattern.test(text)) return true;
    }
  }
  // 特殊处理 {} 空占位符
  if (/^\{\}$/.test(text.trim()) || /\{\}/.test(text)) return true;
  return false;
}

/** 占位符匹配结果 */
interface PhMatch {
  start: number;
  end: number;
  name: string;
  fullMatch: string;
  raw: string;
}

/** 将文本节点中的占位符部分包裹在 <span> 中
 *  @returns 更新后的空占位符计数器（用于跨节点递增）
 */
function wrapPlaceholderText(textNode: Text, emptyBraceCounter: number): number {
  const text = textNode.textContent || '';
  
  // 特殊处理：纯 {} 空占位符（整个文本就是 {}）
  if (/^\{\}$/.test(text.trim())) {
    const name = `empty_field_${String(emptyBraceCounter).padStart(3, '0')}`;
    console.log(`[useDocxPreview] Found empty brace {}, assigning name: ${name}`);
    
    const span = document.createElement('span');
    span.className = 'dp-ph dp-unfilled';
    span.setAttribute('data-ph-name', name);
    span.textContent = `[${name}]`;
    
    const parent = textNode.parentNode;
    if (parent) {
      parent.replaceChild(span, textNode);
    }
    return emptyBraceCounter + 1;
  }

  // 处理混合文本中包含 {} 的情况（如 "姓名: {}, 年龄: {}"）
  if (text.includes('{}')) {
    const fragments: (string | HTMLSpanElement)[] = [];
    let lastIndex = 0;
    let idx = text.indexOf('{}');
    
    while (idx !== -1) {
      if (idx > lastIndex) {
        fragments.push(text.slice(lastIndex, idx));
      }
      
      const name = `empty_field_${String(emptyBraceCounter).padStart(3, '0')}`;
      const span = document.createElement('span');
      span.className = 'dp-ph dp-unfilled';
      span.setAttribute('data-ph-name', name);
      span.textContent = `[${name}]`;
      fragments.push(span);
      
      emptyBraceCounter++;
      lastIndex = idx + 2; // '{}' 的长度是 2
      idx = text.indexOf('{}', lastIndex);
    }
    
    if (lastIndex < text.length) {
      fragments.push(text.slice(lastIndex));
    }
    
    if (fragments.length > 1) {
      const parent = textNode.parentNode;
      if (parent) {
        const frag = document.createDocumentFragment();
        for (const piece of fragments) {
          if (typeof piece === 'string') {
            frag.appendChild(document.createTextNode(piece));
          } else {
            frag.appendChild(piece);
          }
        }
        parent.replaceChild(frag, textNode);
      }
      return emptyBraceCounter;
    }
  }

  // 常规命名占位符处理（{{name}}, ${name}, 【name】, __name__, <<name>>）
  const fragments: (string | HTMLSpanElement)[] = [];
  let lastIndex = 0;
  const allMatches: PhMatch[] = [];

  // 收集所有匹配（排除已处理的 {}）
  for (const pattern of PLACEHOLDER_PATTERNS) {
    if (!(pattern instanceof RegExp)) continue;
    pattern.lastIndex = 0;
    let m;
    while ((m = pattern.exec(text)) !== null) {
      allMatches.push({
        start: m.index,
        end: m.index + m[0].length,
        name: m[1] ? m[1].trim() : '',
        fullMatch: m[0],
        raw: m[1] ? m[1].trim() : '',
      });
    }
  }

  // 按位置排序
  allMatches.sort((a, b) => a.start - b.start);

  // 构建片段
  for (const match of allMatches) {
    if (match.start > lastIndex) {
      fragments.push(text.slice(lastIndex, match.start));
    }
    const span = document.createElement('span');
    span.className = 'dp-ph';
    span.setAttribute('data-ph-name', match.raw || match.fullMatch);
    span.textContent = `[${match.raw || match.fullMatch}]`;
    fragments.push(span);
    lastIndex = match.end;
  }

  if (lastIndex < text.length) {
    fragments.push(text.slice(lastIndex));
  }

  // 只有一个或零个匹配时不需替换（性能优化）
  if (fragments.length <= 1) return emptyBraceCounter;

  const parent = textNode.parentNode;
  if (!parent) return emptyBraceCounter;

  const frag = document.createDocumentFragment();
  for (const piece of fragments) {
    if (typeof piece === 'string') {
      frag.appendChild(document.createTextNode(piece));
    } else {
      frag.appendChild(piece);
    }
  }

  parent.replaceChild(frag, textNode);
  return emptyBraceCounter;
}

/**
 * 标记用户手动添加的占位符（按名称匹配纯文本）
 * 只在首次出现处标记，防止重复标记
 */
function markUserPlaceholders(root: Node, names: string[]) {
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT,
    null as unknown as NodeFilter
  );

  // 按长度降序排序，优先匹配长字符串（避免短字符串误匹配）
  const sorted = [...names].sort((a, b) => b.length - a.length);
  const found = new Set<string>(); // 已找到的名称，避免重复标记

  // 收集需要处理的文本节点
  const nodes: Text[] = [];
  let node: Text | null;
  while ((node = walker.nextNode() as Text | null)) {
    const text = node.textContent || '';
    if (sorted.some(name => text.includes(name) && !found.has(name))) {
      nodes.push(node);
    }
  }

    for (const textNode of nodes) {
      const text = textNode.textContent || '';
      const parent = textNode.parentNode;
      if (!parent) continue;

      // 检查是否已有匹配的名称
      let foundName: string | null = null;
      for (const name of sorted) {
        if (found.has(name)) continue;
        if (text.includes(name)) {
          foundName = name;
          break;
        }
      }

      if (foundName) {
        found.add(foundName);

        // 构建片段：前文本 + span + 后文本
        const idx = text.indexOf(foundName);
        const frag = document.createDocumentFragment();
        if (idx > 0) {
          frag.appendChild(document.createTextNode(text.slice(0, idx)));
        }
        const span = document.createElement('span');
        span.className = 'dp-ph dp-unfilled';
        span.setAttribute('data-ph-name', foundName);
        span.textContent = `[${foundName}]`;
        frag.appendChild(span);
        if (idx + foundName.length < text.length) {
          frag.appendChild(document.createTextNode(text.slice(idx + foundName.length)));
        }
        parent.replaceChild(frag, textNode);
        break; // 一个文本节点只替换第一个匹配
      }
    }

  console.log(`[useDocxPreview] markUserPlaceholders: marked ${found.size} user-defined placeholders`);
}

/**
 * 在渲染后的 DOM 中标记空白表格单元格为占位符
 *
 * 后端的 detectEmptyCellsInTables 按文档顺序扫描所有表格的空白单元格，
 * 全局编号为 cell_001, cell_002, ...。
 * docx-preview 渲染后的 DOM 保持相同的表格/行/列顺序，
 * 因此按 DOM 顺序找到的空单元格与后端编号一一对应。
 *
 * 判定规则（与后端保持一致）：
 * - 单元格无文本内容（textContent.trim() 为空）
 * - 单元格内没有嵌套表格（不包含 <table> 子元素）
 * - 单元格内尚未被标记为占位符（无 .dp-ph 子元素）
 */
function markEmptyCellsInPreview(container: HTMLElement, cellNames: string[]) {
  if (cellNames.length === 0) return;

  const allTds = Array.from(container.querySelectorAll('td'));
  let nameIdx = 0;

  for (const td of allTds) {
    // 跳过已有占位符标记的
    if (td.querySelector('.dp-ph')) continue;

    // 跳过包含嵌套表格的
    if (td.querySelector('table')) continue;

    // 检查是否是空白单元格
    const text = (td.textContent || '').trim();
    if (text === '') {
      // 确保使用所有可用的名称
      if (nameIdx >= cellNames.length) {
        console.warn(`[useDocxPreview] markEmptyCellsInPreview: more empty cells (${allTds.length}) than expected names (${cellNames.length}), stopping`);
        break;
      }

      const name = cellNames[nameIdx];
      const span = document.createElement('span');
      span.className = 'dp-ph dp-unfilled';
      span.setAttribute('data-ph-name', name);
      span.textContent = `[${name}]`;
      td.appendChild(span);
      nameIdx++;
    }
  }

  console.log(`[useDocxPreview] markEmptyCellsInPreview: marked ${nameIdx} of ${cellNames.length} cell placeholders`);
}

/**
 * 更新容器中已标记的占位符值为最新 fillData
 */
function updateFillValues(
  container: HTMLElement,
  fillData: FillData,
  activeField: string | null,
  errors: string[],
  activeFields?: string[]
) {
  const phSpans = container.querySelectorAll('.dp-ph');
  const activeSet = activeFields && activeFields.length > 0 ? new Set(activeFields) : null;

  for (const span of phSpans) {
    const name = span.getAttribute('data-ph-name');
    if (!name) continue;

    const value = fillData[name];
    const isFocused = activeField === name || (activeSet?.has(name) ?? false);
    const isError = errors.includes(name);
    const isEmpty = !value || value.trim() === '';

    // 更新文本内容
    if (!isEmpty) {
      span.textContent = value;
      span.className = `dp-ph dp-filled${isFocused ? ' dp-focus' : ''}`;
    } else {
      span.textContent = `[${name}]`;
      span.className = `dp-ph dp-unfilled${isError ? ' dp-error' : ''}${isFocused ? ' dp-focus' : ''}`;
    }
  }
}
