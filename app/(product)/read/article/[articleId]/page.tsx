import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getArticle } from "@/src/modules/content/application";
import { createRuntimeArticleRepository } from "@/src/modules/content/repositories";
import type { ArticleReaderProjection } from "@/src/modules/content/domain";
import { loadLrMeaningAsset } from "@/src/modules/lexicon-corpus/application/lr-meaning-asset";
import { loadTatoebaExampleAsset } from "@/src/modules/lexicon-corpus/application/tatoeba-examples";
import { getPrivateStory } from "@/src/modules/reading/application";
import { articleExamples } from "@/src/modules/reading/application/article-examples";
import { articleDictionary } from "@/src/modules/reading/domain/article-dictionary";
import { createDrizzleGeneratedArticleRepository } from "@/src/modules/reading/repositories";
import { getCurrentUser } from "@/src/shared/auth/server";
import { getDatabase } from "@/src/shared/db/client";

import { ArticleReader } from "./article-reader";

type ArticlePageProps = Readonly<{
  params: Promise<{ articleId: string }>;
}>;

export const metadata: Metadata = { title: "阅读文章" };

function reader(article: ArticleReaderProjection) {
  const dictionary = articleDictionary(article.segments, loadLrMeaningAsset().meanings);
  const examples = articleExamples(article.segments, loadTatoebaExampleAsset().examples);
  return <ArticleReader key={article.id} article={article} dictionary={dictionary} examples={examples} />;
}

export default async function ArticlePage({ params }: ArticlePageProps) {
  const { articleId } = await params;
  const decodedId = decodeURIComponent(articleId);
  const result = await getArticle(createRuntimeArticleRepository(), decodedId);
  if (result.reason === "found" && result.article) return reader(result.article);
  if (process.env.DATABASE_URL) {
    const user = await getCurrentUser();
    if (user) {
      const generated = await getPrivateStory(createDrizzleGeneratedArticleRepository(getDatabase()), user.id, decodedId);
      if (generated) return reader(generated);
    }
  }
  notFound();
}
