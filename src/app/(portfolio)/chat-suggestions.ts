const starters = [
  { topic: "experience", question: (name: string) => name ? `What is ${name}’s professional background?` : "What professional experience is featured here?" },
  { topic: "projects", question: (name: string) => name ? `Which projects has ${name} worked on?` : "Which projects are featured here?" },
  { topic: "skills", question: (name: string) => name ? `What are ${name}’s main technical skills?` : "Which technical skills are highlighted here?" },
  { topic: "education", question: (name: string) => name ? `What education and credentials does ${name} have?` : "What education and credentials are listed here?" },
] as const;

export type SuggestionTopic = (typeof starters)[number]["topic"];

function firstName(displayName?: string) {
  const [name = ""] = displayName?.trim().split(/\s+/u) ?? [];
  if (!/\p{L}/u.test(name)) return "";
  if (name !== name.toUpperCase()) return name;
  return name.toLowerCase().replace(/(^|[-’'])(\p{L})/gu, (_, prefix: string, letter: string) => prefix + letter.toUpperCase());
}
export function starterQuestions(topics: readonly SuggestionTopic[], displayName?: string) {
  const name = firstName(displayName);
  return starters.filter(({ topic }) => topics.includes(topic)).map(({ question }) => question(name));
}
