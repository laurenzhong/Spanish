import "./corpus-workbench.css";

export function CorpusShelfSkeleton() {
  return (
    <main className="corpus-lab" role="status" aria-busy="true" aria-label="正在载入语料页">
      <header className="corpus-lab-header">
        <h1>语料</h1>
      </header>
      <section className="corpus-workspace" aria-hidden="true">
        <div className="corpus-initial-placeholder"><div /><div /><div /></div>
      </section>
    </main>
  );
}
