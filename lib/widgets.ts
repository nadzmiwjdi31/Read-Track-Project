export const WIDGETS = {
  reading: "Currently reading", activity: "Works finished each month", subjects: "Most explored subjects", authors: "Frequently referenced authors",
  ideas: "Recently developed ideas", concepts: "Most connected concepts", interests: "New interests", materials: "Recently added", quotations: "Saved quotations",
  reflections: "Latest reflections", connections: "New connections", weekly: "This week’s observations", contradictions: "Potential contradictions", counterarguments: "Counterarguments", recommended: "Recommended reading", questions: "Unanswered questions",
} as const;
export type WidgetId = keyof typeof WIDGETS;
const OFF: WidgetId[] = ["authors", "interests", "counterarguments"];

/** Saved order first; widgets added in a later version appear at the end, switched on. */
export function resolveWidgets(saved: { id: string; on: boolean }[] | null): { id: WidgetId; on: boolean }[] {
  const all = Object.keys(WIDGETS) as WidgetId[];
  if (!saved) return all.map((id) => ({ id, on: !OFF.includes(id) }));
  const known = saved.filter((w): w is { id: WidgetId; on: boolean } => w.id in WIDGETS);
  return [...known, ...all.filter((id) => !known.some((k) => k.id === id)).map((id) => ({ id, on: true }))];
}
