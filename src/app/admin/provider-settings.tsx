"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Provider = "google" | "openai" | "anthropic";
type EmbeddingProvider = "google" | "openai" | "voyage";
type Model = { id: string; label: string };
type EmbeddingModel = Model & { dimensions: (512 | 768 | 1024 | 1536)[] };
type EmbeddingConfig = { provider: EmbeddingProvider; model: string; dimensions: 512 | 768 | 1024 | 1536 };
type Settings = {
  provider: Provider; model: string; configuredProviders: Record<Provider, boolean>;
  models: Record<Provider, Model[]>; embeddingModels: Record<EmbeddingProvider, EmbeddingModel[]>;
  embedding: { active: EmbeddingConfig; pending: EmbeddingConfig | null };
  configuredEmbeddingProviders: Record<EmbeddingProvider, boolean>;
};
const providerNames: Record<Provider, string> = { google: "Google Gemini", openai: "OpenAI", anthropic: "Anthropic Claude" };
const embeddingProviderNames: Record<EmbeddingProvider, string> = { google: "Google Gemini", openai: "OpenAI", voyage: "Voyage AI" };
const controlClass = "w-full rounded-lg border border-stone-600 bg-stone-900 px-3 py-2 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:opacity-50";

export default function ProviderSettings() {
  const router = useRouter();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [provider, setProvider] = useState<Provider>("google");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [embedding, setEmbedding] = useState<EmbeddingConfig>({ provider: "google", model: "gemini-embedding-001", dimensions: 768 });
  const [embeddingApiKey, setEmbeddingApiKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"chat" | "embedding" | null>(null);
  const [testing, setTesting] = useState<"chat" | "embedding" | null>(null);
  const [chatError, setChatError] = useState("");
  const [chatNotice, setChatNotice] = useState("");
  const [embeddingError, setEmbeddingError] = useState("");
  const [embeddingNotice, setEmbeddingNotice] = useState("");
  const [chatTestPassed, setChatTestPassed] = useState(false);
  const [embeddingTestPassed, setEmbeddingTestPassed] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/admin/provider-settings", { cache: "no-store" }).then(async response => {
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || typeof data !== "object") throw new Error(data?.error ?? "Could not load provider settings.");
      if (!active) return;
      const value = data as Settings;
      setSettings(value); setProvider(value.provider); setModel(value.model);
      setEmbedding(value.embedding.pending ?? value.embedding.active);
    }).catch(cause => {
      if (active) {
        const message = cause instanceof Error ? cause.message : "Could not load provider settings.";
        setChatError(message);
        setEmbeddingError(message);
      }
    })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const chatModels = settings?.models[provider] ?? [];
  const chatModel = useMemo(() => chatModels.some(item => item.id === model) ? model : chatModels[0]?.id ?? "", [chatModels, model]);
  const embeddingModels = settings?.embeddingModels[embedding.provider] ?? [];
  const selectedEmbeddingModel = embeddingModels.find(item => item.id === embedding.model) ?? embeddingModels[0];
  const embeddingDimensions = selectedEmbeddingModel?.dimensions ?? [];

  async function patch(body: Record<string, unknown>) {
    const response = await fetch("/api/admin/provider-settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? "Could not save provider settings.");
  }

  async function saveChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setChatError(""); setChatNotice("");
    if (!chatTestPassed) { setChatError("Test the chat connection successfully with these settings before saving."); return; }
    setPending("chat");
    try {
      await patch({ provider, model: chatModel, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) });
      setApiKey("");
      setChatTestPassed(false);
      setSettings(value => value ? { ...value, provider, model: chatModel, configuredProviders: { ...value.configuredProviders, ...(apiKey.trim() ? { [provider]: true } : {}) } } : value);
      setChatNotice("Chat provider settings saved and active.");
      router.refresh();
    } catch (cause) { setChatError(cause instanceof Error ? cause.message : "Could not save provider settings."); }
    finally { setPending(null); }
  }

  async function saveEmbedding(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setEmbeddingError(""); setEmbeddingNotice("");
    if (!embeddingTestPassed) { setEmbeddingError("Test the embedding connection successfully with these settings before saving."); return; }
    setPending("embedding");
    try {
      await patch({ embeddingProvider: embedding.provider, embeddingModel: embedding.model,
        embeddingDimensions: embedding.dimensions, ...(embeddingApiKey.trim() ? { embeddingApiKey: embeddingApiKey.trim() } : {}) });
      setEmbeddingApiKey("");
      setEmbeddingTestPassed(false);
      setSettings(value => value ? { ...value,
        configuredEmbeddingProviders: { ...value.configuredEmbeddingProviders, ...(embeddingApiKey.trim() ? { [embedding.provider]: true } : {}) },
        embedding: { ...value.embedding, pending: embedding.provider === value.embedding.active.provider
          && embedding.model === value.embedding.active.model && embedding.dimensions === value.embedding.active.dimensions ? null : embedding },
      } : value);
      setEmbeddingNotice("Embedding settings saved. They are pending until a résumé is rebuilt and published with this configuration.");
      router.refresh();
    } catch (cause) { setEmbeddingError(cause instanceof Error ? cause.message : "Could not save embedding settings."); }
    finally { setPending(null); }
  }

  async function testConnection(kind: "chat" | "embedding") {
    const setCurrentError = kind === "chat" ? setChatError : setEmbeddingError;
    const setCurrentNotice = kind === "chat" ? setChatNotice : setEmbeddingNotice;
    if (kind === "chat") setChatTestPassed(false);
    else setEmbeddingTestPassed(false);
    setTesting(kind); setCurrentError(""); setCurrentNotice("");
    const body = kind === "chat"
      ? { kind, provider, model: chatModel, ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}) }
      : { kind, ...embedding, ...(embeddingApiKey.trim() ? { apiKey: embeddingApiKey.trim() } : {}) };
    try {
      const response = await fetch("/api/admin/provider-settings/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error ?? "Provider connection test failed.");
      if (kind === "chat") setChatTestPassed(true);
      else setEmbeddingTestPassed(true);
      setCurrentNotice(`${kind === "chat" ? "Chat" : "Embedding"} connection succeeded. This test used one provider request.`);
      router.refresh();
    } catch (cause) { setCurrentError(cause instanceof Error ? cause.message : "Provider connection test failed."); }
    finally { setTesting(null); }
  }

  return <section aria-labelledby="model-provider-title" className="space-y-5 rounded-2xl border border-stone-700/90 bg-stone-950/70 p-4 shadow-sm shadow-black/20 sm:p-5">
    <h2 id="model-provider-title" className="text-xl font-semibold text-amber-200">Provider Settings</h2>
    <section aria-labelledby="provider-model-title" className="space-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
      <div className="flex items-start gap-3.5">
        <ProviderSettingsIcon name="provider" />
        <div className="min-w-0 space-y-1"><h3 id="provider-model-title" className="font-semibold text-amber-200">Provider Model</h3>
          <p className="max-w-3xl text-sm leading-6 text-stone-400">Choose one provider for visitor answers and profile draft generation. Keys are stored server-side. Provider failures do not switch to another provider.</p></div>
      </div>
    <form onSubmit={saveChat} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1 text-sm"><span>Provider</span><select value={provider} disabled={loading || pending !== null || testing !== null}
          onChange={event => { setProvider(event.target.value as Provider); setModel(""); setApiKey(""); setChatTestPassed(false); setChatNotice(""); setChatError(""); }} className={controlClass}>
          {(Object.keys(providerNames) as Provider[]).map(item => <option key={item} value={item}>{providerNames[item]}</option>)}</select></label>
        <label className="block space-y-1 text-sm"><span>Chat model</span><select value={chatModel} disabled={loading || pending !== null || testing !== null || !chatModels.length}
          onChange={event => { setModel(event.target.value); setChatTestPassed(false); setChatNotice(""); setChatError(""); }} className={controlClass}>{chatModels.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      </div>
      <div className="space-y-2">
        <label className="block space-y-1 text-sm"><span>API key for {providerNames[provider]}</span><input type="password" autoComplete="new-password" value={apiKey} disabled={loading || pending !== null || testing !== null}
          onChange={event => { setApiKey(event.target.value); setChatTestPassed(false); setChatNotice(""); setChatError(""); }} placeholder={settings?.configuredProviders[provider] ? "Key configured; enter a new key to replace it" : "Enter provider API key"} className={controlClass} /></label>
        <p className={`text-sm ${settings?.configuredProviders[provider] ? "text-stone-400" : "text-orange-300"}`}>{settings?.configuredProviders[provider] ? "A key is configured in secure storage." : "No key is configured. Enter and save a key here."} Saving without a new key keeps the existing key.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" disabled={loading || pending !== null || testing !== null || !chatModel} onClick={() => void testConnection("chat")} className="rounded-lg border border-stone-600 px-4 py-2 font-medium disabled:opacity-50">{testing === "chat" ? "Testing…" : "Test chat connection"}</button>
        <span className="group relative inline-flex">
          <button type="submit" aria-describedby={!chatTestPassed ? "chat-save-tooltip" : undefined} disabled={loading || pending !== null || testing !== null || !chatModel || !chatTestPassed} className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 disabled:opacity-50">{pending === "chat" ? "Saving…" : "Save chat settings"}</button>
          {!chatTestPassed && <span id="chat-save-tooltip" role="tooltip" className="pointer-events-none absolute bottom-full right-0 z-20 mb-2 w-max max-w-xs rounded-lg border border-stone-600 bg-stone-800 px-3 py-2 text-left text-sm font-normal text-stone-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">Test this chat connection successfully to enable saving.</span>}
        </span></div>
    </form>
    {chatNotice && <p role="status" className="text-sm text-emerald-300">{chatNotice}</p>}{chatError && <p role="alert" className="text-sm text-red-300">{chatError}</p>}
    </section>

    <section aria-labelledby="embedding-model-title" className="space-y-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
      <div className="flex items-start gap-3.5">
        <ProviderSettingsIcon name="embedding" />
        <div className="min-w-0"><h3 id="embedding-model-title" className="font-semibold text-amber-200">Embedding Model</h3>
          <p className="mt-1 text-sm leading-6 text-stone-400">The active model serves the published résumé. A saved change stays pending until you rebuild and publish the résumé with that model.</p></div>
      </div>
      {settings && <p role="status" className={settings.embedding.pending ? "text-amber-200" : "text-emerald-300"}>
        Active: {settings.embedding.active.provider} · {settings.embedding.active.model} · {settings.embedding.active.dimensions} dimensions
        {settings.embedding.pending && <> · Pending: {settings.embedding.pending.provider} · {settings.embedding.pending.model} · {settings.embedding.pending.dimensions} dimensions</>}
      </p>}
      <form onSubmit={saveEmbedding} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1 text-sm"><span>Embedding provider</span><select value={embedding.provider} disabled={loading || pending !== null || testing !== null}
            onChange={event => { const next = event.target.value as EmbeddingProvider; const first = settings?.embeddingModels[next][0]; setEmbedding({ provider: next, model: first?.id ?? "", dimensions: first?.dimensions[0] ?? 768 }); setEmbeddingApiKey(""); setEmbeddingTestPassed(false); setEmbeddingNotice(""); setEmbeddingError(""); }} className={controlClass}>
            {(Object.keys(embeddingProviderNames) as EmbeddingProvider[]).map(item => <option key={item} value={item}>{embeddingProviderNames[item]}</option>)}</select></label>
          <label className="block space-y-1 text-sm"><span>Embedding model</span><select value={selectedEmbeddingModel?.id ?? ""} disabled={loading || pending !== null || testing !== null} onChange={event => {
            const next = embeddingModels.find(item => item.id === event.target.value); if (next) { setEmbedding(current => ({ ...current, model: next.id, dimensions: next.dimensions[0] })); setEmbeddingTestPassed(false); setEmbeddingNotice(""); setEmbeddingError(""); }
          }} className={controlClass}>{embeddingModels.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
          <label className="block space-y-1 text-sm"><span>Vector dimensions</span><select value={embedding.dimensions} disabled={loading || pending !== null || testing !== null} onChange={event => { setEmbedding(current => ({ ...current, dimensions: Number(event.target.value) as 512 | 768 | 1024 | 1536 })); setEmbeddingTestPassed(false); setEmbeddingNotice(""); setEmbeddingError(""); }} className={controlClass}>
            {embeddingDimensions.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
        </div>
        <div className="space-y-2">
          <label className="block space-y-1 text-sm"><span>Embedding API key for {embeddingProviderNames[embedding.provider]}</span><input type="password" autoComplete="new-password" value={embeddingApiKey} disabled={loading || pending !== null || testing !== null}
            onChange={event => { setEmbeddingApiKey(event.target.value); setEmbeddingTestPassed(false); setEmbeddingNotice(""); setEmbeddingError(""); }} placeholder={settings?.configuredEmbeddingProviders[embedding.provider] ? "Key configured; enter a new key to replace it" : "Enter embedding provider API key"} className={controlClass} /></label>
          <p className={`text-sm ${settings?.configuredEmbeddingProviders[embedding.provider] ? "text-stone-400" : "text-orange-300"}`}>{settings?.configuredEmbeddingProviders[embedding.provider] ? "An embedding key is configured in secure storage." : "No key is configured. Enter and save a key here."} Saving without a new key keeps the existing key.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" disabled={loading || pending !== null || testing !== null || !selectedEmbeddingModel} onClick={() => void testConnection("embedding")} className="rounded-lg border border-stone-600 px-4 py-2 font-medium disabled:opacity-50">{testing === "embedding" ? "Testing…" : "Test embedding connection"}</button>
          <span className="group relative inline-flex">
            <button type="submit" aria-describedby={!embeddingTestPassed ? "embedding-save-tooltip" : undefined} disabled={loading || pending !== null || testing !== null || !selectedEmbeddingModel || !embeddingTestPassed} className="rounded-lg bg-amber-200 px-4 py-2 font-semibold text-stone-950 disabled:opacity-50">{pending === "embedding" ? "Saving…" : "Save embedding settings"}</button>
            {!embeddingTestPassed && <span id="embedding-save-tooltip" role="tooltip" className="pointer-events-none absolute bottom-full right-0 z-20 mb-2 w-max max-w-xs rounded-lg border border-stone-600 bg-stone-800 px-3 py-2 text-left text-sm font-normal text-stone-100 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">Test this embedding connection successfully to enable saving.</span>}
          </span></div>
      </form>
      {embeddingNotice && <p role="status" className="text-sm text-emerald-300">{embeddingNotice}</p>}{embeddingError && <p role="alert" className="text-sm text-red-300">{embeddingError}</p>}
    </section>
  </section>;
}

function ProviderSettingsIcon({ name }: { name: "provider" | "embedding" }) {
  return <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {name === "provider" ? <><path d="M4 6h16M4 12h16M4 18h16" /><circle cx="9" cy="6" r="1.5" fill="currentColor" /><circle cx="15" cy="12" r="1.5" fill="currentColor" /><circle cx="7" cy="18" r="1.5" fill="currentColor" /></>
        : <><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>}
    </svg>
  </span>;
}
