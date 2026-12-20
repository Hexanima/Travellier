/** Solo en las tres pantallas principales: dentro de un viaje mandan sus propias pestañas. */
export const hasBottomNav = (pathname: string): boolean => ["/trips", "/notifications", "/profile"].includes(pathname);
