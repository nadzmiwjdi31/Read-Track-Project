export default function Loading() {
  return (
    <div role="status" className="animate-pulse">
      <span className="sr-only">Loading</span>
      <div className="h-8 w-64 rounded bg-rail" />
      <div className="mt-3 h-4 w-96 max-w-full rounded bg-rail" />
      <div className="mt-9 grid gap-6 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-40 rounded-lg bg-rail" />)}</div>
    </div>
  );
}
