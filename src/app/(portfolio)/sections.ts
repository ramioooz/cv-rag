export const sections = [
  {
    slug: "experience",
    title: "Experience",
    description: "Use this space to show where you worked, what you owned, and what changed because of it.",
    entries: [
      { title: "Software Engineer · Example Company", detail: "2022–Present · Example role", body: "Describe an outcome you helped deliver, the decisions you owned, and how you measured the result." },
      { title: "Developer · Example Studio", detail: "2020–2022 · Example role", body: "Add a short account of the systems you worked on and the people you collaborated with." },
    ],
  },
  {
    slug: "projects",
    title: "Projects",
    description: "Choose a few projects that show how you turn requirements into working software.",
    entries: [
      { title: "Portfolio chat", detail: "Example project", body: "Explain the problem, how resume retrieval supports the answer, and what you verified before release." },
      { title: "Operations dashboard", detail: "Example project", body: "Describe the workflow the dashboard improved and link to a demo or source repository when available." },
    ],
  },
  {
    slug: "skills",
    title: "Skills",
    description: "Group skills by how you use them. Link them to experience or projects where practical.",
    entries: [
      { title: "Application development", detail: "Example skills", body: "TypeScript, React, Next.js, and HTTP APIs." },
      { title: "Data and delivery", detail: "Example skills", body: "PostgreSQL, automated testing, and deployment workflows." },
    ],
  },
  {
    slug: "contact",
    title: "Contact",
    description: "Choose a public way for collaborators or recruiters to reach you.",
    entries: [
      { title: "Professional contact", detail: "Example contact", body: "Add a public contact address or professional profile link here before publishing." },
    ],
  },
] as const;
