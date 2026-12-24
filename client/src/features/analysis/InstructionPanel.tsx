export const SAMPLE_PROMPT =
  "Compare the company name, address, annual revenue, and licence number across all documents. List each discrepancy and cite the supporting document and excerpt. Identify any missing information.";

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  running: boolean;
  disabledReason: string | null;
};

export function InstructionPanel({ value, onChange, onSubmit, running, disabledReason }: Props) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>3. Analysis instruction</h2>
        <button className="link" onClick={() => onChange(SAMPLE_PROMPT)} disabled={running}>
          Use sample prompt
        </button>
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={SAMPLE_PROMPT}
        rows={4}
        maxLength={4000}
        disabled={running}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && !disabledReason && !running) onSubmit();
        }}
      />
      <div className="submit-row">
        <span className="muted">{disabledReason ?? "Ctrl/⌘ + Enter to run"}</span>
        <button onClick={onSubmit} disabled={running || !!disabledReason}>
          {running ? (
            <>
              <span className="spinner" aria-hidden /> Analysing…
            </>
          ) : (
            "Analyse documents"
          )}
        </button>
      </div>
    </section>
  );
}
