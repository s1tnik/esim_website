import { catalogData } from "@/lib/catalog/server";
export async function GET(request: Request) {
  try {
    const catalog = await catalogData();
    const q =
      new URL(request.url).searchParams
        .get("q")
        ?.trim()
        .toLocaleLowerCase("ru") ?? "";
    return Response.json(
      {
        mode: catalog.mode,
        purchasable: catalog.checkoutEnabled,
        items: catalog.items.filter((p) =>
          `${p.country} ${p.code} ${p.name ?? ""}`
            .toLocaleLowerCase("ru")
            .includes(q),
        ),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { code: "CATALOG_UNAVAILABLE", message: "Не удалось загрузить тарифы." },
      { status: 503 },
    );
  }
}
