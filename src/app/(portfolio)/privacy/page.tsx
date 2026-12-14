import Link from "next/link";

export const metadata = {
  title: "Privacy information",
  description: "How this portfolio records server-side usage statistics.",
};

export default function PrivacyPage() {
  return <article className="max-w-3xl">
    <Link href="/" className="mb-5 inline-flex items-center gap-2 text-[#ffdc91] underline underline-offset-[.25em] hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-200">
      Back to portfolio
    </Link>
    <h1 className="text-[clamp(2.6rem,6vw,5.25rem)] leading-[1.06] font-medium tracking-[-.06em]">Privacy information</h1>
    <div className="mt-6 space-y-5 text-[#b9afa4]">
      <p>This site records server-side page requests and usage of its public services to understand traffic, maintain the service, and estimate provider costs. Analytics does not rely on browser cookies or a browser tracking script.</p>
      <p>Requests may be grouped using a keyed, IP-derived value that rotates every 30 days. The raw IP address is not written to the analytics records. People using the same public IP may appear in the same group, and the group is not a verified person or device identity.</p>
      <p>When the hosting platform provides a country code, it is recorded with the request. In local development, the country is recorded as “Localhost” and no external geolocation lookup is made.</p>
      <p>Provider usage records can include the provider and model, outcome, token counts, and estimated cost. Prompts and generated answers are not stored in analytics. Records are retained according to the configured analytics retention period, which defaults to 90 days.</p>
    </div>
  </article>;
}
