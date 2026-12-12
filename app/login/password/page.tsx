import Link from "next/link";

import { PasswordForm } from "@/src/shared/auth/password-form";

export default async function ReviewerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = Array.isArray(params.next) ? params.next[0] : params.next;

  return (
    <main className="auth-page">
      <section className="auth-card">
        <Link className="auth-back" href="/login">← 返回验证码登录</Link>
        <h1>邮箱和密码</h1>
        <p>仅限管理员创建的测试账号。</p>
        <PasswordForm redirectTo={next} />
      </section>
    </main>
  );
}
