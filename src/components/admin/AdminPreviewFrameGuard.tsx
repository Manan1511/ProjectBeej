"use client";

/** Keeps the draft preview read-only: links and forms inside the frame do nothing. */
export function AdminPreviewFrameGuard({ children }: { children: React.ReactNode }) {
  return <div className="admin-preview-frame-root" onClickCapture={(event) => {
    if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
  }} onSubmitCapture={(event) => event.preventDefault()}>{children}</div>;
}
