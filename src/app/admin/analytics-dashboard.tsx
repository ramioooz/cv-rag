"use client";

import { useEffect, useState } from "react";

type Summary = {
  pageRequests: number;
  uniqueSources: number;
  chatRequests: number;
  embeddingRequests: number;
  rateLimitedRequests: number;
  inputTokens: number | null;
  outputTokens: number | null;
  pricedRequests: number;
  unknownCostRequests: number;
  estimatedCostUsd: number | null;
};

type Trend = {
  period: string;
  pageRequests: number;
  chatRequests: number;
  embeddingRequests: number;
  rateLimitedRequests: number;
};

type ProviderUsage = {
  provider: string;
  model: string;
  chatRequests: number;
  embeddingRequests: number;
  successfulRequests: number;
  failedRequests: number;
  deniedRequests: number;
  cacheHits: number;
  inputTokens: number | null;
  outputTokens: number | null;
  pricedRequests: number;
  unknownCostRequests: number;
  estimatedCostUsd: number | null;
};

type SourceActivity = {
  label: string;
  countryCode: string;
  lastSeen: string;
  pageRequests: number;
  chatRequests: number;
  embeddingRequests: number;
  rateLimitedRequests: number;
  inputTokens: number | null;
  outputTokens: number | null;
  pricedRequests: number;
  unknownCostRequests: number;
  estimatedCostUsd: number | null;
};

type CountryActivity = {
  countryCode: string;
  sources: number;
  requests: number;
  pageRequests: number;
  chatRequests: number;
  embeddingRequests: number;
};

type AnalyticsData = {
  timezone: "UTC";
  granularity: "day" | "month";
  summary: Summary;
  trends: Trend[];
  providers: ProviderUsage[];
  sources: { total: number; limit: number; offset: number; items: SourceActivity[] };
  countries: CountryActivity[];
};

type Filters = {
  from: string;
  to: string;
  page: string;
  activity: string;
  country: string;
  offset: number;
};

const pageOptions = [
  ["home", "Home"], ["experience", "Experience"], ["projects", "Projects"],
  ["education", "Education"], ["skills", "Skills and languages"], ["contact", "Contact"], ["privacy", "Privacy"], ["other", "Other"],
] as const;
const activityOptions = [
  ["page_request", "Page requests"], ["chat_request", "Chat requests"],
  ["embedding_request", "Embedding requests"], ["rate_limit", "Rate-limit hits"],
] as const;
const pageSize = 10;
const countryLimit = 10;

function dateString(date: Date) {
  return date.toISOString().slice(0, 10);
}

function defaultFilters(): Filters {
  const today = new Date();
  const utcToday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  return {
    from: dateString(new Date(utcToday.getTime() - 29 * 86_400_000)),
    to: dateString(utcToday),
    page: "all",
    activity: "all",
    country: "all",
    offset: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAnalyticsData(value: unknown): value is AnalyticsData {
  if (!isRecord(value) || value.timezone !== "UTC" || !isRecord(value.summary)
    || !Array.isArray(value.trends) || !Array.isArray(value.providers) || !isRecord(value.sources)
    || !Array.isArray(value.sources.items) || !Array.isArray(value.countries)) return false;
  return true;
}

function number(value: number | null) {
  return value === null ? "Not recorded" : new Intl.NumberFormat().format(value);
}

function cost(value: number | null) {
  if (value === null) return "Unavailable";
  return new Intl.NumberFormat(undefined, {
    style: "currency", currency: "USD", minimumFractionDigits: 4, maximumFractionDigits: 6,
  }).format(value);
}

function timestamp(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
  }).format(date) + " UTC";
}

function countryName(code: string) {
  if (code === "LOCALHOST") return "Localhost";
  if (code === "UNKNOWN") return "Unknown";
  try { return new Intl.DisplayNames(undefined, { type: "region" }).of(code) ?? code; }
  catch { return code; }
}

type AnalyticsIconName = "sources" | "pages" | "chat" | "cost" | "limits" | "tokens" | "chart" | "provider" | "country" | "activity";

