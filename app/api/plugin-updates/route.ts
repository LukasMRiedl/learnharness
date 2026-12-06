// Plugin updates from GitHub releases (owner, 2026-11-21). GET checks every
// manual community plugin whose manifest names a "repository"; POST {id} downloads
// that plugin's latest release zip and replaces its code (data/ is kept).
import { checkPluginUpdates, downloadPluginUpdate, getPluginHost, PluginInstallError, replacePluginPackage } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const restricted = () => Response.json({ error: "Community plugins are off." }, { status: 409 });
const managed = () => Response.json({ error: "Manage this plugin through the community catalog." }, { status: 409 });

export async function GET() {
	const host = await getPluginHost();
	if (!host.communityEnabled()) return restricted();
	const ids = host.list().filter(info => info.origin === "community" && !host.isCatalogManaged(info.id)).map(info => info.id);
	return Response.json({ updates: await checkPluginUpdates(ids) });
}

export async function POST(request: Request) {
	const body = await request.json().catch(() => null) as { id?: unknown } | null;
	const id = typeof body?.id === "string" ? body.id : "";
	const host = await getPluginHost();
	if (!host.communityEnabled()) return restricted();
	if (host.isCatalogManaged(id)) return managed();
	const plugin = host.list().find(info => info.id === id && info.origin === "community");
	if (!plugin) return Response.json({ error: "Unknown community plugin" }, { status: 404 });
	try {
		const pkg = await downloadPluginUpdate(id);
		if (!host.communityEnabled()) return restricted();
		if (host.isCatalogManaged(id)) return managed();
		const { from } = replacePluginPackage(pkg);
		// Loaded code stays in memory until restart (no hot replacement).
		return Response.json({ id, from, to: pkg.manifest.version, restartRequired: plugin.enabled });
	} catch (err) {
		const status = err instanceof PluginInstallError ? 400 : 502;
		return Response.json({ error: err instanceof Error ? err.message : "Update failed" }, { status });
	}
}
