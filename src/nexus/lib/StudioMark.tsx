/** Fahad Studio maker's mark, drawn to match the studio logo (dark square "F" + wordmark). */
export function StudioMark({ className }: { className?: string }) {
  return (
    <div className={"studio-mark " + (className ?? "")} aria-label="Fahad Studio">
      <span className="studio-f" aria-hidden="true">
        F
      </span>
      <span className="studio-word" aria-hidden="true">
        <b>FAHAD</b> STUDIO
      </span>
    </div>
  );
}
