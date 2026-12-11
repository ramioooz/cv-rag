import { expect, it } from "vitest";
import { redactResumeText } from "./redaction";

it("redacts common and disguised contact details without stripping professional dates", () => {
  const input = [
    "Alex Example | Engineer | Acme | 2020–2024",
    "alex@example.test • alex [at] example [dot] test",
    "+971 (50) 123-4567 • (202) 555-0147",
    "123 Example Street, Unit 5, Test City",
  ].join("\n");
  const result = redactResumeText(input);
  expect(result.text).toBe([
    "Alex Example | Engineer | Acme | 2020–2024",
    "[redacted email] • [redacted email]",
    "[redacted phone] • [redacted phone]",
    "[redacted address]",
  ].join("\n"));
  expect(result.categories).toEqual(["email", "address", "phone"]);
});

it("uses labels to distinguish birth dates and personal IDs from credentials", () => {
  const result = redactResumeText([
    "Date of birth:\n12 May 1990",
    "Emirates ID: 784-0000-1234567-1 | AWS Certified 2024",
    "Passport No. AB1234567",
    "Certificate ID: AWS-1234567",
    "Address: Apartment 3, Example Tower",
  ].join("\n"));
  expect(result.text).toContain("[redacted birth date]");
  expect(result.text).toContain("[redacted identification number] | AWS Certified 2024");
  expect(result.text).not.toMatch(/May 1990|784-0000|AB1234567|Example Tower/);
  expect(result.text).toContain("Certificate ID: AWS-1234567");
});

it("handles common PDF spacing artifacts and is safe to run twice", () => {
  const first = redactResumeText("alex\u200b @ example . test\nSSN 123-45-6789\nJan 2022 – Mar 2024");
  expect(first.text).toBe("[redacted email]\n[redacted identification number]\nJan 2022 – Mar 2024");
  expect(redactResumeText(first.text)).toEqual({ text: first.text, categories: [] });
});


it("preserves professional prose containing mobile and later numbers", () => {
  const input = "Experienced across backend, frontend, and mobile platforms. Built cloud services with 3 deployment regions and 10 years of experience.";
  expect(redactResumeText(input)).toEqual({ text: input, categories: [] });
});

it("redacts labeled phone numbers while preserving following professional prose", () => {
  for (const label of ["Mobile:", "Phone number:", "Tel", "Telephone:", "WhatsApp:"]) {
    const result = redactResumeText(`${label} +971 50 123 4567 | Mobile developer with 10 years of experience.`);
    expect(result.text).toBe("[redacted phone] | Mobile developer with 10 years of experience.");
    expect(result.categories).toEqual(["phone"]);
  }
});
