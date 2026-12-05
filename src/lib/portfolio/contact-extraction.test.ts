import { expect, it } from "vitest";
import { extractResumeContact } from "./contact-extraction";

it("extracts location, email, and a bare website from résumé header lines", () => {
  expect(extractResumeContact([
    "Maya Reed\nMEDIA PRODUCER & EDITOR\nBristol, UK | maya.reed@example.com | portfolio.example.com/maya\nFOCUS\nDocumentary stories",
  ])).toEqual({
    email: "maya.reed@example.com",
    url: "https://portfolio.example.com/maya",
    location: "Bristol, UK",
  });
});

it("does not expose a street address as the public location", () => {
  expect(extractResumeContact([
    "Maya Reed\n12 High Street, Bristol | maya.reed@example.com",
  ])).toEqual({ email: "maya.reed@example.com" });
});

it("extracts a standalone city immediately before the contact line", () => {
  expect(extractResumeContact([
    "Rami Mohamed\nSenior Software Engineer\nDubai\nrami@example.com",
  ])).toEqual({ email: "rami@example.com", location: "Dubai" });
});

it("still extracts explicit contact details from a labeled section", () => {
  expect(extractResumeContact([
    "CONTACT\nmaya.reed@example.com\nhttps://portfolio.example.com/maya\nEDUCATION\nBA Media Production",
  ])).toEqual({
    email: "maya.reed@example.com",
    url: "https://portfolio.example.com/maya",
  });
});
