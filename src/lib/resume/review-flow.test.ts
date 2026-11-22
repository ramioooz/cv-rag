import { expect, it } from "vitest";
import { canEditPreparedChunks, nextPreparedReviewStage } from "./review-flow";

it("locks reviewed chunks during testing and supports returning to edit", () => {
  expect(nextPreparedReviewStage("editing", "approve_chunks")).toBe("testing");
  expect(nextPreparedReviewStage("testing", "go_back")).toBe("editing");
  expect(canEditPreparedChunks("editing")).toBe(true);
  expect(canEditPreparedChunks("testing")).toBe(false);
});

it("opens profile review only after testing approval", () => {
  expect(nextPreparedReviewStage("testing", "approve_test")).toBe("profile_review");
  expect(nextPreparedReviewStage("editing", "approve_test")).toBe("editing");
});
