import { expect, it } from "vitest";
import { pageKeyForPath } from "./visit-tracker";

it.each([
  ["/", "home"], ["/projects", "projects"], ["/contact", "contact"],
  ["/admin", null], ["/api/chat", null], ["/unknown", null],
])("maps %s to a public visit key", (path, expected) => {
  expect(pageKeyForPath(path)).toBe(expected);
});
