import { Link } from "react-router-dom";
import { Icon } from "../components/index.js";

/** Acción circular flotante del diario (Recuerdos y Fotos). */
export function NewMemoryLink({ to }: { to: string }) {
  return <Link className="memory-fab" to={to}><Icon name="plus" /><span className="memory-fab__label">Nuevo recuerdo</span></Link>;
}
