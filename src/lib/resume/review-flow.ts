export type PreparedReviewStage = "editing" | "testing" | "profile_review";

export function nextPreparedReviewStage(current: PreparedReviewStage, action: "approve_chunks" | "go_back" | "approve_test" | "back_to_testing") {
  if (action === "approve_chunks" && current === "editing") return "testing";
  if (action === "go_back" && current === "testing") return "editing";
  if (action === "approve_test" && current === "testing") return "profile_review";
  if (action === "back_to_testing" && current === "profile_review") return "testing";
  return current;
}

export function canEditPreparedChunks(stage: PreparedReviewStage) {
  return stage === "editing";
}
