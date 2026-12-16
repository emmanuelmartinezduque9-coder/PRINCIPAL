import { requireUser } from "@/server/access";
import { Aviso } from "@/components/pedidos/aviso";
import { redirect } from "next/navigation";
import { HttpError } from "@/server/http";
export const metadata = { title: "Pedir un vídeo · PRINCIPAL" };
export default async function Layout({ children }: { children: React.ReactNode }) {
  try {
    await requireUser();
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login?volver=/pedidos");
    throw error;
  }
  return (
    <div className="mx-auto w-full min-w-0 max-w-3xl space-y-5 py-5 [overflow-wrap:anywhere]">
      <Aviso />
      {children}
    </div>
  );
}
