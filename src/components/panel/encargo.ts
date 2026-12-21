type Encargo = {
  producto: string;
  variante?: string;
  angulo: string;
  tienda: string;
  nota: string;
  conceptos: { nombre: string; nota: string; cancion: string; url: string }[];
};

export function textoEncargo(p: Encargo) {
  const lineas = [
    `Testéame este producto: ${p.producto}${p.variante ? " (" + p.variante + ")" : ""}`,
    "Ángulo: " + (p.angulo.trim() || "sin indicar"),
    "Tienda: " + p.tienda,
  ];
  if (p.nota.trim()) lineas.push("Nota: " + p.nota.trim());
  lineas.push("", "Conceptos:");
  p.conceptos.forEach((c, i) => {
    const nota = c.nota.trim();
    lineas.push(`${i + 1}. ${c.nombre}${nota ? " · " + nota : ""}`,
      "   Canción: " + (c.cancion || "Sin canción"), "   " + c.url);
  });
  return lineas.join("\n");
}
