import type { Metadata } from "next";
import Link from "next/link";

import { ProfileSections } from "@/src/modules/profile/ui/profile-sections";
import { isContentWorkflowOwner } from "@/src/shared/auth/content-workflow-owner";
import { getCurrentUser } from "@/src/shared/auth/server";

export const metadata: Metadata = {
  title: "我的",
};

export default async function ProfilePage() {
  const user = await getCurrentUser();
  const showContentWorkflow = Boolean(user && isContentWorkflowOwner(user.id));
  return (
    <div className="page-stack profile-page">
      <header className="page-header page-header--simple">
        <h1>我的进步</h1>
        <span className="profile-page__range" aria-label="当前统计时间范围">最近 28 天 <span aria-hidden="true">⌄</span></span>
      </header>

      {showContentWorkflow ? <Link className="profile-page__owner-workflow" href="/me/content-workflow"><span>所有者工具</span><strong>内容工作流</strong></Link> : null}

      <ProfileSections />
    </div>
  );
}
