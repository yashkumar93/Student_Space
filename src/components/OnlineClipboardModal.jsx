import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import {
  ExternalLink,
  Copy,
  Check,
  Trash2,
  Search,
  Sparkles,
  Link2,
  FileText,
  Pin,
  X,
  Radio,
  Send,
  RefreshCw,
  Zap,
  Terminal,
  MessageSquare,
  Code2,
  ClipboardList,
  SearchX,
  WifiOff,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  fetchDbLinks,
  insertDbLink,
  updateDbLink,
  deleteDbLink,
  clearAllDbLinks,
  subscribeToClipboardBroadcast,
  broadcastClipboardDrop,
  isStudentAuthError,
} from '../lib/supabase';
import {
  detectLinkCategory,
  deriveTitleFromUrl,
} from '../data/classLinks';

const FILTERS = [
  ['all', 'All'], ['code', 'Code'], ['link', 'Links'], ['prompt', 'Prompts'], ['text', 'Notes'],
];

function getClipboardType(item) {
  const tag = item.tag?.toLowerCase() || '';
  if (item.category === 'code' || tag.includes('code')) return 'code';
  if (item.category === 'prompt' || tag.includes('prompt')) return 'prompt';
  if (['link', 'web', 'github', 'figma', 'google'].includes(item.category) || /^https?:\/\//i.test(item.url)) return 'link';
  return 'text';
}

export default function OnlineClipboardModal({ isOpen, onClose, studentName, canManageLinks, sessionToken, onSessionExpired }) {
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [feedError, setFeedError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isRealtimeActive, setIsRealtimeActive] = useState(isSupabaseConfigured);
  // Search and filter
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('all'); // 'all' | 'code' | 'link' | 'prompt' | 'text'
  const [copyFeedback, setCopyFeedback] = useState(null);

  // Admin paste form state
  const [dropContent, setDropContent] = useState('');
  const [dropTitle, setDropTitle] = useState('');
  const [dropType, setDropType] = useState('auto'); // 'auto' | 'code' | 'link' | 'prompt' | 'text'
  const [dropPinned, setDropPinned] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [postSuccess, setPostSuccess] = useState(false);

  const textareaRef = useRef(null);
  const dialogRef = useRef(null);
  const searchRef = useRef(null);
  const closeButtonRef = useRef(null);
  const copyTimerRef = useRef(null);
  const copyAttemptRef = useRef(0);

  // Fetch the classroom feed
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    if (!sessionToken) {
      setItems([]);
      setFeedError(false);
      setIsRealtimeActive(false);
      setIsLoading(false);
      return;
    }

    async function loadData(silent = false) {
      if (!silent) {
        setIsLoading(true);
        setFeedError(false);
      }
      if (isSupabaseConfigured) {
        const { data, error } = await fetchDbLinks(sessionToken);
        if (!isMounted) return;
        if (isStudentAuthError(error)) {
          onSessionExpired?.();
          return;
        }
        if (data) setItems(data);
        if (error?.code === 'PZ001') setItems([]);
        setFeedError(error?.code === 'PZ001' ? 'quiz' : Boolean(error));
        setIsLoading(false);
      } else if (isMounted) {
        setIsLoading(false);
      }
    }

    loadData();
    const recheck = () => { if (!document.hidden) void loadData(true); };
    const timer = setInterval(recheck, 7000);
    window.addEventListener('focus', recheck);

    // Subscribe to lightweight sync notifications and re-fetch through authenticated RPC
    const unsubscribeBroadcast = subscribeToClipboardBroadcast(
      () => {
        if (!isMounted) return;
        setIsRealtimeActive(true);
        void loadData(true);
      },
      (connected) => {
        if (isMounted) setIsRealtimeActive(connected);
      }
    );

    return () => {
      isMounted = false;
      clearInterval(timer);
      window.removeEventListener('focus', recheck);
      unsubscribeBroadcast();
    };
  }, [loadAttempt, sessionToken, isOpen]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  useEffect(() => {
    setCopyFeedback(null);
    return () => {
      copyAttemptRef.current += 1;
      clearTimeout(copyTimerRef.current);
    };
  }, [isOpen]);

  const handleCancel = event => {
    event.preventDefault();
    onClose();
  };

  // Focus textarea when admin mode is active.
  useEffect(() => {
    if (isOpen && canManageLinks && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isOpen, canManageLinks]);

  // Smart Auto-Detection
  const autoDetect = (content) => {
    const trimmed = (content || '').trim();
    if (!trimmed) {
      return { type: 'text', tag: 'Note', category: 'text', title: 'Clipboard Item' };
    }

    // 1. URL detection
    if (
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      /^([a-z0-9]+(-[a-z0-9]+)*\.)+[a-z]{2,}(\/.*)?$/i.test(trimmed.split('\n')[0].trim())
    ) {
      const url = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
      const cat = detectLinkCategory(url);
      const title = deriveTitleFromUrl(url);
      return { type: 'link', tag: 'Link', category: cat, title, url };
    }

    // 2. Code or terminal command detection
    const codeKeywords = [
      'const ', 'let ', 'var ', 'function ', 'import ', 'export ', 'class ',
      'git ', 'npm ', 'npx ', 'yarn ', 'pnpm ', 'docker ', 'curl ',
      '<div', '<html', '<script', 'SELECT ', 'INSERT ', 'UPDATE ',
      'def ', 'print(', 'console.log', '#!/bin/bash', 'sudo ', 'pip ', 'python ',
    ];
    const isCode =
      codeKeywords.some((kw) => trimmed.includes(kw)) ||
      (trimmed.includes('{') && trimmed.includes('}') && trimmed.includes('\n'));

    if (isCode) {
      const firstLine = trimmed.split('\n')[0].replace(/^[#//\s]+/, '').slice(0, 48);
      return {
        type: 'code',
        tag: 'Code',
        category: 'code',
        title: firstLine ? `Code: ${firstLine}` : 'Code Snippet',
        url: trimmed,
      };
    }

    // 3. Prompt detection
    const promptKeywords = ['prompt:', 'act as', 'system prompt', 'you are a', 'generate a', 'write a prompt'];
    const isPrompt = promptKeywords.some((kw) => trimmed.toLowerCase().includes(kw));
    if (isPrompt) {
      const firstLine = trimmed.split('\n')[0].replace(/^prompt:\s*/i, '').slice(0, 48);
      return {
        type: 'prompt',
        tag: 'Prompt',
        category: 'prompt',
        title: firstLine ? `Prompt: ${firstLine}...` : 'AI Prompt Template',
        url: trimmed,
      };
    }

    // 4. General Note / Text
    const firstLine = trimmed.split('\n')[0].slice(0, 48);
    return {
      type: 'text',
      tag: 'Note',
      category: 'text',
      title: firstLine || 'Clipboard Note',
      url: trimmed,
    };
  };

  // 1-Click Copy Handler
  const handleCopy = async (item) => {
    const attempt = ++copyAttemptRef.current;
    clearTimeout(copyTimerRef.current);
    let copied = false;
    try {
      await navigator.clipboard.writeText(item.url);
      copied = true;
    } catch {
      if (attempt !== copyAttemptRef.current || !dialogRef.current) return;
      const focused = document.activeElement;
      const fallback = document.createElement('textarea');
      fallback.value = item.url;
      fallback.readOnly = true;
      fallback.className = 'sr-only';
      fallback.tabIndex = -1;
      dialogRef.current.append(fallback);
      try {
        fallback.select();
        copied = document.execCommand('copy');
      } catch { /* The browser declined clipboard access. */ }
      finally {
        fallback.remove();
        focused?.focus({ preventScroll: true });
      }
    }
    if (attempt !== copyAttemptRef.current) return;
    setCopyFeedback({ id: item.id, copied });
    if (copied) copyTimerRef.current = setTimeout(() => setCopyFeedback(null), 2500);
  };

  // Admin Drop Submission
  const handleDropItem = async (e) => {
    if (e) e.preventDefault();
    if (!dropContent.trim()) return;

    setIsPosting(true);
    const detection = autoDetect(dropContent);
    const finalType = dropType === 'auto' ? detection.type : dropType;
    const finalTag =
      dropType === 'auto'
        ? detection.tag
        : dropType === 'link'
        ? 'Link'
        : dropType === 'code'
        ? 'Code'
        : dropType === 'prompt'
        ? 'Prompt'
        : 'Note';

    const finalCategory = dropType === 'auto' ? detection.category : dropType;
    const finalTitle = dropTitle.trim() || detection.title;

    const newItem = {
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: finalTitle,
      url: dropContent.trim(),
      description: finalType === 'code' ? 'Code / Terminal Command' : 'Shared live via Online Clipboard',
      tag: finalTag,
      category: finalCategory,
      pinned: dropPinned,
      addedAt: 'Just now',
    };

    // Optimistic update
    setItems((prev) => [newItem, ...prev.filter((x) => x.id !== newItem.id)]);

    // Save to Supabase and notify authenticated peers
    if (isSupabaseConfigured) {
      const { error } = await insertDbLink(newItem, sessionToken);
      if (isStudentAuthError(error)) {
        onSessionExpired?.();
        return;
      }
      if (!error) {
        await broadcastClipboardDrop('insert', sessionToken);
      }
    }

    setDropContent('');
    setDropTitle('');
    setDropPinned(false);
    setIsPosting(false);
    setPostSuccess(true);
    setTimeout(() => setPostSuccess(false), 2200);
  };

  const handleDeleteItem = async (id, e) => {
    e.stopPropagation();
    setItems((prev) => prev.filter((item) => item.id !== id));
    if (isSupabaseConfigured) {
      const { error } = await deleteDbLink(id, sessionToken);
      if (isStudentAuthError(error)) {
        onSessionExpired?.();
        return;
      }
      if (!error) {
        await broadcastClipboardDrop('delete', sessionToken);
      }
    }
  };

  const handleTogglePinItem = async (item, e) => {
    e.stopPropagation();
    const updated = !item.pinned;
    setItems((prev) =>
      prev.map((x) => (x.id === item.id ? { ...x, pinned: updated } : x))
    );
    if (isSupabaseConfigured) {
      const { error } = await updateDbLink(item.id, { pinned: updated }, sessionToken);
      if (isStudentAuthError(error)) {
        onSessionExpired?.();
        return;
      }
      if (!error) {
        await broadcastClipboardDrop('update', sessionToken);
      }
    }
  };

  const handleClearAll = async () => {
    if (window.confirm('Are you sure you want to clear all items from the live clipboard?')) {
      setItems([]);
      if (isSupabaseConfigured) {
        const { error } = await clearAllDbLinks(sessionToken);
        if (isStudentAuthError(error)) {
          onSessionExpired?.();
          return;
        }
        if (!error) {
          await broadcastClipboardDrop('clear', sessionToken);
        }
      }
    }
  };

  const entries = useMemo(() => items.map(item => ({
    item,
    type: getClipboardType(item),
    searchable: [item.title, item.url, item.tag, item.description].join('\n').toLowerCase(),
  })).sort((a, b) => Number(Boolean(b.item.pinned)) - Number(Boolean(a.item.pinned))), [items]);

  const query = searchQuery.trim().toLowerCase();
  const hasFilters = Boolean(query) || activeFilter !== 'all';
  const matchingSearch = entries.filter(entry => entry.searchable.includes(query));
  const filteredItems = activeFilter === 'all' ? matchingSearch : matchingSearch.filter(entry => entry.type === activeFilter);
  const countLabel = `${filteredItems.length} ${filteredItems.length === 1 ? 'item' : 'items'}`;

  const clearSearch = () => {
    setSearchQuery('');
    searchRef.current?.focus({ preventScroll: true });
  };

  const liveDetection = dropContent ? autoDetect(dropContent) : null;

  if (!isOpen) return null;

  return (
    <dialog
      ref={dialogRef}
      className="online-clipboard-backdrop"
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
      onCancel={handleCancel}
      aria-modal="true"
      aria-labelledby="clipboard-modal-title"
    >
      <div className="online-clipboard-panel" data-admin={canManageLinks || undefined}>
        {/* Top Header Bar */}
        <header className="clipboard-panel-header">
          <div className="clipboard-title-group">
            <div>
              <div className="clipboard-heading-row">
                <h2 id="clipboard-modal-title" className="clipboard-modal-title">
                  Live Clipboard
                </h2>
                <div className={`clipboard-live-pill ${isRealtimeActive && !feedError ? 'is-active' : ''}`}>
                  <span className="live-radio-dot" aria-hidden="true" />
                  <span>{feedError === 'quiz' ? 'Quiz in progress' : feedError ? 'Connection issue' : isRealtimeActive ? 'Live feed' : 'Offline'}</span>
                </div>
              </div>
              <p className="clipboard-subtitle">
                Find and copy resources your instructor shares during class.
              </p>
            </div>
          </div>

          <div className="clipboard-header-actions">
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="clipboard-close-btn"
              aria-label="Close clipboard modal"
              title="Close (Esc)"
            >
              <X size={19} aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Admin Quick Paste Studio */}
        {canManageLinks && (
          <section className="clipboard-admin-paste-card">
            <div className="clipboard-admin-card-header">
              <div className="clipboard-admin-card-label">
                <strong>Broadcast Drop to Live Clipboard</strong>
                {liveDetection && dropContent.trim() && (
                  <span className={`clipboard-detected-pill type-${liveDetection.type}`}>
                    Detected: {liveDetection.tag}
                  </span>
                )}
              </div>

              <div className="clipboard-admin-header-tools">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="clipboard-danger-text-btn"
                    title="Remove all drops from the live clipboard"
                  >
                    Clear All Drops
                  </button>
                )}
                <span className="clipboard-shortcut-badge">
                  Ctrl + Enter to drop
                </span>
              </div>
            </div>

            <form onSubmit={handleDropItem} className="clipboard-drop-form">
              <div className="clipboard-textarea-wrapper">
                <textarea
                  ref={textareaRef}
                  value={dropContent}
                  onChange={(e) => setDropContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      handleDropItem(e);
                    }
                  }}
                  placeholder="Paste anything here: URL, terminal command, prompt text, starter code, or class announcement..."
                  className="clipboard-textarea"
                  rows={3}
                  required
                />
              </div>

              <div className="clipboard-drop-controls">
                <div className="clipboard-drop-title-col">
                  <input
                    type="text"
                    placeholder="Item title (optional, auto-generated if left blank)"
                    value={dropTitle}
                    onChange={(e) => setDropTitle(e.target.value)}
                    className="clipboard-input clipboard-title-input"
                  />
                </div>

                <div className="clipboard-drop-type-group">
                  <select
                    value={dropType}
                    onChange={(e) => setDropType(e.target.value)}
                    className="clipboard-select"
                    aria-label="Category classification"
                  >
                    <option value="auto">Auto-Detect Category</option>
                    <option value="code">Code / Terminal Command</option>
                    <option value="link">URL / Web Link</option>
                    <option value="prompt">AI Prompt Template</option>
                    <option value="text">Note / Announcement</option>
                  </select>

                  <label className="clipboard-pin-checkbox-label">
                    <input
                      type="checkbox"
                      checked={dropPinned}
                      onChange={(e) => setDropPinned(e.target.checked)}
                      style={{ accentColor: 'var(--color-accent-text)' }}
                    />
                    <span>Pin to top</span>
                  </label>

                  <button
                    type="submit"
                    disabled={isPosting || !dropContent.trim()}
                    className={`btn btn-primary btn-sm clipboard-submit-btn ${postSuccess ? 'is-success' : ''}`}
                  >
                    {isPosting ? (
                      <span>Broadcasting...</span>
                    ) : postSuccess ? (
                      <span>Dropped to All</span>
                    ) : (
                      <span>Drop to Portal</span>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </section>
        )}

        {/* Filter, Search & Tabs Toolbar */}
        <div className="clipboard-filter-bar">
          <div className="clipboard-search-wrap">
            <Search className="clipboard-search-icon" size={17} aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              aria-label="Search clipboard items"
              placeholder="Search clipboard items"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="clipboard-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                className="clipboard-clear-search-btn"
                aria-label="Clear search"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="clipboard-category-chips" role="group" aria-label="Filter clipboard by type">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={activeFilter === id}
                className={`clipboard-chip ${activeFilter === id ? 'active' : ''}`}
                onClick={() => setActiveFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Main Feed Container */}
        <div className="clipboard-feed-container" aria-busy={isLoading}>
          {isLoading ? (
            <div className="clipboard-skeleton" aria-hidden="true">
              <span /><span /><span />
            </div>
          ) : feedError ? (
            <div className="clipboard-empty-state motion-reveal">
              <span className="clipboard-state-icon"><WifiOff size={23} aria-hidden="true" /></span>
              <h3 className="clipboard-empty-title">Clipboard unavailable</h3>
              <p className="clipboard-empty-desc">{feedError === 'quiz' ? 'Finish your quiz before using Live Clipboard.' : 'Check your connection, then try loading the clipboard again.'}</p>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => {
                searchRef.current?.focus({ preventScroll: true });
                setLoadAttempt(attempt => attempt + 1);
              }}><RefreshCw size={15} aria-hidden="true" /> Try again</button>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="clipboard-empty-state motion-reveal">
              <span className="clipboard-state-icon">
                {hasFilters ? <SearchX size={23} aria-hidden="true" /> : <ClipboardList size={23} aria-hidden="true" />}
              </span>
              <h3 className="clipboard-empty-title">
                {hasFilters ? 'No matching items' : 'Nothing shared yet'}
              </h3>
              <p className="clipboard-empty-desc">
                {hasFilters ? 'Clear the filters to see all shared items.' : 'Links, code, and prompts will appear here as your instructor shares them.'}
              </p>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => { setActiveFilter('all'); clearSearch(); }}
                  className="btn btn-outline btn-sm"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div className="clipboard-items-list">
              {filteredItems.map(({ item, type }) => {
                const isUrl = type === 'link';
                const isCode = type === 'code';
                const isPrompt = type === 'prompt';
                const isCopied = copyFeedback?.id === item.id && copyFeedback.copied;

                return (
                  <article
                    key={item.id}
                    className={`clipboard-card ${item.pinned ? 'is-pinned' : ''} ${isCopied ? 'is-just-copied' : ''}`}
                  >
                    {/* Card Header */}
                    <div className="clipboard-card-header">
                      <div className="clipboard-card-badges">
                        {item.pinned && (
                          <span className="clipboard-pinned-pill">
                            <span>PINNED</span>
                          </span>
                        )}

                        <span className={`clipboard-type-tag type-${item.category || 'text'}`}>
                          {isCode ? (
                            <span>Code / Command</span>
                          ) : isPrompt ? (
                            <span>AI Prompt</span>
                          ) : isUrl ? (
                            <span>Link</span>
                          ) : (
                            <span>Note</span>
                          )}
                        </span>

                        <span className="clipboard-timestamp">{item.addedAt || 'Live'}</span>
                      </div>

                      {/* Admin Controls */}
                      {canManageLinks && (
                        <div className="clipboard-card-admin-actions">
                          <button
                            type="button"
                            onClick={(e) => handleTogglePinItem(item, e)}
                            className={`clipboard-icon-action-btn ${item.pinned ? 'active' : ''}`}
                            title={item.pinned ? 'Unpin item' : 'Pin item to top'}
                          >
                            <span>Pin</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteItem(item.id, e)}
                            className="clipboard-icon-action-btn danger"
                            title="Delete this item"
                          >
                            <span>Delete</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Card Title */}
                    <h4 className="clipboard-card-title">{item.title}</h4>

                    {/* Content Section */}
                    <div className="clipboard-card-body">
                      {isCode ? (
                        <div className="clipboard-code-box">
                          <div className="clipboard-code-header">
                            <span className="terminal-shell-tag">Terminal</span>
                          </div>
                          <pre className="clipboard-code-content">
                            <code>{item.url}</code>
                          </pre>
                        </div>
                      ) : isPrompt ? (
                        <div className="clipboard-prompt-box">
                          <p className="clipboard-prompt-content">{item.url}</p>
                        </div>
                      ) : isUrl ? (
                        <div className="clipboard-url-box">
                          <a
                            href={item.url.startsWith('http') ? item.url : `https://${item.url}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="clipboard-url-link"
                          >
                            <span className="clipboard-url-text">{item.url}</span>
                          </a>
                        </div>
                      ) : (
                        <div className="clipboard-text-box">
                          <p className="clipboard-text-content">{item.url}</p>
                        </div>
                      )}

                      {item.description &&
                        item.description !== 'Shared by instructor during class' &&
                        item.description !== 'Code / Terminal Command' &&
                        item.description !== 'Shared live via Online Clipboard' &&
                        item.description !== item.url && (
                          <div className="clipboard-card-description">
                            {item.description}
                          </div>
                        )}
                    </div>

                    {/* Card Action Row: 1-Click Copy */}
                    <div className="clipboard-card-footer">
                      <button
                        type="button"
                        onClick={() => handleCopy(item)}
                        className={`clipboard-copy-btn ${isCopied ? 'copied' : ''}`}
                        aria-label={`Copy ${item.title}`}
                      >
                        <span className="clipboard-copy-label" aria-hidden="true">
                          <span><Copy size={16} /> {`Copy ${isCode ? 'code' : isUrl ? 'link' : isPrompt ? 'prompt' : 'note'}`}</span>
                          <span className="clipboard-copy-confirmation"><Check size={16} /> Copied</span>
                        </span>
                      </button>

                      {isUrl && (
                        <a
                          href={item.url.startsWith('http') ? item.url : `https://${item.url}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="clipboard-open-external-btn"
                          title="Open URL in new browser tab"
                        >
                          <ExternalLink size={15} aria-hidden="true" /><span>Open link</span>
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Bar */}
        <footer className="clipboard-panel-footer">
          <div className="clipboard-footer-left clipboard-result-status" role="status" data-error={copyFeedback?.copied === false || undefined}>
            {copyFeedback
              ? copyFeedback.copied ? 'Copied to clipboard.' : 'Copy failed. Select the text and copy it manually.'
              : isLoading ? 'Loading clipboard…' : feedError ? 'Load failed' : countLabel}
          </div>

          <div className="clipboard-footer-right">
            {studentName || (canManageLinks ? 'Instructor view' : '')}
          </div>
        </footer>
      </div>
    </dialog>
  );
}
