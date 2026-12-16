import { publicContactForProfile, readActivePortfolioProfile, type ContactField } from "../portfolio/profile";
import { readChatContactSettings } from "./contact-settings";

type ContactRequest = ContactField | "any" | "private";

export function requestedContactFields(question: string): ContactRequest[] {
  const text = question.normalize("NFKC");
  const requested: ContactRequest[] = [];
  if (/\b(?:home|street|postal|mailing|residential|physical|full|your|his|her|their)\s+address\b|\baddress\s+of\b|\bwhere\s+do(?:es)?\s+.{1,55}\s+live\b/iu.test(text)) requested.push("private");
  if (/\be[ -]?mail\s+address\b|\be[ -]?mail\b(?!\s+(?:marketing|campaigns?|services?|apps?|systems?|platforms?|automation|tools?|integration|delivery|providers?)\b)/iu.test(text)) requested.push("email");
  if (/\b(?:(?:mobile|phone|telephone|cell|contact)\s+(?:phone\s+)?(?:number|no\.?|#)|whats\s?app)\b|\b(?:phone|telephone|cellphone)\b(?!\s+(?:apps?|development|systems?|support|services?|testing)\b)/iu.test(text)) requested.push("phone");
  if (/\bwhere\s+(?:(?:is|are)\s+.{1,60}\s+(?:based|located)|do(?:es)?\s+.{1,55}\s+reside)\b|\b(?:current|your|his|her|their)\s+(?:city|location)\b|\bwhat\s+city\s+(?:is|are|do|does)\b/iu.test(text)) requested.push("location");
  if (/\b(?:contact\s+(?:details|information|info)|get\s+in\s+touch|reach\s+out|(?:how|where)\s+(?:do|can|could|should)\s+.{1,40}\b(?:contact|reach)\b|contact\s+(?:page|link|section))\b/iu.test(text)) requested.push("any");
  return requested;
}

export type ContactResponse = { text: string; linkToContact: boolean };

export async function resolveContactResponse(fields: ContactRequest[], signal: AbortSignal): Promise<ContactResponse> {
  const [settings, active] = await Promise.all([
    readChatContactSettings(signal).catch(() => ({ enabled: true })),
    readActivePortfolioProfile(signal).catch(() => null),
  ]);
  const contact = active?.status === "published" ? publicContactForProfile(active.profile, active.contactVisible) : {};
  const linkToContact = Object.keys(contact).length > 0;
  if (settings.enabled) return { text: "Contact details aren’t shared in this chat.", linkToContact };

  const labels = { email: "Email", phone: "Phone", location: "City / region" } as const;
  const lines = (Object.keys(labels) as ContactField[]).flatMap(field => {
    const value = contact[field];
    return value && (fields.includes("any") || fields.includes(field)) ? [`${labels[field]}: ${value}`] : [];
  });
  return { text: lines.length ? lines.join("\n\n") : "The requested contact details aren’t shared in this chat.", linkToContact };
}
