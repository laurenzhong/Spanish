import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { createDrizzleScenarioPracticeRepository, listDueScenarioRepetitions } from "@/src/modules/scenario-practice";
import { getCurrentUser } from "@/src/shared/auth/server";
import { getDatabase } from "@/src/shared/db/client";

export const metadata: Metadata = { title: "到期复现" };

export default async function DueRepetitionsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=%2Flearn%2Frepetitions");
  const items = process.env.DATABASE_URL ? await listDueScenarioRepetitions(createDrizzleScenarioPracticeRepository(getDatabase()), user.id).catch(() => []) : [];
  return <main className="scenario-history page-stack">
    <header className="page-header">
      <h1>今天到期的场景</h1>
      <a href="/learn">返回学习页</a>
    </header>
    {items.length ? <ol className="scenario-history__list">{items.map((item) => <li key={item.id}><article><div><small>{item.intervalDays === 0 ? "当天复现" : `${item.intervalDays} 天复现`}</small><h2>{item.goalSnapshot}</h2><p>{item.expressionSnapshot[0]}</p></div><a className="primary-action" href={`/learn/repetitions/${encodeURIComponent(item.id)}`}>查看任务</a></article></li>)}</ol> : <section className="empty-state"><h2>今天没有到期复现</h2><a className="primary-action" href="/learn">浏览影音</a></section>}
  </main>;
}
