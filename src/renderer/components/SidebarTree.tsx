import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import type { FileKind, WorkspaceNode } from '../../core/types';
import { useI18n } from '../i18n/I18nContext';

interface SidebarTreeProps {
  rootPath: string | null;
  tree: WorkspaceNode[];
  activeFilePath: string | null;
  open: boolean;
  onToggleOpen: () => void;
  onOpenFolder: () => void;
  onSelectFile: (filePath: string) => void;
}

function getKindBadge(kind?: FileKind): string {
  if (kind === 'markdown') return 'MD';
  if (kind === 'csv') return 'CSV';
  return 'CODE';
}

function FileIcon({ kind }: { kind?: FileKind }) {
  if (kind === 'markdown') return <FileText size={14} aria-hidden="true" />;
  if (kind === 'csv') return <FileSpreadsheet size={14} aria-hidden="true" />;
  return <FileCode2 size={14} aria-hidden="true" />;
}

function filterNodes(nodes: WorkspaceNode[], query: string): WorkspaceNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;
  const result: WorkspaceNode[] = [];
  for (const node of nodes) {
    if (node.isDirectory) {
      const children = filterNodes(node.children ?? [], q);
      if (children.length > 0 || node.name.toLowerCase().includes(q)) {
        result.push({ ...node, children });
      }
    } else if (
      node.name.toLowerCase().includes(q) ||
      node.relativePath.toLowerCase().includes(q)
    ) {
      result.push(node);
    }
  }
  return result;
}

export const SidebarTree: React.FC<SidebarTreeProps> = ({
  rootPath,
  tree,
  activeFilePath,
  open,
  onToggleOpen,
  onOpenFolder,
  onSelectFile,
}) => {
  const { t } = useI18n();
  const [filterText, setFilterText] = useState('');
  const [collapsedDirs, setCollapsedDirs] = useState<Record<string, boolean>>({});

  const visibleTree = useMemo(() => filterNodes(tree, filterText), [tree, filterText]);

  if (!open) {
    return (
      <aside className="sidebar collapsed" data-testid="sidebar" aria-label={t('sidebar.ariaLabel')}>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onToggleOpen}
          title={t('sidebar.expand')}
          aria-label={t('sidebar.expand')}
          data-testid="sidebar-toggle-btn"
        >
          <PanelLeftOpen size={15} />
        </button>
      </aside>
    );
  }

  const toggleDir = (dirPath: string) => {
    setCollapsedDirs((prev) => ({ ...prev, [dirPath]: !prev[dirPath] }));
  };

  const renderNodes = (nodes: WorkspaceNode[], depth: number): React.ReactNode => {
    return nodes.map((node) => {
      const indent = 8 + depth * 14;
      if (node.isDirectory) {
        const isCollapsed = filterText.trim() ? false : Boolean(collapsedDirs[node.path]);
        return (
          <div key={node.path}>
            <button
              type="button"
              className="tree-item"
              style={{ paddingLeft: `${indent}px` }}
              onClick={() => toggleDir(node.path)}
              data-testid={`tree-dir-${node.relativePath}`}
              aria-expanded={!isCollapsed}
            >
              {isCollapsed ? (
                <ChevronRight size={13} aria-hidden="true" />
              ) : (
                <ChevronDown size={13} aria-hidden="true" />
              )}
              {isCollapsed ? (
                <Folder size={14} aria-hidden="true" />
              ) : (
                <FolderOpen size={14} aria-hidden="true" />
              )}
              <span className="tree-item-label">{node.name}</span>
            </button>
            {!isCollapsed && node.children && renderNodes(node.children, depth + 1)}
          </div>
        );
      }

      const isActive = activeFilePath === node.path;
      return (
        <button
          key={node.path}
          type="button"
          className={`tree-item${isActive ? ' active' : ''}`}
          style={{ paddingLeft: `${indent + 14}px` }}
          onClick={() => onSelectFile(node.path)}
          data-testid={`tree-file-${node.relativePath}`}
          title={node.relativePath}
        >
          <FileIcon kind={node.kind} />
          <span className="tree-item-label">{node.name}</span>
          <span className="tree-kind-badge">{getKindBadge(node.kind)}</span>
        </button>
      );
    });
  };

  return (
    <aside className="sidebar" data-testid="sidebar" aria-label={t('sidebar.ariaLabel')}>
      <div className="sidebar-header">
        <span className="sidebar-title">{t('sidebar.title')}</span>
        <div className="sidebar-actions">
          <button
            type="button"
            className="btn"
            onClick={onOpenFolder}
            data-testid="open-folder-btn"
          >
            {t('sidebar.openFolder')}
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onToggleOpen}
            title={t('sidebar.collapse')}
            aria-label={t('sidebar.collapse')}
            data-testid="sidebar-toggle-btn"
          >
            <PanelLeftClose size={15} />
          </button>
        </div>
      </div>

      <div className="sidebar-workspace-bar">
        <div className="workspace-path" title={rootPath ?? t('sidebar.noWorkspace')} data-testid="workspace-root-label">
          {rootPath ?? t('sidebar.noFolderOpen')}
        </div>
        <input
          type="search"
          className="sidebar-filter"
          placeholder={t('sidebar.filterPlaceholder')}
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          aria-label={t('sidebar.filterAriaLabel')}
          data-testid="sidebar-filter-input"
        />
      </div>

      <div className="sidebar-tree" role="tree" data-testid="sidebar-tree">
        {visibleTree.length === 0 ? (
          <div style={{ padding: '12px', color: 'var(--text-muted)', fontSize: '12px' }}>
            {rootPath ? t('sidebar.noMatchingFiles') : t('sidebar.openFolderHint')}
          </div>
        ) : (
          renderNodes(visibleTree, 0)
        )}
      </div>
    </aside>
  );
};
