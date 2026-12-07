import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import { sha256Hex } from "./hash.ts";
import { readJsonFile } from "./json-file-store.ts";
import type { IdeaSessionInventoryRecord } from "./idea-session-inventory.ts";
import {
  IDEA_SESSION_FUTURE_REVIEW_WINDOW_DAYS,
  IDEA_SESSION_RETENTION_DRY_RUN_BANNER,
  hasExternalRetentionEvidence,
  isPastFutureReviewWindow,
} from "./idea-session-retention-policy.ts";
import { hashWorkflowRunLedger, WorkflowRunStateStore } from "./workflow-run-state.ts";
import { HumanFinalReviewJournalSchema } from "./workflow-human-final-review-journal.ts";
import { assertValid, validateSchema } from "./validation.ts";
import { SPINE_STATE_ROOT } from "./types.ts";

export const RetentionCandidateStateSchema = ["eligible_for_future_review", "blocked", "unknown"] as const;
export type RetentionCandidateState = (typeof RetentionCandidateStateSchema)[number];
export interface RetentionCandidateReport { sessionId: string; workflowRunId?: string; state: RetentionCandidateState; reason: string; next?: string }
export interface RetentionDryRunReport { banner: typeof IDEA_SESSION_RETENTION_DRY_RUN_BANNER; eligible: RetentionCandidateReport[]; blocked: RetentionCandidateReport[]; unknown: RetentionCandidateReport[]; exitCode: 0 | 1 | 2 }
async function loadReviewJournal(canaryPath: string, workflowRunId: string) { const raw = await readJsonFile<unknown>(join(canaryPath, SPINE_STATE_ROOT, "review-journal", `${workflowRunId}.json`)); if (!raw) return undefined; try { return assertValid(validateSchema(HumanFinalReviewJournalSchema, raw), "Invalid review journal"); } catch { return undefined; } }
type EvidencePathOutcome = "contained" | "escaped" | "missing";
interface EvidencePathVerdict { outcome: EvidencePathOutcome; reason?: string }
const MISSING_EVIDENCE_PATH_CODES = new Set(["ENOENT", "ENOTDIR"]);
function isMissingEvidencePathError(error: unknown): boolean { return typeof error === "object" && error !== null && MISSING_EVIDENCE_PATH_CODES.has(String((error as { code?: unknown }).code)); }
async function isMissingPath(path: string): Promise<boolean> { try { await lstat(path); return false; } catch (error) { if (isMissingEvidencePathError(error)) return true; throw error; } }
async function inspectEvidencePath(root: string, target: string): Promise<EvidencePathVerdict> { if ((await isMissingPath(root)) || (await isMissingPath(target))) return { outcome: "missing" }; const rootReal = await realpath(root); const targetReal = await realpath(target); const rel = relative(rootReal, targetReal); if (rel.startsWith("..") || isAbsolute(rel)) return { outcome: "escaped", reason: `Path escapes session root: ${target}` }; if ((await lstat(targetReal)).isSymbolicLink()) return { outcome: "escaped", reason: `Symlink escape blocked: ${target}` }; return { outcome: "contained" }; }
export async function classifyRetentionCandidate(record: IdeaSessionInventoryRecord, inventoryGeneration: number, options: { now?: Date } = {}): Promise<RetentionCandidateReport> {
  const base = { sessionId: record.sessionId, workflowRunId: record.workflowRunId };
  if (!record.canaryPath) return { ...base, state: "unknown", reason: "Missing canary path", next: "/skill:idea-status --rebuild" };
  if (record.corrupt) return { ...base, state: "blocked", reason: record.corruptReason ?? "Corrupt authoritative source", next: `/skill:idea-status --workflow-run-id ${record.workflowRunId ?? record.sessionId} --verbose` };
  if (!record.workflowRunId || !record.ledgerPresent) return { ...base, state: "unknown", reason: "Missing authoritative run ledger", next: `/skill:idea-status --workflow-run-id ${record.workflowRunId ?? record.sessionId} --verbose` };
  const ledger = await new WorkflowRunStateStore(record.canaryPath).load(record.workflowRunId);
  if (!ledger) return { ...base, state: "unknown", reason: "Workflow run ledger could not be loaded", next: `/skill:idea-status --workflow-run-id ${record.workflowRunId} --verbose` };
  try { hashWorkflowRunLedger(ledger); } catch (error) { return { ...base, state: "blocked", reason: error instanceof Error ? error.message : String(error), next: `/skill:idea-status --workflow-run-id ${record.workflowRunId} --verbose` }; }
  const journal = await loadReviewJournal(record.canaryPath, record.workflowRunId);
  if (!journal || journal.status !== "committed") return { ...base, state: "blocked", reason: "Session is not in committed reviewed state", next: `/skill:idea-status --workflow-run-id ${record.workflowRunId} --verbose` };
  const reviewArtifact = join(record.canaryPath, SPINE_STATE_ROOT, "canary-artifacts", record.workflowRunId, "final", "10-human-final-review.md");
  const containment = await inspectEvidencePath(record.canaryPath, reviewArtifact).catch(() => ({ outcome: "escaped" as const, reason: "Evidence path blocked" }));
  if (containment.outcome === "missing") return { ...base, state: "blocked", reason: `Review artifact missing: ${relative(record.canaryPath, reviewArtifact)}`, next: "/skill:idea-status --rebuild" };
  if (containment.outcome === "escaped") return { ...base, state: "blocked", reason: containment.reason ?? "Evidence path blocked", next: `/skill:idea-status --workflow-run-id ${record.workflowRunId} --verbose` };
  const ledgerHash = hashWorkflowRunLedger(ledger);
  if (!hasExternalRetentionEvidence(journal, ledgerHash)) return { ...base, state: "blocked", reason: "Durable evidence remains inside the session tree", next: `/skill:idea-status --retention-dry-run --workflow-run-id ${record.workflowRunId} --verbose` };
  const now = options.now ?? new Date();
  if (!isPastFutureReviewWindow(journal, now)) return { ...base, state: "blocked", reason: `Reviewed session has not reached the ${IDEA_SESSION_FUTURE_REVIEW_WINDOW_DAYS}-day future-review window`, next: `/skill:idea-status --retention-dry-run --workflow-run-id ${record.workflowRunId}` };
  if (inventoryGeneration <= 0) return { ...base, state: "unknown", reason: "Stale inventory generation", next: "/skill:idea-status --rebuild" };
  return { ...base, state: "eligible_for_future_review", reason: "Committed parent evidence on Multica with valid ledger past future-review window", next: `/skill:idea-status --retention-dry-run --workflow-run-id ${record.workflowRunId} --verbose` };
}
export async function buildRetentionDryRunReport(records: IdeaSessionInventoryRecord[], inventoryGeneration: number, options: { now?: Date } = {}): Promise<RetentionDryRunReport> {
  const eligible: RetentionCandidateReport[] = []; const blocked: RetentionCandidateReport[] = []; const unknown: RetentionCandidateReport[] = [];
  for (const record of records) { const candidate = await classifyRetentionCandidate(record, inventoryGeneration, { now: options.now }); (candidate.state === "eligible_for_future_review" ? eligible : candidate.state === "blocked" ? blocked : unknown).push(candidate); }
  // A pruned review artifact is classified as blocked, not unknown: the record's committed
  // state is known and the session must not be touched, so it belongs in the blocked bucket
  // (exit 1) and cannot outrank a genuine escape block. `unknown` (exit 2) stays reserved for
  // records whose classification could not be determined at all.
  let exitCode: 0 | 1 | 2 = 0; if (unknown.length) exitCode = 2; else if (blocked.length) exitCode = 1;
  return { banner: IDEA_SESSION_RETENTION_DRY_RUN_BANNER, eligible, blocked, unknown, exitCode };
}
export function retentionReportFingerprint(report: RetentionDryRunReport): string { return sha256Hex(report); }
