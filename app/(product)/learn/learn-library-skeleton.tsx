"use client";

/**
 * Stream a full page of cards. The fallback may never hydrate, so CSS alone
 * sizes the visible grid. The client boundary keeps repeated placeholders out
 * of the Flight payload. The parent route's loading shell stays grid-free.
 */
export function LearnLibrarySkeleton() {
  return (
    <div className="page-stack media-library media-library--loading" data-testid="learn-loading" aria-busy="true">
      <header className="media-library__topbar">
        <span className="media-library__wordmark" aria-hidden="true">Sue<span>ñ</span>o</span>
        <nav className="media-library__topnav" aria-label="学习频道">
          <span>全部</span><span>视频</span><span>播客</span>
        </nav>
        {/* The controls reserve the same slot they occupy once the library has
            loaded, so the channel tabs and the search field do not move when
            the real header replaces this one. */}
        <div className="media-library__toolbar media-library__toolbar--loading" aria-hidden="true">
          <span /><span />
        </div>
        {/* The field is placeholders only: no drawn magnifier, which read as a
            stray icon next to a nearly empty box. */}
        <div className="media-library__search media-library__search--loading" aria-hidden="true">
          <div className="media-library__search-loading-field"><span /></div>
        </div>
      </header>
      <div className="media-grid media-grid--loading" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => (
          <article className="media-card media-card--skeleton" key={index}>
            <div className="media-card__art" />
            <div className="media-card__body">
              <div className="media-card__meta media-card__skeleton-meta"><span /><span /></div>
              <h2 className="media-card__skeleton-title"><span /><span /></h2>
              <div className="media-card__source media-card__skeleton-source"><span /><span /></div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
