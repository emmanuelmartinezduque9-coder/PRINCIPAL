import type { MetadataRoute } from "next";

/**
 * Para «Añadir a pantalla de inicio» en el iPhone: PRINCIPAL se abre a pantalla completa, sin la
 * barra de Safari, y entra por Productos (sin sesión, la comprobación de entrada lleva a /login).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PRINCIPAL",
    short_name: "PRINCIPAL",
    description: "Plataforma para crear y probar ángulos de venta de tus productos.",
    lang: "es",
    start_url: "/productos",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fbfaf8",
    theme_color: "#fbfaf8",
    icons: [
      { src: "/icono-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icono-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icono-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
