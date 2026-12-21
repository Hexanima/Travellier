import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";

import { networkNotice } from "../api/index.js";
import { Button, Feedback, LoadingState, SelectField, Icon } from "../components/index.js";
import { loadPeople } from "./photo-people.js";
import type { TripMembersApi } from "./trip-members-api.js";
import type { TripDetail, TripExpenseMode, TripFailure, TripManagementApi } from "./trip-management-api.js";

const configurationFailure = "No pudimos guardar la configuración. Intentá nuevamente.";

const modeLabel: Record<TripExpenseMode, string> = { register: "Solo registro", balance: "Con balance" };
const modeHelp = "Los gastos anteriores se conservan al cambiar de modo. En registro no se calculan deudas; en balance se calculan saldos.";

export function TripConfigurationScreen({ trips, members }: { trips: TripManagementApi; members: Pick<TripMembersApi, "list"> }) {
  const { tripId } = useParams();
  const [detail, setDetail] = useState<TripDetail>();
  const [mode, setMode] = useState<TripExpenseMode>();
  const [loading, setLoading] = useState(true);
  /** The failure travels with the state: its `code` is what tells a timeout from a dropped connection. */
  const [loadError, setLoadError] = useState<{ reason: "not-found" } | { reason: "other"; error?: TripFailure }>();
  const [saveError, setSaveError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [forbiddenNotice, setForbiddenNotice] = useState(false);
  const [noChanges, setNoChanges] = useState(false);
  const savingRef = useRef(false);

  const load = useCallback(async (quiet = false) => {
    if (!tripId) {
      setLoadError({ reason: "not-found" });
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    setLoadError(undefined);
    try {
      const result = await trips.get(tripId);
      if (!result.ok) {
        setLoadError(result.error.kind === "not-found" ? { reason: "not-found" } : { reason: "other", error: result.error });
        return;
      }
      // Unknown role (the list failed) means read-only: the mode is never editable by default.
      setIsAdmin((await loadPeople(members, tripId)).role === "admin");
      setDetail(result.value);
      setMode(result.value.expenseMode);
    } catch {
      setLoadError({ reason: "other" });
    } finally {
      setLoading(false);
    }
  }, [tripId, trips, members]);

  useEffect(() => { void load(); }, [load]);

  const clearNotices = () => { setSaved(false); setNoChanges(false); setForbiddenNotice(false); };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tripId || !mode || !detail || !isAdmin || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError(undefined);
    setSaved(false);
    setForbiddenNotice(false);
    setNoChanges(false);
    if (mode === detail.expenseMode) {
      setNoChanges(true);
      savingRef.current = false;
      setSaving(false);
      return;
    }
    try {
      const result = await trips.updateConfiguration(tripId, { expenseMode: mode });
      if (result.ok) {
        setDetail(result.value);
        setMode(result.value.expenseMode);
        setSaved(true);
      } else if (result.error.kind === "forbidden") {
        // The role changed: reload role and detail, which drops the pending mode.
        await load(true);
        setForbiddenNotice(true);
      } else if (result.error.kind === "not-found" || result.error.kind === "unauthorized") {
        setDetail(undefined);
        setMode(undefined);
        setLoadError({ reason: "not-found" });
      } else {
        setSaveError(networkNotice(result.error, configurationFailure));
      }
    } catch {
      setSaveError(configurationFailure);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <main className="app-shell trips-shell">
      <section className="trip-form-panel" aria-labelledby="trip-config-title">
        <Link className="trips-back" to={`/trips/${tripId}/itinerary`}><Icon name="back" />Volver al itinerario</Link>
        <h1 id="trip-config-title">Configuración del viaje</h1>
        {loading ? <LoadingState label="Cargando configuración…" /> : null}
        {!loading && loadError ? (
          <div className="trips-state">
            <Feedback variant="error">{loadError.reason === "not-found" ? "No encontramos este viaje."
              : networkNotice(loadError.error, "No pudimos cargar la configuración.")}</Feedback>
            {loadError.reason === "other" ? <Button onClick={() => void load()}>Reintentar</Button> : null}
          </div>
        ) : null}
        {!loading && !loadError && detail ? (
          <>
            <p className="trip-config-name">{detail.name} · {detail.primaryDestination.name}</p>
            {mode ? (
              <form className="auth-form trip-config-form" onSubmit={(event) => void submit(event)}>
                {isAdmin ? <SelectField label="Modo de gastos" name="expenseMode" value={mode} loading={saving}
                  helpText={modeHelp}
                  onChange={(event) => { setMode(event.target.value as TripExpenseMode); clearNotices(); }}>
                  <option value="register">Solo registro</option>
                  <option value="balance">Con balance</option>
                </SelectField> : <div className="trip-config-readonly">
                  <p><strong>Modo de gastos</strong>: {modeLabel[detail.expenseMode]}</p>
                  <p>{modeHelp}</p>
                  <p>Solo los administradores pueden cambiarlo.</p>
                </div>}
                {isAdmin && detail.expenseMode !== mode ? (
                  <Feedback>{mode === "balance"
                    ? "Los gastos anteriores se conservan. Los que no tienen pagador siguen sin ese dato."
                    : "Los gastos anteriores se conservan. No se calcularán balances mientras esté activo el modo registro."}</Feedback>
                ) : null}
                {saveError ? <Feedback variant="error">{saveError}</Feedback> : null}
                {forbiddenNotice ? <Feedback variant="error">Ya no tenés permiso para cambiar el modo de gastos. No se guardó ningún cambio.</Feedback> : null}
                {noChanges ? <Feedback>No hay cambios para guardar.</Feedback> : null}
                {saved ? <Feedback variant="success">Configuración guardada.</Feedback> : null}
                {isAdmin ? <Button type="submit" loading={saving} loadingLabel="Guardando…">Guardar cambios</Button> : null}
              </form>
            ) : null}
          </>
        ) : null}
      </section>
    </main>
  );
}
