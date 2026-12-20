import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { networkNotice } from "../api/index.js";

import type { AuthApi, AuthenticatedProfile } from "../auth/auth-api.js";
import { Button, Feedback, Icon, LoadingState, TextField } from "../components/index.js";
import { initials, displayName } from "./display-name.js";
import { PushNotices } from "../push/PushNotices.js";
import type { PushDeviceService } from "../push/push-device-service.js";

type ProfileScreenProps = { auth?: Partial<AuthApi>; push?: PushDeviceService; onLocalLogout?: () => Promise<void> };

const saveFailure = "No pudimos guardar tu perfil. Intentá nuevamente.";
const loadFailure = "No pudimos cargar tu perfil.";

/** The logout can wait for the push revocation (up to 3 s): a second tap is ignored and the button stays focusable (aria-disabled, not disabled). */
function LogoutButton({ onLocalLogout }: { onLocalLogout: () => Promise<void> }) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const logout = async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    try { await onLocalLogout(); } catch { /* the session handler never throws; keep the button usable if it does */ } finally {
      closingRef.current = false;
      setClosing(false);
    }
  };
  return <Button variant="secondary" onClick={() => void logout()} aria-disabled={closing || undefined}>{closing ? "Cerrando sesión…" : "Cerrar sesión"}</Button>;
}

export function ProfileScreen({ auth, push, onLocalLogout }: ProfileScreenProps) {
  const [profile, setProfile] = useState<AuthenticatedProfile>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string>();
  const [saveError, setSaveError] = useState<string>();
  const [nameError, setNameError] = useState<string>();
  const [success, setSuccess] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string>();
  const [selectedFile, setSelectedFile] = useState<File>();
  const [fileError, setFileError] = useState<string>();

  const showAvatar = useCallback(async (current: AuthenticatedProfile) => {
    if (current.avatar === null) {
      setAvatarUrl(undefined);
      return;
    }
    const result = await auth?.getAvatarUrl?.();
    setAvatarUrl(result?.ok ? result.value.url ?? undefined : undefined);
  }, [auth]);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setLoadError(undefined);

    try {
      const result = await auth?.getProfile?.();
      if (result?.ok) {
        setProfile(result.value);
        await showAvatar(result.value);
      } else {
        setLoadError(networkNotice(result?.error, loadFailure));
      }
    } catch {
      setLoadError(loadFailure);
    } finally {
      setLoading(false);
    }
  }, [auth, showAvatar]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    setNameError(undefined);
    setSaveError(undefined);
    setSuccess(false);

    if (name === "") {
      setNameError("Ingresá tu nombre.");
      return;
    }

    if (fileError !== undefined) return;

    setSaving(true);
    try {
      let avatar: string | undefined;
      if (selectedFile !== undefined) {
        const uploaded = await auth?.uploadAvatar?.(selectedFile);
        if (!uploaded?.ok) {
          setSaveError(networkNotice(uploaded?.error, saveFailure));
          return;
        }
        avatar = uploaded.value.avatar;
      }

      const result = await auth?.updateProfile?.(avatar === undefined ? { name } : { name, avatar });
      if (!result?.ok) {
        setNameError(result?.error.fields?.find((field) => field.field === "name")?.message);
        setSaveError(networkNotice(result?.error, saveFailure));
        return;
      }

      const refreshed = await auth?.getProfile?.();
      if (!refreshed?.ok) {
        setSaveError(networkNotice(refreshed?.error, saveFailure));
        return;
      }

      setProfile(refreshed.value);
      await showAvatar(refreshed.value);
      setSelectedFile(undefined);
      const fileInput = form.querySelector('input[type="file"]') as HTMLInputElement | null;
      if (fileInput) fileInput.value = "";
      setSuccess(true);
    } catch {
      setSaveError(saveFailure);
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="app-shell trips-shell with-bottom-nav">
      <section className="trip-form-panel profile-panel" aria-labelledby="profile-title">
        <h1 id="profile-title">Mi perfil</h1>
        {loading ? <LoadingState label="Cargando perfil…" /> : null}
        {loadError ? (
          <>
            <Feedback variant="error">{loadError}</Feedback>
            <Button onClick={() => void loadProfile()}>Reintentar</Button>
          </>
        ) : null}
        {profile ? (
          <div className="profile-summary">
            {avatarUrl
              ? <img className="profile-avatar" src={avatarUrl} alt="Foto de perfil" />
              : <span className="profile-avatar profile-avatar--empty" role="img" aria-label="Sin foto de perfil">{initials(profile.name)}</span>}
            <p className="profile-name">{displayName(profile.name)}</p>
            <p className="profile-email">{profile.email}</p>
          </div>
        ) : null}
        {profile ? (
          <form className="auth-form" onSubmit={(event) => void submit(event)} noValidate>
            <TextField key={profile.name ?? ""} label="Nombre" name="name" defaultValue={profile.name ?? ""} autoComplete="name" error={nameError} loading={saving} />
            {(profile.name ?? "").trim() === "" ? <p>Todavía no cargaste tu nombre.</p> : null}
            <div className="ui-field">
              <span className="ui-field__label" aria-hidden="true">Foto de perfil</span>
              {/* El selector nativo no habla el idioma de la app: queda accesible pero oculto, y su etiqueta es el botón. */}
              <input
                id="profile-avatar" type="file" className="ui-visually-hidden profile-upload__input" aria-label="Foto de perfil" accept="image/jpeg,image/png,image/webp"
                disabled={saving}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  setSelectedFile(file);
                  setFileError(file !== undefined && !["image/jpeg", "image/png", "image/webp"].includes(file.type)
                    ? "Elegí una imagen JPG, PNG o WebP."
                    : file !== undefined && file.size > 5 * 1024 * 1024
                      ? "La foto debe pesar menos de 5 MB."
                      : undefined);
                  setSuccess(false);
                }}
                aria-invalid={fileError !== undefined}
                aria-describedby={fileError ? "profile-avatar-error" : undefined}
              />
              <label className="ui-button ui-button--secondary profile-upload" htmlFor="profile-avatar"><Icon name="camera" /><span>{selectedFile?.name ?? "Elegir una foto"}</span></label>
              {fileError ? <p id="profile-avatar-error" className="ui-field__error" role="alert">{fileError}</p> : null}
            </div>
            {saveError ? <Feedback variant="error">{saveError}</Feedback> : null}
            {success ? <Feedback variant="success">Perfil guardado correctamente.</Feedback> : null}
            <Button type="submit" loading={saving}>Guardar cambios</Button>
          </form>
        ) : null}
        {push ? <PushNotices push={push} /> : null}
        {onLocalLogout ? <div className="profile-session"><LogoutButton onLocalLogout={onLocalLogout} /></div> : null}
      </section>
    </main>
  );
}
