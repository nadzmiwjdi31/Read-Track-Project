import type { AnalysisSection, Category, EntryKind, NodeType, Status } from "./constants";

export type Item = {
  id: string; title: string; authors: string[]; publisher: string | null;
  publication_date: string | null; publication_year: number | null;
  category: Category; subject: string | null; tags: string[]; status: Status;
  progress: number; rating: number | null; notes: string | null; main_arguments: string | null;
  url: string | null; isbn: string | null; doi: string | null;
  source_region: string | null; perspective: string | null;
  started_on: string | null; finished_on: string | null;
  cover_url: string | null; cover_path: string | null;
  file_path: string | null; file_name: string | null; file_mime: string | null; file_size: number | null;
  doc_status: "none" | "processing" | "ready" | "no_text" | "failed";
  doc_error: string | null; doc_pages: number | null; doc_chars: number | null;
  is_demo: boolean; created_at: string; updated_at: string;
};

export type Entry = {
  id: string; kind: EntryKind; title: string | null; body: string; open_questions: string | null;
  topic: string | null; tags: string[]; item_id: string | null; chunk_id: string | null; page_ref: string | null;
  entry_date: string; resolved: boolean; is_demo: boolean; created_at: string; updated_at: string;
};
export type EntryWithItem = Entry & { item: Pick<Item, "id" | "title" | "authors"> | null };

export type Chunk = { id: string; item_id: string; idx: number; page: number | null; locator: string | null; content: string };

export type GraphNodeRow = { id: string; type: NodeType; label: string; description: string | null; origin: "user" | "ai"; is_demo: boolean };

export type RefType = "item" | "entry" | "node" | "chunk";
export type Strength = "weak" | "moderate" | "strong";

/** A pointer from an AI statement back to the record it rests on. `quote` has been checked against that record. */
export type Evidence = {
  type: "item" | "entry" | "chunk"; id: string; item_id: string | null;
  label: string; quote: string; date: string | null; page: number | null; locator: string | null;
};

export type Edge = {
  id: string; source_type: "item" | "entry" | "node"; source_id: string;
  target_type: "item" | "entry" | "node"; target_id: string; relation: string;
  origin: "user" | "ai"; status: "suggested" | "confirmed" | "rejected"; strength: Strength | null;
  rationale: string | null; evidence: Evidence[]; is_demo: boolean; created_at: string;
};

export type InsightKind = "weekly" | "ideology" | "bias" | "contradiction" | "blind_spot" | "counterargument" | "profile" | "evolution" | "recommendation" | "development";
export type Insight = {
  id: string; kind: InsightKind; title: string; body: string; strength: Strength | null; topic: string | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: Record<string, any>; evidence: Evidence[]; status: "active" | "dismissed" | "accepted";
  user_response: string | null; created_at: string;
};

export type Analysis = {
  id: string; item_id: string; section: AnalysisSection;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  content: any; coverage: { chunks?: number; total?: number; dropped?: number }; model: string; created_at: string;
};

export type Citation = Evidence & { n: number };
export type ChatMessage = { id: string; role: "user" | "assistant"; content: string; citations: Citation[]; scope: Record<string, unknown>; created_at: string };

export type SearchHit = {
  ref_type: "item" | "chunk" | "entry" | "node"; ref_id: string; item_id: string | null; title: string | null;
  authors: string[] | null; category: string | null; subject: string | null; entry_kind: EntryKind | null;
  body: string; page: number | null; locator: string | null; dated: string; is_demo: boolean;
  similarity: number | null; keyword: number | null; score: number;
};

export type Objective = { id: string; title: string; description: string | null; overview: string | null; is_demo: boolean; created_at: string };
export type Verification = { status: "found" | "not_found" | "unchecked"; source?: string; url?: string; matched?: string };
export type ObjectiveStep = {
  id: string; objective_id: string; position: number; stage: string | null;
  kind: "book" | "article" | "paper" | "report" | "question"; title: string; author: string | null; year: string | null;
  why: string | null; origin: "user" | "ai"; verification: Verification | null; item_id: string | null; done: boolean;
};
