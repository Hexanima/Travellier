import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, Modal } from "../components/index.js";
import { useBackLayer } from "../navigation/back-layer-context.js";

export type DiscardChangesModalProps = {
  /** The form has changes that leaving would lose. */
  dirty: boolean;
  /** What is lost, in the words of this form («…los cambios de este gasto»). */
  message: string;
  /** A save is in flight: the back press is held, the form neither closes nor discards until it finishes. */
  saving?: boolean;
  /** Leaves the form the same way its own «Cancelar» does (it knows whether to pop the entry or replace it). */
  onDiscard: () => void;
  /** Filled with the same guarded exit, so the dialog around the form (its × and its backdrop) asks exactly like the native back press. */
  exitRef?: RefObject<(() => void) | null>;
};

/**
 * Exit of a form through the native back press: with changes it asks before losing them, without changes it leaves straight away.
 * Over the open confirmation the back press closes it (the Modal layer) and nothing is discarded. While saving it holds the press without leaving.
 */
export function DiscardChangesModal({ dirty, saving = false, message, onDiscard, exitRef }: DiscardChangesModalProps) {
  const [confirming, setConfirming] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  // Runs after Modal's own effect: the initial focus goes to the safe action, as in the memory composer.
  useEffect(() => { if (confirming) keepRef.current?.focus(); }, [confirming]);
  const exit = () => { if (saving) return; if (dirty) setConfirming(true); else onDiscard(); };
  const latest = useRef(exit);
  latest.current = exit;
  useEffect(() => {
    if (!exitRef) return;
    exitRef.current = () => latest.current();
    return () => { exitRef.current = null; };
  }, [exitRef]);
  useBackLayer(true, () => { exit(); return true; });
  return <Modal isOpen={confirming} closeOnEscape title="Descartar cambios" onClose={() => setConfirming(false)}>
    <p>{message}</p>
    <div className="form-actions">
      <button ref={keepRef} className="ui-button" type="button" onClick={() => setConfirming(false)}>Seguir editando</button>
      <Button variant="secondary" error onClick={() => { setConfirming(false); onDiscard(); }}>Descartar</Button>
    </div>
  </Modal>;
}
