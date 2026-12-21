import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Menu, Moon, Sun, X } from 'lucide-react';

const FlowingMenu = lazy(() => import('./FlowingMenu'));

export default function Navbar({
  onBackToHome,
  onBackToAssessments,
  onBackToAssignment,
  backLabel = 'Assessments',
  studentName,
  theme,
  onToggleTheme,
  onOpenClipboard,
  clipboardCount = 0,
  hasNewDrop = false,
  canManageLinks = false,
  onOpenInstructor,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const dialogRef = useRef(null);
  const themeLabel = theme === 'dark' ? 'Use light theme' : 'Use dark theme';
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const goBack = onBackToAssignment || onBackToAssessments;
  const route = window.location.hash === '#dashboard' ? '#instructor' : window.location.hash || '#';
  const items = [{ text: 'Profile', link: '#profile', meta: studentName }];
  if (onOpenClipboard) {
    items.push({ text: 'Clipboard', onSelect: onOpenClipboard, meta: clipboardCount || undefined });
  }
  if (canManageLinks && onOpenInstructor) {
    items.push({ text: 'Dashboard', link: '#instructor', onSelect: onOpenInstructor });
  }
  const activeIndex = items.findIndex(item => item.link === route);

  const openMenu = () => {
    dialogRef.current.showModal();
    setMenuOpen(true);
  };

  const closeMenu = () => {
    dialogRef.current?.close();
    setMenuOpen(false);
  };

  useEffect(() => {
    if (!menuOpen) return;
    window.addEventListener('hashchange', closeMenu);
    return () => window.removeEventListener('hashchange', closeMenu);
  }, [menuOpen]);

  const navigate = (item, _index, event) => {
    if (item.link && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    closeMenu();
    if (item.link === route) {
      event.preventDefault();
    } else if (item.onSelect) {
      event.preventDefault();
      item.onSelect();
    }
    if (item.link) window.scrollTo({ top: 0, behavior: 'instant' });
  };

  return (
    <header className="portal-header">
      <nav className="wrap portal-header-inner" aria-label="Main navigation">
        {onBackToHome ? (
          <button type="button" className="portal-brand" onClick={onBackToHome} aria-label="Student Space home">
            <span>Student Space</span>
          </button>
        ) : (
          <div className="portal-brand"><span>Student Space</span></div>
        )}
        <div className="portal-nav-actions">
          {goBack && (
            <button type="button" className="portal-nav-button" onClick={goBack} aria-label={backLabel} title={backLabel}>
              <ArrowLeft size={17} aria-hidden="true" />
              <span className="portal-nav-label">{backLabel}</span>
            </button>
          )}
          {onToggleTheme && (
            <button type="button" className="portal-nav-button portal-theme-button" onClick={onToggleTheme} aria-label={themeLabel} title={themeLabel}>
              <ThemeIcon size={17} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="portal-nav-button portal-menu-trigger" onClick={openMenu}
            aria-haspopup="dialog" aria-expanded={menuOpen} aria-controls="portal-navigation-menu">
            <Menu size={20} aria-hidden="true" />
            <span>Menu</span>
            {(clipboardCount > 0 || hasNewDrop) && (
              <span className="portal-clipboard-count" data-new-drop={hasNewDrop || undefined} aria-hidden="true">{clipboardCount || ''}</span>
            )}
          </button>
        </div>
      </nav>
      <dialog ref={dialogRef} id="portal-navigation-menu" className="portal-menu-dialog" aria-label="Navigation menu"
        onClose={() => setMenuOpen(false)}>
        <div className="portal-menu-top">
          <span className="portal-brand">Student Space</span>
          <button type="button" className="portal-nav-button portal-menu-close" onClick={closeMenu}>
            <X size={20} aria-hidden="true" /> Close
          </button>
        </div>
        <div className="portal-menu-body">
          {menuOpen && (
            <Suspense fallback={null}>
              <FlowingMenu
                items={items}
                speed={60}
                stretch={0.6}
                magnet={0.25}
                followCursor={0.4}
                textColor="var(--color-text-primary)"
                bgColor="var(--color-bg-canvas)"
                marqueeBgColor="#b7aae7"
                marqueeTextColor="#26203a"
                borderColor="var(--color-border-default)"
                showArrow
                activeIndex={activeIndex}
                onItemClick={navigate}
                ariaLabel="Workspace destinations"
                className="portal-menu-navigation"
              />
            </Suspense>
          )}
        </div>
      </dialog>
    </header>
  );
}
