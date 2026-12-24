import { createHash } from "node:crypto";

type Request = (url: string, init: RequestInit) => Promise<Response>;
const registry = "https://registry.npmjs.org";
const attempts = 36;

async function download(url: string, request: Request) {
	let response: Response;
	try {
		response = await request(url, {
			redirect: "error",
			signal: AbortSignal.timeout(10_000),
			headers: { "cache-control": "no-cache" },
		});
	} catch {
		return;
	}
	if ([404, 408, 429].includes(response.status) || response.status >= 500) return;
	if (!response.ok) throw new Error(`Registry download failed with HTTP ${response.status}`);
	try {
		return new Uint8Array(await response.arrayBuffer());
	} catch {
		// Network failure after the headers arrived. Compare only complete downloads.
		return;
	}
}

export async function waitForRegistryRelease(
	version: string,
	integrity: string,
	request: Request = fetch,
	pause = () => new Promise<void>((resolve) => setTimeout(resolve, 10_000)),
): Promise<string> {
	for (let attempt = 0; attempt < attempts; attempt++) {
		if (attempt) await pause();
		const index = await download(`${registry}/@quotumapp%2Fsdk`, request);
		if (!index) continue;
		const metadata = JSON.parse(new TextDecoder().decode(index));
		const candidate = metadata.versions?.[version];
		if (candidate && candidate.dist.integrity !== integrity)
			throw new Error("The published version differs from the tested tarball");
		const provenance = candidate?.dist.attestations?.url;
		if (metadata["dist-tags"]?.next !== version || typeof provenance !== "string" || !provenance)
			continue;

		if (!URL.canParse(candidate.dist.tarball)) throw new Error("Invalid npm tarball URL");
		const url = new URL(candidate.dist.tarball);
		if (url.origin !== registry) throw new Error("Unexpected npm tarball origin");
		// A new version can appear in the index before npm serves its archive.
		const archive = await download(url.href, request);
		if (!archive) continue;
		const digest = createHash("sha512").update(archive).digest("base64");
		if (`sha512-${digest}` !== integrity)
			throw new Error("The registry download differs from the tested tarball");
		return provenance;
	}
	throw new Error("The next tag, attestation and tested tarball must all be available from npm");
}
