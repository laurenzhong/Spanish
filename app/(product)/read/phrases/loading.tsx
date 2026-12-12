import { PhraseShelfSkeleton } from "./phrase-shelf-skeleton";
import "./phrasebook.css";

export default function PhrasesLoading() {
  return (
    <>
      <header className="phrasebook-header">
        <h1>短语</h1>
      </header>
      <PhraseShelfSkeleton />
    </>
  );
}
