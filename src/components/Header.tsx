import { LoaderCircle, LockKeyhole, Plus } from 'lucide-react';

interface HeaderProps {
  hasItems: boolean;
  importingCount: number;
  onChoose: () => void;
  onOpenInfo: () => void;
}

export function Header({ hasItems, importingCount, onChoose, onOpenInfo }: HeaderProps) {
  const favicon = new URL('favicon.svg', document.baseURI).href;
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand" aria-label="去水印tool">
          <img src={favicon} alt="" width={34} height={34} draggable={false} />
          <span className="brand-wordmark">去水印tool</span>
          <span className="brand-version">V1</span>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="header-privacy"
            onClick={onOpenInfo}
            title="了解图片如何只在本机处理"
            aria-label="了解图片如何只在本机处理"
          >
            <LockKeyhole size={15} />
            <span>本机处理</span>
          </button>
          {hasItems && (
            <button
              type="button"
              className="button primary small header-add"
              onClick={onChoose}
              disabled={importingCount > 0}
            >
              {importingCount > 0 ? (
                <LoaderCircle size={16} className="spin" />
              ) : (
                <Plus size={17} />
              )}
              {importingCount > 0 ? '正在读取…' : '添加图片'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
