const starters = [
  { topic: "experience", question: "What is the portfolio owner’s professional background?" },
  { topic: "projects", question: "Which projects has the portfolio owner worked on?" },
  { topic: "skills", question: "What are the portfolio owner’s main technical skills?" },
] as const;

export type SuggestionTopic = (typeof starters)[number]["topic"];

const followUps = [
  { topic: "projects", match: /\b(apis?|backend|integrations?)\b/i, question: "Which projects involved building APIs?" },
  { topic: "skills", match: /\b(apis?|backend|integrations?)\b/i, question: "What tools has the portfolio owner used for backend development?" },
  { topic: "experience", match: /\b(experience|roles?|career|work|engineer)\b/i, question: "What were the portfolio owner’s main responsibilities?" },
  { topic: "projects", match: /\b(projects?|built|developed)\b/i, question: "What problems did those projects solve?" },
  { topic: "skills", match: /\b(skills?|tools?|technologies|languages|frameworks)\b/i, question: "How has the portfolio owner applied those skills in their work?" },
] satisfies { topic: SuggestionTopic; match: RegExp; question: string }[];

export function starterQuestions(topics: readonly SuggestionTopic[]) {
  return starters.filter(({ topic }) => topics.includes(topic)).map(({ question }) => question);
}

function normalizeQuestion(question: string) {
  return question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

export function followUpQuestions(
  topics: readonly SuggestionTopic[],
  previousQuestions: readonly string[],
  answer: string,
) {
  const asked = new Set(previousQuestions.map(normalizeQuestion));
  const exchange = `${previousQuestions.at(-1) ?? ""} ${answer}`;
  const candidates = answer.trim() === "I don't have that information."
    ? []
    : followUps
      .filter(({ topic, match }) => topics.includes(topic) && match.test(exchange))
      .map(({ question }) => question)
      .filter((question) => !asked.has(normalizeQuestion(question)));

  const suggestions = candidates.length ? candidates : starterQuestions(topics);
  return suggestions.filter((question) => !asked.has(normalizeQuestion(question))).slice(0, 2);
}
