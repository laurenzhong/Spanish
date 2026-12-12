"use client";

import { vocabularyRankBandSize, vocabularyRankMilestones } from "@/src/modules/lexicon-corpus/ui/vocabulary-rank";

const bandStarts = [1, 1 + vocabularyRankBandSize];

export function VocabularyShelfSkeleton() {
  return (
    <main className="lexicon-shelf vocabulary-shelf-skeleton" role="status" aria-busy="true" aria-label="正在载入词汇表">
      <h1 className="sr-only">词汇</h1>
      <section className="vocabulary-study">
        <div className="vocabulary-toolbar">
          <div className="lexicon-shelf-controls vocabulary-controls">
            <span className="vocabulary-search vocabulary-shelf-skeleton__search" aria-hidden="true" />
            <p className="lexicon-result-count">正在载入词汇表…</p>
          </div>
          <span className="vocabulary-study__autoplay" aria-hidden="true" />
        </div>

        <div className="vocabulary-recall" aria-hidden="true">
          <div className="vocabulary-recall__toolbar">
            <div className="vocabulary-recall__modes">
              <span className="vocabulary-shelf-skeleton__choice" />
              <span className="vocabulary-shelf-skeleton__choice" />
            </div>
          </div>
        </div>

        {/* The compact grid is scoped to the bands. Its available width also
            depends on the rank rail, which moves above the words on phones. */}
        <div className="vocabulary-shelf__body" aria-hidden="true">
          <div className="vocabulary-shelf__main">
            <div className="vocabulary-shelf__bands">
              {bandStarts.map((start) => (
                <div className="vocabulary-shelf__band" key={start}>
                  <p className="vocabulary-rank-band">排名 {start} - {start + vocabularyRankBandSize - 1}:</p>
                  <ul className="vocabulary-study__grid" role="list">
                    {Array.from({ length: vocabularyRankBandSize }, (_, index) => (
                      <li key={index}>
                        <div className="vocabulary-study__word vocabulary-shelf-skeleton__tile">
                          <span className="vocabulary-study__word-text" />
                          <span className="vocabulary-study__word-meaning" />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="vocabulary-rank-rail">
              {vocabularyRankMilestones.map((rank) => <span key={rank} className="vocabulary-shelf-skeleton__milestone" />)}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
