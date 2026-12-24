import { useRef, useState, type DragEvent } from "react";

const ACCEPT = ".pdf,.txt,.csv";
export const MAX_FILES = 10;
export const MAX_FILE_MB = 10;

type Props = { uploading: boolean; onFiles: (files: File[]) => void };

export function UploadPanel({ uploading, onFiles }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handle = (list: FileList | null) => {
    if (!list || list.length === 0 || uploading) return;
    onFiles(Array.from(list));
    if (input.current) input.current.value = "";
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    handle(e.dataTransfer.files);
  };

  return (
    <section className="card">
      <h2>1. Upload documents</h2>
      <div
        className={`dropzone ${dragging ? "dragging" : ""} ${uploading ? "busy" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => input.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && input.current?.click()}
        aria-label="Upload documents"
      >
        <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => handle(e.target.files)} />
        {uploading ? (
          <span>Uploading and extracting…</span>
        ) : (
          <>
            <strong>Drop files here or click to browse</strong>
            <span className="muted">
              PDF, TXT, CSV · up to {MAX_FILES} files · {MAX_FILE_MB} MB each
            </span>
          </>
        )}
      </div>
    </section>
  );
}
