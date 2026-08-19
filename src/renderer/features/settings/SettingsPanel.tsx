import { useEffect, useState } from 'react';
import { api } from '../../lib/api.js';
import { useToast } from '../../components/ui/Toast.js';
import { Switch } from '../../components/ui/Switch.js';
import { Slider } from '../../components/ui/Slider.js';
import { Select } from '../../components/ui/Select.js';
import { Input } from '../../components/ui/Input.js';
import type { Config } from '../../../shared/config.schema.js';

// Sections below mirror the Zod schema exactly (§6.3), one field per schema
// key, so the form can never drift from what ConfigService actually validates.

export function SettingsPanel({ onShowTutorial }: { onShowTutorial: () => void }) {
  const [config, setConfig] = useState<Config | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [editingToken, setEditingToken] = useState(false);
  const toast = useToast();

  useEffect(() => {
    api.invoke('config:get').then(setConfig);
    api.invoke('secret:getToken').then((token) => setHasToken(!!token));
  }, []);

  if (!config) return null;

  async function patch<K extends keyof Config>(section: K, patch: Partial<Config[K]>) {
    const next = await api.invoke('config:set', { [section]: patch } as Partial<Config>);
    setConfig(next);
  }

  async function resetAll() {
    const next = await api.invoke('config:reset');
    setConfig(next);
    toast.show('Settings reset to defaults.');
  }

  async function saveToken() {
    if (!tokenInput.trim()) return;
    await api.invoke('secret:setToken', tokenInput.trim());
    setTokenInput('');
    setEditingToken(false);
    setHasToken(true);
    toast.show('Behance token saved.');
  }

  async function clearToken() {
    await api.invoke('secret:clearToken');
    setHasToken(false);
    setEditingToken(false);
    setTokenInput('');
    toast.show('Behance token removed.');
  }

  return (
    <div className="flex flex-col gap-6">
      <FieldRow label="Download folder">
        <Input readOnly value={config.download.folder} className="flex-1" />
      </FieldRow>

      <SectionHeading label="Download" />
      <FieldRow label="Concurrent projects" hint={`≈ ${config.download.concurrentProjects} pages scraping at once`}>
        <Slider
          label="Concurrent projects"
          value={config.download.concurrentProjects}
          min={1}
          max={16}
          onValueChange={(v) => patch('download', { concurrentProjects: v })}
        />
      </FieldRow>
      <FieldRow label="Concurrent images" hint={`≈ ${config.download.concurrentImages} images downloading at once`}>
        <Slider
          label="Concurrent images"
          value={config.download.concurrentImages}
          min={1}
          max={32}
          onValueChange={(v) => patch('download', { concurrentImages: v })}
        />
      </FieldRow>
      <FieldRow label="Retry attempts">
        <Slider
          label="Retry attempts"
          value={config.download.retryAttempts}
          min={0}
          max={10}
          onValueChange={(v) => patch('download', { retryAttempts: v })}
        />
      </FieldRow>
      <FieldRow label="Skip existing files">
        <Switch
          label="Skip existing files"
          checked={config.download.skipExisting}
          onCheckedChange={(v) => patch('download', { skipExisting: v })}
        />
      </FieldRow>

      <SectionHeading label="Organize" />
      <FieldRow label="Filename template">
        <Input
          value={config.organize.template}
          onChange={(e) => patch('organize', { template: e.target.value })}
          className="flex-1"
          style={{ fontFamily: 'var(--font-mono)' }}
        />
      </FieldRow>
      <FieldRow label="Create subfolders">
        <Switch
          label="Create subfolders"
          checked={config.organize.createSubfolders}
          onCheckedChange={(v) => patch('organize', { createSubfolders: v })}
        />
      </FieldRow>
      <FieldRow label="Write EXIF metadata">
        <Switch
          label="Write EXIF metadata"
          checked={config.organize.writeExif}
          onCheckedChange={(v) => patch('organize', { writeExif: v })}
        />
      </FieldRow>
      <FieldRow label="Download videos" hint="Behance project videos (mp4/webm/mov), in addition to images.">
        <Switch
          label="Download videos"
          checked={config.organize.downloadVideos}
          onCheckedChange={(v) => patch('organize', { downloadVideos: v })}
        />
      </FieldRow>

      <SectionHeading label="Behance" />
      <FieldRow label="Skip projects already in history">
        <Switch
          label="Skip projects already in history"
          checked={config.behance.skipByHistory}
          onCheckedChange={(v) => patch('behance', { skipByHistory: v })}
        />
      </FieldRow>
      <FieldRow label="Use fast JSON path when possible">
        <Switch
          label="Use fast JSON path when possible"
          checked={config.behance.useApiWhenPossible}
          onCheckedChange={(v) => patch('behance', { useApiWhenPossible: v })}
        />
      </FieldRow>

      <label className="flex flex-col gap-1 text-sm">
        <span>Behance token</span>
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Only needed to download projects with adult content protection. Stored encrypted, never in
          plain text.
        </span>
        {editingToken ? (
          <div className="mt-1 flex gap-2">
            <Input
              type="password"
              autoFocus
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste token here"
              className="flex-1"
              style={{ fontFamily: 'var(--font-mono)' }}
            />
            <button
              type="button"
              onClick={saveToken}
              className="rounded px-3 py-2 text-sm font-medium"
              style={{ background: 'var(--signal)', color: '#fff' }}
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingToken(false);
                setTokenInput('');
              }}
              className="rounded px-3 py-2 text-sm"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="mt-1 flex items-center gap-2">
            <Input readOnly value={hasToken ? '••••••••••••' : 'Not set'} className="flex-1" />
            <button
              type="button"
              onClick={() => setEditingToken(true)}
              className="rounded px-3 py-2 text-sm"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}
            >
              {hasToken ? 'Replace' : 'Paste token'}
            </button>
            {hasToken && (
              <button
                type="button"
                onClick={clearToken}
                className="rounded px-3 py-2 text-sm"
                style={{ color: 'var(--text-secondary)' }}
              >
                Remove
              </button>
            )}
          </div>
        )}
      </label>

      <SectionHeading label="Browser" />
      <FieldRow label="Chrome source">
        <Select
          label="Chrome source"
          value={config.browser.mode}
          onValueChange={(v) => patch('browser', { mode: v })}
          options={[
            { value: 'bundled', label: 'Bundled (recommended)' },
            { value: 'system', label: 'System Chrome' },
            { value: 'custom', label: 'Custom path' },
          ]}
        />
      </FieldRow>
      <FieldRow label="Show browser window">
        <Switch
          label="Show browser window"
          checked={!config.browser.headless}
          onCheckedChange={(v) => patch('browser', { headless: !v })}
        />
      </FieldRow>

      <SectionHeading label="Appearance" />
      <FieldRow label="Theme">
        <Select
          label="Theme"
          value={config.ui.theme}
          onValueChange={(v) => patch('ui', { theme: v })}
          options={[
            { value: 'system', label: 'Match system' },
            { value: 'dark', label: 'Dark' },
            { value: 'light', label: 'Light' },
          ]}
        />
      </FieldRow>
      <FieldRow label="Reduced motion">
        <Switch
          label="Reduced motion"
          checked={config.ui.reducedMotion}
          onCheckedChange={(v) => patch('ui', { reducedMotion: v })}
        />
      </FieldRow>

      <SectionHeading label="Advanced" />
      <FieldRow label="Log level">
        <Select
          label="Log level"
          value={config.advanced.logLevel}
          onValueChange={(v) => patch('advanced', { logLevel: v })}
          options={[
            { value: 'error', label: 'Error' },
            { value: 'warn', label: 'Warn' },
            { value: 'info', label: 'Info' },
            { value: 'debug', label: 'Debug' },
          ]}
        />
      </FieldRow>
      <FieldRow label="Auto-update">
        <Switch
          label="Auto-update"
          checked={config.advanced.autoUpdate}
          onCheckedChange={(v) => patch('advanced', { autoUpdate: v })}
        />
      </FieldRow>

      <button
        type="button"
        onClick={onShowTutorial}
        className="mt-2 self-start text-xs underline"
        style={{ color: 'var(--text-secondary)' }}
      >
        Show tutorial again
      </button>
      <button
        type="button"
        onClick={resetAll}
        className="self-start text-xs underline"
        style={{ color: 'var(--text-secondary)' }}
      >
        Reset all settings to defaults
      </button>
    </div>
  );
}

function SectionHeading({ label }: { label: string }) {
  return (
    <h3
      className="text-xs font-semibold uppercase tracking-wide"
      style={{ fontFamily: 'var(--font-display)', color: 'var(--text-secondary)' }}
    >
      {label}
    </h3>
  );
}

function FieldRow({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="flex-1" />
        {children}
      </span>
      {hint && (
        <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          {hint}
        </span>
      )}
    </label>
  );
}