function AnalyticsIcon({ name }: { name: AnalyticsIconName }) {
  const common = { fill: "none", stroke: "currentColor", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, strokeWidth: 1.7 };
  return <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200">
    <svg viewBox="0 0 24 24" className="size-5" {...common}>
      {name === "sources" && <><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.2" /><path d="M3.5 19c.5-3.1 2.4-4.7 5.5-4.7s5 1.6 5.5 4.7M15 14.7c2.8-.2 4.6 1.2 5.2 3.8" /></>}
      {name === "pages" && <><path d="m12 3 9 4.5-9 4.5-9-4.5zM3 12l9 4.5 9-4.5M3 16.5 12 21l9-4.5" /></>}
      {name === "chat" && <><path d="M4 5.5h16v11H11l-5.5 3v-3H4z" /><path d="M8 10h.01M12 10h.01M16 10h.01" strokeWidth="2.6" /></>}
      {name === "cost" && <><ellipse cx="12" cy="6" rx="7.5" ry="3" /><path d="M4.5 6v4c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6M4.5 10v4c0 1.7 3.4 3 7.5 3M4.5 14v4c0 1.7 3.4 3 7.5 3" /><path d="M19 14v7M16.5 16.5h5" /></>}
      {name === "limits" && <><path d="M12 3 20 6v5.5c0 4.2-3 7.5-8 9.5-5-2-8-5.3-8-9.5V6z" /><path d="M12 8v5M12 16h.01" strokeWidth="2.2" /></>}
      {name === "tokens" && <><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></>}
      {name === "chart" && <><path d="M4 20h16M6.5 16v-4M12 16V7M17.5 16V4" /></>}
      {name === "provider" && <><path d="M4 6h16v12H4zM8 10h8M8 14h5" /><circle cx="6.5" cy="9.5" r=".5" /></>}
      {name === "country" && <><circle cx="12" cy="12" r="9" /><path d="M3.5 9h17M3.5 15h17M12 3c2.3 2.4 3.5 5.4 3.5 9s-1.2 6.6-3.5 9c-2.3-2.4-3.5-5.4-3.5-9S9.7 5.4 12 3z" /></>}
      {name === "activity" && <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>}
    </svg>
  </span>;
}

function Card({ icon, label, value, detail }: { icon: AnalyticsIconName; label: string; value: string; detail?: string }) {
  return <article className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
    <div className="flex items-center gap-3">
      <AnalyticsIcon name={icon} />
      <h3 className="text-sm font-medium text-amber-200">{label}</h3>
    </div>
    <p className="mt-3 text-3xl font-semibold tracking-tight text-amber-100">{value}</p>
    {detail && <p className="mt-2 text-sm leading-6 text-stone-400">{detail}</p>}
  </article>;
}

function TrendChart({ trends, granularity }: { trends: Trend[]; granularity: AnalyticsData["granularity"] }) {
  const width = 760;
  const height = 250;
  const left = 34;
  const right = width - 16;
  const top = 18;
  const bottom = height - 34;
  const series = [
    { key: "pageRequests" as const, label: "Page requests", color: "#fde68a" },
    { key: "chatRequests" as const, label: "Chat requests", color: "#a7f3d0" },
    { key: "embeddingRequests" as const, label: "Embedding requests", color: "#c4b5fd" },
    { key: "rateLimitedRequests" as const, label: "Rate-limit hits", color: "#fca5a5" },
  ];
  const maximum = Math.max(1, ...trends.flatMap(item => series.map(line => item[line.key])));
  const point = (index: number, value: number) => {
    const x = trends.length <= 1 ? left : left + ((right - left) * index) / (trends.length - 1);
    const y = bottom - ((bottom - top) * value) / maximum;
    return `${x},${y}`;
  };
  const hasActivity = trends.some(item => series.some(line => item[line.key] > 0));
  const labelIndices = [...new Set([0, Math.floor((trends.length - 1) / 2), trends.length - 1])];

  return <figure aria-labelledby="analytics-trend-title" className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <AnalyticsIcon name="chart" />
        <div>
          <h3 id="analytics-trend-title" className="text-lg font-semibold text-amber-200">Traffic and usage</h3>
          <p className="mt-1 text-sm text-stone-400">{granularity === "day" ? "Daily" : "Monthly"} totals in UTC</p>
        </div>
      </div>
      <ul aria-label="Chart legend" className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-stone-300">
        {series.map(item => <li key={item.key} className="flex items-center gap-2">
          <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: item.color }} />
          {item.label}
        </li>)}
      </ul>
    </div>
    {hasActivity ? <div className="mt-5 overflow-x-auto">
      <svg role="img" aria-labelledby="trend-svg-title trend-svg-description" viewBox={`0 0 ${width} ${height}`} className="min-w-[36rem] w-full">
        <title id="trend-svg-title">Traffic and provider request trends</title>
        <desc id="trend-svg-description">Four lines compare page requests, chat requests, embedding requests, and rate-limit hits over the selected UTC date range.</desc>
        {[0, 1, 2, 3].map(line => {
          const y = top + ((bottom - top) * line) / 3;
          return <line key={line} x1={left} x2={right} y1={y} y2={y} stroke="#57534e" strokeDasharray="3 5" />;
        })}
        {series.map(item => <polyline key={item.key} fill="none" stroke={item.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"
          points={trends.map((trend, index) => point(index, trend[item.key])).join(" ")} />)}
        {labelIndices.map(index => <text key={trends[index]?.period ?? index} x={trends.length <= 1 ? left : left + ((right - left) * index) / (trends.length - 1)} y={height - 8}
          fill="#d6d3d1" fontSize="12" textAnchor={index === 0 ? "start" : index === trends.length - 1 ? "end" : "middle"}>{trends[index]?.period}</text>)}
      </svg>
      <figcaption className="sr-only">Daily or monthly totals for page requests, chat requests, embedding requests, and rate-limit hits. Data is summarized by UTC period.</figcaption>
      <table className="sr-only">
        <caption>Traffic and usage totals by period</caption>
        <thead><tr><th>Period</th><th>Page requests</th><th>Chat requests</th><th>Embedding requests</th><th>Rate-limit hits</th></tr></thead>
        <tbody>{trends.map(item => <tr key={item.period}><th>{item.period}</th><td>{item.pageRequests}</td><td>{item.chatRequests}</td><td>{item.embeddingRequests}</td><td>{item.rateLimitedRequests}</td></tr>)}</tbody>
      </table>
    </div> : <p className="mt-6 rounded-lg border border-dashed border-stone-700 px-4 py-8 text-center text-stone-300">No matching activity was recorded in this period.</p>}
  </figure>;
}

