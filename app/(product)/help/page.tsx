import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "帮助与反馈" };

export default function HelpPage() {
  return (
    <div className="page-stack help-page">
      <header className="page-header page-header--simple">
        <h1>帮助与反馈</h1>
      </header>

      <section className="help-page__grid" aria-label="帮助主题">
        <article className="help-page__card">
          <h2>修改头像和显示名</h2>
          <p>改名或换头像不会改变公开 UID。</p>
          <Link className="button button--quiet" href="/me/profile">打开个人资料</Link>
        </article>
        <article className="help-page__card">
          <h2>学习记录和隐私</h2>
          <p>在“关系隐私”管理角色记忆，在“数据与隐私”管理录音或注销账号。</p>
          <Link className="button button--quiet" href="/me">查看我的进步</Link>
        </article>
        <article className="help-page__card">
          <h2>反馈问题</h2>
          <p>请附上操作步骤、设备或浏览器和出错时间。不要发送验证码或私密对话原文。</p>
          <a className="button button--primary" href="mailto:feedback@sueno.example?subject=Sue%C3%B1o%20%E5%8F%8D%E9%A6%88">发送反馈邮件</a>
        </article>
      </section>
    </div>
  );
}
