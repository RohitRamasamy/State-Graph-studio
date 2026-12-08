'use client';

import React, { useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import type { AiProviderId } from '@/lib/ai/providers';

export interface ProviderStatusPayload {
  activeProvider: AiProviderId;
  isMockDevMode: boolean;
  configuredProviders: Record<'openai' | 'gemini' | 'anthropic', boolean>;
  models: Record<'openai' | 'gemini' | 'anthropic', string>;
  configurationWarning: string | null;
}

interface SettingsModalProps {
  open: boolean;
  status: ProviderStatusPayload;
  onClose: () => void;
  onUpdated: (next: ProviderStatusPayload) => void;
}

export function SettingsModal({ open, status, onClose, onUpdated }: SettingsModalProps) {
  const [provider, setProvider] = useState<AiProviderId>(status.activeProvider);
  const [openaiKey, setOpenaiKey] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [anthropicKey, setAnthropicKey] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/settings/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferredProvider: provider,
          ...(openaiKey ? { openaiApiKey: openaiKey } : {}),
          ...(geminiKey ? { geminiApiKey: geminiKey } : {}),
          ...(anthropicKey ? { anthropicApiKey: anthropicKey } : {}),
        }),
      });
      const json = (await res.json()) as ProviderStatusPayload;
      onUpdated(json);
      setOpenaiKey('');
      setGeminiKey('');
      setAnthropicKey('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-950 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <KeyRound className="h-4 w-4 text-indigo-400" /> AI Provider &amp; Security Settings
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs">
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              API keys are stored exclusively on the server (via <code>.env</code> or server-side memory) and are never exposed in client bundles, localStorage, or API responses.
            </span>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-300">Active Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as AiProviderId)}
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-slate-100"
            >
              <option value="mock_dev">Development / Heuristic Mode (Offline Deterministic)</option>
              <option value="openai">
                OpenAI ({status.configuredProviders.openai ? 'Key Configured' : 'Needs Key'})
              </option>
              <option value="gemini">
                Google Gemini ({status.configuredProviders.gemini ? 'Key Configured' : 'Needs Key'})
              </option>
              <option value="anthropic">
                Anthropic Claude ({status.configuredProviders.anthropic ? 'Key Configured' : 'Needs Key'})
              </option>
            </select>
          </div>

          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                OpenAI API Key (optional runtime override)
              </label>
              <input
                type="password"
                value={openaiKey}
                onChange={(e) => setOpenaiKey(e.target.value)}
                placeholder={status.configuredProviders.openai ? '•••••••• (already configured)' : 'sk-...'}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Google Gemini API Key (optional runtime override)
              </label>
              <input
                type="password"
                value={geminiKey}
                onChange={(e) => setGeminiKey(e.target.value)}
                placeholder={status.configuredProviders.gemini ? '•••••••• (already configured)' : 'AIza...'}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-slate-400">
                Anthropic API Key (optional runtime override)
              </label>
              <input
                type="password"
                value={anthropicKey}
                onChange={(e) => setAnthropicKey(e.target.value)}
                placeholder={status.configuredProviders.anthropic ? '•••••••• (already configured)' : 'sk-ant-...'}
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
          >
            {saving ? 'Applying...' : 'Save Configuration'}
          </button>
        </div>
      </div>
    </div>
  );
}
