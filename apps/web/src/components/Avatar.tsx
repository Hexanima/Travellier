/** Iniciales de una persona: primera letra del primer y del último nombre. Sin nombre no se inventa nada: queda el signo neutro. */
const initialsOf = (name: string): string => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return letters.map((word) => Array.from(word)[0]!.toLocaleUpperCase("es-AR")).join("") || "·";
};

/** Decorativo: el nombre siempre está escrito al lado. */
export function Avatar({ name, small = false }: { name: string; small?: boolean }) {
  return <span className={small ? "ui-avatar ui-avatar--small" : "ui-avatar"} aria-hidden="true" data-initials={initialsOf(name)} />;
}
