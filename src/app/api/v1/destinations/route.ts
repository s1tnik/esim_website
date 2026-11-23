import { catalogData } from "@/lib/catalog/server";
import { destinations } from "@/lib/destinations/countries";
import { searchDirections } from "@/lib/destinations/search";
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  if (q.length > 80)
    return Response.json(
      { items: [], message: "Сократите запрос." },
      { status: 400 },
    );
  try {
    const catalog = await catalogData();
    const available = new Set(destinations(catalog.items).map((c) => c.code));
    return Response.json(
      { items: searchDirections(q, available), mode: catalog.mode },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { items: [], message: "Поиск временно недоступен." },
      { status: 503 },
    );
  }
}
