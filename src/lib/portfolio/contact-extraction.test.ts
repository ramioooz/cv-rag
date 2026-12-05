import { expect, it } from "vitest";
import { extractResumeContact } from "./contact-extraction";

it("extracts email and a bare website from résumé header lines", () => {
  expect(extractResumeContact([
    "Maya Reed\nMEDIA PRODUCER & EDITOR\nBristol, UK | maya.reed@example.com | portfolio.example.com/maya\nFOCUS\nDocumentary stories",
  ])).toEqual({
    email: "maya.reed@example.com",
    url: "https://portfolio.example.com/maya",
  });
});

it("still extracts explicit contact details from a labeled section", () => {
  expect(extractResumeContact([
    "CONTACT\nmaya.reed@example.com\nhttps://portfolio.example.com/maya\nEDUCATION\nBA Media Production",
  ])).toEqual({
    email: "maya.reed@example.com",
    url: "https://portfolio.example.com/maya",
  });
});