export default function AnalyticsDashboard() {
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [retry, setRetry] = useState(0);
  const [responseState, setResponseState] = useState<{ key: string; data?: AnalyticsData; error?: string } | null>(null);

  const query = new URLSearchParams({ from: filters.from, to: filters.to, limit: String(pageSize), offset: String(filters.offset) });
  if (filters.page !== "all") query.set("page", filters.page);
  if (filters.activity !== "all") query.set("activity", filters.activity);
  if (filters.country !== "all") query.set("country", filters.country);
  const queryString = query.toString();
  const requestKey = `${queryString}:${retry}`;
  const isCurrentResponse = responseState?.key === requestKey;
  const data = isCurrentResponse ? responseState.data ?? null : null;
  const error = isCurrentResponse ? responseState.error ?? null : null;
  const loading = !isCurrentResponse;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/admin/analytics?${queryString}`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const payload: unknown = await response.json();
        if (!response.ok) {
          const message = isRecord(payload) && typeof payload.error === "string" ? payload.error : "Could not load analytics.";
          throw new Error(message);
        }
        if (!isAnalyticsData(payload)) throw new Error("The analytics response was incomplete.");
        setResponseState({ key: requestKey, data: payload });
      })
      .catch(reason => {
        if (!controller.signal.aborted) setResponseState({ key: requestKey, error: reason instanceof Error ? reason.message : "Could not load analytics." });
      });
    return () => controller.abort();
  }, [queryString, requestKey]);

  const updateFilter = (name: "from" | "to" | "page" | "activity" | "country", value: string) => {
    setFilters(current => {
      const next = { ...current, [name]: value, offset: 0 };
      if (name === "page" && value !== "all" && next.activity !== "all" && next.activity !== "page_request") next.activity = "page_request";
      if (name === "activity" && value !== "all" && value !== "page_request") next.page = "all";
      return next;
    });
  };

  const resetFilters = () => setFilters(defaultFilters());
  const tokenDetail = data?.summary.inputTokens === null || data?.summary.outputTokens === null
    ? "Token usage is unavailable for some recorded requests."
    : `${number(data?.summary.inputTokens ?? null)} input · ${number(data?.summary.outputTokens ?? null)} output`;
  const costDetail = data?.summary.unknownCostRequests
    ? `${number(data.summary.unknownCostRequests)} requests have unknown pricing.`
    : "Estimate from recorded usage; provider invoices may differ.";
  const pageCount = data ? Math.ceil(data.sources.total / pageSize) : 0;
  const currentPage = Math.floor(filters.offset / pageSize) + 1;
  const topCountries = data?.countries.slice(0, countryLimit) ?? [];

  return <section aria-labelledby="analytics-page-title" className="space-y-6">
    <div>
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-amber-200">Usage overview</p>
      <h2 id="analytics-page-title" className="mt-2 text-3xl font-semibold tracking-tight text-amber-200 sm:text-4xl">Analytics</h2>
      <p className="mt-3 max-w-3xl text-stone-300">Server-recorded page requests and provider usage, grouped by a rotating IP-derived source. Raw IP addresses are not stored. Dates use UTC and include both selected dates.</p>
    </div>

    <div aria-label="Analytics filters" className="grid gap-4 rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:grid-cols-2 sm:p-5 xl:grid-cols-6">
      <label className="grid min-w-0 gap-2 text-sm font-medium text-stone-200">From (UTC)
        <input type="date" value={filters.from} max={filters.to} onChange={event => updateFilter("from", event.target.value)} style={{ colorScheme: "dark" }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 bg-stone-950 px-3 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200" />
      </label>
      <label className="grid min-w-0 gap-2 text-sm font-medium text-stone-200">To (UTC)
        <input type="date" value={filters.to} min={filters.from} max={dateString(new Date())} onChange={event => updateFilter("to", event.target.value)} style={{ colorScheme: "dark" }}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 bg-stone-950 px-3 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200" />
      </label>
      <label className="grid min-w-0 gap-2 text-sm font-medium text-stone-200">Portfolio page
        <select value={filters.page} onChange={event => updateFilter("page", event.target.value)}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 bg-stone-950 px-3 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
          <option value="all">All pages</option>{pageOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="grid min-w-0 gap-2 text-sm font-medium text-stone-200">Activity
        <select value={filters.activity} onChange={event => updateFilter("activity", event.target.value)}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 bg-stone-950 px-3 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
          <option value="all">All activity</option>{activityOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="grid min-w-0 gap-2 text-sm font-medium text-stone-200">Country or environment
        <select value={filters.country} onChange={event => updateFilter("country", event.target.value)}
          className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 bg-stone-950 px-3 text-base text-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">
          <option value="all">All countries</option>
          {filters.country !== "all" && !data?.countries.some(item => item.countryCode === filters.country) && <option value={filters.country}>{countryName(filters.country)}</option>}
          {data?.countries.map(item => <option key={item.countryCode} value={item.countryCode}>{countryName(item.countryCode)}</option>)}
        </select>
      </label>
      <div className="flex min-w-0 items-end">
        <button type="button" onClick={resetFilters} className="min-h-11 w-full min-w-0 rounded-lg border border-stone-600 px-4 font-medium text-stone-100 hover:border-amber-200 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Reset filters</button>
      </div>
      <p className="text-sm text-stone-400 sm:col-span-2 xl:col-span-6">Choose up to 90 UTC days. Page filters apply to page requests; the country filter applies to all event totals.</p>
    </div>

    {error && <div role="alert" className="flex flex-col gap-4 rounded-xl border border-red-900 bg-red-950/30 p-5 text-red-200 sm:flex-row sm:items-center sm:justify-between">
      <p>{error}</p>
      <button type="button" onClick={() => setRetry(value => value + 1)} className="min-h-10 rounded-lg border border-red-800 px-4 font-medium hover:border-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Try again</button>
    </div>}

    {loading && <p role="status" className="rounded-lg border border-stone-800 bg-stone-900 px-4 py-3 text-stone-300">Loading analytics…</p>}

    {data && <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card icon="sources" label="IP-based sources" value={number(data.summary.uniqueSources)} detail="Pseudonymous groups; rotated every 30 days" />
        <Card icon="pages" label="Page requests" value={number(data.summary.pageRequests)} detail="Server-recorded portfolio page requests" />
        <Card icon="chat" label="Chat requests" value={number(data.summary.chatRequests)} detail={`${number(data.summary.embeddingRequests)} embedding requests`} />
        <Card icon="cost" label="Estimated cost" value={cost(data.summary.estimatedCostUsd)} detail={costDetail} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <Card icon="limits" label="Rate-limit hits" value={number(data.summary.rateLimitedRequests)} detail="Requests stopped by a rate limit" />
        <Card icon="tokens" label="Input tokens" value={number(data.summary.inputTokens)} />
        <Card icon="tokens" label="Output tokens" value={number(data.summary.outputTokens)} detail={data.summary.unknownCostRequests ? `${number(data.summary.unknownCostRequests)} requests lack complete pricing data.` : undefined} />
      </div>

      {data.summary.unknownCostRequests > 0 && <p className="-mt-3 text-sm text-stone-400">{tokenDetail} Cost estimates exclude requests with unknown prices or incomplete token counts.</p>}

      <TrendChart trends={data.trends} granularity={data.granularity} />

      <section aria-labelledby="provider-breakdown-title" className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
        <div className="mb-4 flex items-start gap-3">
          <AnalyticsIcon name="provider" />
          <div>
            <h3 id="provider-breakdown-title" className="text-lg font-semibold text-amber-200">Provider and model usage</h3>
            <p className="mt-1 text-sm text-stone-400">Chat and embedding requests are counted separately. Cache hits and denied requests are shown from recorded outcomes.</p>
          </div>
        </div>
        {data.providers.length === 0 ? <p className="rounded-lg border border-dashed border-stone-700 px-4 py-8 text-center text-stone-300">No provider activity matched these filters.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[54rem] border-collapse text-left text-sm">
            <thead><tr className="border-b border-stone-700 text-stone-300">
              <th scope="col" className="px-3 py-3 font-medium">Provider / model</th><th scope="col" className="px-3 py-3 font-medium">Chat</th><th scope="col" className="px-3 py-3 font-medium">Embeddings</th><th scope="col" className="px-3 py-3 font-medium">Success</th><th scope="col" className="px-3 py-3 font-medium">Failed</th><th scope="col" className="px-3 py-3 font-medium">Rate-limit hits</th><th scope="col" className="px-3 py-3 font-medium">Cache hits</th><th scope="col" className="px-3 py-3 font-medium">Cost estimate</th>
            </tr></thead>
            <tbody>{data.providers.map((item, index) => <tr key={`${item.provider}:${item.model}:${index}`} className="border-b border-stone-800 last:border-0">
              <th scope="row" className="px-3 py-3 font-medium text-amber-100"><span className="block">{item.provider}</span><span className="mt-1 block text-xs font-normal text-stone-400">{item.model}</span></th>
              <td className="px-3 py-3">{number(item.chatRequests)}</td><td className="px-3 py-3">{number(item.embeddingRequests)}</td>
              <td className="px-3 py-3">{number(item.successfulRequests)}</td><td className="px-3 py-3">{number(item.failedRequests)}</td><td className="px-3 py-3">{number(item.deniedRequests)}</td>
              <td className="px-3 py-3">{number(item.cacheHits)}</td><td className="px-3 py-3">{cost(item.estimatedCostUsd)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
      </section>

      <section aria-labelledby="country-activity-title" className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
        <div className="mb-4 flex items-start gap-3">
          <AnalyticsIcon name="country" />
          <div>
            <h3 id="country-activity-title" className="text-lg font-semibold text-amber-200">Traffic by country and environment</h3>
            <p className="mt-1 text-sm text-stone-400">Top 10 countries by request volume. Country comes from hosting request metadata; local development is shown as Localhost.</p>
          </div>
        </div>
        {topCountries.length === 0 ? <p className="rounded-lg border border-dashed border-stone-700 px-4 py-8 text-center text-stone-300">No country activity matched these filters.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[38rem] border-collapse text-left text-sm">
            <thead><tr className="border-b border-stone-700 text-stone-300"><th scope="col" className="px-3 py-3 font-medium">Country or environment</th><th scope="col" className="px-3 py-3 font-medium">Sources</th><th scope="col" className="px-3 py-3 font-medium">Requests</th><th scope="col" className="px-3 py-3 font-medium">Page requests</th><th scope="col" className="px-3 py-3 font-medium">Chat</th><th scope="col" className="px-3 py-3 font-medium">Embeddings</th></tr></thead>
            <tbody>{topCountries.map(item => <tr key={item.countryCode} className="border-b border-stone-800 last:border-0"><th scope="row" className="px-3 py-3 font-medium text-amber-100">{countryName(item.countryCode)}</th><td className="px-3 py-3">{number(item.sources)}</td><td className="px-3 py-3">{number(item.requests)}</td><td className="px-3 py-3">{number(item.pageRequests)}</td><td className="px-3 py-3">{number(item.chatRequests)}</td><td className="px-3 py-3">{number(item.embeddingRequests)}</td></tr>)}</tbody>
          </table>
        </div>}
      </section>

      <section aria-labelledby="source-activity-title" className="rounded-xl border border-stone-700/90 bg-gradient-to-br from-stone-900 to-stone-950 p-4 shadow-sm shadow-black/20 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3"><AnalyticsIcon name="activity" /><div><h3 id="source-activity-title" className="text-lg font-semibold text-amber-200">IP-based source activity</h3>
            <p className="mt-1 text-sm text-stone-400">Groups use a keyed IP-derived value, never a raw address. People sharing a public IP may appear together.</p></div></div>
          <p className="text-sm text-stone-400">{number(data.sources.total)} sources · 10 per page</p>
        </div>
        {data.sources.items.length === 0 ? <p className="rounded-lg border border-dashed border-stone-700 px-4 py-8 text-center text-stone-300">No source activity matched these filters.</p> : <div className="overflow-x-auto">
          <table className="w-full min-w-[62rem] border-collapse text-left text-sm">
            <thead><tr className="border-b border-stone-700 text-stone-300">
              <th scope="col" className="px-3 py-3 font-medium">IP-based source</th><th scope="col" className="px-3 py-3 font-medium">Country</th><th scope="col" className="px-3 py-3 font-medium">Last request (UTC)</th><th scope="col" className="px-3 py-3 font-medium">Pages</th><th scope="col" className="px-3 py-3 font-medium">Chat</th><th scope="col" className="px-3 py-3 font-medium">Embeddings</th><th scope="col" className="px-3 py-3 font-medium">Tokens in / out</th><th scope="col" className="px-3 py-3 font-medium">Estimated cost</th>
            </tr></thead>
            <tbody>{data.sources.items.map(source => <tr key={`${source.label}:${source.countryCode}:${source.lastSeen}`} className="border-b border-stone-800 last:border-0">
              <th scope="row" className="whitespace-nowrap px-3 py-3 font-medium text-amber-100">{source.label}</th><td className="px-3 py-3">{countryName(source.countryCode)}</td><td className="whitespace-nowrap px-3 py-3">{timestamp(source.lastSeen)}</td>
              <td className="px-3 py-3">{number(source.pageRequests)}</td><td className="px-3 py-3">{number(source.chatRequests)}</td><td className="px-3 py-3">{number(source.embeddingRequests)}</td>
              <td className="whitespace-nowrap px-3 py-3">{number(source.inputTokens)} / {number(source.outputTokens)}</td><td className="px-3 py-3">{cost(source.estimatedCostUsd)}</td>
            </tr>)}</tbody>
          </table>
        </div>}
        {pageCount > 1 && <div className="mt-4 flex items-center justify-between gap-4 border-t border-stone-800 pt-4">
          <p aria-live="polite" className="text-sm text-stone-400">Page {currentPage} of {pageCount}</p>
          <div className="flex gap-2">
            <button type="button" disabled={filters.offset === 0} onClick={() => setFilters(current => ({ ...current, offset: Math.max(0, current.offset - pageSize) }))}
              className="min-h-10 rounded-lg border border-stone-600 px-3 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Previous</button>
            <button type="button" disabled={filters.offset + pageSize >= data.sources.total} onClick={() => setFilters(current => ({ ...current, offset: current.offset + pageSize }))}
              className="min-h-10 rounded-lg border border-stone-600 px-3 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200">Next</button>
          </div>
        </div>}
      </section>

      <p className="text-sm text-stone-400">Cost figures are estimates based on available token counts and the recorded price schedule. Missing usage or unknown model prices remain unavailable; provider billing is authoritative.</p>
    </>}
  </section>;
}
