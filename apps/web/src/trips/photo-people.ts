import type { TripFailure } from "./trip-management-api.js";
import type { TripMembersApi } from "./trip-members-api.js";

/** Who can be named. `loaded` is false until `members.list` answered with a valid list: without it nobody can be called a former member.
 *  With `loaded` false, `failure` keeps the failure of that request: whoever shows a network text can tell a timeout apart. */
export type PhotoPeople = { loaded: boolean; currentUserId?: string; role?: "admin" | "participant"; names: ReadonlyMap<string, string>; failure?: TripFailure };
export const unknownPeople: PhotoPeople = { loaded: false, names: new Map() };

/** One silent attempt: any failure leaves the generic labels. The photo response carries no former-member mark. */
export const loadPeople = async (members: Pick<TripMembersApi, "list">, tripId: string): Promise<PhotoPeople> => {
  try {
    const result = await members.list(tripId);
    if (!result.ok) return { ...unknownPeople, failure: result.error };
    if (typeof result.value !== "object" || result.value === null || !Array.isArray(result.value.members) || typeof result.value.currentUserId !== "string") return unknownPeople;
    // A current member without a name is kept with "" so it is not mistaken for a former member.
    const names = new Map(result.value.members.map(({ userId, name }): [string, string] => [userId, typeof name === "string" ? name.trim() : ""]));
    const { currentUserId } = result.value;
    const role = result.value.members.find((member) => member.userId === currentUserId)?.role;
    return { loaded: true, currentUserId, ...(role === "admin" || role === "participant" ? { role } : {}), names };
  } catch { return unknownPeople; }
};

/** The real name behind an id (also the own one), to draw initials; empty when it is not known. */
export const personName = (people: PhotoPeople, userId: string): string => people.names.get(userId) ?? "";

/** `uploaderId` is who uploaded the photo. Absence from the current members is the inference for «Ex integrante» (members.list lists current members only). */
export const authorLabel = (people: PhotoPeople, uploaderId: string): string => {
  if (!people.loaded) return "Integrante";
  if (uploaderId === people.currentUserId) return "Vos";
  const name = people.names.get(uploaderId);
  if (name === undefined) return "Ex integrante";
  return name === "" ? "Integrante" : name;
};
