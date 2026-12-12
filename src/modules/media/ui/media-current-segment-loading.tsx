import styles from "./media-current-segment-loading.module.css";

export function MediaCurrentSegmentLoading() {
  return (
    <div className={`media-current-segment media-current-segment--loading ${styles.segment}`} aria-hidden="true">
      <span className="media-current-segment__label"><span className="media-loading-line media-loading-line--segment-label" /></span>
      <p><span className="media-loading-line media-loading-line--segment" /></p>
      <p className="media-current-segment__translation"><span className="media-loading-line" /></p>
    </div>
  );
}
