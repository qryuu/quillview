import React, { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, X } from 'lucide-react';
import type { AiProviderKind, AppSettings, ThemeSetting } from '../../core/types';
import { SUPPORTED_LOCALES, type LocaleSetting } from '../../shared/i18n';
import { useI18n } from '../i18n/I18nContext';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onClose: () => void;
  onSave: (partial: Partial<AppSettings>) => Promise<AppSettings>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onClose,
  onSave,
}) => {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [locale, setLocale] = useState<LocaleSetting>(settings.locale);
  const [theme, setTheme] = useState<ThemeSetting>(settings.theme);
  const [aiProvider, setAiProvider] = useState<AiProviderKind>(settings.aiProvider);
  const [aiModel, setAiModel] = useState(settings.aiModel);
  const [aiBaseUrl, setAiBaseUrl] = useState(settings.aiBaseUrl);
  const [aiApiKey, setAiApiKey] = useState(settings.aiApiKey);
  const [mcpPort, setMcpPort] = useState(String(settings.mcpPort));
  const [mcpAuthToken, setMcpAuthToken] = useState(settings.mcpAuthToken);
  const [showMcpToken, setShowMcpToken] = useState(false);
  const [copiedMcpToken, setCopiedMcpToken] = useState(false);
  const [mcpPublicUrl, setMcpPublicUrl] = useState(settings.mcpPublicUrl);
  const [mcpAllowedRootsText, setMcpAllowedRootsText] = useState(
    (settings.mcpAllowedRoots ?? []).join('\n')
  );

  useEffect(() => {
    if (open) {
      setLocale(settings.locale);
      setTheme(settings.theme);
      setAiProvider(settings.aiProvider);
      setAiModel(settings.aiModel);
      setAiBaseUrl(settings.aiBaseUrl);
      setAiApiKey(settings.aiApiKey);
      setMcpPort(String(settings.mcpPort));
      setMcpAuthToken(settings.mcpAuthToken);
      setShowMcpToken(false);
      setCopiedMcpToken(false);
      setMcpPublicUrl(settings.mcpPublicUrl);
      setMcpAllowedRootsText((settings.mcpAllowedRoots ?? []).join('\n'));
    }
  }, [open, settings]);

  const handleGenerateToken = () => {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setMcpAuthToken(`qv_${hex}`);
    setShowMcpToken(true);
  };

  const handleCopyToken = async () => {
    if (!mcpAuthToken.trim()) return;
    await navigator.clipboard.writeText(mcpAuthToken.trim());
    setCopiedMcpToken(true);
    setTimeout(() => setCopiedMcpToken(false), 1800);
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPort = Number.parseInt(mcpPort, 10);
    await onSave({
      locale,
      theme,
      aiProvider,
      aiModel: aiModel.trim(),
      aiBaseUrl: aiBaseUrl.trim(),
      aiApiKey,
      mcpPort: Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : 39420,
      mcpAuthToken: mcpAuthToken.trim(),
      mcpPublicUrl: mcpPublicUrl.trim(),
      mcpAllowedRoots: mcpAllowedRootsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    });
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      aria-labelledby="settings-dialog-title"
      data-testid="settings-modal"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const rect = dialog.getBoundingClientRect();
        const outside =
          e.clientX < rect.left ||
          e.clientX > rect.right ||
          e.clientY < rect.top ||
          e.clientY > rect.bottom;
        if (outside) onClose();
      }}
    >
      <form onSubmit={(e) => void handleSubmit(e)}>
        <div className="dialog-header">
          <h1 id="settings-dialog-title" className="dialog-title">
            {t('settings.title')}
          </h1>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label={t('settings.closeAria')}
            data-testid="settings-close-btn"
          >
            <X size={15} />
          </button>
        </div>

        <div className="dialog-body">
          <div className="form-field">
            <label className="form-label" htmlFor="settings-locale">
              {t('settings.languageLabel')}
            </label>
            <select
              id="settings-locale"
              className="form-input"
              value={locale}
              onChange={(e) => setLocale(e.target.value as LocaleSetting)}
              data-testid="settings-locale-select"
            >
              <option value="auto">{t('settings.languageAuto')}</option>
              {SUPPORTED_LOCALES.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-theme">
              {t('settings.themeLabel')}
            </label>
            <select
              id="settings-theme"
              className="form-input"
              value={theme}
              onChange={(e) => setTheme(e.target.value as ThemeSetting)}
              data-testid="settings-theme-select"
            >
              <option value="system">{t('settings.themeSystem')}</option>
              <option value="light">{t('settings.themeLight')}</option>
              <option value="dark">{t('settings.themeDark')}</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-provider">
              {t('settings.providerLabel')}
            </label>
            <select
              id="settings-provider"
              className="form-input"
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value as AiProviderKind)}
              data-testid="settings-provider-select"
            >
              <option value="mock">{t('settings.providerMock')}</option>
              <option value="gemini">{t('settings.providerGemini')}</option>
              <option value="openai-compatible">{t('settings.providerOpenAi')}</option>
            </select>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-model">
              {t('settings.modelLabel')}
            </label>
            <input
              id="settings-model"
              type="text"
              className="form-input"
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              placeholder={t('settings.modelPlaceholder')}
              data-testid="settings-model-input"
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-baseurl">
              {t('settings.baseUrlLabel')}
            </label>
            <input
              id="settings-baseurl"
              type="url"
              className="form-input"
              value={aiBaseUrl}
              onChange={(e) => setAiBaseUrl(e.target.value)}
              placeholder={t('settings.baseUrlPlaceholder')}
              data-testid="settings-baseurl-input"
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-apikey">
              {t('settings.apiKeyLabel')}
            </label>
            <input
              id="settings-apikey"
              type="password"
              className="form-input"
              value={aiApiKey}
              onChange={(e) => setAiApiKey(e.target.value)}
              placeholder={t('settings.apiKeyPlaceholder')}
              autoComplete="off"
              data-testid="settings-apikey-input"
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-mcp-port">
              {t('settings.mcpPortLabel')}
            </label>
            <input
              id="settings-mcp-port"
              type="number"
              min={0}
              max={65535}
              className="form-input"
              value={mcpPort}
              onChange={(e) => setMcpPort(e.target.value)}
              data-testid="settings-mcp-port-input"
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-mcp-token">
              {t('settings.mcpAuthTokenLabel')}
            </label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <input
                id="settings-mcp-token"
                type={showMcpToken ? 'text' : 'password'}
                className="form-input"
                style={{ flex: 1, fontFamily: 'var(--font-mono)' }}
                value={mcpAuthToken}
                onChange={(e) => setMcpAuthToken(e.target.value)}
                placeholder={t('settings.mcpAuthTokenPlaceholder')}
                autoComplete="off"
                data-testid="settings-mcp-token-input"
              />
              <button
                type="button"
                className="btn btn-icon"
                onClick={() => setShowMcpToken((prev) => !prev)}
                aria-label={
                  showMcpToken ? t('settings.hideTokenAria') : t('settings.showTokenAria')
                }
                title={
                  showMcpToken ? t('settings.hideTokenAria') : t('settings.showTokenAria')
                }
                data-testid="settings-mcp-toggle-token-btn"
              >
                {showMcpToken ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                className="btn"
                disabled={!mcpAuthToken.trim()}
                onClick={() => void handleCopyToken()}
                data-testid="settings-mcp-copy-token-btn"
              >
                <Copy size={13} />
                {copiedMcpToken ? t('settings.copiedToken') : t('settings.copyToken')}
              </button>
              <button
                type="button"
                className="btn"
                onClick={handleGenerateToken}
                data-testid="settings-mcp-generate-token-btn"
              >
                {t('settings.mcpGenerateToken')}
              </button>
            </div>
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-mcp-public-url">
              {t('settings.mcpPublicUrlLabel')}
            </label>
            <input
              id="settings-mcp-public-url"
              type="url"
              className="form-input"
              value={mcpPublicUrl}
              onChange={(e) => setMcpPublicUrl(e.target.value)}
              placeholder={t('settings.mcpPublicUrlPlaceholder')}
              data-testid="settings-mcp-public-url-input"
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="settings-mcp-allowed-roots">
              {t('settings.mcpAllowedRootsLabel')}
            </label>
            <textarea
              id="settings-mcp-allowed-roots"
              className="form-input"
              rows={3}
              value={mcpAllowedRootsText}
              onChange={(e) => setMcpAllowedRootsText(e.target.value)}
              placeholder={t('settings.mcpAllowedRootsPlaceholder')}
              data-testid="settings-mcp-allowed-roots-input"
            />
          </div>
        </div>

        <div className="dialog-footer">
          <button
            type="button"
            className="btn"
            onClick={onClose}
            data-testid="settings-cancel-btn"
          >
            {t('settings.cancel')}
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            data-testid="settings-save-btn"
          >
            {t('settings.save')}
          </button>
        </div>
      </form>
    </dialog>
  );
};
