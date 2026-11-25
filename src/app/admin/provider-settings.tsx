"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";

type Provider = "google" | "openai" | "anthropic";
type Model = { id: string; label: string };
type Settings = { provider: Provider; model: string; configuredProviders: Record<Provider, boolean>; models: Record<Provider, Model[]> };
const providerNames: Record<Provider, string> = { google: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic Claude" };

export default function ProviderSettings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [provider, setProvider] = useState<Provider>("google");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [embeddingApiKey, setEmbeddingApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/provider-settings", { cache: "no-store" }).then(async response => {
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || typeof data !== "object") throw new Error(data?.error ?? "Could not load provider settings.");
      if (!active) return;
      const value = data as Settings;
      setSettings(value);
      setProvider(value.provider);
      setModel(value.model);
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Could not load provider settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const selectedModels = settings?.models[provider] ?? [];
  const currentModel = useMemo(() => selectedModels.some(item => item.id === model) ? model : selectedModels[0]?.id ?? "", [model, selectedModels]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/provider-settings", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model: currentModel, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(provider !== "google" && embeddingApiKey.trim() ? { embeddingApiKey: embeddingApiKey.trim() } : {}) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "Could not save provider settings.");
      setApiKey("");
      setEmbeddingApiKey("");
      setSettings(value => value ? { ...value, provider, model: currentModel,
        configuredProviders: { ...value.configuredProviders, ...(apiKey.trim() ? { [provider]: true } : {}),
          ...(provider !== "google" && embeddingApiKey.trim() ? { google: true } : {}) } } : value);
      window.dispatchEvent(new Event("provider-settings-saved"));
      setNotice("Chat provider settings saved. They now apply to visitor answers and profile draft generation.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save provider settings."); }
    finally { setPending(false); }
  }

  async function testConnection() {
    setTesting(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/provider-settings/test", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, model: currentModel, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "Provider connection test failed.");
      setNotice("Connection succeeded. This test used one provider request.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Provider connection test failed."); }
    finally { setTesting(false); }
  }

  return (
    <section aria-labelledby="model-provider-title" className="space-y-4 rounded-lg border border-stone-700 bg-stone-950 p-4 sm:p-5">
      <div className="space-y-2">
        <h3 id="model-provider-title" className="text-lg font-semibold text-amber-200">Chat and profile draft provider</h3>
        <p className="max-w-3xl text-sm text-stone-300">Choose one provider for visitor answers and profile draft generation. API keys are stored server-side and are never shown after saving. Provider failures do not switch to another provider.</p>
      </div>
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1 text-sm text-stone-200">
            <span>Provider</span>
            <select value={provider} disabled={loading || pending || testing} onChange={event => { setProvider(event.target.value as Provider); setModel(""); setApiKey(""); setNotice(""); }}
              className="w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
              {(Object.keys(providerNames) as Provider[]).map(item => <option key={item} value={item}>{providerNames[item]}</option>)}
            </select>
          </label>
          <label className="block space-y-1 text-sm text-stone-200">
            <span>Chat model</span>
            <select value={currentModel} disabled={loading || pending || testing || selectedModels.length === 0} onChange={event => setModel(event.target.value)}
              className="w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
              {selectedModels.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>
        <label className="block space-y-1 text-sm text-stone-200" htmlFor="provider-api-key">
          <span>API key for {providerNames[provider]}</span>
          <input id="provider-api-key" type="password" autoComplete="new-password" value={apiKey} disabled={loading || pending || testing}
            onChange={event => { setApiKey(event.target.value); setNotice(""); }} placeholder={settings?.configuredProviders[provider] ? "Key configured; enter a new key to replace it" : "Enter provider API key"}
            className="w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
        </label>
        <p className="text-sm text-stone-400">{loading ? "Loading provider configuration…" : settings?.configuredProviders[provider] ? "A key is configured for this provider." : "No key is configured. An environment key may be available on the server."} Saving without a new key keeps the existing key.</p>
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={loading || pending || testing || !currentModel}
            className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
            {pending ? "Saving…" : "Save provider settings"}
          </button>
          <button type="button" disabled={loading || pending || testing || !currentModel} onClick={() => void testConnection()}
            className="rounded-lg border border-stone-600 px-4 py-2 font-medium hover:border-amber-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50">
            {testing ? "Testing…" : "Test connection"}
          </button>
        </div>
      </form>
      {notice && <p role="status" className="text-sm text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <section aria-labelledby="embedding-model-title" className="space-y-2 rounded-lg border border-stone-700 bg-stone-900 p-4">
        <h4 id="embedding-model-title" className="font-semibold text-stone-100">Résumé embedding model</h4>
        <p className="text-sm text-stone-300">Google Gemini · gemini-embedding-001 · 768 dimensions</p>
        <p className="text-sm text-amber-200">Embedding settings are fixed for now. Changing the provider or dimensions requires rebuilding résumé embeddings and is handled separately.</p>
        {provider === "google" ? <p className="text-sm text-stone-400">The Google key above is also used for résumé embeddings.</p> : <label htmlFor="embedding-api-key" className="block space-y-1 text-sm text-stone-200">
          <span>Google API key for résumé embeddings</span>
          <input id="embedding-api-key" type="password" autoComplete="new-password" value={embeddingApiKey} disabled={loading || pending || testing}
            onChange={event => { setEmbeddingApiKey(event.target.value); setNotice(""); }}
            placeholder={settings?.configuredProviders.google ? "Key configured; enter a new key to replace it" : "Enter Google API key"}
            className="w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50" />
          <span className="block text-stone-400">{settings?.configuredProviders.google ? "A Google key is configured." : "No Google key is configured. An environment key may be available on the server."} Saving without a new key keeps the existing key.</span>
        </label>}
      </section>
    </section>
  );
}
