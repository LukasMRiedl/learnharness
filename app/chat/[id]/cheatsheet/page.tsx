import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function CheatSheetPage({ params }: { params: Promise<{ id: string }> }) {
	const { id } = await params;
	redirect(`/chat/${encodeURIComponent(id)}?view=cheatsheet`);
}
