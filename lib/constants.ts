export const CATEGORIES = {
  book: "Book",
  journal: "Academic journal",
  paper: "Research paper",
  news: "Newspaper article",
  online: "Online publication",
  policy_brief: "Policy brief",
  report: "Report",
  essay: "Essay",
  podcast: "Podcast",
  video: "Video",
  note: "Personal note",
} as const;
export type Category = keyof typeof CATEGORIES;

/** Used by the source-diversity view. Personal notes are nobody's publication, so they are left out. */
export const SOURCE_CLASS: Record<Category, "Scholarly" | "Journalistic" | "Policy & reports" | "Books & essays" | "Audio & video" | null> = {
  book: "Books & essays",
  essay: "Books & essays",
  journal: "Scholarly",
  paper: "Scholarly",
  news: "Journalistic",
  online: "Journalistic",
  policy_brief: "Policy & reports",
  report: "Policy & reports",
  podcast: "Audio & video",
  video: "Audio & video",
  note: null,
};

export const STATUSES = {
  want: "Want to read",
  reading: "Currently reading",
  completed: "Completed",
  paused: "Paused",
  abandoned: "Abandoned",
  reference: "Reference material",
} as const;
export type Status = keyof typeof STATUSES;

export const ENTRY_KINDS = {
  quotation: "Quotation",
  passage: "Passage",
  observation: "Observation",
  argument: "Argument",
  question: "Question",
  reflection: "Reflection",
  opinion: "Opinion",
  research_idea: "Research idea",
  unfinished: "Unfinished thought",
  daily: "Daily reflection",
} as const;
export type EntryKind = keyof typeof ENTRY_KINDS;

/** Entry kinds in which the reader speaks for themselves. Quotations and passages are other people's words. */
export const OWN_VOICE: EntryKind[] = ["observation", "argument", "question", "reflection", "opinion", "research_idea", "unfinished", "daily"];
/** Entry kinds that can state a position, used for opinion evolution. */
export const POSITION_KINDS: EntryKind[] = ["opinion", "reflection", "argument", "observation"];

export const DEFAULT_SUBJECTS = [
  "Politics and governance",
  "International relations",
  "Economics",
  "History",
  "Philosophy",
  "Religion and society",
  "Technology",
  "Culture and literature",
];

export const NODE_TYPES = {
  concept: "Concept",
  theory: "Political theory",
  person: "Person",
  event: "Historical event",
} as const;
export type NodeType = keyof typeof NODE_TYPES;

export const DIMENSIONS = {
  individual_collective: ["Individualism", "Collectivism"],
  central_decentral: ["Centralisation", "Decentralisation"],
  tradition_change: ["Tradition", "Social change"],
  state_market: ["State intervention", "Free markets"],
  sovereignty_cooperation: ["National sovereignty", "International cooperation"],
  liberty_security: ["Liberty", "Security"],
} as const;
export type Dimension = keyof typeof DIMENSIONS;

export const BIASES = {
  confirmation: "Confirmation bias",
  availability: "Availability bias",
  selection: "Selection bias",
  anchoring: "Anchoring",
  overgeneralisation: "Overgeneralisation",
  motivated_reasoning: "Motivated reasoning",
} as const;

export const ANALYSIS_SECTIONS = {
  summary: "Summary",
  arguments: "Key arguments",
  concepts: "Concepts explained",
  quotations: "Significant quotations",
  assumptions: "Author's assumptions",
  methodology: "Methodology and limitations",
  questions: "Discussion questions",
  connections: "Connections to your library",
} as const;
export type AnalysisSection = keyof typeof ANALYSIS_SECTIONS;

export const EMBEDDING_DIM = 384;
