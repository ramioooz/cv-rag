import { expect, it } from "vitest";
import { starterQuestions } from "./chat-suggestions";

it("offers an education follow-up when education is a portfolio topic", () => {
  expect(starterQuestions(["education"], "Maya Reed")).toEqual(["What education and credentials does Maya have?"]);
});
