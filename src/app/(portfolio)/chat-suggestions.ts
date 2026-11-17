const starters = [
  { topic: "experience", question: (name: string) => name ? `What is ${name}’s professional background?` : "What professional experience is featured here?" },
  { topic: "projects", question: (name: string) => name ? `Which projects has ${name} worked on?` : "Which projects are featured here?" },
  { topic: "skills", question: (name: string) => name ? `What are ${name}’s main technical skills?` : "Which technical skills are highlighted here?" },
] as const;

export type SuggestionTopic = (typeof starters)[number]["topic"];

const followUps = [
  { topic: "projects", match: /\b(apis?|backend|integrations?)\b/i, question: () => "Which projects involved building APIs?" },
  { topic: "skills", match: /\b(apis?|backend|integrations?)\b/i, question: (name) => name ? `What tools has ${name} used for backend development?` : "Which tools were used for backend development?" },
  { topic: "experience", match: /\b(experience|roles?|career|work|engineer)\b/i, question: (name) => name ? `What were ${name}’s main responsibilities?` : "What were the main responsibilities in those roles?" },
  { topic: "projects", match: /\b(projects?|built|developed)\b/i, question: () => "What problems did those projects solve?" },
  { topic: "skills", match: /\b(skills?|tools?|technologies|languages|frameworks)\b/i, question: (name) => name ? `How has ${name} applied those skills at work?` : "How were those skills applied at work?" },
] satisfies { topic: SuggestionTopic; match: RegExp; question: (name: string) => string }[];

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

function normalizeQuestion(question: string) {
  return question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function followUpQuestions(
  topics: readonly SuggestionTopic[],
  previousQuestions: readonly string[],
  answer: string,
  displayName?: string,
) {
  const name = firstName(displayName);
  const asked = new Set(previousQuestions.map(normalizeQuestion));
  const exchange = `${previousQuestions.at(-1) ?? ""} ${answer}`;
  const candidates = answer.trim() === "I don't have that information."
    ? []
    : followUps
      .filter(({ topic, match }) => topics.includes(topic) && match.test(exchange))
      .map(({ question }) => question(name))
      .filter((question) => !asked.has(normalizeQuestion(question)));

  const suggestions = candidates.length ? candidates : starterQuestions(topics, displayName);
  return suggestions.filter((question) => !asked.has(normalizeQuestion(question))).slice(0, 2);
}
